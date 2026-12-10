import type { LCDPaletteId } from '../types';
import type { GameBoyMMU } from './mmu';
import { LCD_PALETTES } from './palettes';

export const SCREEN_WIDTH = 160;
export const SCREEN_HEIGHT = 144;

export class GameBoyPPU {
  private mmu: GameBoyMMU;
  public framebuffer = new Uint32Array(SCREEN_WIDTH * SCREEN_HEIGHT);
  private bgColorIndices = new Uint8Array(SCREEN_WIDTH);
  private visibleSprites = new Int32Array(10);

  public mode = 2; // 0: HBlank, 1: VBlank, 2: OAM, 3: Transfer
  public modeClock = 0;
  public ly = 0;
  public windowLineCounter = 0;
  public frameReady = false;

  private paletteRgba: [number, number, number, number] = LCD_PALETTES.dmg.rgba;

  constructor(mmu: GameBoyMMU) {
    this.mmu = mmu;
    this.reset();
  }

  public setPalette(id: LCDPaletteId): void {
    this.paletteRgba = LCD_PALETTES[id].rgba;
  }

  public reset(): void {
    this.mode = 2;
    this.modeClock = 0;
    this.ly = 0;
    this.windowLineCounter = 0;
    this.frameReady = false;
    this.framebuffer.fill(this.paletteRgba[0]);
  }

  public step(cycles: number): void {
    const lcdc = this.mmu.io[0x40];
    if ((lcdc & 0x80) === 0) {
      // LCD disabled
      this.modeClock = 0;
      this.ly = 0;
      this.windowLineCounter = 0;
      this.mmu.io[0x44] = 0;
      this.mode = 0;
      this.mmu.io[0x41] = (this.mmu.io[0x41] & 0xfc) | 0x80;
      return;
    }

    this.modeClock += cycles;

    switch (this.mode) {
      case 2: // OAM Scan (80 cycles)
        if (this.modeClock >= 80) {
          this.modeClock -= 80;
          this.setMode(3);
        }
        break;

      case 3: // Drawing Pixels (172 cycles)
        if (this.modeClock >= 172) {
          this.modeClock -= 172;
          this.renderScanline();
          this.setMode(0);
        }
        break;

      case 0: // HBlank (204 cycles)
        if (this.modeClock >= 204) {
          this.modeClock -= 204;
          this.ly++;
          this.updateLy();

          if (this.ly === 144) {
            this.setMode(1);
            this.mmu.io[0x0f] |= 0x01; // VBlank interrupt
            this.frameReady = true;
          } else {
            this.setMode(2);
          }
        }
        break;

      case 1: // VBlank (10 scanlines * 456 cycles)
        if (this.modeClock >= 456) {
          this.modeClock -= 456;
          this.ly++;
          if (this.ly > 153) {
            this.ly = 0;
            this.windowLineCounter = 0;
            this.setMode(2);
          }
          this.updateLy();
        }
        break;
    }
  }

  private setMode(nextMode: number): void {
    this.mode = nextMode;
    const stat = (this.mmu.io[0x41] & 0xfc) | (nextMode & 0x03) | 0x80;
    this.mmu.io[0x41] = stat;

    let fireStat = false;
    if (nextMode === 0 && (stat & 0x08)) fireStat = true;
    if (nextMode === 1 && (stat & 0x10)) fireStat = true;
    if (nextMode === 2 && (stat & 0x20)) fireStat = true;

    if (fireStat) {
      this.mmu.io[0x0f] |= 0x02;
    }
  }

  private updateLy(): void {
    this.mmu.io[0x44] = this.ly;
    const lyc = this.mmu.io[0x45];
    if (this.ly === lyc) {
      this.mmu.io[0x41] |= 0x04;
      if (this.mmu.io[0x41] & 0x40) {
        this.mmu.io[0x0f] |= 0x02;
      }
    } else {
      this.mmu.io[0x41] &= ~0x04;
    }
  }

  private renderScanline(): void {
    const ly = this.ly;
    if (ly >= SCREEN_HEIGHT) return;

    const io = this.mmu.io;
    const lcdc = io[0x40];
    const lineOffset = ly * SCREEN_WIDTH;
    const vram = this.mmu.vram;
    const fb = this.framebuffer;
    const bgIndices = this.bgColorIndices;
    const pal = this.paletteRgba;

    const bgEnabled = (lcdc & 0x01) !== 0;

    if (!bgEnabled) {
      const c0 = pal[0];
      for (let x = 0; x < SCREEN_WIDTH; x++) {
        bgIndices[x] = 0;
        fb[lineOffset + x] = c0;
      }
    } else {
      const scy = io[0x42];
      const scx = io[0x43];
      const bgp = io[0x47];
      const wy = io[0x4a];
      const wx = io[0x4b] - 7;

      const bgc0 = pal[bgp & 3];
      const bgc1 = pal[(bgp >> 2) & 3];
      const bgc2 = pal[(bgp >> 4) & 3];
      const bgc3 = pal[(bgp >> 6) & 3];

      const windowEnabled = (lcdc & 0x20) !== 0 && ly >= wy && wx < SCREEN_WIDTH;
      const unsignedTileData = (lcdc & 0x10) !== 0;
      const bgMapBase = (lcdc & 0x08) !== 0 ? 0x1c00 : 0x1800;
      const winMapBase = (lcdc & 0x40) !== 0 ? 0x1c00 : 0x1800;

      const bgPy = (ly + scy) & 0xff;
      const bgMapRow = bgMapBase + ((bgPy >> 3) << 5);
      const bgRowOffset = (bgPy & 7) << 1;

      const winPy = this.windowLineCounter;
      const winMapRow = winMapBase + ((winPy >> 3) << 5);
      const winRowOffset = (winPy & 7) << 1;

      let drewWindow = false;
      let lastKey = -1;
      let lo = 0;
      let hi = 0;

      for (let x = 0; x < SCREEN_WIDTH; x++) {
        const inWindow = windowEnabled && x >= wx;
        let px: number;
        let mapAddr: number;
        let rowOffset: number;

        if (inWindow) {
          drewWindow = true;
          px = x - wx;
          mapAddr = winMapRow + (px >> 3);
          rowOffset = winRowOffset;
        } else {
          px = (x + scx) & 0xff;
          mapAddr = bgMapRow + (px >> 3);
          rowOffset = bgRowOffset;
        }

        const key = (mapAddr << 4) | rowOffset;
        if (key !== lastKey) {
          lastKey = key;
          const tileId = vram[mapAddr];
          const tileAddr = unsignedTileData
            ? (tileId << 4) + rowOffset
            : 0x1000 + (((tileId << 24) >> 24) << 4) + rowOffset;
          lo = vram[tileAddr];
          hi = vram[tileAddr + 1];
        }

        const bit = 7 - (px & 7);
        const colorIdx = (((hi >> bit) & 1) << 1) | ((lo >> bit) & 1);
        bgIndices[x] = colorIdx;
        fb[lineOffset + x] =
          colorIdx === 0 ? bgc0 : colorIdx === 1 ? bgc1 : colorIdx === 2 ? bgc2 : bgc3;
      }

      if (drewWindow) {
        this.windowLineCounter++;
      }
    }

    // Sprites (OBJ) — zero allocations using pre-allocated Int32Array + insertion sort
    if ((lcdc & 0x02) !== 0) {
      const spriteHeight = (lcdc & 0x04) !== 0 ? 16 : 8;
      const obp0 = io[0x48];
      const obp1 = io[0x49];
      const oam = this.mmu.oam;
      const visible = this.visibleSprites;

      let count = 0;
      for (let i = 0; i < 40 && count < 10; i++) {
        const sy = oam[i << 2] - 16;
        if (ly >= sy && ly < sy + spriteHeight) {
          visible[count++] = i;
        }
      }

      // Insertion sort in reverse priority order (lower X wins, then lower OAM index)
      for (let i = 1; i < count; i++) {
        const keyIdx = visible[i];
        const keyX = oam[(keyIdx << 2) + 1];
        let j = i - 1;
        while (j >= 0) {
          const curIdx = visible[j];
          const curX = oam[(curIdx << 2) + 1];
          if (curX < keyX || (curX === keyX && curIdx < keyIdx)) {
            visible[j + 1] = curIdx;
            j--;
          } else {
            break;
          }
        }
        visible[j + 1] = keyIdx;
      }

      for (let v = 0; v < count; v++) {
        const idx = visible[v] << 2;
        const sy = oam[idx] - 16;
        const sx = oam[idx + 1] - 8;
        let tileNum = oam[idx + 2];
        const flags = oam[idx + 3];

        const bgPriority = (flags & 0x80) !== 0;
        const yFlip = (flags & 0x40) !== 0;
        const xFlip = (flags & 0x20) !== 0;
        const obp = (flags & 0x10) !== 0 ? obp1 : obp0;

        let line = ly - sy;
        if (yFlip) line = spriteHeight - 1 - line;
        if (spriteHeight === 16) tileNum &= 0xfe;

        const tileAddr = (tileNum << 4) + (line << 1);
        const lo = vram[tileAddr];
        const hi = vram[tileAddr + 1];

        for (let px = 0; px < 8; px++) {
          const screenX = sx + px;
          if (screenX < 0 || screenX >= SCREEN_WIDTH) continue;

          const bit = xFlip ? px : 7 - px;
          const colorIdx = (((hi >> bit) & 1) << 1) | ((lo >> bit) & 1);
          if (colorIdx === 0) continue;
          if (bgPriority && bgIndices[screenX] !== 0) continue;

          const shade = (obp >> (colorIdx << 1)) & 3;
          fb[lineOffset + screenX] = pal[shade];
        }
      }
    }
  }

  public getStateSize(): number {
    return 16;
  }

  public serialize(out: Uint8Array, offset: number): number {
    const view = new DataView(out.buffer, out.byteOffset + offset, 16);
    view.setUint8(0, this.mode);
    view.setUint8(1, this.ly);
    view.setUint8(2, this.windowLineCounter);
    view.setUint32(4, this.modeClock, true);
    return offset + 16;
  }

  public deserialize(input: Uint8Array, offset: number): number {
    const view = new DataView(input.buffer, input.byteOffset + offset, 16);
    this.mode = view.getUint8(0);
    this.ly = view.getUint8(1);
    this.windowLineCounter = view.getUint8(2);
    this.modeClock = view.getUint32(4, true);
    return offset + 16;
  }
}
