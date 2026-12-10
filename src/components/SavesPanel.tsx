import React, { useRef } from 'react';
import {
  Download,
  FolderUp,
  Play,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import type { PeerConnectionStatus, RomInfo, SaveSlotMeta } from '../types';

interface SavesPanelProps {
  romInfo: RomInfo | null;
  slots: SaveSlotMeta[];
  peerStatus: PeerConnectionStatus;
  syncProgress: { direction: 'send' | 'receive'; percent: number } | null;
  pendingSyncedSlot: { slotIndex: number; romTitle: string } | null;
  onSaveToSlot: (slotIndex: number) => void;
  onLoadFromSlot: (slotIndex: number) => void;
  onSyncSlotToPeer: (slotIndex: number) => void;
  onSyncLiveStateToPeer: () => void;
  onDeleteSlot: (slotIndex: number) => void;
  onExportSlot: (slotIndex: number) => void;
  onImportStateFile: (file: File) => void;
  onDismissSyncedBanner: () => void;
}

const SLOT_DEFINITIONS = [
  { index: 0, label: 'Quick Save' },
  { index: 1, label: 'Slot 1' },
  { index: 2, label: 'Slot 2' },
  { index: 3, label: 'Slot 3' },
  { index: 4, label: 'Slot 4' },
];

export const SavesPanel: React.FC<SavesPanelProps> = ({
  romInfo,
  slots,
  peerStatus,
  syncProgress,
  pendingSyncedSlot,
  onSaveToSlot,
  onLoadFromSlot,
  onSyncSlotToPeer,
  onSyncLiveStateToPeer,
  onDeleteSlot,
  onExportSlot,
  onImportStateFile,
  onDismissSyncedBanner,
}) => {
  const importRef = useRef<HTMLInputElement | null>(null);
  const isLinked = peerStatus === 'connected-p2p' || peerStatus === 'connected-relay';

  const slotMap = new Map(slots.map((s) => [s.slotIndex, s]));

  const formatTime = (ts: number) => {
    const d = new Date(ts);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-display font-bold text-[#1A1C1E]">
            Save States & Peer Sync
          </h2>
          <p className="mt-0.5 text-xs text-[#5A5D62]">
            {romInfo
              ? `Stored locally in browser for ${romInfo.title}.`
              : 'Load a cartridge ROM to create and sync save states.'}
          </p>
        </div>

        <input
          ref={importRef}
          type="file"
          accept=".state,.lkby"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImportStateFile(file);
            e.target.value = '';
          }}
          className="hidden"
        />

        <button
          type="button"
          disabled={!romInfo}
          onClick={() => importRef.current?.click()}
          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#D4D0C5] bg-white text-xs font-medium text-[#1A1C1E] hover:bg-[#F5F3EE] disabled:opacity-45 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <FolderUp className="w-3.5 h-3.5" />
          Import
        </button>
      </div>

      {/* Live WebRTC Sync Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#E2DFD6]">
        <div className="text-xs text-[#5A5D62]">
          {isLinked
            ? 'Push your exact RAM & CPU state to your friend over WebRTC.'
            : 'Join a 2-player room to synchronize save states directly peer-to-peer.'}
        </div>
        <button
          type="button"
          disabled={!romInfo || !isLinked || Boolean(syncProgress)}
          onClick={onSyncLiveStateToPeer}
          className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#9A214A] text-white text-xs font-semibold hover:bg-[#B22757] disabled:opacity-45 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncProgress ? 'animate-spin' : ''}`} />
          Sync Live State to Friend
        </button>
      </div>

      {/* Transfer Progress */}
      {syncProgress && (
        <div className="rounded-lg bg-[#F5F3EE] border border-[#D4D0C5] p-3">
          <div className="flex items-center justify-between text-xs font-medium text-[#1A1C1E]">
            <span>
              {syncProgress.direction === 'send'
                ? 'Sending save state over WebRTC…'
                : 'Receiving save state from peer…'}
            </span>
            <span className="font-mono tabular-nums">{syncProgress.percent}%</span>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-[#DFDBD1] overflow-hidden">
            <div
              className="h-full bg-[#9A214A] transition-all duration-150"
              style={{ width: `${syncProgress.percent}%` }}
            />
          </div>
        </div>
      )}

      {/* Incoming Peer Save Notification */}
      {pendingSyncedSlot && (
        <div className="rounded-lg bg-[#EEF6EE] border border-[#BFD8BF] p-3 flex items-center justify-between gap-3">
          <p className="text-xs font-medium text-[#1F5E24]">
            Received synced state from friend for {pendingSyncedSlot.romTitle} (Slot{' '}
            {pendingSyncedSlot.slotIndex}).
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onLoadFromSlot(pendingSyncedSlot.slotIndex);
                onDismissSyncedBanner();
              }}
              className="min-h-[32px] px-3 py-1 rounded-md bg-[#2E7D32] text-white text-xs font-semibold hover:bg-[#236326] cursor-pointer whitespace-nowrap"
            >
              Load Now
            </button>
            <button
              type="button"
              onClick={onDismissSyncedBanner}
              className="min-h-[32px] px-2 py-1 text-xs text-[#3C6E3F] hover:text-[#1F5E24] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Save Slots List */}
      <div className="divide-y divide-[#E2DFD6] border-y border-[#E2DFD6]">
        {SLOT_DEFINITIONS.map(({ index, label }) => {
          const meta = slotMap.get(index);
          return (
            <div key={index} className="py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {/* Tiny 160x144 LCD Snapshot Preview */}
                <div className="w-12 h-[43px] rounded border border-[#D4D0C5] bg-[#E8E5DC] overflow-hidden shrink-0 flex items-center justify-center">
                  {meta?.thumbnailDataUrl ? (
                    <img
                      src={meta.thumbnailDataUrl}
                      alt={`${label} preview`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover pixelated"
                    />
                  ) : (
                    <span className="text-[10px] font-mono text-[#7A7E84]">EMPTY</span>
                  )}
                </div>

                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#1A1C1E]">{label}</p>
                  {meta ? (
                    <p className="text-xs text-[#5A5D62] font-mono tabular-nums truncate">
                      {formatTime(meta.savedAt)} · {Math.round(meta.sizeBytes / 1024)} KB ·{' '}
                      {meta.source === 'peer-sync' ? 'Peer Synced' : 'Local'}
                    </p>
                  ) : (
                    <p className="text-xs text-[#70747A]">No snapshot saved</p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={!romInfo}
                  onClick={() => onSaveToSlot(index)}
                  title={`Save to ${label}`}
                  className="min-h-[34px] px-2.5 py-1 rounded-md border border-[#D4D0C5] bg-white text-xs font-medium text-[#1A1C1E] hover:bg-[#F5F3EE] disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save
                </button>

                {meta && (
                  <>
                    <button
                      type="button"
                      onClick={() => onLoadFromSlot(index)}
                      title={`Load ${label}`}
                      className="min-h-[34px] px-2.5 py-1 rounded-md bg-[#1A1C1E] text-white text-xs font-medium hover:bg-[#313438] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <Play className="w-3 h-3" />
                      Load
                    </button>

                    {isLinked && (
                      <button
                        type="button"
                        disabled={Boolean(syncProgress)}
                        onClick={() => onSyncSlotToPeer(index)}
                        title="Send this save slot to friend"
                        className="min-h-[34px] min-w-[34px] px-2 py-1 rounded-md border border-[#D4D0C5] bg-white text-[#9A214A] hover:bg-[#F5F3EE] disabled:opacity-40 inline-flex items-center justify-center cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onExportSlot(index)}
                      title="Export .state file"
                      className="min-h-[34px] min-w-[34px] px-2 py-1 rounded-md border border-[#D4D0C5] bg-white text-[#5A5D62] hover:text-[#1A1C1E] inline-flex items-center justify-center cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteSlot(index)}
                      title="Delete slot"
                      className="min-h-[34px] min-w-[34px] px-2 py-1 rounded-md border border-[#D4D0C5] bg-white text-[#8C3636] hover:bg-[#FDF2F2] inline-flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
