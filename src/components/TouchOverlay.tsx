import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { GBButton, TouchButtonMapping } from '../types';

interface TouchOverlayProps {
  mapping: TouchButtonMapping;
  onButtonChange: (button: GBButton, pressed: boolean) => void;
  compact?: boolean;
}

const SCALE_CLASSES = {
  compact: { dpad: 'w-32 h-32', ab: 'w-[54px] h-[54px] text-base', pill: 'w-14 h-5' },
  standard: { dpad: 'w-36 h-36 sm:w-40 sm:h-40', ab: 'w-[62px] h-[62px] sm:w-16 sm:h-16 text-lg', pill: 'w-16 h-5' },
  large: { dpad: 'w-44 h-44', ab: 'w-[72px] h-[72px] text-xl', pill: 'w-[72px] h-6' },
};

// Minimum press hold duration so 60Hz Game Boy joypad polling never misses quick mobile taps
const MIN_TAP_HOLD_MS = 65;

export const TouchOverlay: React.FC<TouchOverlayProps> = React.memo(({
  mapping,
  onButtonChange,
  compact = false,
}) => {
  const [pressedSet, setPressedSet] = useState<Set<GBButton>>(() => new Set());
  const dpadRef = useRef<HTMLDivElement | null>(null);
  const dpadRectRef = useRef<DOMRect | null>(null);
  const dpadPointerId = useRef<number | null>(null);
  const currentDpadDirs = useRef<Set<GBButton>>(new Set());
  const pressTimestamps = useRef<Map<GBButton, number>>(new Map());
  const releaseTimers = useRef<Map<GBButton, number>>(new Map());
  const turboTimers = useRef<Map<string, number>>(new Map());

  const setVisualPressed = useCallback((btn: GBButton, pressed: boolean) => {
    setPressedSet((prev) => {
      const has = prev.has(btn);
      if (has === pressed) return prev;
      const next = new Set(prev);
      if (pressed) next.add(btn);
      else next.delete(btn);
      return next;
    });
  }, []);

  const vibrate = useCallback(() => {
    if (mapping.haptics && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(10);
      } catch {
        // ignore unsupported vibrate
      }
    }
  }, [mapping.haptics]);

  const safeCapture = (el: HTMLElement, pointerId: number) => {
    try {
      el.setPointerCapture(pointerId);
    } catch {
      // Mobile Safari and synthetic touch pointers can reject setPointerCapture
    }
  };

  const pressButton = useCallback(
    (btn: GBButton) => {
      const pendingRelease = releaseTimers.current.get(btn);
      if (pendingRelease !== undefined) {
        window.clearTimeout(pendingRelease);
        releaseTimers.current.delete(btn);
      }
      pressTimestamps.current.set(btn, performance.now());
      setVisualPressed(btn, true);
      onButtonChange(btn, true);
    },
    [onButtonChange, setVisualPressed]
  );

  const releaseButton = useCallback(
    (btn: GBButton) => {
      const pressedAt = pressTimestamps.current.get(btn) ?? 0;
      const elapsed = performance.now() - pressedAt;
      const remaining = MIN_TAP_HOLD_MS - elapsed;

      if (remaining > 4) {
        const existing = releaseTimers.current.get(btn);
        if (existing !== undefined) window.clearTimeout(existing);
        const timerId = window.setTimeout(() => {
          releaseTimers.current.delete(btn);
          setVisualPressed(btn, false);
          onButtonChange(btn, false);
        }, remaining);
        releaseTimers.current.set(btn, timerId);
      } else {
        setVisualPressed(btn, false);
        onButtonChange(btn, false);
      }
    },
    [onButtonChange, setVisualPressed]
  );

  const updateDpadFromPoint = useCallback(
    (clientX: number, clientY: number) => {
      const rect = dpadRectRef.current ?? dpadRef.current?.getBoundingClientRect();
      if (!rect) return;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = (clientX - cx) / (rect.width / 2);
      const dy = (clientY - cy) / (rect.height / 2);

      const next = new Set<GBButton>();
      const dist = Math.hypot(dx, dy);

      if (dist > 0.2) {
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);
        // Clean cardinal priority so tapping Right/Left/Up/Down never triggers stray diagonals
        if (absX > absY * 1.35) {
          next.add(dx > 0 ? 'right' : 'left');
        } else if (absY > absX * 1.35) {
          next.add(dy > 0 ? 'down' : 'up');
        } else {
          // Intentional diagonal corner press
          next.add(dx > 0 ? 'right' : 'left');
          next.add(dy > 0 ? 'down' : 'up');
        }
      }

      const dirs: GBButton[] = ['up', 'down', 'left', 'right'];
      let newlyPressed = false;
      for (const dir of dirs) {
        const was = currentDpadDirs.current.has(dir);
        const now = next.has(dir);
        if (was !== now) {
          if (now) {
            pressButton(dir);
            newlyPressed = true;
          } else {
            releaseButton(dir);
          }
        }
      }
      if (newlyPressed) vibrate();
      currentDpadDirs.current = next;
    },
    [pressButton, releaseButton, vibrate]
  );

  const releaseAllDpad = useCallback(() => {
    for (const dir of currentDpadDirs.current) {
      releaseButton(dir);
    }
    currentDpadDirs.current.clear();
    dpadPointerId.current = null;
    dpadRectRef.current = null;
  }, [releaseButton]);

  const handleDpadPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    safeCapture(e.currentTarget, e.pointerId);
    dpadPointerId.current = e.pointerId;
    // Cache bounding rect once per touch gesture to prevent 120Hz forced layout reflows on pointermove
    dpadRectRef.current = e.currentTarget.getBoundingClientRect();
    updateDpadFromPoint(e.clientX, e.clientY);
  };

  const handleDpadPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dpadPointerId.current !== e.pointerId) return;
    e.preventDefault();
    updateDpadFromPoint(e.clientX, e.clientY);
  };

  const handleDpadPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dpadPointerId.current !== e.pointerId) return;
    e.preventDefault();
    releaseAllDpad();
  };

  const stopTurbo = useCallback(
    (slotKey: string, target: GBButton) => {
      const id = turboTimers.current.get(slotKey);
      if (id !== undefined) {
        window.clearInterval(id);
        turboTimers.current.delete(slotKey);
        setVisualPressed(target, false);
        onButtonChange(target, false);
        return;
      }
      releaseButton(target);
    },
    [onButtonChange, releaseButton, setVisualPressed]
  );

  const bindActionButton = (slotKey: string, target: GBButton, turbo: boolean) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      safeCapture(e.currentTarget, e.pointerId);
      vibrate();
      pressButton(target);
      if (turbo) {
        const prev = turboTimers.current.get(slotKey);
        if (prev !== undefined) window.clearInterval(prev);
        let state = true;
        const id = window.setInterval(() => {
          state = !state;
          setVisualPressed(target, state);
          onButtonChange(target, state);
        }, 65);
        turboTimers.current.set(slotKey, id);
      }
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      stopTurbo(slotKey, target);
    },
    onPointerCancel: () => {
      stopTurbo(slotKey, target);
    },
    onLostPointerCapture: () => {
      stopTurbo(slotKey, target);
    },
  });

  useEffect(() => {
    const tTimers = turboTimers.current;
    const rTimers = releaseTimers.current;
    return () => {
      for (const id of tTimers.values()) window.clearInterval(id);
      for (const id of rTimers.values()) window.clearTimeout(id);
      tTimers.clear();
      rTimers.clear();
    };
  }, []);

  const size = compact ? SCALE_CLASSES.compact : SCALE_CLASSES[mapping.scale];

  const isUp = pressedSet.has('up');
  const isDown = pressedSet.has('down');
  const isLeft = pressedSet.has('left');
  const isRight = pressedSet.has('right');
  const isA = pressedSet.has(mapping.aTarget);
  const isB = pressedSet.has(mapping.bTarget);
  const isStart = pressedSet.has(mapping.startTarget);
  const isSelect = pressedSet.has(mapping.selectTarget);

  return (
    <div
      className="touch-control-zone w-full select-none pt-3 pb-2 px-3 sm:px-5"
      style={{ opacity: mapping.opacity }}
      aria-label="Game Boy touch controls"
    >
      {/* Main row: Cross D-Pad on left, angled B & A buttons on right */}
      <div className="flex items-center justify-between gap-4">
        {/* Multi-touch D-Pad */}
        <div
          ref={dpadRef}
          onPointerDown={handleDpadPointerDown}
          onPointerMove={handleDpadPointerMove}
          onPointerUp={handleDpadPointerUp}
          onPointerCancel={handleDpadPointerUp}
          onLostPointerCapture={releaseAllDpad}
          className={`relative ${size.dpad} shrink-0 flex items-center justify-center rounded-full bg-[#E5E2D9] border border-[#D4D0C5] shadow-inner touch-none`}
          role="group"
          aria-label="Directional Pad"
        >
          {/* Horizontal bar */}
          <div className="pointer-events-none absolute w-[84%] h-[30%] rounded-md bg-[#242629] shadow-[0_3px_0_#111214]" />
          {/* Vertical bar */}
          <div className="pointer-events-none absolute h-[84%] w-[30%] rounded-md bg-[#242629] shadow-[0_3px_0_#111214]" />
          {/* Center concave dimple */}
          <div className="pointer-events-none relative z-10 w-[22%] h-[22%] rounded-full bg-[#1C1E20] border border-[#323539]" />

          {/* Visual press indicators */}
          <div
            className={`pointer-events-none absolute top-[9%] left-1/2 -translate-x-1/2 w-[24%] h-[24%] rounded-t flex items-center justify-center ${
              isUp ? 'bg-[#9A214A] text-white' : 'text-[#8D9299]'
            }`}
          >
            <span className="text-[11px] leading-none">▲</span>
          </div>
          <div
            className={`pointer-events-none absolute bottom-[9%] left-1/2 -translate-x-1/2 w-[24%] h-[24%] rounded-b flex items-center justify-center ${
              isDown ? 'bg-[#9A214A] text-white' : 'text-[#8D9299]'
            }`}
          >
            <span className="text-[11px] leading-none">▼</span>
          </div>
          <div
            className={`pointer-events-none absolute left-[9%] top-1/2 -translate-y-1/2 w-[24%] h-[24%] rounded-l flex items-center justify-center ${
              isLeft ? 'bg-[#9A214A] text-white' : 'text-[#8D9299]'
            }`}
          >
            <span className="text-[11px] leading-none">◀</span>
          </div>
          <div
            className={`pointer-events-none absolute right-[9%] top-1/2 -translate-y-1/2 w-[24%] h-[24%] rounded-r flex items-center justify-center ${
              isRight ? 'bg-[#9A214A] text-white' : 'text-[#8D9299]'
            }`}
          >
            <span className="text-[11px] leading-none">▶</span>
          </div>
        </div>

        {/* Angled DMG-01 B & A Action Pad */}
        <div className="flex items-center gap-3.5 sm:gap-4 -rotate-[22deg] pr-1">
          <div className="flex flex-col items-center gap-1.5 mt-4">
            <button
              type="button"
              {...bindActionButton('b', mapping.bTarget, mapping.turboB)}
              aria-label={`B button (${mapping.bTarget})`}
              className={`${size.ab} min-w-[52px] min-h-[52px] rounded-full font-display font-bold text-white flex items-center justify-center cursor-pointer touch-none ${
                isB
                  ? 'bg-[#6E1432] translate-y-[3px] shadow-[0_1px_0_#4E0E24] ring-2 ring-white/50'
                  : 'bg-[#9A214A] shadow-[0_4px_0_#5C112B] hover:bg-[#AA2754]'
              }`}
            >
              <span className="pointer-events-none rotate-[22deg]">
                {mapping.bTarget.toUpperCase()}
              </span>
            </button>
            <span className="pointer-events-none text-[10px] font-mono font-semibold text-[#5A5D62] tracking-wider rotate-[22deg]">
              B{mapping.turboB ? ' · TURBO' : ''}
            </span>
          </div>

          <div className="flex flex-col items-center gap-1.5 -mt-4">
            <button
              type="button"
              {...bindActionButton('a', mapping.aTarget, mapping.turboA)}
              aria-label={`A button (${mapping.aTarget})`}
              className={`${size.ab} min-w-[52px] min-h-[52px] rounded-full font-display font-bold text-white flex items-center justify-center cursor-pointer touch-none ${
                isA
                  ? 'bg-[#6E1432] translate-y-[3px] shadow-[0_1px_0_#4E0E24] ring-2 ring-white/50'
                  : 'bg-[#9A214A] shadow-[0_4px_0_#5C112B] hover:bg-[#AA2754]'
              }`}
            >
              <span className="pointer-events-none rotate-[22deg]">
                {mapping.aTarget.toUpperCase()}
              </span>
            </button>
            <span className="pointer-events-none text-[10px] font-mono font-semibold text-[#5A5D62] tracking-wider rotate-[22deg]">
              A{mapping.turboA ? ' · TURBO' : ''}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom center SELECT / START buttons with generous touch hitboxes */}
      <div className="mt-4 flex items-center justify-center gap-8">
        <button
          type="button"
          {...bindActionButton('select', mapping.selectTarget, false)}
          aria-label={`Select button (${mapping.selectTarget})`}
          className="min-w-[74px] min-h-[48px] flex flex-col items-center justify-center gap-1.5 -rotate-[14deg] cursor-pointer touch-none"
        >
          <span
            className={`pointer-events-none ${size.pill} block rounded-full ${
              isSelect
                ? 'bg-[#9A214A] translate-y-[2px] shadow-none'
                : 'bg-[#5A5E65] shadow-[0_3px_0_#2F3236]'
            }`}
          />
          <span className="pointer-events-none text-[10px] font-mono font-semibold text-[#45484D] tracking-wider">
            SELECT
          </span>
        </button>

        <button
          type="button"
          {...bindActionButton('start', mapping.startTarget, false)}
          aria-label={`Start button (${mapping.startTarget})`}
          className="min-w-[74px] min-h-[48px] flex flex-col items-center justify-center gap-1.5 -rotate-[14deg] cursor-pointer touch-none"
        >
          <span
            className={`pointer-events-none ${size.pill} block rounded-full ${
              isStart
                ? 'bg-[#9A214A] translate-y-[2px] shadow-none'
                : 'bg-[#5A5E65] shadow-[0_3px_0_#2F3236]'
            }`}
          />
          <span className="pointer-events-none text-[10px] font-mono font-semibold text-[#45484D] tracking-wider">
            START
          </span>
        </button>
      </div>
    </div>
  );
});

TouchOverlay.displayName = 'TouchOverlay';
