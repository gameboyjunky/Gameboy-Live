import type { ControllerConfig, GBButton, KeyBindings } from '../types';

const STORAGE_KEY = 'linkboy_controller_config_v1';

export const KEYBOARD_PRESETS: Record<string, { label: string; bindings: KeyBindings }> = {
  classic: {
    label: 'Arrows + Z / X',
    bindings: {
      up: 'ArrowUp',
      down: 'ArrowDown',
      left: 'ArrowLeft',
      right: 'ArrowRight',
      a: 'KeyZ',
      b: 'KeyX',
      start: 'Enter',
      select: 'ShiftRight',
    },
  },
  wasd: {
    label: 'WASD + J / K',
    bindings: {
      up: 'KeyW',
      down: 'KeyS',
      left: 'KeyA',
      right: 'KeyD',
      a: 'KeyJ',
      b: 'KeyK',
      start: 'Enter',
      select: 'Space',
    },
  },
};

export const DEFAULT_CONTROLLER_CONFIG: ControllerConfig = {
  keyboard: { ...KEYBOARD_PRESETS.classic.bindings },
  gamepad: {
    up: 12,
    down: 13,
    left: 14,
    right: 15,
    a: 0,
    b: 1,
    select: 8,
    start: 9,
  },
  touch: {
    aTarget: 'a',
    bTarget: 'b',
    startTarget: 'start',
    selectTarget: 'select',
    turboA: false,
    turboB: false,
    scale: 'standard',
    opacity: 0.94,
    haptics: true,
  },
};

export const BUTTON_LABELS: Record<GBButton, string> = {
  up: 'D-Pad Up',
  down: 'D-Pad Down',
  left: 'D-Pad Left',
  right: 'D-Pad Right',
  a: 'A Button',
  b: 'B Button',
  start: 'Start',
  select: 'Select',
};

export function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  switch (code) {
    case 'ArrowUp': return '↑';
    case 'ArrowDown': return '↓';
    case 'ArrowLeft': return '←';
    case 'ArrowRight': return '→';
    case 'ShiftRight': return 'R-Shift';
    case 'ShiftLeft': return 'L-Shift';
    case 'Space': return 'Space';
    case 'Enter': return 'Enter';
    case 'Backspace': return 'Bksp';
    default: return code;
  }
}

export function loadControllerConfig(): ControllerConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_CONTROLLER_CONFIG);
    const parsed = JSON.parse(raw) as Partial<ControllerConfig>;
    return {
      keyboard: { ...DEFAULT_CONTROLLER_CONFIG.keyboard, ...(parsed.keyboard ?? {}) },
      gamepad: { ...DEFAULT_CONTROLLER_CONFIG.gamepad, ...(parsed.gamepad ?? {}) },
      touch: { ...DEFAULT_CONTROLLER_CONFIG.touch, ...(parsed.touch ?? {}) },
    };
  } catch {
    return structuredClone(DEFAULT_CONTROLLER_CONFIG);
  }
}

export function saveControllerConfig(config: ControllerConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage quota issues
  }
}
