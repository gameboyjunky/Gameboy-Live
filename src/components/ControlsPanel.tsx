import React, { useEffect, useState } from 'react';
import { Gamepad2, Keyboard, RotateCcw, Smartphone } from 'lucide-react';
import {
  GB_BUTTONS,
  type ControllerConfig,
  type GBButton,
} from '../types';
import {
  BUTTON_LABELS,
  DEFAULT_CONTROLLER_CONFIG,
  KEYBOARD_PRESETS,
  formatKeyCode,
} from '../services/controls';

interface ControlsPanelProps {
  config: ControllerConfig;
  connectedGamepadName: string | null;
  showTouchOverlay: boolean;
  onToggleTouchOverlay: () => void;
  onChangeConfig: (next: ControllerConfig) => void;
}

type ControlSubTab = 'keyboard' | 'gamepad' | 'touch';

export const ControlsPanel: React.FC<ControlsPanelProps> = ({
  config,
  connectedGamepadName,
  showTouchOverlay,
  onToggleTouchOverlay,
  onChangeConfig,
}) => {
  const [subTab, setSubTab] = useState<ControlSubTab>('keyboard');
  const [listeningKeyBtn, setListeningKeyBtn] = useState<GBButton | null>(null);
  const [listeningPadBtn, setListeningPadBtn] = useState<GBButton | null>(null);

  // Listen for next keyboard key press when remapping
  useEffect(() => {
    if (!listeningKeyBtn) return;

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setListeningKeyBtn(null);
        return;
      }
      const nextKeyboard = { ...config.keyboard, [listeningKeyBtn]: e.code };
      onChangeConfig({ ...config, keyboard: nextKeyboard });
      setListeningKeyBtn(null);
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [listeningKeyBtn, config, onChangeConfig]);

  // Poll physical gamepad buttons when remapping gamepad
  useEffect(() => {
    if (!listeningPadBtn) return;

    let rafId = 0;
    const poll = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = pads.find((p) => p && p.connected);
      if (pad) {
        for (let i = 0; i < pad.buttons.length; i++) {
          if (pad.buttons[i]?.pressed) {
            const nextPad = { ...config.gamepad, [listeningPadBtn]: i };
            onChangeConfig({ ...config, gamepad: nextPad });
            setListeningPadBtn(null);
            return;
          }
        }
      }
      rafId = window.requestAnimationFrame(poll);
    };

    rafId = window.requestAnimationFrame(poll);
    return () => window.cancelAnimationFrame(rafId);
  }, [listeningPadBtn, config, onChangeConfig]);

  const applyKeyboardPreset = (presetKey: keyof typeof KEYBOARD_PRESETS) => {
    onChangeConfig({
      ...config,
      keyboard: { ...KEYBOARD_PRESETS[presetKey].bindings },
    });
  };

  const resetDefaults = () => {
    setListeningKeyBtn(null);
    setListeningPadBtn(null);
    onChangeConfig(structuredClone(DEFAULT_CONTROLLER_CONFIG));
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-display font-bold text-[#1A1C1E]">
          Controller Mapping
        </h2>
        <button
          type="button"
          onClick={resetDefaults}
          className="min-h-[34px] px-2.5 py-1 rounded-md text-xs font-medium text-[#5A5D62] hover:text-[#1A1C1E] hover:bg-[#EDEAE2] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset All
        </button>
      </div>

      {/* Sub-mode Segmented Control */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#EDEAE2]">
        <button
          type="button"
          onClick={() => {
            setListeningKeyBtn(null);
            setListeningPadBtn(null);
            setSubTab('keyboard');
          }}
          className={`min-h-[36px] px-2 py-1.5 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
            subTab === 'keyboard'
              ? 'bg-white text-[#1A1C1E] shadow-xs'
              : 'text-[#5A5D62] hover:text-[#1A1C1E]'
          }`}
        >
          <Keyboard className="w-3.5 h-3.5" />
          Keyboard
        </button>
        <button
          type="button"
          onClick={() => {
            setListeningKeyBtn(null);
            setListeningPadBtn(null);
            setSubTab('touch');
          }}
          className={`min-h-[36px] px-2 py-1.5 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
            subTab === 'touch'
              ? 'bg-white text-[#1A1C1E] shadow-xs'
              : 'text-[#5A5D62] hover:text-[#1A1C1E]'
          }`}
        >
          <Smartphone className="w-3.5 h-3.5" />
          Touch Pad
        </button>
        <button
          type="button"
          onClick={() => {
            setListeningKeyBtn(null);
            setListeningPadBtn(null);
            setSubTab('gamepad');
          }}
          className={`min-h-[36px] px-2 py-1.5 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
            subTab === 'gamepad'
              ? 'bg-white text-[#1A1C1E] shadow-xs'
              : 'text-[#5A5D62] hover:text-[#1A1C1E]'
          }`}
        >
          <Gamepad2 className="w-3.5 h-3.5" />
          Gamepad
        </button>
      </div>

      {/* Keyboard Remapping */}
      {subTab === 'keyboard' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-[#5A5D62]">Quick Presets</span>
            <div className="flex items-center gap-1.5">
              {Object.entries(KEYBOARD_PRESETS).map(([key, preset]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => applyKeyboardPreset(key)}
                  className="min-h-[32px] px-2.5 py-1 rounded-md border border-[#D4D0C5] bg-white text-xs font-medium text-[#1A1C1E] hover:bg-[#F5F3EE] cursor-pointer whitespace-nowrap"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-[#E2DFD6] border-y border-[#E2DFD6]">
            {GB_BUTTONS.map((btn) => {
              const isListening = listeningKeyBtn === btn;
              return (
                <div
                  key={btn}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <span className="text-sm font-medium text-[#1A1C1E]">
                    {BUTTON_LABELS[btn]}
                  </span>
                  <button
                    type="button"
                    onClick={() => setListeningKeyBtn(isListening ? null : btn)}
                    className={`min-h-[36px] min-w-[104px] px-3 py-1 rounded-lg font-mono text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      isListening
                        ? 'bg-[#9A214A] text-white'
                        : 'bg-[#F5F3EE] border border-[#D4D0C5] text-[#1A1C1E] hover:bg-white'
                    }`}
                  >
                    {isListening ? 'Press a key…' : formatKeyCode(config.keyboard[btn])}
                  </button>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-[#6B6E74]">
            Click any binding and press a keyboard key to remap. Press Escape to cancel.
          </p>
        </div>
      )}

      {/* Touch Overlay & Mobile Button Mapping */}
      {subTab === 'touch' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between py-2 border-b border-[#E2DFD6]">
            <div>
              <p className="text-sm font-medium text-[#1A1C1E]">On-Screen Touch Overlay</p>
              <p className="text-xs text-[#5A5D62]">
                Auto-enabled on phones; toggle anytime on desktop to preview.
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleTouchOverlay}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                showTouchOverlay
                  ? 'bg-[#9A214A] text-white'
                  : 'bg-[#EDEAE2] text-[#1A1C1E] hover:bg-[#DFDBD1]'
              }`}
            >
              {showTouchOverlay ? 'Visible' : 'Hidden'}
            </button>
          </div>

          {/* Remap Touch Action Buttons */}
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-[#5A5D62]">Touch Button Assignments</p>
            {(
              [
                ['aTarget', 'Primary A Pad'],
                ['bTarget', 'Primary B Pad'],
                ['startTarget', 'Start Pill'],
                ['selectTarget', 'Select Pill'],
              ] as const
            ).map(([field, label]) => (
              <div key={field} className="flex items-center justify-between gap-3">
                <label htmlFor={`touch-${field}`} className="text-sm text-[#1A1C1E]">
                  {label}
                </label>
                <select
                  id={`touch-${field}`}
                  value={config.touch[field]}
                  onChange={(e) =>
                    onChangeConfig({
                      ...config,
                      touch: { ...config.touch, [field]: e.target.value as GBButton },
                    })
                  }
                  className="min-h-[36px] px-3 py-1 rounded-lg bg-white border border-[#D4D0C5] text-xs font-mono font-medium text-[#1A1C1E]"
                >
                  {GB_BUTTONS.map((b) => (
                    <option key={b} value={b}>
                      {BUTTON_LABELS[b]}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          {/* Turbo & Haptics */}
          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[#E2DFD6]">
            <button
              type="button"
              onClick={() =>
                onChangeConfig({
                  ...config,
                  touch: { ...config.touch, turboA: !config.touch.turboA },
                })
              }
              className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                config.touch.turboA
                  ? 'bg-[#1A1C1E] border-[#1A1C1E] text-white'
                  : 'bg-white border-[#D4D0C5] text-[#1A1C1E]'
              }`}
            >
              Turbo A: {config.touch.turboA ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              onClick={() =>
                onChangeConfig({
                  ...config,
                  touch: { ...config.touch, turboB: !config.touch.turboB },
                })
              }
              className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                config.touch.turboB
                  ? 'bg-[#1A1C1E] border-[#1A1C1E] text-white'
                  : 'bg-white border-[#D4D0C5] text-[#1A1C1E]'
              }`}
            >
              Turbo B: {config.touch.turboB ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              onClick={() =>
                onChangeConfig({
                  ...config,
                  touch: { ...config.touch, haptics: !config.touch.haptics },
                })
              }
              className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                config.touch.haptics
                  ? 'bg-[#1A1C1E] border-[#1A1C1E] text-white'
                  : 'bg-white border-[#D4D0C5] text-[#1A1C1E]'
              }`}
            >
              Haptics: {config.touch.haptics ? 'On' : 'Off'}
            </button>
          </div>

          {/* Scale & Opacity */}
          <div className="space-y-3 pt-3 border-t border-[#E2DFD6]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#5A5D62]">Control Scale</span>
              <div className="flex gap-1 p-1 rounded-lg bg-[#EDEAE2]">
                {(['compact', 'standard', 'large'] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() =>
                      onChangeConfig({
                        ...config,
                        touch: { ...config.touch, scale: sc },
                      })
                    }
                    className={`min-h-[30px] px-2.5 py-1 rounded-md text-xs font-medium capitalize cursor-pointer ${
                      config.touch.scale === sc
                        ? 'bg-white text-[#1A1C1E] shadow-xs'
                        : 'text-[#5A5D62]'
                    }`}
                  >
                    {sc}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs text-[#5A5D62] mb-1">
                <span>Overlay Opacity</span>
                <span className="font-mono tabular-nums">
                  {Math.round(config.touch.opacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={1}
                step={0.05}
                value={config.touch.opacity}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    touch: { ...config.touch, opacity: parseFloat(e.target.value) },
                  })
                }
                className="w-full accent-[#9A214A]"
              />
            </div>
          </div>
        </div>
      )}

      {/* Physical Gamepad Remapping */}
      {subTab === 'gamepad' && (
        <div className="space-y-4">
          <p className="text-xs text-[#5A5D62]">
            {connectedGamepadName
              ? `Connected: ${connectedGamepadName}`
              : 'No controller detected. Connect a USB or Bluetooth gamepad and press any button.'}
          </p>

          <div className="divide-y divide-[#E2DFD6] border-y border-[#E2DFD6]">
            {GB_BUTTONS.map((btn) => {
              const isListening = listeningPadBtn === btn;
              return (
                <div
                  key={btn}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <span className="text-sm font-medium text-[#1A1C1E]">
                    {BUTTON_LABELS[btn]}
                  </span>
                  <button
                    type="button"
                    onClick={() => setListeningPadBtn(isListening ? null : btn)}
                    className={`min-h-[36px] min-w-[104px] px-3 py-1 rounded-lg font-mono text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      isListening
                        ? 'bg-[#9A214A] text-white'
                        : 'bg-[#F5F3EE] border border-[#D4D0C5] text-[#1A1C1E] hover:bg-white'
                    }`}
                  >
                    {isListening ? 'Press pad…' : `Button ${config.gamepad[btn]}`}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
