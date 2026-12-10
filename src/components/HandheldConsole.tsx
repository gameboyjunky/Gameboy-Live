import React, { useEffect, useRef, useState } from 'react';
import {
  Grid3X3,
  MessageSquare,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Save,
  Smartphone,
  Square,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  GBButton,
  LCDPaletteId,
  PeerConnectionStatus,
  RomInfo,
  TouchButtonMapping,
} from '../types';
import { LCD_PALETTES } from '../emulator/palettes';
import { SCREEN_HEIGHT, SCREEN_WIDTH } from '../emulator/ppu';
import { TouchOverlay } from './TouchOverlay';

interface HandheldConsoleProps {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  romInfo: RomInfo | null;
  isRunning: boolean;
  isMuted: boolean;
  palette: LCDPaletteId;
  showLcdGrid: boolean;
  showTouchOverlay: boolean;
  touchMapping: TouchButtonMapping;
  peerStatus: PeerConnectionStatus;
  rttMs: number | null;
  isViewingRemoteStream: boolean;
  remoteStream: MediaStream | null;
  peerPipFrame: string | null;
  showPeerPip: boolean;
  isFullscreen: boolean;
  inRoom: boolean;
  chatOpen: boolean;
  unreadChatCount: number;
  peekChatMessage: { senderName: string; text: string } | null;
  isRecordingAudio: boolean;
  recordingSeconds: number;
  onToggleRecordAudio: () => void;
  onToggleChat: () => void;
  onToggleFullscreen: () => void;
  onToggleRun: () => void;
  onReset: () => void;
  onToggleMute: () => void;
  onCyclePalette: () => void;
  onToggleLcdGrid: () => void;
  onToggleTouchOverlay: () => void;
  onTogglePeerPip: () => void;
  onQuickSave: () => void;
  onOpenRomPicker: () => void;
  onButtonChange: (button: GBButton, pressed: boolean) => void;
}

export const HandheldConsole: React.FC<HandheldConsoleProps> = React.memo(({
  canvasRef,
  romInfo,
  isRunning,
  isMuted,
  palette,
  showLcdGrid,
  showTouchOverlay,
  touchMapping,
  peerStatus,
  rttMs,
  isViewingRemoteStream,
  remoteStream,
  peerPipFrame,
  showPeerPip,
  isFullscreen,
  inRoom,
  chatOpen,
  unreadChatCount,
  peekChatMessage,
  isRecordingAudio,
  recordingSeconds,
  onToggleRecordAudio,
  onToggleChat,
  onToggleFullscreen,
  onToggleRun,
  onReset,
  onToggleMute,
  onCyclePalette,
  onToggleLcdGrid,
  onToggleTouchOverlay,
  onTogglePeerPip,
  onQuickSave,
  onOpenRomPicker,
  onButtonChange,
}) => {
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const [pipCorner, setPipCorner] = useState<'br' | 'bl' | 'tr' | 'tl'>('br');

  const pipCornerClass: Record<'br' | 'bl' | 'tr' | 'tl', string> = {
    br: 'bottom-2 right-2',
    bl: 'bottom-2 left-2',
    tr: 'top-2 right-2',
    tl: 'top-2 left-2',
  };

  const cyclePipCorner = () => {
    setPipCorner((cur) => (cur === 'br' ? 'bl' : cur === 'bl' ? 'tr' : cur === 'tr' ? 'tl' : 'br'));
  };

  useEffect(() => {
    const video = remoteVideoRef.current;
    if (!video) return;
    if (remoteStream && isViewingRemoteStream) {
      video.srcObject = remoteStream;
      void video.play().catch(() => {});
    } else {
      video.srcObject = null;
    }
  }, [remoteStream, isViewingRemoteStream]);

  const currentPalette = LCD_PALETTES[palette];
  const isLinked = peerStatus === 'connected-p2p' || peerStatus === 'connected-relay';

  return (
    <section
      aria-label="Game Boy Console"
      className={
        isFullscreen
          ? 'w-full max-w-[960px] mx-auto rounded-2xl bg-[#E8E5DC] border border-[#D4D0C5] p-3 sm:p-5 shadow-2xl flex flex-col max-h-full'
          : 'w-full rounded-2xl bg-[#E8E5DC] border border-[#D4D0C5] p-4 sm:p-6 shadow-[0_14px_36px_-18px_rgba(24,26,28,0.22)]'
      }
    >
      {/* Top Hardware Bezel Header */}
      <div className="flex items-center justify-between gap-3 mb-3 text-xs text-[#55585D]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-display font-semibold text-[#1A1C1E] truncate">
            {romInfo ? romInfo.title : 'No Cartridge Loaded'}
          </span>
          {romInfo && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[11px] whitespace-nowrap shrink-0">
                {romInfo.mbcName}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums whitespace-nowrap shrink-0">
          {isLinked ? (
            <>
              <span
                className="inline-block w-2 h-2 rounded-full bg-[#2E7D32]"
                aria-hidden="true"
              />
              <span className="text-[#1F5E24] font-medium">
                {peerStatus === 'connected-p2p' ? 'WebRTC P2P' : 'Relay Link'}
              </span>
              {rttMs !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{rttMs} ms</span>
                </>
              )}
            </>
          ) : (
            <span>Solo Mode</span>
          )}
          {isFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              className="ml-2 min-h-[32px] px-2.5 py-1 rounded-md bg-[#242629] text-white font-sans text-xs font-semibold hover:bg-[#383B40] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              Exit
            </button>
          )}
        </div>
      </div>

      {/* Deep Carbon Recessed Screen Frame */}
      <div className="rounded-xl bg-[#242629] p-3 sm:p-4 border border-[#17191B] shadow-inner">
        <div className="flex items-center gap-3 sm:gap-4">
          {/* Classic Power LED Column */}
          <div className="hidden sm:flex flex-col items-center gap-1.5 shrink-0 w-9">
            <span
              className={`w-2.5 h-2.5 rounded-full transition-colors ${
                romInfo && isRunning
                  ? 'bg-[#DC2626] shadow-[0_0_8px_rgba(220,38,38,0.75)]'
                  : 'bg-[#463638]'
              }`}
              aria-hidden="true"
            />
            <span className="text-[9px] font-mono tracking-wider text-[#9A9FA6]">
              POWER
            </span>
          </div>

          {/* 160x144 Aspect-Locked LCD Viewport */}
          <div
            className={`relative flex-1 mx-auto aspect-[160/144] rounded-md overflow-hidden border-2 border-[#121416] shadow-[inset_0_2px_10px_rgba(0,0,0,0.45)] [contain:layout_paint] ${
              isFullscreen
                ? showTouchOverlay
                  ? 'max-w-[540px] max-h-[52vh]'
                  : 'max-w-[780px] max-h-[72vh]'
                : 'max-w-[520px]'
            }`}
            style={{ backgroundColor: currentPalette.colors[0] }}
          >
            {/* Primary Local Emulator Canvas */}
            <canvas
              ref={canvasRef}
              width={SCREEN_WIDTH}
              height={SCREEN_HEIGHT}
              className={`w-full h-full block pixelated [transform:translateZ(0)] ${
                isViewingRemoteStream && remoteStream ? 'hidden' : ''
              }`}
            />

            {/* Remote WebRTC Video Stream (Guest in Shared Screen mode) */}
            {isViewingRemoteStream && remoteStream && (
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                muted={isMuted}
                className="w-full h-full block object-contain pixelated"
              />
            )}

            {/* Authentic Subtle LCD Dot-Matrix Grid (isolated GPU layer) */}
            {showLcdGrid && (
              <div
                className="pointer-events-none absolute inset-0 lcd-grid-overlay [transform:translateZ(0)]"
                aria-hidden="true"
              />
            )}

            {/* Optional Picture-in-Picture Friend Screen (Link Cable mode) — click to move corner */}
            {showPeerPip && peerPipFrame && isLinked && !isViewingRemoteStream && (
              <button
                type="button"
                onClick={cyclePipCorner}
                title="Tap to move Player 2 screen corner"
                className={`absolute ${pipCornerClass[pipCorner]} w-[26%] max-w-[116px] aspect-[160/144] rounded border border-[#1A1C1E] bg-[#1A1C1E] shadow-md overflow-hidden cursor-pointer`}
              >
                <img
                  src={peerPipFrame}
                  alt="Player 2 handheld screen preview"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover pixelated"
                />
                <span className="absolute bottom-0.5 left-1 text-[9px] font-mono font-semibold text-white bg-black/70 px-1 rounded">
                  P2
                </span>
              </button>
            )}

            {/* Empty Cartridge State Overlay */}
            {!romInfo && !isViewingRemoteStream && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#9BBC0F]/92 text-[#0F380F]">
                <p className="font-display font-bold text-lg sm:text-xl tracking-tight">
                  Insert Game Boy ROM
                </p>
                <p className="mt-1.5 text-xs sm:text-sm max-w-[260px] text-[#1D4B1D]">
                  Drop a local .gb cartridge or launch Pong to play right away.
                </p>
                <button
                  type="button"
                  onClick={onOpenRomPicker}
                  className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F380F] text-[#E6F2B0] text-xs font-semibold hover:bg-[#1A521A] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Load Local ROM
                </button>
              </div>
            )}

            {/* Paused Overlay */}
            {romInfo && !isRunning && !isViewingRemoteStream && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 backdrop-blur-[1px] text-white">
                <p className="font-display font-semibold text-base tracking-wide">Paused</p>
                <button
                  type="button"
                  onClick={onToggleRun}
                  className="mt-3 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#9A214A] text-white text-xs font-medium hover:bg-[#B22757] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  Resume
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Lower Bezel Engraving + Non-Intrusive Incoming Chat Peek */}
        {peekChatMessage && !chatOpen ? (
          <button
            type="button"
            onClick={onToggleChat}
            className="mt-2 w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-[#16181A] border border-[#34383D] text-left cursor-pointer hover:bg-[#1E2124]"
          >
            <div className="flex items-center gap-1.5 min-w-0 text-[11px] text-[#F2F0EB]">
              <MessageSquare className="w-3.5 h-3.5 text-[#E86A92] shrink-0" />
              <span className="font-semibold text-[#E86A92] shrink-0">
                {peekChatMessage.senderName}:
              </span>
              <span className="truncate">{peekChatMessage.text}</span>
            </div>
            <span className="text-[10px] font-mono text-[#9A9FA6] whitespace-nowrap shrink-0">
              Reply
            </span>
          </button>
        ) : (
          <div className="mt-2.5 flex items-center justify-between text-[10px] font-mono tracking-widest text-[#8D9299]">
            <span>DOT MATRIX · 160×144</span>
            <span>{currentPalette.name.toUpperCase()}</span>
          </div>
        )}
      </div>

      {/* Hardware Control Strip */}
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleRun}
            disabled={!romInfo || isViewingRemoteStream}
            className="min-h-[40px] px-3 py-2 rounded-lg bg-[#FAF9F6] border border-[#D4D0C5] text-[#1A1C1E] text-xs font-medium hover:bg-white disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isRunning ? 'Pause' : 'Play'}
          </button>

          <button
            type="button"
            onClick={onReset}
            disabled={!romInfo || isViewingRemoteStream}
            title="Reset Cartridge"
            className="min-h-[40px] min-w-[40px] px-2.5 py-2 rounded-lg bg-[#FAF9F6] border border-[#D4D0C5] text-[#1A1C1E] text-xs font-medium hover:bg-white disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>

          <button
            type="button"
            onClick={onQuickSave}
            disabled={!romInfo || isViewingRemoteStream}
            title="Quick Save (Slot 0)"
            className="min-h-[40px] px-3 py-2 rounded-lg bg-[#FAF9F6] border border-[#D4D0C5] text-[#1A1C1E] text-xs font-medium hover:bg-white disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Quick Save</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
            title={isMuted ? 'Unmute audio' : 'Mute audio'}
            className="min-h-[40px] min-w-[40px] px-2.5 py-2 rounded-lg bg-[#FAF9F6] border border-[#D4D0C5] text-[#1A1C1E] hover:bg-white inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-[#70747A]" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onToggleRecordAudio}
            disabled={!romInfo || isViewingRemoteStream}
            aria-pressed={isRecordingAudio}
            title={isRecordingAudio ? 'Stop recording and save .mp3' : 'Record beat audio (.mp3)'}
            className={`min-h-[40px] px-2.5 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
              isRecordingAudio
                ? 'bg-[#B91C1C] border-[#B91C1C] text-white hover:bg-[#991B1B]'
                : 'bg-[#FAF9F6] border-[#D4D0C5] text-[#1A1C1E] hover:bg-white'
            }`}
          >
            {isRecordingAudio ? (
              <>
                <Square className="w-3 h-3 fill-current" />
                <span>
                  {Math.floor(recordingSeconds / 60)}:
                  {String(recordingSeconds % 60).padStart(2, '0')}
                </span>
              </>
            ) : (
              <>
                <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626] shrink-0" aria-hidden="true" />
                <span>Rec</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onCyclePalette}
            title="Switch LCD Palette"
            className="min-h-[40px] px-3 py-2 rounded-lg bg-[#FAF9F6] border border-[#D4D0C5] text-[#1A1C1E] text-xs font-medium hover:bg-white inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span
              className="w-3 h-3 rounded-sm border border-black/25 shrink-0"
              style={{ backgroundColor: currentPalette.colors[0] }}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{currentPalette.name}</span>
          </button>

          <button
            type="button"
            onClick={onToggleLcdGrid}
            aria-pressed={showLcdGrid}
            title="Toggle LCD Pixel Grid"
            className={`min-h-[40px] min-w-[40px] px-2.5 py-2 rounded-lg border inline-flex items-center justify-center transition-colors cursor-pointer ${
              showLcdGrid
                ? 'bg-[#242629] border-[#242629] text-white'
                : 'bg-[#FAF9F6] border-[#D4D0C5] text-[#1A1C1E] hover:bg-white'
            }`}
          >
            <Grid3X3 className="w-4 h-4" />
          </button>

          {isLinked && !isViewingRemoteStream && (
            <button
              type="button"
              onClick={onTogglePeerPip}
              aria-pressed={showPeerPip}
              title="Toggle Player 2 Mini Screen"
              className={`min-h-[40px] px-2.5 py-2 rounded-lg border text-xs font-medium inline-flex items-center justify-center transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                showPeerPip
                  ? 'bg-[#242629] border-[#242629] text-white'
                  : 'bg-[#FAF9F6] border-[#D4D0C5] text-[#1A1C1E] hover:bg-white'
              }`}
            >
              P2 PiP
            </button>
          )}

          {inRoom && (
            <button
              type="button"
              onClick={onToggleChat}
              aria-pressed={chatOpen}
              title="Open In-Game Chat"
              className={`relative min-h-[40px] px-2.5 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                chatOpen
                  ? 'bg-[#9A214A] border-[#9A214A] text-white'
                  : 'bg-[#FAF9F6] border-[#D4D0C5] text-[#1A1C1E] hover:bg-white'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Chat</span>
              {unreadChatCount > 0 && !chatOpen && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#9A214A] text-white font-mono text-[10px] font-bold leading-none">
                  {unreadChatCount > 9 ? '9+' : unreadChatCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTouchOverlay}
            aria-pressed={showTouchOverlay}
            title="Toggle On-Screen Touch Controls"
            className={`min-h-[40px] px-2.5 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              showTouchOverlay
                ? 'bg-[#9A214A] border-[#9A214A] text-white'
                : 'bg-[#FAF9F6] border-[#D4D0C5] text-[#1A1C1E] hover:bg-white'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Touch Pad</span>
          </button>
        </div>
      </div>

      {/* Ergonomic Handheld Touch Controls */}
      {showTouchOverlay && (
        <div className="mt-3 pt-2 border-t border-[#D4D0C5]">
          <TouchOverlay
            mapping={touchMapping}
            onButtonChange={onButtonChange}
          />
        </div>
      )}
    </section>
  );
});

HandheldConsole.displayName = 'HandheldConsole';
