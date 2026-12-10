import React, { useRef, useState } from 'react';
import { Download, FolderOpen, Play } from 'lucide-react';
import { BUILTIN_CARTRIDGES } from '../emulator/homebrew';
import type { RomInfo } from '../types';

interface RomLoaderPanelProps {
  romInfo: RomInfo | null;
  onLoadRomFile: (file: File) => void;
  onLoadBuiltin: (cartridgeId: string) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
}

export const RomLoaderPanel: React.FC<RomLoaderPanelProps> = ({
  romInfo,
  onLoadRomFile,
  onLoadBuiltin,
  fileInputRef,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const localDropCounter = useRef(0);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onLoadRomFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    localDropCounter.current = 0;
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onLoadRomFile(file);
    }
  };

  const handleDownloadBuiltin = (id: string) => {
    const cart = BUILTIN_CARTRIDGES.find((c) => c.id === id);
    if (!cart) return;
    const romBytes = cart.buildRom();
    const copy = new Uint8Array(romBytes.byteLength);
    copy.set(romBytes);
    const blob = new Blob([copy.buffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = cart.fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Local ROM Dropzone */}
      <div>
        <h2 className="text-base font-display font-bold text-[#1A1C1E]">
          Local Cartridge ROM
        </h2>
        <p className="mt-1 text-sm text-[#5A5D62]">
          Select a downloaded <span className="font-mono text-xs">.gb</span> or{' '}
          <span className="font-mono text-xs">.gbc</span> file from your device. ROM files stay
          strictly in local browser memory and are never uploaded.
        </p>

        <input
          ref={fileInputRef}
          type="file"
          accept=".gb,.gbc,.rom"
          onChange={handleFileChange}
          className="hidden"
        />

        <div
          onDragEnter={(e) => {
            e.preventDefault();
            localDropCounter.current += 1;
            setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            localDropCounter.current -= 1;
            if (localDropCounter.current <= 0) {
              setIsDragging(false);
            }
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
          className={`mt-3 rounded-xl border border-dashed p-5 text-center transition-colors ${
            isDragging
              ? 'border-[#9A214A] bg-[#9A214A]/5'
              : 'border-[#C8C4B8] bg-[#F5F3EE] hover:border-[#9A968A]'
          }`}
        >
          <p className="text-sm font-medium text-[#1A1C1E]">
            {romInfo ? `Loaded: ${romInfo.fileName}` : 'Drop a Game Boy ROM file here'}
          </p>
          {romInfo && (
            <p className="mt-1 text-xs font-mono text-[#5A5D62] tabular-nums">
              {romInfo.title} · {romInfo.mbcName} · {Math.round(romInfo.sizeBytes / 1024)} KB · #
              {romInfo.hash.slice(0, 8)}
            </p>
          )}
          <div className="mt-3.5 flex justify-center">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[42px] px-4 py-2 rounded-lg bg-[#1A1C1E] text-white text-xs font-semibold hover:bg-[#313438] inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FolderOpen className="w-4 h-4" />
              Choose Local ROM File
            </button>
          </div>
        </div>
      </div>

      {/* Built-in Playable Homebrew Cartridges */}
      <div className="pt-5 border-t border-[#E2DFD6]">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-display font-bold text-[#1A1C1E]">
            Ready-to-Play Homebrew Cartridges
          </h3>
          <span className="text-xs text-[#6B6E74]">32 KB · LR35902</span>
        </div>
        <p className="mt-1 text-xs text-[#5A5D62]">
          Built-in original Game Boy ROMs for instant solo or 2-player WebRTC Link Cable play.
        </p>

        <div className="mt-3 divide-y divide-[#E2DFD6]">
          {BUILTIN_CARTRIDGES.map((cart) => {
            const isActive = romInfo?.homebrewId === cart.id;
            return (
              <div
                key={cart.id}
                className="py-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#1A1C1E] truncate">
                    {cart.title}
                  </p>
                  <p className="text-xs text-[#5A5D62] truncate">
                    {cart.subtitle}
                    {cart.supportsLinkCable ? ' · Link Cable 2P' : ' · 1P Arcade'}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleDownloadBuiltin(cart.id)}
                    title={`Download ${cart.fileName}`}
                    className="min-h-[38px] min-w-[38px] px-2.5 py-1.5 rounded-lg border border-[#D4D0C5] bg-white text-[#3F4247] hover:bg-[#F5F3EE] inline-flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onLoadBuiltin(cart.id)}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-[#2E7D32] text-white'
                        : 'bg-[#9A214A] text-white hover:bg-[#B22757]'
                    }`}
                  >
                    <Play className="w-3 h-3" />
                    {isActive ? 'Loaded' : 'Boot'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
