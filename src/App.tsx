import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Disc3,
  Download,
  Link2,
  Maximize2,
  Minimize2,
  Save,
  Share2,
  Sliders,
  Users,
} from 'lucide-react';
import { HandheldConsole } from './components/HandheldConsole';
import { InGameChatDrawer } from './components/InGameChatDrawer';
import { RomLoaderPanel } from './components/RomLoaderPanel';
import { LobbyPanel } from './components/LobbyPanel';
import { ControlsPanel } from './components/ControlsPanel';
import { SavesPanel } from './components/SavesPanel';
import { GameBoy, SCREEN_HEIGHT, SCREEN_WIDTH } from './emulator/gameboy';
import { BUILTIN_CARTRIDGES } from './emulator/homebrew';
import { parseRomInfo } from './emulator/palettes';
import { loadControllerConfig, saveControllerConfig } from './services/controls';
import { MultiplayerClient } from './services/multiplayer';
import {
  deleteSlotRecord,
  listSlotsForRom,
  loadSlotRecord,
  makeSlotId,
  saveSlotRecord,
} from './services/saveStore';
import {
  GB_BUTTONS,
  type ChatMessage,
  type ControllerConfig,
  type DeviceKind,
  type GBButton,
  type LCDPaletteId,
  type MultiplayerMode,
  type PeerConnectionStatus,
  type PublicRoomSummary,
  type RomInfo,
  type RoomState,
  type RoomVisibility,
  type SaveSlotMeta,
} from './types';

type WorkspaceTab = 'play' | 'lobby' | 'controls' | 'saves';

const PALETTE_ORDER: LCDPaletteId[] = ['dmg', 'pocket', 'amber', 'slate'];

function detectMobileDevice(): DeviceKind {
  if (typeof window === 'undefined') return 'desktop';
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return coarse || window.innerWidth < 768 ? 'mobile' : 'desktop';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('play');
  const [deviceKind] = useState<DeviceKind>(() => detectMobileDevice());

  // Emulator UI state
  const [romInfo, setRomInfo] = useState<RomInfo | null>(null);
  const [isRunning, setIsRunning] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [palette, setPalette] = useState<LCDPaletteId>('dmg');
  const [showLcdGrid, setShowLcdGrid] = useState(true);
  const [showTouchOverlay, setShowTouchOverlay] = useState<boolean>(
    () => detectMobileDevice() === 'mobile'
  );
  const [showPeerPip, setShowPeerPip] = useState<boolean>(
    () => detectMobileDevice() !== 'mobile'
  );

  // Controller config & gamepad
  const [controllerConfig, setControllerConfig] = useState<ControllerConfig>(() =>
    loadControllerConfig()
  );
  const [connectedGamepadName, setConnectedGamepadName] = useState<string | null>(null);

  // Multiplayer & WebRTC state
  const [socketConnected, setSocketConnected] = useState(false);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [playerName, setPlayerName] = useState<string>(() => {
    try {
      return localStorage.getItem('linkboy_player_name') || 'Player';
    } catch {
      return 'Player';
    }
  });
  const [room, setRoom] = useState<RoomState | null>(null);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [peerStatus, setPeerStatus] = useState<PeerConnectionStatus>('idle');
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [peerPipFrame, setPeerPipFrame] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [peekChatMessage, setPeekChatMessage] = useState<{
    senderName: string;
    text: string;
  } | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  // Save states & peer sync
  const [saveSlots, setSaveSlots] = useState<SaveSlotMeta[]>([]);
  const [syncProgress, setSyncProgress] = useState<{
    direction: 'send' | 'receive';
    percent: number;
  } | null>(null);
  const [pendingSyncedSlot, setPendingSyncedSlot] = useState<{
    slotIndex: number;
    romTitle: string;
  } | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [lastRecording, setLastRecording] = useState<{
    file: File;
    url: string;
    fileName: string;
  } | null>(null);

  // Refs for 60fps loop & live callbacks
  const consoleWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const gbRef = useRef<GameBoy | null>(null);
  const mpRef = useRef<MultiplayerClient | null>(null);
  const isRunningRef = useRef(isRunning);
  const romInfoRef = useRef<RomInfo | null>(romInfo);
  const roomRef = useRef<RoomState | null>(room);
  const playerIdRef = useRef<string | null>(playerId);
  const controllerConfigRef = useRef(controllerConfig);
  const showPeerPipRef = useRef(showPeerPip);
  const chatOpenRef = useRef(chatOpen);
  const toastTimerRef = useRef<number | null>(null);
  const peekTimerRef = useRef<number | null>(null);
  const recTimerRef = useRef<number | null>(null);
  const lastRecordingUrlRef = useRef<string | null>(null);
  const isRecordingAudioRef = useRef(isRecordingAudio);
  isRecordingAudioRef.current = isRecordingAudio;

  isRunningRef.current = isRunning;
  romInfoRef.current = romInfo;
  roomRef.current = room;
  playerIdRef.current = playerId;
  controllerConfigRef.current = controllerConfig;
  showPeerPipRef.current = showPeerPip;
  chatOpenRef.current = chatOpen;

  const showToast = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    setToast({ text, tone });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3400);
  }, []);

  const refreshSaveSlots = useCallback(async (hash: string) => {
    const list = await listSlotsForRom(hash);
    setSaveSlots(list);
  }, []);

  const captureThumbnail = useCallback((): string | undefined => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    try {
      return canvas.toDataURL('image/png');
    } catch {
      return undefined;
    }
  }, []);

  // Derived multiplayer role
  const isHost = useMemo(() => {
    if (!room || !playerId) return false;
    return room.players.some((p) => p.id === playerId && p.role === 'host');
  }, [room, playerId]);

  const isViewingRemoteStream = useMemo(() => {
    return Boolean(room && room.mode === 'shared-screen' && !isHost);
  }, [room, isHost]);

  // Load ROM bytes into emulator
  const bootRomBytes = useCallback(
    async (
      bytes: Uint8Array,
      fileName: string,
      extra?: { isHomebrew?: boolean; homebrewId?: string }
    ) => {
      const gb = gbRef.current;
      if (!gb) return;
      const info = await parseRomInfo(bytes, fileName, extra);
      gb.loadRom(bytes);
      gb.setPalette(palette);
      setRomInfo(info);
      setIsRunning(true);
      setPendingSyncedSlot(null);
      await refreshSaveSlots(info.hash);
      mpRef.current?.updatePlayer({
        romTitle: info.title,
        romHash: info.hash,
      });
      showToast(`Loaded ${info.title}`);
    },
    [palette, refreshSaveSlots, showToast]
  );

  const handleLoadRomFile = useCallback(
    async (file: File) => {
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        if (bytes.length < 0x150) {
          showToast('Selected file is too small to be a valid Game Boy ROM.', 'error');
          return;
        }
        await bootRomBytes(bytes, file.name);
      } catch {
        showToast('Could not read local ROM file.', 'error');
      }
    },
    [bootRomBytes, showToast]
  );

  const handleLoadBuiltin = useCallback(
    async (cartridgeId: string) => {
      const cart = BUILTIN_CARTRIDGES.find((c) => c.id === cartridgeId);
      if (!cart) return;
      const bytes = cart.buildRom();
      await bootRomBytes(bytes, cart.fileName, {
        isHomebrew: true,
        homebrewId: cart.id,
      });
    },
    [bootRomBytes]
  );

  // Unified button handler (local emulator OR remote relay when Guest in Shared Screen mode)
  // Does not touch React state so mobile taps and D-pad slides cause zero full-tree re-renders
  const handleButtonChange = useCallback((button: GBButton, pressed: boolean) => {
    const gb = gbRef.current;
    if (pressed) {
      gb?.initAudio();
    }

    const curRoom = roomRef.current;
    const curId = playerIdRef.current;
    const guestInSharedScreen =
      curRoom &&
      curRoom.mode === 'shared-screen' &&
      curRoom.players.some((p) => p.id === curId && p.role === 'guest');

    if (guestInSharedScreen) {
      mpRef.current?.sendButtonInput(button, pressed);
    } else {
      gb?.setButton(button, pressed);
    }
  }, []);

  // Initialize GameBoy Emulator + Multiplayer Client once on mount
  useEffect(() => {
    const gb = new GameBoy();
    gbRef.current = gb;

    const mp = new MultiplayerClient({
      onSocketStatus: (connected) => setSocketConnected(connected),
      onPlayerId: (id) => setPlayerId(id),
      onPublicRooms: (list) => setPublicRooms(list),
      onRoomState: (nextRoom) => {
        setRoom(nextRoom);
        if (nextRoom) {
          const url = new URL(window.location.origin + '/');
          url.searchParams.set('room', nextRoom.code);
          window.history.replaceState({}, '', url.toString());
        } else {
          window.history.replaceState({}, '', '/');
          setChatMessages([]);
          setChatOpen(false);
          setUnreadChatCount(0);
          setPeekChatMessage(null);
          setPeerPipFrame(null);
        }
      },
      onPeerStatus: (status) => {
        setPeerStatus(status);
        if (status === 'idle' || status === 'waiting' || status === 'disconnected') {
          gb.mmu.resetSerialLinkSession();
        }
      },
      onRttUpdate: (ms) =>
        setRttMs((prev) =>
          ms === null || prev === null || Math.abs(ms - prev) >= 12 ? ms : prev
        ),
      onError: (msg) => showToast(msg, 'error'),
      onChatMessage: (msg) => {
        setChatMessages((prev) => [...prev.slice(-49), msg]);
        if (msg.senderId !== playerIdRef.current && !chatOpenRef.current) {
          setUnreadChatCount((c) => c + 1);
          setPeekChatMessage({ senderName: msg.senderName, text: msg.text });
          if (peekTimerRef.current !== null) {
            window.clearTimeout(peekTimerRef.current);
          }
          peekTimerRef.current = window.setTimeout(() => {
            setPeekChatMessage(null);
          }, 5000);
        }
      },
      onSerialMasterByte: (seq, incomingByte) => {
        gb.mmu.receiveSerialMasterByte(seq, incomingByte);
      },
      onSerialSlaveReply: (seq, replyByte) => {
        gb.mmu.receiveSerialSlaveReply(seq, replyByte);
      },
      onSerialSlaveArm: (armId, byte) => {
        gb.mmu.receiveSerialSlaveArm(armId, byte);
      },
      onRemoteButton: (button, pressed) => {
        gb.setButton(button, pressed);
      },
      onRemoteStream: (stream) => {
        setRemoteStream(stream);
      },
      onPeerPipFrame: (dataUrl) => {
        setPeerPipFrame(dataUrl);
      },
      onStateSyncProgress: (progress) => {
        setSyncProgress(progress);
      },
      onStateReceived: async (payload) => {
        const currentRom = romInfoRef.current;
        const targetHash = currentRom?.hash ?? payload.romHash;
        await saveSlotRecord({
          id: makeSlotId(targetHash, payload.slotIndex),
          romHash: targetHash,
          romTitle: payload.romTitle,
          slotIndex: payload.slotIndex,
          label: payload.slotIndex === 0 ? 'Quick Save' : `Slot ${payload.slotIndex}`,
          savedAt: Date.now(),
          sizeBytes: payload.data.byteLength,
          source: 'peer-sync',
          thumbnailDataUrl: payload.thumbnailDataUrl,
          data: payload.data,
        });
        if (currentRom) {
          await refreshSaveSlots(currentRom.hash);
        }
        setPendingSyncedSlot({
          slotIndex: payload.slotIndex,
          romTitle: payload.romTitle,
        });
        showToast(`Synced save state received for ${payload.romTitle}`);
      },
      onRemoteReset: () => {
        gb.reset();
        showToast('Emulator reset synchronized');
      },
    });

    mpRef.current = mp;

    // Wire Game Boy Link Cable hardware registers (0xFF01 / 0xFF02) to ordered reliable WebRTC
    gb.setSerialCallbacks({
      isLinked: () =>
        mp.isPeerConnected() && mp.currentRoom?.mode === 'link-cable',
      onMasterTransfer: (seq, outByte) => {
        if (mp.isPeerConnected() && mp.currentRoom?.mode === 'link-cable') {
          mp.sendSerialMasterByte(seq, outByte);
        }
      },
      onSlaveReply: (seq, replyByte) => {
        if (mp.isPeerConnected() && mp.currentRoom?.mode === 'link-cable') {
          mp.sendSerialSlaveReply(seq, replyByte);
        }
      },
      onSlaveArm: (armId, byte) => {
        if (mp.isPeerConnected() && mp.currentRoom?.mode === 'link-cable') {
          mp.sendSerialSlaveArm(armId, byte);
        }
      },
    });

    // Boot default playable Pong cartridge immediately so screen is alive
    const defaultCart = BUILTIN_CARTRIDGES[0];
    void parseRomInfo(defaultCart.buildRom(), defaultCart.fileName, {
      isHomebrew: true,
      homebrewId: defaultCart.id,
    }).then(async (info) => {
      gb.loadRom(defaultCart.buildRom());
      setRomInfo(info);
      mp.updatePlayer({
        romTitle: info.title,
        romHash: info.hash,
      });
      const list = await listSlotsForRom(info.hash);
      setSaveSlots(list);
    });

    return () => {
      if (recTimerRef.current !== null) {
        window.clearInterval(recTimerRef.current);
      }
      if (lastRecordingUrlRef.current) {
        URL.revokeObjectURL(lastRecordingUrlRef.current);
        lastRecordingUrlRef.current = null;
      }
      mp.destroy();
      gb.destroy();
      gbRef.current = null;
      mpRef.current = null;
    };
  }, [refreshSaveSlots, showToast]);

  // Auto-join room from ?room=XXXX-XXXX or /join/XXXX-XXXX invite link and go straight to the game
  const autoJoinedRef = useRef(false);
  useEffect(() => {
    if (!socketConnected || autoJoinedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const pathMatch = window.location.pathname.match(/^\/join\/([A-Za-z0-9-]{8,9})\/?$/);
    const inviteCode = params.get('room') ?? pathMatch?.[1] ?? null;
    if (inviteCode && inviteCode.trim().length >= 8) {
      autoJoinedRef.current = true;
      setActiveTab('play');
      setIsRunning(true);
      mpRef.current?.joinRoom({
        code: inviteCode.trim(),
        name: playerName,
        device: deviceKind,
        romTitle: romInfoRef.current?.title ?? null,
        romHash: romInfoRef.current?.hash ?? null,
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [socketConnected, playerName, deviceKind]);

  // When joining via invite link as Guest: auto-ready & auto-boot matching built-in cartridge
  const syncedHostRomRef = useRef<string | null>(null);
  useEffect(() => {
    if (!room || !playerId) {
      syncedHostRomRef.current = null;
      return;
    }
    const me = room.players.find((p) => p.id === playerId);
    const host = room.players.find((p) => p.role === 'host');
    if (!me || me.role !== 'guest') return;

    // Auto-mark guest ready when joining directly from an invite link
    if (autoJoinedRef.current && !me.ready) {
      mpRef.current?.updatePlayer({ ready: true });
    }

    // If host is running one of our built-in cartridges, auto-load it for the guest immediately
    if (host?.romTitle && host.romTitle !== romInfoRef.current?.title && syncedHostRomRef.current !== host.romTitle) {
      const normalizedHostTitle = host.romTitle.trim().toUpperCase();
      const matchingBuiltin = BUILTIN_CARTRIDGES.find(
        (c) => c.title.toUpperCase() === normalizedHostTitle
      );
      if (matchingBuiltin) {
        syncedHostRomRef.current = host.romTitle;
        void handleLoadBuiltin(matchingBuiltin.id);
      }
    }
  }, [room, playerId, handleLoadBuiltin]);

  // Attach Host canvas MediaStream when in Shared Screen mode
  useEffect(() => {
    const canvas = canvasRef.current;
    const mp = mpRef.current;
    if (!canvas || !mp) return;
    if (room && room.mode === 'shared-screen' && isHost && 'captureStream' in canvas) {
      try {
        const stream = canvas.captureStream(60);
        mp.attachLocalStream(stream);
      } catch {
        // ignore unsupported captureStream
      }
    }
  }, [room, isHost]);

  // 60 FPS Emulator Loop + Optional Low-Bandwidth P2P PiP Screen Preview
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    let pipCounter = 0;
    const frameInterval = 1000 / 60;

    let imageData: ImageData | null = null;
    let pixelView: Uint32Array | null = null;
    let cachedCtx: CanvasRenderingContext2D | null = null;
    let pipCanvas: HTMLCanvasElement | null = null;
    let pipCtx: CanvasRenderingContext2D | null = null;

    const tick = (now: number) => {
      const gb = gbRef.current;
      const canvas = canvasRef.current;

      const dt = Math.min(50, Math.max(0, now - lastTime));
      lastTime = now;

      if (gb && gb.romLoaded && isRunningRef.current) {
        let steps = 0;
        // Phase-locked signed accumulator: locks 1:1 on 60Hz, 2:3 on 90Hz, and 1:2 on 120Hz OLED phones
        // without double-skip judder or negative-residual clamping drift
        accumulator += dt;
        while (accumulator >= frameInterval - 1.8 && steps < 2) {
          gb.stepFrame();
          accumulator -= frameInterval;
          steps += 1;
        }
        if (accumulator > frameInterval * 2.5 || accumulator < -frameInterval) {
          accumulator = 0;
        }

        if (steps > 0 && canvas) {
          if (!cachedCtx) {
            cachedCtx = canvas.getContext('2d', { alpha: false });
          }
          if (cachedCtx) {
            if (!imageData) {
              imageData = cachedCtx.createImageData(SCREEN_WIDTH, SCREEN_HEIGHT);
              pixelView = new Uint32Array(imageData.data.buffer);
            }
            pixelView?.set(gb.getFramebuffer());
            cachedCtx.putImageData(imageData, 0, 0);

            // Send lightweight ~2 FPS 80x72 mini preview over direct P2P when enabled
            pipCounter += 1;
            if (
              pipCounter >= 30 &&
              showPeerPipRef.current &&
              mpRef.current?.isPeerConnected() &&
              roomRef.current?.mode === 'link-cable'
            ) {
              pipCounter = 0;
              try {
                if (!pipCanvas) {
                  pipCanvas = document.createElement('canvas');
                  pipCanvas.width = 80;
                  pipCanvas.height = 72;
                  pipCtx = pipCanvas.getContext('2d');
                  if (pipCtx) pipCtx.imageSmoothingEnabled = false;
                }
                if (pipCtx && pipCanvas) {
                  pipCtx.drawImage(canvas, 0, 0, 80, 72);
                  const mini = pipCanvas.toDataURL('image/jpeg', 0.42);
                  mpRef.current.sendPipFrame(mini);
                }
              } catch {
                // ignore
              }
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  // Keyboard input listener
  useEffect(() => {
    const isTypingInField = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const findMappedButton = (code: string): GBButton | null => {
      const kb = controllerConfigRef.current.keyboard;
      for (const btn of GB_BUTTONS) {
        if (kb[btn] === code) return btn;
      }
      return null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingInField(e.target)) return;
      const btn = findMappedButton(e.code);
      if (btn) {
        e.preventDefault();
        handleButtonChange(btn, true);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const btn = findMappedButton(e.code);
      if (btn) {
        e.preventDefault();
        handleButtonChange(btn, false);
      }
    };

    const onBlur = () => {
      gbRef.current?.clearAllButtons();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [handleButtonChange]);

  // Gamepad connection listeners & polling (only runs rAF when a gamepad is actually connected)
  useEffect(() => {
    const prevStates = new Map<GBButton, boolean>();
    let rafId = 0;
    let polling = false;

    const poll = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = pads.find((p) => p && p.connected);
      if (!pad) {
        polling = false;
        return;
      }

      const map = controllerConfigRef.current.gamepad;
      const axisX = pad.axes[0] ?? 0;
      const axisY = pad.axes[1] ?? 0;

      for (const btn of GB_BUTTONS) {
        let pressed = Boolean(pad.buttons[map[btn]]?.pressed);
        if (btn === 'left' && axisX < -0.45) pressed = true;
        if (btn === 'right' && axisX > 0.45) pressed = true;
        if (btn === 'up' && axisY < -0.45) pressed = true;
        if (btn === 'down' && axisY > 0.45) pressed = true;

        if (prevStates.get(btn) !== pressed) {
          prevStates.set(btn, pressed);
          handleButtonChange(btn, pressed);
        }
      }
      rafId = window.requestAnimationFrame(poll);
    };

    const startPolling = () => {
      if (polling) return;
      polling = true;
      rafId = window.requestAnimationFrame(poll);
    };

    const onConnect = (e: GamepadEvent) => {
      setConnectedGamepadName(e.gamepad.id);
      startPolling();
    };
    const onDisconnect = () => {
      setConnectedGamepadName(null);
    };

    window.addEventListener('gamepadconnected', onConnect);
    window.addEventListener('gamepaddisconnected', onDisconnect);

    // Check if a gamepad was already connected before mount
    const existing = navigator.getGamepads?.().find((p) => p && p.connected);
    if (existing) {
      setConnectedGamepadName(existing.id);
      startPolling();
    }

    return () => {
      polling = false;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('gamepadconnected', onConnect);
      window.removeEventListener('gamepaddisconnected', onDisconnect);
    };
  }, [handleButtonChange]);

  // Sync palette & mute with emulator
  useEffect(() => {
    gbRef.current?.setPalette(palette);
  }, [palette]);

  useEffect(() => {
    gbRef.current?.setMuted(isMuted);
  }, [isMuted]);

  const handleChangeConfig = (next: ControllerConfig) => {
    setControllerConfig(next);
    saveControllerConfig(next);
  };

  const handleChangePlayerName = (name: string) => {
    setPlayerName(name);
    try {
      localStorage.setItem('linkboy_player_name', name);
    } catch {
      // ignore
    }
    mpRef.current?.updatePlayer({ name });
  };

  const handleCreateRoom = (mode: MultiplayerMode, visibility: RoomVisibility) => {
    mpRef.current?.createRoom({
      name: playerName || 'Player 1',
      mode,
      visibility,
      device: deviceKind,
      romTitle: romInfo?.title ?? null,
      romHash: romInfo?.hash ?? null,
    });
  };

  const handleJoinRoom = (code: string) => {
    mpRef.current?.joinRoom({
      code,
      name: playerName || 'Player 2',
      device: deviceKind,
      romTitle: romInfo?.title ?? null,
      romHash: romInfo?.hash ?? null,
    });
  };

  const handleCopyInviteLink = useCallback(async () => {
    if (!room) return;
    const url = `${window.location.origin}/?room=${room.code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
      showToast('Friend invite link copied — opens straight into the game');
      window.setTimeout(() => setCopiedInvite(false), 2200);
    } catch {
      showToast(`Share code: ${room.code}`);
    }
  }, [room, showToast]);

  const handleHeaderPrimaryCta = () => {
    if (room) {
      void handleCopyInviteLink();
    } else {
      setActiveTab('lobby');
      handleCreateRoom('link-cable', 'public');
    }
  };

  // Save State Actions
  const handleSaveToSlot = useCallback(
    async (slotIndex: number) => {
      const gb = gbRef.current;
      const info = romInfoRef.current;
      if (!gb || !info) return;
      const stateBytes = gb.saveState();
      const thumb = captureThumbnail();
      await saveSlotRecord({
        id: makeSlotId(info.hash, slotIndex),
        romHash: info.hash,
        romTitle: info.title,
        slotIndex,
        label: slotIndex === 0 ? 'Quick Save' : `Slot ${slotIndex}`,
        savedAt: Date.now(),
        sizeBytes: stateBytes.byteLength,
        source: 'local',
        thumbnailDataUrl: thumb,
        data: stateBytes,
      });
      await refreshSaveSlots(info.hash);
      showToast(slotIndex === 0 ? 'Quick Save captured' : `Saved to Slot ${slotIndex}`);
    },
    [captureThumbnail, refreshSaveSlots, showToast]
  );

  const handleLoadFromSlot = useCallback(
    async (slotIndex: number) => {
      const gb = gbRef.current;
      const info = romInfoRef.current;
      if (!gb || !info) return;
      const record = await loadSlotRecord(info.hash, slotIndex);
      if (!record) {
        showToast('Save slot is empty.', 'error');
        return;
      }
      const ok = gb.loadState(record.data);
      if (ok) {
        showToast(slotIndex === 0 ? 'Quick Save restored' : `Loaded Slot ${slotIndex}`);
      } else {
        showToast('Save state checksum invalid for current cartridge.', 'error');
      }
    },
    [showToast]
  );

  const handleSyncSlotToPeer = useCallback(
    async (slotIndex: number) => {
      const info = romInfoRef.current;
      if (!info) return;
      const record = await loadSlotRecord(info.hash, slotIndex);
      if (!record) return;
      await mpRef.current?.pushSaveStateToPeer({
        romHash: info.hash,
        romTitle: info.title,
        slotIndex,
        data: record.data,
        thumbnailDataUrl: record.thumbnailDataUrl,
      });
      showToast(`Synced Slot ${slotIndex} to friend`);
    },
    [showToast]
  );

  const handleSyncLiveStateToPeer = useCallback(async () => {
    const gb = gbRef.current;
    const info = romInfoRef.current;
    if (!gb || !info) return;
    const data = gb.saveState();
    const thumb = captureThumbnail();
    await mpRef.current?.pushSaveStateToPeer({
      romHash: info.hash,
      romTitle: info.title,
      slotIndex: 0,
      data,
      thumbnailDataUrl: thumb,
    });
    showToast('Live emulator state synced to friend');
  }, [captureThumbnail, showToast]);

  const handleExportSlot = useCallback(async (slotIndex: number) => {
    const info = romInfoRef.current;
    if (!info) return;
    const record = await loadSlotRecord(info.hash, slotIndex);
    if (!record) return;
    const copy = new Uint8Array(record.data.byteLength);
    copy.set(record.data);
    const blob = new Blob([copy.buffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${info.title.toLowerCase().replace(/\s+/g, '-')}-slot${slotIndex}.state`;
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  const handleImportStateFile = useCallback(
    async (file: File) => {
      const gb = gbRef.current;
      const info = romInfoRef.current;
      if (!gb || !info) return;
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (!gb.loadState(bytes)) {
          showToast('Invalid or corrupted save state file.', 'error');
          return;
        }
        await saveSlotRecord({
          id: makeSlotId(info.hash, 0),
          romHash: info.hash,
          romTitle: info.title,
          slotIndex: 0,
          label: 'Quick Save',
          savedAt: Date.now(),
          sizeBytes: bytes.byteLength,
          source: 'local',
          thumbnailDataUrl: captureThumbnail(),
          data: bytes,
        });
        await refreshSaveSlots(info.hash);
        showToast('Imported save state into Quick Save');
      } catch {
        showToast('Failed to read save state file.', 'error');
      }
    },
    [captureThumbnail, refreshSaveSlots, showToast]
  );

  const handleDeleteSlot = useCallback(
    async (slotIndex: number) => {
      const info = romInfoRef.current;
      if (!info) return;
      await deleteSlotRecord(info.hash, slotIndex);
      await refreshSaveSlots(info.hash);
      showToast(`Cleared slot ${slotIndex}`);
    },
    [refreshSaveSlots, showToast]
  );

  const stopAndDownloadRecording = useCallback(async () => {
    const gb = gbRef.current;
    if (recTimerRef.current !== null) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    setIsRecordingAudio(false);
    setRecordingSeconds(0);
    if (!gb) return;
    const result = await gb.stopAudioRecording();
    if (!result) {
      showToast('No audio captured yet — press Play and unmute first.', 'error');
      return;
    }
    const slug = (romInfoRef.current?.title || 'gameboy')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'gameboy';
    const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '');
    const fileName = `${slug}-beat-${stamp}.${result.ext}`;
    const file = new File([result.blob], fileName, { type: result.mimeType });
    const url = URL.createObjectURL(result.blob);

    if (lastRecordingUrlRef.current) {
      URL.revokeObjectURL(lastRecordingUrlRef.current);
    }
    lastRecordingUrlRef.current = url;
    setLastRecording({ file, url, fileName });

    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    showToast(`Saved ${fileName} — ready to share on WhatsApp`);
  }, [showToast]);

  const handleShareLastRecording = useCallback(async () => {
    if (!lastRecording) return;
    try {
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        (!navigator.canShare || navigator.canShare({ files: [lastRecording.file] }))
      ) {
        await navigator.share({
          files: [lastRecording.file],
          title: 'Gameboy Live Beat',
        });
        return;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }
    const a = document.createElement('a');
    a.href = lastRecording.url;
    a.download = lastRecording.fileName;
    a.click();
    showToast(`Downloaded ${lastRecording.fileName}`);
  }, [lastRecording, showToast]);

  const handleDismissRecording = useCallback(() => {
    if (lastRecordingUrlRef.current) {
      URL.revokeObjectURL(lastRecordingUrlRef.current);
      lastRecordingUrlRef.current = null;
    }
    setLastRecording(null);
  }, []);

  const handleToggleRecordAudio = useCallback(() => {
    const gb = gbRef.current;
    if (!gb) return;
    if (isRecordingAudioRef.current) {
      void stopAndDownloadRecording();
      return;
    }
    gb.initAudio();
    if (isMuted) {
      setIsMuted(false);
      gb.setMuted(false);
    }
    if (!isRunningRef.current) {
      setIsRunning(true);
    }
    gb.startAudioRecording();
    setIsRecordingAudio(true);
    setRecordingSeconds(0);
    if (recTimerRef.current !== null) {
      window.clearInterval(recTimerRef.current);
    }
    recTimerRef.current = window.setInterval(() => {
      setRecordingSeconds((sec) => {
        if (sec + 1 >= 180) {
          void stopAndDownloadRecording();
          return 180;
        }
        return sec + 1;
      });
    }, 1000);
    showToast('Recording Game Boy audio — tap stop to save .mp3');
  }, [isMuted, showToast, stopAndDownloadRecording]);

  const navItems: Array<{ id: WorkspaceTab; label: string }> = [
    { id: 'play', label: 'Play' },
    { id: 'lobby', label: 'Lobby' },
    { id: 'controls', label: 'Controls' },
    { id: 'saves', label: 'Saves' },
  ];

  const handleToggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => {
      const next = !prev;
      if (next) {
        const el = consoleWrapRef.current;
        if (el && typeof el.requestFullscreen === 'function') {
          void el.requestFullscreen().catch(() => {
            // Fallback full-viewport CSS mode remains active
          });
        }
      } else if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKey);
    };
  }, [isFullscreen]);

  return (
    <div className="min-h-screen flex flex-col bg-[#F2F0EB] text-[#1A1C1E]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#F2F0EB]/92 backdrop-blur-md border-b border-[#DFDCD4]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Single-element Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('play')}
            className="font-display font-extrabold text-lg tracking-tight text-[#1A1C1E] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Gameboy Live
          </button>

          {/* Zone 2: Clean single-line text nav links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    active
                      ? 'text-[#1A1C1E] border-[#9A214A]'
                      : 'text-[#5A5D62] border-transparent hover:text-[#1A1C1E]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Top Actions (Full Screen + Room CTA) */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleFullscreen}
              title={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
              aria-label={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
              className="min-h-[38px] px-3 py-2 rounded-lg bg-[#FAF9F6] border border-[#D4D0C5] text-[#1A1C1E] text-xs font-semibold hover:bg-white inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {isFullscreen ? 'Exit Full' : 'Full Screen'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleHeaderPrimaryCta}
              className="min-h-[38px] px-3.5 sm:px-4 py-2 rounded-lg bg-[#9A214A] text-white text-xs font-semibold hover:bg-[#B22757] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {room ? (
                copiedInvite ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Copied Link
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Share Link
                  </>
                )
              ) : (
                <>
                  <Link2 className="w-3.5 h-3.5" />
                  Create Room
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Responsive Workspace (Full 1440px Desktop 2-Column + Ergonomic Mobile Stack) */}
      <main className="flex-1 max-w-[1320px] w-full mx-auto px-4 sm:px-6 pt-5 pb-24 md:pb-10">
        {toast && (
          <div
            role="status"
            className={`mb-4 px-4 py-2.5 rounded-lg border text-xs font-medium flex items-center justify-between ${
              toast.tone === 'error'
                ? 'bg-[#FDF2F2] border-[#E8C2C2] text-[#8C2626]'
                : 'bg-[#FAF9F6] border-[#D4D0C5] text-[#1A1C1E]'
            }`}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="ml-4 text-[#6B6E74] hover:text-[#1A1C1E] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {lastRecording && (
          <div className="mb-4 px-4 py-3 rounded-xl bg-[#FAF9F6] border border-[#D4D0C5] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 min-w-0 flex-1">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#1A1C1E] truncate">
                  {lastRecording.fileName}
                </p>
                <p className="text-[11px] text-[#5A5D62]">
                  MP3 audio ready for WhatsApp, Messages, or DAWs
                </p>
              </div>
              <audio
                controls
                src={lastRecording.url}
                className="h-8 max-w-[230px]"
              />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleShareLastRecording()}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#9A214A] text-white text-xs font-semibold hover:bg-[#B22757] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Share2 className="w-3.5 h-3.5" />
                Share
              </button>
              <a
                href={lastRecording.url}
                download={lastRecording.fileName}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-[#D4D0C5] text-[#1A1C1E] text-xs font-medium hover:bg-[#F5F3EE] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </a>
              <button
                type="button"
                onClick={handleDismissRecording}
                className="px-2 py-1 text-xs text-[#6B6E74] hover:text-[#1A1C1E] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Instant Guest ROM Prompt when Host is playing a custom local ROM in Link Cable mode */}
        {(() => {
          const hostPlayer = room?.players.find((p) => p.role === 'host');
          const needsCustomRom =
            Boolean(room) &&
            !isHost &&
            room?.mode === 'link-cable' &&
            Boolean(hostPlayer?.romTitle) &&
            !room?.romMatch;
          if (!needsCustomRom || !hostPlayer) return null;
          return (
            <div className="mb-4 px-4 py-3 rounded-xl bg-[#FAF9F6] border border-[#9A214A]/35 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#1A1C1E]">
                  Connected to {hostPlayer.name}&apos;s room ({room?.code})
                </p>
                <p className="text-xs text-[#5A5D62]">
                  Host is playing <span className="font-mono font-semibold text-[#1A1C1E]">{hostPlayer.romTitle}</span> — load your matching .gb ROM to start 2-player link.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (fileInputRef.current) {
                    fileInputRef.current.click();
                  } else {
                    setActiveTab('play');
                    window.requestAnimationFrame(() => fileInputRef.current?.click());
                  }
                }}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#9A214A] text-white text-xs font-semibold hover:bg-[#B22757] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Load Matching ROM
              </button>
            </div>
          );
        })()}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Focal Anchor: Tactile Handheld Game Boy Console */}
          <div
            ref={consoleWrapRef}
            className={
              isFullscreen
                ? 'fixed inset-0 z-50 bg-[#181A1D] flex flex-col items-center justify-center p-2.5 sm:p-5 overflow-y-auto'
                : 'lg:col-span-7'
            }
          >
            <HandheldConsole
              canvasRef={canvasRef}
              romInfo={romInfo}
              isRunning={isRunning}
              isMuted={isMuted}
              palette={palette}
              showLcdGrid={showLcdGrid}
              showTouchOverlay={showTouchOverlay}
              touchMapping={controllerConfig.touch}
              peerStatus={peerStatus}
              rttMs={rttMs}
              isViewingRemoteStream={isViewingRemoteStream}
              remoteStream={remoteStream}
              peerPipFrame={peerPipFrame}
              showPeerPip={showPeerPip}
              isFullscreen={isFullscreen}
              isRecordingAudio={isRecordingAudio}
              recordingSeconds={recordingSeconds}
              onToggleRecordAudio={handleToggleRecordAudio}
              inRoom={Boolean(room)}
              chatOpen={chatOpen}
              unreadChatCount={unreadChatCount}
              peekChatMessage={peekChatMessage}
              onToggleChat={() => {
                setChatOpen((open) => {
                  const next = !open;
                  if (next) {
                    setUnreadChatCount(0);
                    setPeekChatMessage(null);
                  }
                  return next;
                });
              }}
              onToggleFullscreen={handleToggleFullscreen}
              onToggleRun={() => {
                gbRef.current?.initAudio();
                setIsRunning((r) => !r);
              }}
              onReset={() => {
                gbRef.current?.reset();
                if (room?.mode === 'shared-screen' && isHost) {
                  mpRef.current?.sendRemoteReset();
                }
                showToast('Cartridge reset');
              }}
              onToggleMute={() => {
                gbRef.current?.initAudio();
                setIsMuted((m) => !m);
              }}
              onCyclePalette={() => {
                setPalette((cur) => {
                  const idx = PALETTE_ORDER.indexOf(cur);
                  return PALETTE_ORDER[(idx + 1) % PALETTE_ORDER.length];
                });
              }}
              onToggleLcdGrid={() => setShowLcdGrid((g) => !g)}
              onToggleTouchOverlay={() => setShowTouchOverlay((t) => !t)}
              onTogglePeerPip={() => setShowPeerPip((p) => !p)}
              onQuickSave={() => void handleSaveToSlot(0)}
              onOpenRomPicker={() => {
                if (fileInputRef.current) {
                  fileInputRef.current.click();
                } else {
                  setActiveTab('play');
                  window.requestAnimationFrame(() => fileInputRef.current?.click());
                }
              }}
              onButtonChange={handleButtonChange}
            />

            {room && (
              <InGameChatDrawer
                isOpen={chatOpen}
                roomCode={room.code}
                playerId={playerId}
                peerName={
                  room.players.find((p) => p.id !== playerId)?.name ?? null
                }
                messages={chatMessages}
                onClose={() => setChatOpen(false)}
                onSend={(text) => mpRef.current?.sendChat(text)}
              />
            )}

            {/* Clean Unboxed Keyboard Hints Bar below console on desktop */}
            <div className="hidden sm:flex items-center justify-between gap-4 mt-3 px-1 text-xs text-[#5A5D62]">
              <p className="font-mono">
                D-Pad: {controllerConfig.keyboard.up.replace('Arrow', '')}/
                {controllerConfig.keyboard.down.replace('Arrow', '')}/
                {controllerConfig.keyboard.left.replace('Arrow', '')}/
                {controllerConfig.keyboard.right.replace('Arrow', '')} · A:{' '}
                {controllerConfig.keyboard.a.replace('Key', '')} · B:{' '}
                {controllerConfig.keyboard.b.replace('Key', '')} · Start:{' '}
                {controllerConfig.keyboard.start}
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('controls')}
                className="text-[#9A214A] font-medium hover:underline cursor-pointer whitespace-nowrap shrink-0"
              >
                Remap Keys
              </button>
            </div>
          </div>

          {/* Right Workstation Panel (Cartridge / Multiplayer Lobby / Controls / Saves) */}
          <aside className="lg:col-span-5 rounded-2xl bg-[#FAF9F6] border border-[#DFDCD4] p-5 sm:p-6">
            {/* Desktop/Tablet Panel Tab Switcher */}
            <div className="grid grid-cols-4 gap-1 p-1 mb-5 rounded-lg bg-[#EDEAE2]">
              {navItems.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`min-h-[36px] px-2 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-white text-[#1A1C1E] shadow-xs'
                        : 'text-[#5A5D62] hover:text-[#1A1C1E]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {activeTab === 'play' && (
              <RomLoaderPanel
                romInfo={romInfo}
                onLoadRomFile={(f) => void handleLoadRomFile(f)}
                onLoadBuiltin={(id) => void handleLoadBuiltin(id)}
                fileInputRef={fileInputRef}
              />
            )}

            {activeTab === 'lobby' && (
              <LobbyPanel
                socketConnected={socketConnected}
                playerId={playerId}
                playerName={playerName}
                onChangePlayerName={handleChangePlayerName}
                room={room}
                publicRooms={publicRooms}
                peerStatus={peerStatus}
                rttMs={rttMs}
                chatMessages={chatMessages}
                onCreateRoom={handleCreateRoom}
                onJoinRoom={handleJoinRoom}
                onLeaveRoom={() => mpRef.current?.leaveRoom()}
                onRefreshPublicRooms={() => mpRef.current?.refreshPublicRooms()}
                onToggleReady={() => {
                  const me = room?.players.find((p) => p.id === playerId);
                  mpRef.current?.updatePlayer({ ready: !me?.ready });
                }}
                onChangeMode={(mode) => mpRef.current?.updateRoomSettings({ mode })}
                onChangeVisibility={(visibility) =>
                  mpRef.current?.updateRoomSettings({ visibility })
                }
                onSendChat={(text) => mpRef.current?.sendChat(text)}
                onCopyInviteLink={() => void handleCopyInviteLink()}
                copiedInvite={copiedInvite}
              />
            )}

            {activeTab === 'controls' && (
              <ControlsPanel
                config={controllerConfig}
                connectedGamepadName={connectedGamepadName}
                showTouchOverlay={showTouchOverlay}
                onToggleTouchOverlay={() => setShowTouchOverlay((t) => !t)}
                onChangeConfig={handleChangeConfig}
              />
            )}

            {activeTab === 'saves' && (
              <SavesPanel
                romInfo={romInfo}
                slots={saveSlots}
                peerStatus={peerStatus}
                syncProgress={syncProgress}
                pendingSyncedSlot={pendingSyncedSlot}
                onSaveToSlot={(idx) => void handleSaveToSlot(idx)}
                onLoadFromSlot={(idx) => void handleLoadFromSlot(idx)}
                onSyncSlotToPeer={(idx) => void handleSyncSlotToPeer(idx)}
                onSyncLiveStateToPeer={() => void handleSyncLiveStateToPeer()}
                onDeleteSlot={(idx) => void handleDeleteSlot(idx)}
                onExportSlot={(idx) => void handleExportSlot(idx)}
                onImportStateFile={(file) => void handleImportStateFile(file)}
                onDismissSyncedBanner={() => setPendingSyncedSlot(null)}
              />
            )}
          </aside>
        </div>
      </main>

      {/* Mobile Compact Bottom Tab Bar (<= 15% viewport cap) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#FAF9F6]/95 backdrop-blur-md border-t border-[#DFDCD4] pb-safe"
      >
        <div className="grid grid-cols-4 h-14">
          {(
            [
              { id: 'play', label: 'ROMs', Icon: Disc3 },
              { id: 'lobby', label: 'Lobby', Icon: Users },
              { id: 'controls', label: 'Controls', Icon: Sliders },
              { id: 'saves', label: 'Saves', Icon: Save },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                  active ? 'text-[#9A214A]' : 'text-[#5A5D62]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium leading-none">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
