import type { LCDPaletteId, RomInfo } from '../types';

export interface LCDPalette {
  id: LCDPaletteId;
  name: string;
  colors: [string, string, string, string];
  rgba: [number, number, number, number]; // packed little-endian ABGR for Uint32Array
}

function packRgba(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

function makePalette(
  id: LCDPaletteId,
  name: string,
  colors: [string, string, string, string]
): LCDPalette {
  return {
    id,
    name,
    colors,
    rgba: [
      packRgba(colors[0]),
      packRgba(colors[1]),
      packRgba(colors[2]),
      packRgba(colors[3]),
    ],
  };
}

export const LCD_PALETTES: Record<LCDPaletteId, LCDPalette> = {
  dmg: makePalette('dmg', 'DMG Olive', ['#9BBC0F', '#8BAC0F', '#306230', '#0F380F']),
  pocket: makePalette('pocket', 'Pocket Silver', ['#D7E1D3', '#9EAFA0', '#58675B', '#1B231E']),
  amber: makePalette('amber', 'Warm Amber', ['#F4D898', '#CA964C', '#7A4C24', '#261408']),
  slate: makePalette('slate', 'Crisp Mono', ['#F2F4F7', '#A5B0BD', '#4F5B69', '#14191F']),
};

const MBC_NAMES: Record<number, string> = {
  0x00: 'ROM Only',
  0x01: 'MBC1',
  0x02: 'MBC1+RAM',
  0x03: 'MBC1+RAM+Battery',
  0x05: 'MBC2',
  0x06: 'MBC2+Battery',
  0x08: 'ROM+RAM',
  0x09: 'ROM+RAM+Battery',
  0x0f: 'MBC3+Timer+Battery',
  0x10: 'MBC3+Timer+RAM+Battery',
  0x11: 'MBC3',
  0x12: 'MBC3+RAM',
  0x13: 'MBC3+RAM+Battery',
  0x19: 'MBC5',
  0x1a: 'MBC5+RAM',
  0x1b: 'MBC5+RAM+Battery',
  0x1c: 'MBC5+Rumble',
  0x1d: 'MBC5+Rumble+RAM',
  0x1e: 'MBC5+Rumble+RAM+Battery',
};

const RAM_SIZES: Record<number, number> = {
  0x00: 0,
  0x01: 2 * 1024,
  0x02: 8 * 1024,
  0x03: 32 * 1024,
  0x04: 128 * 1024,
  0x05: 64 * 1024,
};

export async function hashRomBytes(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
    const arr = Array.from(new Uint8Array(digest));
    return arr.map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
  }
  // Fallback FNV-1a 64-bit hex for non-secure contexts
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= bytes[i] ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

export async function parseRomInfo(
  bytes: Uint8Array,
  fileName: string,
  extra?: { isHomebrew?: boolean; homebrewId?: string }
): Promise<RomInfo> {
  let title = '';
  if (bytes.length >= 0x0144) {
    for (let i = 0x0134; i <= 0x0142; i++) {
      const ch = bytes[i];
      if (ch === 0) break;
      if (ch >= 32 && ch <= 126) {
        title += String.fromCharCode(ch);
      }
    }
  }
  title = title.trim() || fileName.replace(/\.(gb|gbc)$/i, '').toUpperCase().slice(0, 16);

  const mbcType = bytes.length > 0x0147 ? bytes[0x0147] : 0;
  const ramCode = bytes.length > 0x0149 ? bytes[0x0149] : 0;
  const hash = await hashRomBytes(bytes);

  return {
    title,
    fileName,
    hash,
    sizeBytes: bytes.length,
    mbcType,
    mbcName: MBC_NAMES[mbcType] ?? `Mapper 0x${mbcType.toString(16).toUpperCase()}`,
    ramSizeBytes: RAM_SIZES[ramCode] ?? 8 * 1024,
    isHomebrew: extra?.isHomebrew,
    homebrewId: extra?.homebrewId,
  };
}
