import React, { useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  LogOut,
  RefreshCw,
  Send,
  Share2,
  Users,
} from 'lucide-react';
import type {
  ChatMessage,
  MultiplayerMode,
  PeerConnectionStatus,
  PublicRoomSummary,
  RoomState,
  RoomVisibility,
} from '../types';

interface LobbyPanelProps {
  socketConnected: boolean;
  playerId: string | null;
  playerName: string;
  onChangePlayerName: (name: string) => void;
  room: RoomState | null;
  publicRooms: PublicRoomSummary[];
  peerStatus: PeerConnectionStatus;
  rttMs: number | null;
  chatMessages: ChatMessage[];
  onCreateRoom: (mode: MultiplayerMode, visibility: RoomVisibility) => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onRefreshPublicRooms: () => void;
  onToggleReady: () => void;
  onChangeMode: (mode: MultiplayerMode) => void;
  onChangeVisibility: (visibility: RoomVisibility) => void;
  onSendChat: (text: string) => void;
  onCopyInviteLink: () => void;
  copiedInvite: boolean;
}

export const LobbyPanel: React.FC<LobbyPanelProps> = ({
  socketConnected,
  playerId,
  playerName,
  onChangePlayerName,
  room,
  publicRooms,
  peerStatus,
  rttMs,
  chatMessages,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onRefreshPublicRooms,
  onToggleReady,
  onChangeMode,
  onChangeVisibility,
  onSendChat,
  onCopyInviteLink,
  copiedInvite,
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [selectedMode, setSelectedMode] = useState<MultiplayerMode>('link-cable');
  const [selectedVisibility, setSelectedVisibility] = useState<RoomVisibility>('public');
  const [chatInput, setChatInput] = useState('');

  const me = room?.players.find((p) => p.id === playerId) ?? null;
  const isHost = me?.role === 'host';

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    onJoinRoom(joinCode.trim());
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    onSendChat(chatInput.trim());
    setChatInput('');
  };

  const handleNativeShare = async () => {
    if (!room) return;
    const url = `${window.location.origin}/?room=${room.code}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Join my Gameboy Live 2-Player Room',
          text: `Join room ${room.code} to play 2-player Game Boy over WebRTC.`,
          url,
        });
        return;
      } catch {
        // fallback to copy
      }
    }
    onCopyInviteLink();
  };

  const statusLabel: Record<PeerConnectionStatus, string> = {
    idle: 'Offline',
    waiting: 'Waiting for Player 2',
    signaling: 'Negotiating WebRTC ICE',
    'connected-p2p': 'Direct WebRTC P2P Linked',
    'connected-relay': 'Relay Fallback Linked',
    disconnected: 'Peer Disconnected',
  };

  return (
    <div className="space-y-6">
      {/* Player Display Name */}
      <div>
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="player-name-input"
            className="text-xs font-semibold text-[#5A5D62]"
          >
            Display Name
          </label>
          <span className="text-xs font-mono text-[#5A5D62]">
            {socketConnected ? 'Lobby Server Online' : 'Reconnecting…'}
          </span>
        </div>
        <input
          id="player-name-input"
          type="text"
          value={playerName}
          maxLength={24}
          onChange={(e) => onChangePlayerName(e.target.value)}
          placeholder="Player name"
          className="mt-1.5 w-full min-h-[42px] px-3 py-2 rounded-lg bg-white border border-[#D4D0C5] text-sm text-[#1A1C1E] focus:outline-none focus:border-[#9A214A]"
        />
      </div>

      {/* Active Room View */}
      {room ? (
        <div className="space-y-5 pt-4 border-t border-[#E2DFD6]">
          {/* Room Header & Invite Link */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-[#5A5D62]">Active Room Code</p>
              <p className="mt-0.5 text-2xl font-mono font-bold tracking-wider text-[#1A1C1E] tabular-nums">
                {room.code}
              </p>
              <p className="mt-1 text-xs text-[#5A5D62] font-mono tabular-nums">
                {statusLabel[peerStatus]}
                {rttMs !== null ? ` · ${rttMs} ms RTT` : ''}
              </p>
            </div>

            <button
              type="button"
              onClick={onLeaveRoom}
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#D4D0C5] bg-white text-xs font-medium text-[#5A5D62] hover:text-[#1A1C1E] hover:bg-[#F5F3EE] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Leave
            </button>
          </div>

          {/* Shareable Invite Link Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onCopyInviteLink}
              className="flex-1 min-h-[42px] px-4 py-2 rounded-lg bg-[#9A214A] text-white text-xs font-semibold hover:bg-[#B22757] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              {copiedInvite ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copiedInvite ? 'Invite Link Copied' : 'Copy Friend Invite Link'}
            </button>
            <button
              type="button"
              onClick={handleNativeShare}
              title="Share Invite Link"
              className="min-h-[42px] px-3.5 py-2 rounded-lg border border-[#D4D0C5] bg-white text-[#1A1C1E] text-xs font-medium hover:bg-[#F5F3EE] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5" />
              Share
            </button>
          </div>

          {/* Room Mode & Visibility Controls (Host editable, Guest read-only) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[#E2DFD6]">
            <div>
              <p className="text-xs font-medium text-[#5A5D62] mb-1.5">Multiplayer Mode</p>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#EDEAE2]">
                <button
                  type="button"
                  disabled={!isHost}
                  onClick={() => onChangeMode('link-cable')}
                  className={`min-h-[34px] px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    room.mode === 'link-cable'
                      ? 'bg-white text-[#1A1C1E] shadow-xs'
                      : 'text-[#5A5D62] hover:text-[#1A1C1E]'
                  } ${isHost ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  Link Cable
                </button>
                <button
                  type="button"
                  disabled={!isHost}
                  onClick={() => onChangeMode('shared-screen')}
                  className={`min-h-[34px] px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    room.mode === 'shared-screen'
                      ? 'bg-white text-[#1A1C1E] shadow-xs'
                      : 'text-[#5A5D62] hover:text-[#1A1C1E]'
                  } ${isHost ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  Shared Screen
                </button>
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-[#5A5D62] mb-1.5">Lobby Visibility</p>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#EDEAE2]">
                <button
                  type="button"
                  disabled={!isHost}
                  onClick={() => onChangeVisibility('private')}
                  className={`min-h-[34px] px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    room.visibility === 'private'
                      ? 'bg-white text-[#1A1C1E] shadow-xs'
                      : 'text-[#5A5D62] hover:text-[#1A1C1E]'
                  } ${isHost ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  Invite Only
                </button>
                <button
                  type="button"
                  disabled={!isHost}
                  onClick={() => onChangeVisibility('public')}
                  className={`min-h-[34px] px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    room.visibility === 'public'
                      ? 'bg-white text-[#1A1C1E] shadow-xs'
                      : 'text-[#5A5D62] hover:text-[#1A1C1E]'
                  } ${isHost ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  Public Lobby
                </button>
              </div>
            </div>
          </div>

          <p className="text-xs text-[#5A5D62]">
            {room.mode === 'link-cable'
              ? 'Link Cable: Both players run local ROMs and exchange hardware serial bytes (0xFF01/0xFF02) over WebRTC.'
              : 'Shared Screen: Host streams 60fps video over WebRTC while Player 2 controls remotely without needing the ROM file.'}
          </p>

          {/* Players Roster */}
          <div className="pt-3 border-t border-[#E2DFD6]">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-[#1A1C1E]">
                Connected Players ({room.players.length}/2)
              </h3>
              {room.players.length === 2 && room.mode === 'link-cable' && (
                <span
                  className={`text-xs font-medium ${
                    room.romMatch ? 'text-[#1F5E24]' : 'text-[#9A5B13]'
                  }`}
                >
                  {room.romMatch ? 'ROM Checksums Match' : 'Different ROMs Loaded'}
                </span>
              )}
            </div>

            <div className="divide-y divide-[#E2DFD6]">
              {room.players.map((p) => {
                const isSelf = p.id === playerId;
                return (
                  <div key={p.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#1A1C1E] truncate">
                        {p.name} {isSelf ? '(You)' : ''}
                      </p>
                      <p className="text-xs text-[#5A5D62] truncate">
                        {p.role === 'host' ? 'Player 1 · Host' : 'Player 2 · Guest'} ·{' '}
                        {p.device === 'mobile' ? 'Mobile' : 'Desktop'} ·{' '}
                        {p.romTitle ? p.romTitle : 'No ROM'}
                      </p>
                    </div>
                    {isSelf ? (
                      <button
                        type="button"
                        onClick={onToggleReady}
                        className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          p.ready
                            ? 'bg-[#2E7D32] text-white'
                            : 'bg-[#EDEAE2] text-[#1A1C1E] hover:bg-[#DFDBD1]'
                        }`}
                      >
                        {p.ready ? 'Ready' : 'Mark Ready'}
                      </button>
                    ) : (
                      <span
                        className={`text-xs font-semibold whitespace-nowrap ${
                          p.ready ? 'text-[#1F5E24]' : 'text-[#6B6E74]'
                        }`}
                      >
                        {p.ready ? 'Ready' : 'Not Ready'}
                      </span>
                    )}
                  </div>
                );
              })}

              {room.players.length < 2 && (
                <div className="py-3 text-xs text-[#6B6E74]">
                  Open slot for Player 2 — share the invite link or room code above.
                </div>
              )}
            </div>
          </div>

          {/* Lightweight Room Chat */}
          <div className="pt-3 border-t border-[#E2DFD6]">
            <h3 className="text-xs font-semibold text-[#1A1C1E] mb-2">Room Chat</h3>
            <div className="h-28 overflow-y-auto rounded-lg bg-[#F5F3EE] border border-[#E2DFD6] p-2.5 space-y-1.5 text-xs">
              {chatMessages.length === 0 ? (
                <p className="text-[#70747A]">
                  Coordinate ROM selection, saves, or rematches here.
                </p>
              ) : (
                chatMessages.map((m) => (
                  <div key={m.id} className="leading-snug">
                    <span className="font-semibold text-[#1A1C1E]">{m.senderName}: </span>
                    <span className="text-[#3F4247]">{m.text}</span>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={handleChatSubmit} className="mt-2 flex gap-2">
              <input
                type="text"
                value={chatInput}
                maxLength={200}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Send a message…"
                className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg bg-white border border-[#D4D0C5] text-xs text-[#1A1C1E] focus:outline-none focus:border-[#9A214A]"
              />
              <button
                type="submit"
                aria-label="Send chat message"
                className="min-h-[38px] min-w-[38px] px-3 rounded-lg bg-[#1A1C1E] text-white hover:bg-[#313438] inline-flex items-center justify-center cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>
      ) : (
        /* Create or Join Room Flow */
        <div className="space-y-6 pt-4 border-t border-[#E2DFD6]">
          {/* Host New Room */}
          <div className="space-y-3">
            <h3 className="text-sm font-display font-bold text-[#1A1C1E]">
              Host a 2-Player Room
            </h3>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#EDEAE2]">
              <button
                type="button"
                onClick={() => setSelectedMode('link-cable')}
                className={`min-h-[36px] px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  selectedMode === 'link-cable'
                    ? 'bg-white text-[#1A1C1E] shadow-xs'
                    : 'text-[#5A5D62] hover:text-[#1A1C1E]'
                }`}
              >
                Link Cable (2P ROM)
              </button>
              <button
                type="button"
                onClick={() => setSelectedMode('shared-screen')}
                className={`min-h-[36px] px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  selectedMode === 'shared-screen'
                    ? 'bg-white text-[#1A1C1E] shadow-xs'
                    : 'text-[#5A5D62] hover:text-[#1A1C1E]'
                }`}
              >
                Shared Screen Stream
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#EDEAE2]">
              <button
                type="button"
                onClick={() => setSelectedVisibility('private')}
                className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  selectedVisibility === 'private'
                    ? 'bg-white text-[#1A1C1E] shadow-xs'
                    : 'text-[#5A5D62] hover:text-[#1A1C1E]'
                }`}
              >
                Private Invite Link
              </button>
              <button
                type="button"
                onClick={() => setSelectedVisibility('public')}
                className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  selectedVisibility === 'public'
                    ? 'bg-white text-[#1A1C1E] shadow-xs'
                    : 'text-[#5A5D62] hover:text-[#1A1C1E]'
                }`}
              >
                Public Lobby
              </button>
            </div>

            <button
              type="button"
              disabled={!socketConnected}
              onClick={() => onCreateRoom(selectedMode, selectedVisibility)}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#9A214A] text-white text-sm font-semibold hover:bg-[#B22757] disabled:opacity-50 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Link2 className="w-4 h-4" />
              Create Room & Get Share Link
            </button>
          </div>

          {/* Join by Code */}
          <div className="pt-4 border-t border-[#E2DFD6]">
            <h3 className="text-sm font-display font-bold text-[#1A1C1E]">
              Join a Friend&apos;s Room
            </h3>
            <form onSubmit={handleJoinSubmit} className="mt-2.5 flex gap-2">
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="XXXX-XXXX"
                maxLength={9}
                className="flex-1 min-h-[42px] px-3 py-2 rounded-lg bg-white border border-[#D4D0C5] font-mono text-sm uppercase tracking-wider text-[#1A1C1E] focus:outline-none focus:border-[#9A214A]"
              />
              <button
                type="submit"
                disabled={!socketConnected || joinCode.replace(/[^A-Z0-9]/gi, '').length < 8}
                className="min-h-[42px] px-4 py-2 rounded-lg bg-[#1A1C1E] text-white text-xs font-semibold hover:bg-[#313438] disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                Join Room
              </button>
            </form>
          </div>

          {/* Open Public Lobbies Directory */}
          <div className="pt-4 border-t border-[#E2DFD6]">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-display font-bold text-[#1A1C1E] inline-flex items-center gap-1.5">
                <Users className="w-4 h-4 text-[#5A5D62]" />
                Open Public Lobbies
              </h3>
              <button
                type="button"
                onClick={onRefreshPublicRooms}
                className="min-h-[34px] px-2.5 py-1 rounded-md text-xs font-medium text-[#5A5D62] hover:text-[#1A1C1E] hover:bg-[#EDEAE2] inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Refresh
              </button>
            </div>

            {publicRooms.length === 0 ? (
              <p className="text-xs text-[#6B6E74] py-3">
                No open public lobbies right now. Create a Public Lobby above to appear here.
              </p>
            ) : (
              <div className="divide-y divide-[#E2DFD6]">
                {publicRooms.map((r) => (
                  <div
                    key={r.code}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#1A1C1E] truncate">
                        {r.hostName} ·{' '}
                        <span className="font-mono text-xs">{r.code}</span>
                      </p>
                      <p className="text-xs text-[#5A5D62] truncate">
                        {r.romTitle ?? 'Selecting ROM'} ·{' '}
                        {r.mode === 'link-cable' ? 'Link Cable' : 'Shared Screen'} ·{' '}
                        {r.playerCount}/{r.maxPlayers}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onJoinRoom(r.code)}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#1A1C1E] text-white text-xs font-semibold hover:bg-[#313438] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Join
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
