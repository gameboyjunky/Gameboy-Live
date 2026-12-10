import type {
  ChatMessage,
  DeviceKind,
  GBButton,
  MultiplayerMode,
  PeerConnectionStatus,
  PublicRoomSummary,
  RoomState,
  RoomVisibility,
} from '../types';
import { base64ToUint8, uint8ToBase64 } from './saveStore';

export type PeerPacket =
  | { type: 'serial:req'; seq: number; byte: number }
  | { type: 'serial:ack'; seq: number; byte: number }
  | { type: 'serial:slave-arm'; armId: number; byte: number }
  | { type: 'input:btn'; button: GBButton; pressed: boolean }
  | { type: 'ping'; ts: number }
  | { type: 'pong'; ts: number }
  | { type: 'pip:frame'; dataUrl: string }
  | { type: 'state:start'; transferId: string; romHash: string; romTitle: string; slotIndex: number; totalChunks: number; sizeBytes: number; thumbnailDataUrl?: string }
  | { type: 'state:chunk'; transferId: string; index: number; payload: string }
  | { type: 'state:end'; transferId: string }
  | { type: 'emu:reset' };

export interface MultiplayerEvents {
  onSocketStatus: (connected: boolean) => void;
  onPlayerId: (id: string) => void;
  onPublicRooms: (rooms: PublicRoomSummary[]) => void;
  onRoomState: (room: RoomState | null) => void;
  onPeerStatus: (status: PeerConnectionStatus) => void;
  onRttUpdate: (rttMs: number | null) => void;
  onError: (message: string) => void;
  onChatMessage: (msg: ChatMessage) => void;
  onSerialMasterByte: (seq: number, byte: number) => void;
  onSerialSlaveReply: (seq: number, byte: number) => void;
  onSerialSlaveArm?: (armId: number, byte: number) => void;
  onRemoteButton: (button: GBButton, pressed: boolean) => void;
  onRemoteStream: (stream: MediaStream | null) => void;
  onPeerPipFrame: (dataUrl: string) => void;
  onStateSyncProgress: (progress: { direction: 'send' | 'receive'; percent: number } | null) => void;
  onStateReceived: (payload: {
    romHash: string;
    romTitle: string;
    slotIndex: number;
    data: Uint8Array;
    thumbnailDataUrl?: string;
  }) => void;
  onRemoteReset: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
  ],
};

const CHUNK_CHAR_SIZE = 10_000;

export class MultiplayerClient {
  private events: MultiplayerEvents;
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private wsKeepaliveTimer: number | null = null;
  private pingTimer: number | null = null;
  private destroyed = false;

  public playerId: string | null = null;
  public currentRoom: RoomState | null = null;
  private pc: RTCPeerConnection | null = null;
  private fastChannel: RTCDataChannel | null = null;
  private syncChannel: RTCDataChannel | null = null;
  private localStream: MediaStream | null = null;
  private peerStatus: PeerConnectionStatus = 'idle';
  private pendingIce: RTCIceCandidateInit[] = [];
  private relayFallbackTimer: number | null = null;

  // Incoming chunked save state assembly
  private incomingStates = new Map<
    string,
    {
      romHash: string;
      romTitle: string;
      slotIndex: number;
      totalChunks: number;
      chunks: string[];
      received: number;
      thumbnailDataUrl?: string;
    }
  >();

  constructor(events: MultiplayerEvents) {
    this.events = events;
    this.connectSocket();
  }

  private setPeerStatus(next: PeerConnectionStatus): void {
    if (this.peerStatus === next) return;
    this.peerStatus = next;
    this.events.onPeerStatus(next);
  }

  public isPeerConnected(): boolean {
    return this.peerStatus === 'connected-p2p' || this.peerStatus === 'connected-relay';
  }

  public isHost(): boolean {
    if (!this.currentRoom || !this.playerId) return false;
    return this.currentRoom.players.some((p) => p.id === this.playerId && p.role === 'host');
  }

  public attachLocalStream(stream: MediaStream | null): void {
    this.localStream = stream;
    if (this.pc && stream) {
      const existingSenders = this.pc.getSenders();
      for (const track of stream.getTracks()) {
        if (!existingSenders.some((s) => s.track?.id === track.id)) {
          this.pc.addTrack(track, stream);
        }
      }
    }
  }

  private connectSocket(): void {
    if (this.destroyed || typeof window === 'undefined') return;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.events.onSocketStatus(true);
        if (this.reconnectTimer !== null) {
          window.clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        if (this.wsKeepaliveTimer !== null) {
          window.clearInterval(this.wsKeepaliveTimer);
        }
        this.wsKeepaliveTimer = window.setInterval(() => {
          this.sendWs({ type: 'ping', ts: Date.now() });
        }, 25_000);
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
          this.handleWsMessage(msg);
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        this.events.onSocketStatus(false);
        this.ws = null;
        if (this.wsKeepaliveTimer !== null) {
          window.clearInterval(this.wsKeepaliveTimer);
          this.wsKeepaliveTimer = null;
        }
        if (this.currentRoom) {
          this.teardownRtc();
          this.currentRoom = null;
          this.events.onRoomState(null);
          this.setPeerStatus('idle');
          this.events.onRttUpdate(null);
        }
        if (!this.destroyed) {
          this.reconnectTimer = window.setTimeout(() => this.connectSocket(), 1800);
        }
      };

      ws.onerror = () => {
        // close event will handle reconnect
      };
    } catch {
      this.reconnectTimer = window.setTimeout(() => this.connectSocket(), 2500);
    }
  }

  private sendWs(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private handleWsMessage(msg: Record<string, unknown>): void {
    switch (msg.type) {
      case 'welcome': {
        this.playerId = String(msg.playerId);
        this.events.onPlayerId(this.playerId);
        if (Array.isArray(msg.rooms)) {
          this.events.onPublicRooms(msg.rooms as PublicRoomSummary[]);
        }
        break;
      }

      case 'lobby:list': {
        if (Array.isArray(msg.rooms)) {
          this.events.onPublicRooms(msg.rooms as PublicRoomSummary[]);
        }
        break;
      }

      case 'room:joined': {
        const room = msg.room as RoomState;
        this.currentRoom = room;
        this.events.onRoomState(room);
        if (room.players.length < 2) {
          this.setPeerStatus('waiting');
        } else {
          this.setPeerStatus('signaling');
          this.scheduleRelayFallback();
        }
        break;
      }

      case 'room:state': {
        const room = msg.room as RoomState;
        this.currentRoom = room;
        this.events.onRoomState(room);
        if (room.players.length < 2) {
          this.teardownRtc();
          this.setPeerStatus('waiting');
          this.events.onRttUpdate(null);
        }
        break;
      }

      case 'room:left': {
        this.teardownRtc();
        this.currentRoom = null;
        this.events.onRoomState(null);
        this.setPeerStatus('idle');
        this.events.onRttUpdate(null);
        break;
      }

      case 'peer:joined': {
        // Host initiates WebRTC Offer when Guest joins
        if (this.isHost()) {
          void this.startRtcOffer();
        }
        break;
      }

      case 'peer:left': {
        this.teardownRtc();
        this.setPeerStatus('waiting');
        this.events.onRttUpdate(null);
        break;
      }

      case 'signal:offer': {
        void this.handleRtcOffer(msg.payload as RTCSessionDescriptionInit);
        break;
      }

      case 'signal:answer': {
        void this.handleRtcAnswer(msg.payload as RTCSessionDescriptionInit);
        break;
      }

      case 'signal:ice': {
        void this.handleRtcIce(msg.payload as RTCIceCandidateInit);
        break;
      }

      case 'relay:packet': {
        if (this.peerStatus === 'signaling' || this.peerStatus === 'waiting') {
          this.setPeerStatus('connected-relay');
          this.startPingLoop();
        }
        this.handlePeerPacket(msg.packet as PeerPacket);
        break;
      }

      case 'room:chat': {
        if (msg.message) {
          this.events.onChatMessage(msg.message as ChatMessage);
        }
        break;
      }

      case 'error': {
        this.events.onError(String(msg.message ?? 'Connection error.'));
        break;
      }
    }
  }

  private scheduleRelayFallback(): void {
    if (this.relayFallbackTimer !== null) {
      window.clearTimeout(this.relayFallbackTimer);
    }
    // If direct P2P DataChannel hasn't opened within 4.5s (e.g. strict symmetric NAT), enable relay seamlessly
    this.relayFallbackTimer = window.setTimeout(() => {
      if (this.currentRoom && this.currentRoom.players.length === 2 && this.peerStatus === 'signaling') {
        this.setPeerStatus('connected-relay');
        this.startPingLoop();
      }
    }, 4500);
  }

  private createPeerConnection(): RTCPeerConnection {
    this.teardownRtc();
    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.pc = pc;
    this.pendingIce = [];
    this.setPeerStatus('signaling');
    this.scheduleRelayFallback();

    if (this.localStream && this.isHost()) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.sendWs({ type: 'signal:ice', payload: ev.candidate.toJSON() });
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0] ?? new MediaStream([ev.track]);
      this.events.onRemoteStream(stream);
    };

    pc.ondatachannel = (ev) => {
      this.bindDataChannel(ev.channel);
    };

    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'failed' || st === 'disconnected') {
        if (this.currentRoom && this.currentRoom.players.length === 2) {
          this.setPeerStatus('connected-relay');
          this.startPingLoop();
        }
      }
    };

    return pc;
  }

  private bindDataChannel(channel: RTCDataChannel): void {
    if (channel.label === 'link-fast') {
      this.fastChannel = channel;
    } else {
      this.syncChannel = channel;
    }

    channel.onopen = () => {
      if (this.relayFallbackTimer !== null) {
        window.clearTimeout(this.relayFallbackTimer);
        this.relayFallbackTimer = null;
      }
      this.setPeerStatus('connected-p2p');
      this.startPingLoop();
    };

    channel.onmessage = (ev) => {
      try {
        const packet = JSON.parse(String(ev.data)) as PeerPacket;
        this.handlePeerPacket(packet);
      } catch {
        // ignore bad packet
      }
    };

    channel.onclose = () => {
      if (this.currentRoom && this.currentRoom.players.length === 2) {
        this.setPeerStatus('connected-relay');
      }
    };
  }

  private async startRtcOffer(): Promise<void> {
    try {
      const pc = this.createPeerConnection();
      const fast = pc.createDataChannel('link-fast', { ordered: false, maxRetransmits: 0 });
      const sync = pc.createDataChannel('link-sync', { ordered: true });
      this.bindDataChannel(fast);
      this.bindDataChannel(sync);

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.sendWs({ type: 'signal:offer', payload: pc.localDescription });
    } catch {
      this.setPeerStatus('connected-relay');
    }
  }

  private async handleRtcOffer(offer: RTCSessionDescriptionInit): Promise<void> {
    try {
      const pc = this.createPeerConnection();
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      await this.flushPendingIce();
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.sendWs({ type: 'signal:answer', payload: pc.localDescription });
    } catch {
      this.setPeerStatus('connected-relay');
    }
  }

  private async handleRtcAnswer(answer: RTCSessionDescriptionInit): Promise<void> {
    if (!this.pc) return;
    try {
      await this.pc.setRemoteDescription(new RTCSessionDescription(answer));
      await this.flushPendingIce();
    } catch {
      // ignore race
    }
  }

  private async handleRtcIce(candidate: RTCIceCandidateInit): Promise<void> {
    if (!this.pc || !this.pc.remoteDescription) {
      this.pendingIce.push(candidate);
      return;
    }
    try {
      await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // ignore invalid candidate
    }
  }

  private async flushPendingIce(): Promise<void> {
    if (!this.pc) return;
    const list = this.pendingIce.splice(0);
    for (const c of list) {
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(c));
      } catch {
        // ignore
      }
    }
  }

  private startPingLoop(): void {
    if (this.pingTimer !== null) return;
    this.pingTimer = window.setInterval(() => {
      if (this.isPeerConnected()) {
        this.sendFast({ type: 'ping', ts: performance.now() });
      }
    }, 2000);
    this.sendFast({ type: 'ping', ts: performance.now() });
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private teardownRtc(): void {
    this.stopPingLoop();
    if (this.relayFallbackTimer !== null) {
      window.clearTimeout(this.relayFallbackTimer);
      this.relayFallbackTimer = null;
    }
    try {
      this.fastChannel?.close();
      this.syncChannel?.close();
      this.pc?.close();
    } catch {
      // ignore
    }
    this.fastChannel = null;
    this.syncChannel = null;
    this.pc = null;
    this.pendingIce = [];
    this.events.onRemoteStream(null);
  }

  public sendFast(packet: PeerPacket): void {
    if (this.fastChannel && this.fastChannel.readyState === 'open') {
      try {
        this.fastChannel.send(JSON.stringify(packet));
        return;
      } catch {
        // fallback below
      }
    }
    if (this.currentRoom && this.currentRoom.players.length === 2) {
      this.sendWs({ type: 'relay:packet', packet });
    }
  }

  public sendReliable(packet: PeerPacket): void {
    if (this.syncChannel && this.syncChannel.readyState === 'open') {
      try {
        this.syncChannel.send(JSON.stringify(packet));
        return;
      } catch {
        // fallback below
      }
    }
    if (this.currentRoom && this.currentRoom.players.length === 2) {
      this.sendWs({ type: 'relay:packet', packet });
    }
  }

  private handlePeerPacket(packet: PeerPacket): void {
    if (!packet || typeof packet.type !== 'string') return;

    switch (packet.type) {
      case 'ping':
        this.sendFast({ type: 'pong', ts: packet.ts });
        break;

      case 'pong': {
        const rtt = Math.max(1, Math.round(performance.now() - packet.ts));
        this.events.onRttUpdate(rtt);
        break;
      }

      case 'serial:req': {
        this.events.onSerialMasterByte(packet.seq, packet.byte);
        break;
      }

      case 'serial:ack':
        this.events.onSerialSlaveReply(packet.seq, packet.byte);
        break;

      case 'serial:slave-arm':
        this.events.onSerialSlaveArm?.(packet.armId, packet.byte);
        break;

      case 'input:btn':
        this.events.onRemoteButton(packet.button, packet.pressed);
        break;

      case 'pip:frame':
        this.events.onPeerPipFrame(packet.dataUrl);
        break;

      case 'emu:reset':
        this.events.onRemoteReset();
        break;

      case 'state:start':
        this.incomingStates.set(packet.transferId, {
          romHash: packet.romHash,
          romTitle: packet.romTitle,
          slotIndex: packet.slotIndex,
          totalChunks: packet.totalChunks,
          chunks: new Array<string>(packet.totalChunks).fill(''),
          received: 0,
          thumbnailDataUrl: packet.thumbnailDataUrl,
        });
        this.events.onStateSyncProgress({ direction: 'receive', percent: 5 });
        break;

      case 'state:chunk': {
        const entry = this.incomingStates.get(packet.transferId);
        if (!entry) return;
        if (packet.index >= 0 && packet.index < entry.totalChunks) {
          if (!entry.chunks[packet.index]) entry.received += 1;
          entry.chunks[packet.index] = packet.payload;
          const pct = Math.min(98, Math.round((entry.received / entry.totalChunks) * 100));
          this.events.onStateSyncProgress({ direction: 'receive', percent: pct });
        }
        break;
      }

      case 'state:end': {
        const entry = this.incomingStates.get(packet.transferId);
        if (!entry) return;
        this.incomingStates.delete(packet.transferId);
        try {
          const joined = entry.chunks.join('');
          const data = base64ToUint8(joined);
          this.events.onStateSyncProgress(null);
          this.events.onStateReceived({
            romHash: entry.romHash,
            romTitle: entry.romTitle,
            slotIndex: entry.slotIndex,
            data,
            thumbnailDataUrl: entry.thumbnailDataUrl,
          });
        } catch {
          this.events.onStateSyncProgress(null);
          this.events.onError('Failed to decode incoming save state from peer.');
        }
        break;
      }
    }
  }

  // ---- Public Lobby & Sync API ----

  public createRoom(opts: {
    name: string;
    mode: MultiplayerMode;
    visibility: RoomVisibility;
    device: DeviceKind;
    romTitle: string | null;
    romHash: string | null;
  }): void {
    this.sendWs({ type: 'room:create', ...opts });
  }

  public joinRoom(opts: {
    code: string;
    name: string;
    device: DeviceKind;
    romTitle: string | null;
    romHash: string | null;
  }): void {
    this.sendWs({ type: 'room:join', ...opts });
  }

  public leaveRoom(): void {
    this.sendWs({ type: 'room:leave' });
    this.teardownRtc();
    this.currentRoom = null;
    this.events.onRoomState(null);
    this.setPeerStatus('idle');
    this.events.onRttUpdate(null);
  }

  public refreshPublicRooms(): void {
    this.sendWs({ type: 'lobby:refresh' });
  }

  public updatePlayer(opts: {
    name?: string;
    ready?: boolean;
    romTitle?: string | null;
    romHash?: string | null;
  }): void {
    this.sendWs({ type: 'room:update-player', ...opts });
  }

  public updateRoomSettings(opts: { mode?: MultiplayerMode; visibility?: RoomVisibility }): void {
    this.sendWs({ type: 'room:update-settings', ...opts });
  }

  public sendChat(text: string): void {
    this.sendWs({ type: 'room:chat', text });
  }

  public sendSerialMasterByte(seq: number, byte: number): void {
    this.sendReliable({ type: 'serial:req', seq, byte });
  }

  public sendSerialSlaveReply(seq: number, byte: number): void {
    this.sendReliable({ type: 'serial:ack', seq, byte });
  }

  public sendSerialSlaveArm(armId: number, byte: number): void {
    this.sendReliable({ type: 'serial:slave-arm', armId, byte });
  }

  public sendButtonInput(button: GBButton, pressed: boolean): void {
    this.sendFast({ type: 'input:btn', button, pressed });
  }

  public sendPipFrame(dataUrl: string): void {
    // Only send PiP frames over direct P2P DataChannel so relay connections stay fast for serial sync
    if (this.fastChannel && this.fastChannel.readyState === 'open' && this.fastChannel.bufferedAmount < 32_768) {
      try {
        this.fastChannel.send(JSON.stringify({ type: 'pip:frame', dataUrl }));
      } catch {
        // ignore transient congestion
      }
    }
  }

  public sendRemoteReset(): void {
    this.sendReliable({ type: 'emu:reset' });
  }

  public async pushSaveStateToPeer(opts: {
    romHash: string;
    romTitle: string;
    slotIndex: number;
    data: Uint8Array;
    thumbnailDataUrl?: string;
  }): Promise<void> {
    if (!this.isPeerConnected()) {
      this.events.onError('Connect with a friend in a room before syncing save states.');
      return;
    }

    const b64 = uint8ToBase64(opts.data);
    const totalChunks = Math.max(1, Math.ceil(b64.length / CHUNK_CHAR_SIZE));
    const transferId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    this.events.onStateSyncProgress({ direction: 'send', percent: 2 });
    this.sendReliable({
      type: 'state:start',
      transferId,
      romHash: opts.romHash,
      romTitle: opts.romTitle,
      slotIndex: opts.slotIndex,
      totalChunks,
      sizeBytes: opts.data.byteLength,
      thumbnailDataUrl: opts.thumbnailDataUrl,
    });

    for (let i = 0; i < totalChunks; i++) {
      const slice = b64.slice(i * CHUNK_CHAR_SIZE, (i + 1) * CHUNK_CHAR_SIZE);
      this.sendReliable({
        type: 'state:chunk',
        transferId,
        index: i,
        payload: slice,
      });
      const pct = Math.min(98, Math.round(((i + 1) / totalChunks) * 100));
      this.events.onStateSyncProgress({ direction: 'send', percent: pct });
      // Brief yield so WebRTC SCTP buffer stays smooth
      await new Promise((r) => window.setTimeout(r, 8));
    }

    this.sendReliable({ type: 'state:end', transferId });
    this.events.onStateSyncProgress(null);
  }

  public destroy(): void {
    this.destroyed = true;
    this.teardownRtc();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
    }
    if (this.wsKeepaliveTimer !== null) {
      window.clearInterval(this.wsKeepaliveTimer);
      this.wsKeepaliveTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }
}
