import type { GameBoyMMU } from './mmu';

const FLAG_Z = 0x80;
const FLAG_N = 0x40;
const FLAG_H = 0x20;
const FLAG_C = 0x10;

/**
 * Complete Sharp SM83 / LR35902 Game Boy CPU implementation.
 * Supports all 256 base opcodes, all 256 0xCB-prefixed opcodes,
 * hardware interrupts, HALT/STOP, and full state serialization.
 */
export class GameBoyCPU {
  private mmu: GameBoyMMU;

  public a = 0x01;
  public f = 0xb0;
  public b = 0x00;
  public c = 0x13;
  public d = 0x00;
  public e = 0xd8;
  public h = 0x01;
  public l = 0x4d;
  public sp = 0xfffe;
  public pc = 0x0100;

  public ime = false;
  public imeScheduled = false;
  public halted = false;
  public haltBug = false;

  constructor(mmu: GameBoyMMU) {
    this.mmu = mmu;
    this.reset();
  }

  public reset(): void {
    // Post-boot DMG register state
    this.a = 0x01;
    this.f = 0xb0;
    this.b = 0x00;
    this.c = 0x13;
    this.d = 0x00;
    this.e = 0xd8;
    this.h = 0x01;
    this.l = 0x4d;
    this.sp = 0xfffe;
    this.pc = 0x0100;
    this.ime = false;
    this.imeScheduled = false;
    this.halted = false;
    this.haltBug = false;
  }

  private get bc(): number { return (this.b << 8) | this.c; }
  private set bc(v: number) { this.b = (v >> 8) & 0xff; this.c = v & 0xff; }
  private get de(): number { return (this.d << 8) | this.e; }
  private set de(v: number) { this.d = (v >> 8) & 0xff; this.e = v & 0xff; }
  private get hl(): number { return (this.h << 8) | this.l; }
  private set hl(v: number) { this.h = (v >> 8) & 0xff; this.l = v & 0xff; }
  private get af(): number { return (this.a << 8) | (this.f & 0xf0); }
  private set af(v: number) { this.a = (v >> 8) & 0xff; this.f = v & 0xf0; }

  private fetch8(): number {
    const val = this.mmu.read8(this.pc);
    if (this.haltBug) {
      this.haltBug = false;
    } else {
      this.pc = (this.pc + 1) & 0xffff;
    }
    return val;
  }

  private fetch16(): number {
    const lo = this.fetch8();
    const hi = this.fetch8();
    return lo | (hi << 8);
  }

  private push16(v: number): void {
    this.sp = (this.sp - 1) & 0xffff;
    this.mmu.write8(this.sp, (v >> 8) & 0xff);
    this.sp = (this.sp - 1) & 0xffff;
    this.mmu.write8(this.sp, v & 0xff);
  }

  private pop16(): number {
    const lo = this.mmu.read8(this.sp);
    this.sp = (this.sp + 1) & 0xffff;
    const hi = this.mmu.read8(this.sp);
    this.sp = (this.sp + 1) & 0xffff;
    return lo | (hi << 8);
  }

  private readReg(idx: number): number {
    switch (idx) {
      case 0: return this.b;
      case 1: return this.c;
      case 2: return this.d;
      case 3: return this.e;
      case 4: return this.h;
      case 5: return this.l;
      case 6: return this.mmu.read8(this.hl);
      default: return this.a;
    }
  }

  private writeReg(idx: number, val: number): void {
    val &= 0xff;
    switch (idx) {
      case 0: this.b = val; break;
      case 1: this.c = val; break;
      case 2: this.d = val; break;
      case 3: this.e = val; break;
      case 4: this.h = val; break;
      case 5: this.l = val; break;
      case 6: this.mmu.write8(this.hl, val); break;
      default: this.a = val; break;
    }
  }

  private inc8(v: number): number {
    const res = (v + 1) & 0xff;
    this.f =
      (this.f & FLAG_C) |
      (res === 0 ? FLAG_Z : 0) |
      ((v & 0x0f) === 0x0f ? FLAG_H : 0);
    return res;
  }

  private dec8(v: number): number {
    const res = (v - 1) & 0xff;
    this.f =
      (this.f & FLAG_C) |
      FLAG_N |
      (res === 0 ? FLAG_Z : 0) |
      ((v & 0x0f) === 0x00 ? FLAG_H : 0);
    return res;
  }

  private add8(v: number, carry: number): void {
    const sum = this.a + v + carry;
    const h = ((this.a & 0x0f) + (v & 0x0f) + carry) > 0x0f;
    this.a = sum & 0xff;
    this.f =
      (this.a === 0 ? FLAG_Z : 0) |
      (h ? FLAG_H : 0) |
      (sum > 0xff ? FLAG_C : 0);
  }

  private sub8(v: number, carry: number, store: boolean): void {
    const diff = this.a - v - carry;
    const h = ((this.a & 0x0f) - (v & 0x0f) - carry) < 0;
    const res = diff & 0xff;
    if (store) this.a = res;
    this.f =
      FLAG_N |
      (res === 0 ? FLAG_Z : 0) |
      (h ? FLAG_H : 0) |
      (diff < 0 ? FLAG_C : 0);
  }

  private addHL(v: number): void {
    const hl = this.hl;
    const sum = hl + v;
    const h = ((hl & 0x0fff) + (v & 0x0fff)) > 0x0fff;
    this.hl = sum & 0xffff;
    this.f =
      (this.f & FLAG_Z) |
      (h ? FLAG_H : 0) |
      (sum > 0xffff ? FLAG_C : 0);
  }

  private addSpSigned(offsetByte: number): number {
    const s = (offsetByte << 24) >> 24;
    const res = (this.sp + s) & 0xffff;
    const h = ((this.sp & 0x0f) + (offsetByte & 0x0f)) > 0x0f;
    const c = ((this.sp & 0xff) + (offsetByte & 0xff)) > 0xff;
    this.f = (h ? FLAG_H : 0) | (c ? FLAG_C : 0);
    return res;
  }

  private aluOp(op: number, v: number): void {
    switch (op) {
      case 0: this.add8(v, 0); break; // ADD
      case 1: this.add8(v, (this.f & FLAG_C) ? 1 : 0); break; // ADC
      case 2: this.sub8(v, 0, true); break; // SUB
      case 3: this.sub8(v, (this.f & FLAG_C) ? 1 : 0, true); break; // SBC
      case 4: // AND
        this.a &= v;
        this.f = (this.a === 0 ? FLAG_Z : 0) | FLAG_H;
        break;
      case 5: // XOR
        this.a ^= v;
        this.f = this.a === 0 ? FLAG_Z : 0;
        break;
      case 6: // OR
        this.a |= v;
        this.f = this.a === 0 ? FLAG_Z : 0;
        break;
      case 7: // CP
        this.sub8(v, 0, false);
        break;
    }
  }

  private daa(): void {
    let a = this.a;
    let adjust = 0;
    let carry = (this.f & FLAG_C) !== 0;
    const n = (this.f & FLAG_N) !== 0;
    const h = (this.f & FLAG_H) !== 0;

    if (!n) {
      if (h || (a & 0x0f) > 9) adjust |= 0x06;
      if (carry || a > 0x99) {
        adjust |= 0x60;
        carry = true;
      }
      a = (a + adjust) & 0xff;
    } else {
      if (h) adjust |= 0x06;
      if (carry) adjust |= 0x60;
      a = (a - adjust) & 0xff;
    }

    this.a = a;
    this.f = (this.f & FLAG_N) | (a === 0 ? FLAG_Z : 0) | (carry ? FLAG_C : 0);
  }

  private checkCond(code: number): boolean {
    switch (code) {
      case 0: return (this.f & FLAG_Z) === 0; // NZ
      case 1: return (this.f & FLAG_Z) !== 0; // Z
      case 2: return (this.f & FLAG_C) === 0; // NC
      default: return (this.f & FLAG_C) !== 0; // C
    }
  }

  public step(): number {
    // Interrupt check
    const pending = this.mmu.ie & this.mmu.io[0x0f] & 0x1f;
    if (pending !== 0) {
      this.halted = false;
      if (this.ime) {
        this.ime = false;
        for (let bit = 0; bit < 5; bit++) {
          if (pending & (1 << bit)) {
            this.mmu.io[0x0f] &= ~(1 << bit);
            this.push16(this.pc);
            this.pc = 0x0040 + bit * 8;
            return 20;
          }
        }
      }
    }

    if (this.halted) {
      return 4;
    }

    const enableImeAfter = this.imeScheduled;
    this.imeScheduled = false;

    const op = this.fetch8();
    const cycles = this.execOpcode(op);

    if (enableImeAfter) {
      this.ime = true;
    }

    return cycles;
  }

  private execOpcode(op: number): number {
    // 0x40 - 0x7F: LD r, r' (and HALT at 0x76)
    if (op >= 0x40 && op <= 0x7f) {
      if (op === 0x76) {
        const pending = this.mmu.ie & this.mmu.io[0x0f] & 0x1f;
        if (!this.ime && pending !== 0) {
          this.haltBug = true;
        } else {
          this.halted = true;
        }
        return 4;
      }
      const dst = (op >> 3) & 7;
      const src = op & 7;
      this.writeReg(dst, this.readReg(src));
      return dst === 6 || src === 6 ? 8 : 4;
    }

    // 0x80 - 0xBF: ALU A, r
    if (op >= 0x80 && op <= 0xbf) {
      const alu = (op >> 3) & 7;
      const src = op & 7;
      this.aluOp(alu, this.readReg(src));
      return src === 6 ? 8 : 4;
    }

    switch (op) {
      case 0x00: return 4; // NOP
      case 0x01: this.bc = this.fetch16(); return 12;
      case 0x02: this.mmu.write8(this.bc, this.a); return 8;
      case 0x03: this.bc = (this.bc + 1) & 0xffff; return 8;
      case 0x04: this.b = this.inc8(this.b); return 4;
      case 0x05: this.b = this.dec8(this.b); return 4;
      case 0x06: this.b = this.fetch8(); return 8;
      case 0x07: { // RLCA
        const c = (this.a >> 7) & 1;
        this.a = ((this.a << 1) | c) & 0xff;
        this.f = c ? FLAG_C : 0;
        return 4;
      }
      case 0x08: { // LD (a16), SP
        const addr = this.fetch16();
        this.mmu.write8(addr, this.sp & 0xff);
        this.mmu.write8((addr + 1) & 0xffff, (this.sp >> 8) & 0xff);
        return 20;
      }
      case 0x09: this.addHL(this.bc); return 8;
      case 0x0a: this.a = this.mmu.read8(this.bc); return 8;
      case 0x0b: this.bc = (this.bc - 1) & 0xffff; return 8;
      case 0x0c: this.c = this.inc8(this.c); return 4;
      case 0x0d: this.c = this.dec8(this.c); return 4;
      case 0x0e: this.c = this.fetch8(); return 8;
      case 0x0f: { // RRCA
        const c = this.a & 1;
        this.a = ((this.a >> 1) | (c << 7)) & 0xff;
        this.f = c ? FLAG_C : 0;
        return 4;
      }

      case 0x10: this.fetch8(); return 4; // STOP
      case 0x11: this.de = this.fetch16(); return 12;
      case 0x12: this.mmu.write8(this.de, this.a); return 8;
      case 0x13: this.de = (this.de + 1) & 0xffff; return 8;
      case 0x14: this.d = this.inc8(this.d); return 4;
      case 0x15: this.d = this.dec8(this.d); return 4;
      case 0x16: this.d = this.fetch8(); return 8;
      case 0x17: { // RLA
        const oldC = (this.f & FLAG_C) ? 1 : 0;
        const newC = (this.a >> 7) & 1;
        this.a = ((this.a << 1) | oldC) & 0xff;
        this.f = newC ? FLAG_C : 0;
        return 4;
      }
      case 0x18: { // JR e8
        const s = (this.fetch8() << 24) >> 24;
        this.pc = (this.pc + s) & 0xffff;
        return 12;
      }
      case 0x19: this.addHL(this.de); return 8;
      case 0x1a: this.a = this.mmu.read8(this.de); return 8;
      case 0x1b: this.de = (this.de - 1) & 0xffff; return 8;
      case 0x1c: this.e = this.inc8(this.e); return 4;
      case 0x1d: this.e = this.dec8(this.e); return 4;
      case 0x1e: this.e = this.fetch8(); return 8;
      case 0x1f: { // RRA
        const oldC = (this.f & FLAG_C) ? 0x80 : 0;
        const newC = this.a & 1;
        this.a = ((this.a >> 1) | oldC) & 0xff;
        this.f = newC ? FLAG_C : 0;
        return 4;
      }

      case 0x20: case 0x28: case 0x30: case 0x38: { // JR cc, e8
        const s = (this.fetch8() << 24) >> 24;
        if (this.checkCond((op >> 3) & 3)) {
          this.pc = (this.pc + s) & 0xffff;
          return 12;
        }
        return 8;
      }
      case 0x21: this.hl = this.fetch16(); return 12;
      case 0x22: this.mmu.write8(this.hl, this.a); this.hl = (this.hl + 1) & 0xffff; return 8;
      case 0x23: this.hl = (this.hl + 1) & 0xffff; return 8;
      case 0x24: this.h = this.inc8(this.h); return 4;
      case 0x25: this.h = this.dec8(this.h); return 4;
      case 0x26: this.h = this.fetch8(); return 8;
      case 0x27: this.daa(); return 4;
      case 0x29: this.addHL(this.hl); return 8;
      case 0x2a: this.a = this.mmu.read8(this.hl); this.hl = (this.hl + 1) & 0xffff; return 8;
      case 0x2b: this.hl = (this.hl - 1) & 0xffff; return 8;
      case 0x2c: this.l = this.inc8(this.l); return 4;
      case 0x2d: this.l = this.dec8(this.l); return 4;
      case 0x2e: this.l = this.fetch8(); return 8;
      case 0x2f: this.a = (~this.a) & 0xff; this.f = (this.f & (FLAG_Z | FLAG_C)) | FLAG_N | FLAG_H; return 4;

      case 0x31: this.sp = this.fetch16(); return 12;
      case 0x32: this.mmu.write8(this.hl, this.a); this.hl = (this.hl - 1) & 0xffff; return 8;
      case 0x33: this.sp = (this.sp + 1) & 0xffff; return 8;
      case 0x34: this.mmu.write8(this.hl, this.inc8(this.mmu.read8(this.hl))); return 12;
      case 0x35: this.mmu.write8(this.hl, this.dec8(this.mmu.read8(this.hl))); return 12;
      case 0x36: this.mmu.write8(this.hl, this.fetch8()); return 12;
      case 0x37: this.f = (this.f & FLAG_Z) | FLAG_C; return 4; // SCF
      case 0x39: this.addHL(this.sp); return 8;
      case 0x3a: this.a = this.mmu.read8(this.hl); this.hl = (this.hl - 1) & 0xffff; return 8;
      case 0x3b: this.sp = (this.sp - 1) & 0xffff; return 8;
      case 0x3c: this.a = this.inc8(this.a); return 4;
      case 0x3d: this.a = this.dec8(this.a); return 4;
      case 0x3e: this.a = this.fetch8(); return 8;
      case 0x3f: this.f = (this.f & FLAG_Z) | ((this.f & FLAG_C) ? 0 : FLAG_C); return 4; // CCF

      // 0xC0 - 0xFF
      case 0xc0: case 0xc8: case 0xd0: case 0xd8: { // RET cc
        if (this.checkCond((op >> 3) & 3)) {
          this.pc = this.pop16();
          return 20;
        }
        return 8;
      }
      case 0xc1: this.bc = this.pop16(); return 12;
      case 0xd1: this.de = this.pop16(); return 12;
      case 0xe1: this.hl = this.pop16(); return 12;
      case 0xf1: this.af = this.pop16(); return 12;

      case 0xc2: case 0xca: case 0xd2: case 0xda: { // JP cc, a16
        const addr = this.fetch16();
        if (this.checkCond((op >> 3) & 3)) {
          this.pc = addr;
          return 16;
        }
        return 12;
      }
      case 0xc3: this.pc = this.fetch16(); return 16; // JP a16
      case 0xe9: this.pc = this.hl; return 4; // JP HL

      case 0xc4: case 0xcc: case 0xd4: case 0xdc: { // CALL cc, a16
        const addr = this.fetch16();
        if (this.checkCond((op >> 3) & 3)) {
          this.push16(this.pc);
          this.pc = addr;
          return 24;
        }
        return 12;
      }
      case 0xcd: { // CALL a16
        const addr = this.fetch16();
        this.push16(this.pc);
        this.pc = addr;
        return 24;
      }

      case 0xc5: this.push16(this.bc); return 16;
      case 0xd5: this.push16(this.de); return 16;
      case 0xe5: this.push16(this.hl); return 16;
      case 0xf5: this.push16(this.af); return 16;

      case 0xc6: this.aluOp(0, this.fetch8()); return 8;
      case 0xce: this.aluOp(1, this.fetch8()); return 8;
      case 0xd6: this.aluOp(2, this.fetch8()); return 8;
      case 0xde: this.aluOp(3, this.fetch8()); return 8;
      case 0xe6: this.aluOp(4, this.fetch8()); return 8;
      case 0xee: this.aluOp(5, this.fetch8()); return 8;
      case 0xf6: this.aluOp(6, this.fetch8()); return 8;
      case 0xfe: this.aluOp(7, this.fetch8()); return 8;

      case 0xc7: case 0xcf: case 0xd7: case 0xdf:
      case 0xe7: case 0xef: case 0xf7: case 0xff: { // RST
        this.push16(this.pc);
        this.pc = op & 0x38;
        return 16;
      }

      case 0xc9: this.pc = this.pop16(); return 16; // RET
      case 0xd9: this.pc = this.pop16(); this.ime = true; return 16; // RETI
      case 0xcb: return this.execCB(this.fetch8());

      case 0xe0: this.mmu.write8(0xff00 | this.fetch8(), this.a); return 12;
      case 0xf0: this.a = this.mmu.read8(0xff00 | this.fetch8()); return 12;
      case 0xe2: this.mmu.write8(0xff00 | this.c, this.a); return 8;
      case 0xf2: this.a = this.mmu.read8(0xff00 | this.c); return 8;

      case 0xe8: this.sp = this.addSpSigned(this.fetch8()); return 16;
      case 0xf8: this.hl = this.addSpSigned(this.fetch8()); return 12;
      case 0xf9: this.sp = this.hl; return 8;

      case 0xea: this.mmu.write8(this.fetch16(), this.a); return 16;
      case 0xfa: this.a = this.mmu.read8(this.fetch16()); return 16;

      case 0xf3: this.ime = false; this.imeScheduled = false; return 4; // DI
      case 0xfb: this.imeScheduled = true; return 4; // EI

      default:
        // Undefined DMG opcodes behave as NOP
        return 4;
    }
  }

  private execCB(op: number): number {
    const reg = op & 7;
    const bit = (op >> 3) & 7;
    const group = op >> 6;
    const isHL = reg === 6;
    let val = this.readReg(reg);

    if (group === 0) {
      // Rotates & shifts
      let res = val;
      let c = 0;
      switch (bit) {
        case 0: // RLC
          c = (val >> 7) & 1;
          res = ((val << 1) | c) & 0xff;
          break;
        case 1: // RRC
          c = val & 1;
          res = ((val >> 1) | (c << 7)) & 0xff;
          break;
        case 2: // RL
          c = (val >> 7) & 1;
          res = ((val << 1) | ((this.f & FLAG_C) ? 1 : 0)) & 0xff;
          break;
        case 3: // RR
          c = val & 1;
          res = ((val >> 1) | ((this.f & FLAG_C) ? 0x80 : 0)) & 0xff;
          break;
        case 4: // SLA
          c = (val >> 7) & 1;
          res = (val << 1) & 0xff;
          break;
        case 5: // SRA
          c = val & 1;
          res = ((val >> 1) | (val & 0x80)) & 0xff;
          break;
        case 6: // SWAP
          res = ((val & 0x0f) << 4) | ((val & 0xf0) >> 4);
          c = 0;
          break;
        case 7: // SRL
          c = val & 1;
          res = val >> 1;
          break;
      }
      this.writeReg(reg, res);
      this.f = (res === 0 ? FLAG_Z : 0) | (c ? FLAG_C : 0);
      return isHL ? 16 : 8;
    }

    if (group === 1) {
      // BIT b, r
      const zero = (val & (1 << bit)) === 0;
      this.f = (this.f & FLAG_C) | FLAG_H | (zero ? FLAG_Z : 0);
      return isHL ? 12 : 8;
    }

    if (group === 2) {
      // RES b, r
      val &= ~(1 << bit);
      this.writeReg(reg, val);
      return isHL ? 16 : 8;
    }

    // group === 3: SET b, r
    val |= 1 << bit;
    this.writeReg(reg, val);
    return isHL ? 16 : 8;
  }

  public getStateSize(): number {
    return 24;
  }

  public serialize(out: Uint8Array, offset: number): number {
    const view = new DataView(out.buffer, out.byteOffset + offset, 24);
    view.setUint8(0, this.a);
    view.setUint8(1, this.f);
    view.setUint8(2, this.b);
    view.setUint8(3, this.c);
    view.setUint8(4, this.d);
    view.setUint8(5, this.e);
    view.setUint8(6, this.h);
    view.setUint8(7, this.l);
    view.setUint16(8, this.sp, true);
    view.setUint16(10, this.pc, true);
    view.setUint8(12, this.ime ? 1 : 0);
    view.setUint8(13, this.imeScheduled ? 1 : 0);
    view.setUint8(14, this.halted ? 1 : 0);
    view.setUint8(15, this.haltBug ? 1 : 0);
    return offset + 24;
  }

  public deserialize(input: Uint8Array, offset: number): number {
    const view = new DataView(input.buffer, input.byteOffset + offset, 24);
    this.a = view.getUint8(0);
    this.f = view.getUint8(1);
    this.b = view.getUint8(2);
    this.c = view.getUint8(3);
    this.d = view.getUint8(4);
    this.e = view.getUint8(5);
    this.h = view.getUint8(6);
    this.l = view.getUint8(7);
    this.sp = view.getUint16(8, true);
    this.pc = view.getUint16(10, true);
    this.ime = view.getUint8(12) !== 0;
    this.imeScheduled = view.getUint8(13) !== 0;
    this.halted = view.getUint8(14) !== 0;
    this.haltBug = view.getUint8(15) !== 0;
    return offset + 24;
  }
}
