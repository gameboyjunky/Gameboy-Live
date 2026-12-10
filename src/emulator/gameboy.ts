import type { GBButton, LCDPaletteId } from '../types';
import { GameBoyAPU, type RecordedAudioResult } from './apu';
import { GameBoyCPU } from './cpu';
import { GameBoyMMU, type SerialLinkCallbacks } from './mmu';
import { GameBoyPPU, SCREEN_HEIGHT, SCREEN_WIDTH } from './ppu';

const CYCLES_PER_FRAME = 70224;
const STATE_MAGIC = 0x59424b4c; // 'LKBY'
const STATE_VERSION = 1;

function crc32(data: Uint8Array, start = 0): number {
  let crc = 0xffffffff;
  for (let i = start; i < data.length; i++) {
    crc ^= data[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export class GameBoy {
  public apu: GameBoyAPU;
  public mmu: GameBoyMMU;
  public ppu: GameBoyPPU;
  public cpu: GameBoyCPU;
  public romLoaded = false;

  constructor() {
    this.apu = new GameBoyAPU();
    this.mmu = new GameBoyMMU(this.apu);
    this.ppu = new GameBoyPPU(this.mmu);
    this.cpu = new GameBoyCPU(this.mmu);
  }

  public loadRom(romBytes: Uint8Array): void {
    this.mmu.loadRom(romBytes);
    this.ppu.reset();
    this.cpu.reset();
    this.romLoaded = true;
  }

  public reset(): void {
    if (!this.romLoaded) return;
    this.mmu.reset();
    this.ppu.reset();
    this.cpu.reset();
  }

  public setPalette(palette: LCDPaletteId): void {
    this.ppu.setPalette(palette);
  }

  public setSerialCallbacks(cb: SerialLinkCallbacks | null): void {
    this.mmu.setSerialCallbacks(cb);
  }

  public setButton(button: GBButton, pressed: boolean): void {
    this.mmu.setButton(button, pressed);
  }

  public clearAllButtons(): void {
    this.mmu.clearAllButtons();
  }

  public initAudio(): void {
    this.apu.initAudio();
  }

  public setMuted(muted: boolean): void {
    this.apu.setMuted(muted);
  }

  public setVolume(vol: number): void {
    this.apu.setVolume(vol);
  }

  public startAudioRecording(): void {
    this.apu.startRecording();
  }

  public stopAudioRecording(): Promise<RecordedAudioResult | null> {
    return this.apu.stopRecording();
  }

  public destroy(): void {
    this.apu.destroy();
  }

  public stepFrame(): Uint32Array {
    if (!this.romLoaded) return this.ppu.framebuffer;

    const mmu = this.mmu;
    const cpu = this.cpu;
    const ppu = this.ppu;
    let cycles = 0;
    ppu.frameReady = false;

    while (cycles < CYCLES_PER_FRAME) {
      if (mmu.shouldPauseForSerial()) {
        break;
      }
      const stepped = cpu.step();
      mmu.stepTimersAndSerial(stepped);
      ppu.step(stepped);
      cycles += stepped;
    }

    this.apu.flushFrame();
    return ppu.framebuffer;
  }

  public getFramebuffer(): Uint32Array {
    return this.ppu.framebuffer;
  }

  public saveState(): Uint8Array {
    const headerSize = 16;
    const total =
      headerSize +
      this.cpu.getStateSize() +
      this.ppu.getStateSize() +
      this.mmu.getStateSize();

    const buf = new Uint8Array(total);
    const view = new DataView(buf.buffer);
    view.setUint32(0, STATE_MAGIC, true);
    view.setUint32(4, STATE_VERSION, true);
    view.setUint32(8, total - headerSize, true);

    let offset = headerSize;
    offset = this.cpu.serialize(buf, offset);
    offset = this.ppu.serialize(buf, offset);
    offset = this.mmu.serialize(buf, offset);

    const checksum = crc32(buf, headerSize);
    view.setUint32(12, checksum, true);
    return buf;
  }

  public loadState(data: Uint8Array): boolean {
    const headerSize = 16;
    if (data.length < headerSize + 64) return false;
    const view = new DataView(data.buffer, data.byteOffset, headerSize);
    const magic = view.getUint32(0, true);
    const version = view.getUint32(4, true);
    const payloadLen = view.getUint32(8, true);
    const expectedCrc = view.getUint32(12, true);

    if (magic !== STATE_MAGIC || version !== STATE_VERSION) return false;
    if (data.length !== headerSize + payloadLen) return false;

    const actualCrc = crc32(data, headerSize);
    if (actualCrc !== expectedCrc) return false;

    let offset = headerSize;
    offset = this.cpu.deserialize(data, offset);
    offset = this.ppu.deserialize(data, offset);
    offset = this.mmu.deserialize(data, offset);
    this.apu.syncRegsToWorklet();
    return true;
  }
}

export { SCREEN_HEIGHT, SCREEN_WIDTH };
