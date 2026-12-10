/**
 * Built-in playable original Game Boy (.gb) homebrew cartridges assembled
 * cleanly into valid 32KB Sharp LR35902 ROM binaries.
 *
 * Users can play these immediately to test controls, audio, save states,
 * and 2-player WebRTC Link Cable connectivity, or load any local .gb ROM.
 */

export interface BuiltinCartridge {
  id: string;
  title: string;
  fileName: string;
  subtitle: string;
  supportsLinkCable: boolean;
  buildRom: () => Uint8Array;
}

/** Minimal 2-pass Sharp LR35902 assembler for crisp, bug-free homebrew ROMs. */
class MiniAsm {
  private rom = new Uint8Array(0x8000);
  private pc = 0x0150;
  private labels = new Map<string, number>();
  private fixups: Array<{ addr: number; label: string; kind: 'abs16' | 'rel8' }> = [];

  public org(addr: number): this {
    this.pc = addr;
    return this;
  }

  public label(name: string): this {
    this.labels.set(name, this.pc);
    return this;
  }

  public db(...bytes: number[]): this {
    for (const b of bytes) {
      this.rom[this.pc++] = b & 0xff;
    }
    return this;
  }

  public dw(val: number): this {
    this.rom[this.pc++] = val & 0xff;
    this.rom[this.pc++] = (val >> 8) & 0xff;
    return this;
  }

  public emit(opcode: number): this {
    this.rom[this.pc++] = opcode & 0xff;
    return this;
  }

  public emit8(opcode: number, imm8: number): this {
    this.rom[this.pc++] = opcode & 0xff;
    this.rom[this.pc++] = imm8 & 0xff;
    return this;
  }

  public emit16(opcode: number, imm16: number): this {
    this.rom[this.pc++] = opcode & 0xff;
    this.rom[this.pc++] = imm16 & 0xff;
    this.rom[this.pc++] = (imm16 >> 8) & 0xff;
    return this;
  }

  public emitLabel16(opcode: number, label: string): this {
    this.rom[this.pc++] = opcode & 0xff;
    this.fixups.push({ addr: this.pc, label, kind: 'abs16' });
    this.pc += 2;
    return this;
  }

  public emitRel8(opcode: number, label: string): this {
    this.rom[this.pc++] = opcode & 0xff;
    this.fixups.push({ addr: this.pc, label, kind: 'rel8' });
    this.pc += 1;
    return this;
  }

  // Mnemonics
  nop = () => this.emit(0x00);
  di = () => this.emit(0xf3);
  ei = () => this.emit(0xfb);
  halt = () => this.emit(0x76);
  ret = () => this.emit(0xc9);
  reti = () => this.emit(0xd9);

  ldA = (n: number) => this.emit8(0x3e, n);
  ldB = (n: number) => this.emit8(0x06, n);
  ldC = (n: number) => this.emit8(0x0e, n);
  ldD = (n: number) => this.emit8(0x16, n);
  ldE = (n: number) => this.emit8(0x1e, n);
  ldBC = (nn: number) => this.emit16(0x01, nn);
  ldDE = (nn: number) => this.emit16(0x11, nn);
  ldHL = (nn: number) => this.emit16(0x21, nn);
  ldHL_label = (lbl: string) => this.emitLabel16(0x21, lbl);
  ldDE_label = (lbl: string) => this.emitLabel16(0x11, lbl);
  ldSP = (nn: number) => this.emit16(0x31, nn);

  ldhWrite = (n: number) => this.emit8(0xe0, n);
  ldhRead = (n: number) => this.emit8(0xf0, n);
  ldAddrA = (nn: number) => this.emit16(0xea, nn);
  ldAAddr = (nn: number) => this.emit16(0xfa, nn);

  ldHLiA = () => this.emit(0x22); // LD (HL+), A
  ldAHLi = () => this.emit(0x2a); // LD A, (HL+)
  ldHLA = () => this.emit(0x77);  // LD (HL), A
  ldAHL = () => this.emit(0x7e);  // LD A, (HL)
  ldDEA = () => this.emit(0x12);  // LD (DE), A
  ldADE = () => this.emit(0x1a);  // LD A, (DE)

  ldBA = () => this.emit(0x47);
  ldCA = () => this.emit(0x4f);
  ldDA = () => this.emit(0x57);
  ldEA = () => this.emit(0x5f);
  ldAB = () => this.emit(0x78);
  ldAC = () => this.emit(0x79);
  ldAD = () => this.emit(0x7a);
  ldAE = () => this.emit(0x7b);

  incA = () => this.emit(0x3c);
  decA = () => this.emit(0x3d);
  incB = () => this.emit(0x04);
  decB = () => this.emit(0x05);
  incC = () => this.emit(0x0c);
  decC = () => this.emit(0x0d);
  incD = () => this.emit(0x14);
  decD = () => this.emit(0x15);
  incE = () => this.emit(0x1c);
  decE = () => this.emit(0x1d);
  incDE = () => this.emit(0x13);
  incHL = () => this.emit(0x23);
  decBC = () => this.emit(0x0b);

  addA = (n: number) => this.emit8(0xc6, n);
  subA = (n: number) => this.emit8(0xd6, n);
  andA = (n: number) => this.emit8(0xe6, n);
  orA = (n: number) => this.emit8(0xf6, n);
  xorA = () => this.emit(0xaf);
  cpA = (n: number) => this.emit8(0xfe, n);
  cpB = () => this.emit(0xb8);
  cpC = () => this.emit(0xb9);
  cpD = () => this.emit(0xba);
  cpE = () => this.emit(0xbb);
  addAB = () => this.emit(0x80);
  addAC = () => this.emit(0x81);
  subB = () => this.emit(0x90);
  subC = () => this.emit(0x91);
  orB = () => this.emit(0xb0);
  orC = () => this.emit(0xb1);
  cpl = () => this.emit(0x2f);
  swapA = () => this.db(0xcb, 0x37);
  srlA = () => this.db(0xcb, 0x3f);
  slaA = () => this.db(0xcb, 0x27);
  addHLDE = () => this.emit(0x19);
  addHLBC = () => this.emit(0x09);

  bitA = (b: number) => this.db(0xcb, 0x47 + b * 8);

  jp = (lbl: string) => this.emitLabel16(0xc3, lbl);
  jpZ = (lbl: string) => this.emitLabel16(0xca, lbl);
  jpNZ = (lbl: string) => this.emitLabel16(0xc2, lbl);
  jpC = (lbl: string) => this.emitLabel16(0xda, lbl);
  jpNC = (lbl: string) => this.emitLabel16(0xd2, lbl);
  call = (lbl: string) => this.emitLabel16(0xcd, lbl);

  jr = (lbl: string) => this.emitRel8(0x18, lbl);
  jrNZ = (lbl: string) => this.emitRel8(0x20, lbl);
  jrZ = (lbl: string) => this.emitRel8(0x28, lbl);
  jrNC = (lbl: string) => this.emitRel8(0x30, lbl);
  jrC = (lbl: string) => this.emitRel8(0x38, lbl);

  pushAF = () => this.emit(0xf5);
  popAF = () => this.emit(0xf1);
  pushBC = () => this.emit(0xc5);
  popBC = () => this.emit(0xc1);
  pushDE = () => this.emit(0xd5);
  popDE = () => this.emit(0xd1);
  pushHL = () => this.emit(0xe5);
  popHL = () => this.emit(0xe1);

  public finalize(title: string): Uint8Array {
    // Entry vector at 0x0100: NOP; JP start
    const savedPc = this.pc;
    this.org(0x0100);
    this.nop();
    this.jp('start');
    this.pc = savedPc;

    // Resolve all fixups
    for (const f of this.fixups) {
      const target = this.labels.get(f.label);
      if (target === undefined) {
        throw new Error(`Unresolved label: ${f.label}`);
      }
      if (f.kind === 'abs16') {
        this.rom[f.addr] = target & 0xff;
        this.rom[f.addr + 1] = (target >> 8) & 0xff;
      } else {
        const diff = target - (f.addr + 1);
        if (diff < -128 || diff > 127) {
          throw new Error(`Relative jump out of range for ${f.label}: ${diff}`);
        }
        this.rom[f.addr] = diff & 0xff;
      }
    }

    // Cartridge header
    const cleanTitle = title.toUpperCase().slice(0, 15);
    for (let i = 0; i < cleanTitle.length; i++) {
      this.rom[0x0134 + i] = cleanTitle.charCodeAt(i);
    }
    this.rom[0x0147] = 0x00; // ROM Only
    this.rom[0x0148] = 0x00; // 32KB
    this.rom[0x0149] = 0x00; // No external RAM

    // Header checksum (0x0134 - 0x014C)
    let chk = 0;
    for (let i = 0x0134; i <= 0x014c; i++) {
      chk = (chk - this.rom[i] - 1) & 0xff;
    }
    this.rom[0x014d] = chk;

    return this.rom;
  }
}

/** Encode an 8x8 tile from 8 strings of '.', '1', '2', '3' (shade 0..3). */
function encodeTile(rows: string[]): number[] {
  const bytes: number[] = [];
  for (let y = 0; y < 8; y++) {
    const r = rows[y] ?? '........';
    let lo = 0;
    let hi = 0;
    for (let x = 0; x < 8; x++) {
      const ch = r[x] ?? '.';
      const v = ch === '3' ? 3 : ch === '2' ? 2 : ch === '1' ? 1 : 0;
      const bit = 7 - x;
      if (v & 1) lo |= 1 << bit;
      if (v & 2) hi |= 1 << bit;
    }
    bytes.push(lo, hi);
  }
  return bytes;
}

const DIGIT_TILES: string[][] = [
  ['.33333..', '33...33.', '33..333.', '33.3.33.', '333..33.', '33...33.', '.33333..', '........'],
  ['..333...', '.3333...', '...33...', '...33...', '...33...', '...33...', '.333333.', '........'],
  ['.33333..', '33...33.', '.....33.', '..3333..', '.33.....', '33......', '3333333.', '........'],
  ['.33333..', '33...33.', '.....33.', '..3333..', '.....33.', '33...33.', '.33333..', '........'],
  ['....33..', '...333..', '..3333..', '.33.33..', '3333333.', '....33..', '....33..', '........'],
  ['3333333.', '33......', '333333..', '.....33.', '.....33.', '33...33.', '.33333..', '........'],
  ['..3333..', '.33.....', '333333..', '33...33.', '33...33.', '33...33.', '.33333..', '........'],
  ['3333333.', '.....33.', '....33..', '...33...', '..33....', '..33....', '..33....', '........'],
  ['.33333..', '33...33.', '33...33.', '.33333..', '33...33.', '33...33.', '.33333..', '........'],
  ['.33333..', '33...33.', '33...33.', '.333333.', '.....33.', '....33..', '.3333...', '........'],
];

/**
 * Cartridge 1: PONG
 * Authentic 2-Player Game Boy Link Cable Paddle Duel.
 * Plays solo vs smart CPU or seamlessly switches P2 to live WebRTC Link Cable peer!
 */
function buildPongRom(): Uint8Array {
  const a = new MiniAsm();

  // WRAM variable layout
  const VAR_P1_Y = 0xc000;
  const VAR_P2_Y = 0xc001;
  const VAR_BALL_X = 0xc002;
  const VAR_BALL_Y = 0xc003;
  const VAR_BALL_VX = 0xc004; // 0x01 or 0xFF
  const VAR_BALL_VY = 0xc005; // 0x01 or 0xFF
  const VAR_SCORE1 = 0xc006;
  const VAR_SCORE2 = 0xc007;
  const VAR_DPAD = 0xc008;
  const VAR_BTN = 0xc009;
  const VAR_FRAME = 0xc00a;
  const VAR_LINKED = 0xc00b; // 1 if peer byte received, 0 if solo CPU
  const VAR_VBLANK = 0xc00c;
  const VAR_LINK_HOLD = 0xc00d; // grace frames before falling back to CPU AI

  // VBlank interrupt vector at 0x0040
  a.org(0x0040);
  a.pushAF();
  a.ldA(1);
  a.ldAddrA(VAR_VBLANK);
  a.popAF();
  a.reti();

  // Main code at 0x0150
  a.org(0x0150);
  a.label('start');
  a.di();
  a.ldSP(0xdffe);

  // Wait for VBlank before turning off LCD
  a.label('wait_vb_init');
  a.ldhRead(0x44);
  a.cpA(144);
  a.jrC('wait_vb_init');

  // Turn LCD off
  a.xorA();
  a.ldhWrite(0x40);

  // Copy tiles into VRAM 0x8000
  a.ldDE_label('tile_data');
  a.ldHL(0x8000);
  a.ldBC(17 * 16); // 17 tiles
  a.label('copy_tiles');
  a.ldADE();
  a.ldHLiA();
  a.incDE();
  a.decBC();
  a.ldAB();
  a.orC();
  a.jrNZ('copy_tiles');

  // Clear BG tile map 0x9800..0x9BFF to tile 0 (blank)
  a.ldHL(0x9800);
  a.ldBC(0x0400);
  a.label('clear_bg');
  a.xorA();
  a.ldHLiA();
  a.decBC();
  a.ldAB();
  a.orC();
  a.jrNZ('clear_bg');

  // Draw top wall (row 2, cols 0..19) using tile 11 (wall)
  a.ldHL(0x9800 + 2 * 32);
  a.ldB(20);
  a.ldA(11);
  a.label('top_wall');
  a.ldHLiA();
  a.decB();
  a.jrNZ('top_wall');

  // Draw bottom wall (row 17, cols 0..19) using tile 11
  a.ldHL(0x9800 + 17 * 32);
  a.ldB(20);
  a.ldA(11);
  a.label('bot_wall');
  a.ldHLiA();
  a.decB();
  a.jrNZ('bot_wall');

  // Draw center dashed net (col 9 & 10, rows 3..16) using tile 12
  a.ldB(14);
  a.ldHL(0x9800 + 3 * 32 + 10);
  a.label('draw_net');
  a.ldA(12);
  a.ldHLA();
  // HL += 32
  a.ldA(32);
  a.addA(0); // preserve
  // Actually use DE=32: add hl, de
  a.ldDE(32);
  a.emit(0x19); // ADD HL, DE
  a.decB();
  a.jrNZ('draw_net');

  // Draw "P1" / "P2" HUD markers at row 0 (tile 15 = link icon, tile 16 = divider)
  a.ldA(15);
  a.ldAddrA(0x9800 + 1 * 32 + 10);

  // Clear OAM (0xFE00..0xFE9F)
  a.ldHL(0xfe00);
  a.ldB(160);
  a.xorA();
  a.label('clear_oam');
  a.ldHLiA();
  a.decB();
  a.jrNZ('clear_oam');

  // Initialize Sound (NR52=0x80, NR50=0x77, NR51=0xFF)
  a.ldA(0x80).ldhWrite(0x26);
  a.ldA(0x77).ldhWrite(0x24);
  a.ldA(0xff).ldhWrite(0x25);

  // Initialize game variables
  a.call('reset_match');

  // Palettes
  a.ldA(0xe4).ldhWrite(0x47); // BGP
  a.ldA(0xe4).ldhWrite(0x48); // OBP0
  a.ldA(0xe4).ldhWrite(0x49); // OBP1

  // Scroll 0
  a.xorA().ldhWrite(0x42).ldhWrite(0x43);

  // Enable LCD (BG on + OBJ on + unsigned tile data 0x8000)
  a.ldA(0x93).ldhWrite(0x40);

  // Enable VBlank interrupt
  a.ldA(0x01).ldhWrite(0xff);
  a.ei();

  // ================= MAIN LOOP =================
  a.label('main_loop');
  a.xorA();
  a.ldAddrA(VAR_VBLANK);
  a.label('wait_frame');
  a.halt();
  a.ldAAddr(VAR_VBLANK);
  a.orA(0);
  a.jrZ('wait_frame');

  // Update score HUD tiles during VBlank
  a.ldAAddr(VAR_SCORE1);
  a.addA(1); // digits are tiles 1..10
  a.ldAddrA(0x9800 + 1 * 32 + 6);

  a.ldAAddr(VAR_SCORE2);
  a.addA(1);
  a.ldAddrA(0x9800 + 1 * 32 + 13);

  // Update link indicator tile (row 1 col 10): tile 15 when linked, tile 16 when solo
  a.ldAAddr(VAR_LINKED);
  a.orA(0);
  a.jrZ('hud_solo');
  a.ldA(15);
  a.jr('hud_write');
  a.label('hud_solo');
  a.ldA(16);
  a.label('hud_write');
  a.ldAddrA(0x9800 + 1 * 32 + 10);

  // Render OAM Sprites during VBlank
  // Paddle 1 (3 stacked 8x8 sprites at X = 16, Y = P1_Y, P1_Y+8, P1_Y+16)
  a.ldAAddr(VAR_P1_Y);
  a.ldB(0);
  a.ldBA(); // B = P1_Y
  a.ldHL(0xfe00);
  a.ldHLA(); a.incHL(); a.ldA(16); a.ldHLiA(); a.ldA(13); a.ldHLiA(); a.xorA(); a.ldHLiA();
  a.ldAB(); a.addA(8);
  a.ldHLiA(); a.ldA(16); a.ldHLiA(); a.ldA(13); a.ldHLiA(); a.xorA(); a.ldHLiA();
  a.ldAB(); a.addA(16);
  a.ldHLiA(); a.ldA(16); a.ldHLiA(); a.ldA(13); a.ldHLiA(); a.xorA(); a.ldHLiA();

  // Paddle 2 (3 stacked 8x8 sprites at X = 152, Y = P2_Y..)
  a.ldAAddr(VAR_P2_Y);
  a.ldBA();
  a.ldHLiA(); a.ldA(152); a.ldHLiA(); a.ldA(13); a.ldHLiA(); a.xorA(); a.ldHLiA();
  a.ldAB(); a.addA(8);
  a.ldHLiA(); a.ldA(152); a.ldHLiA(); a.ldA(13); a.ldHLiA(); a.xorA(); a.ldHLiA();
  a.ldAB(); a.addA(16);
  a.ldHLiA(); a.ldA(152); a.ldHLiA(); a.ldA(13); a.ldHLiA(); a.xorA(); a.ldHLiA();

  // Ball sprite (OAM index 6)
  a.ldAAddr(VAR_BALL_Y); a.ldHLiA();
  a.ldAAddr(VAR_BALL_X); a.ldHLiA();
  a.ldA(14); a.ldHLiA();
  a.xorA(); a.ldHLiA();

  // Frame counter++
  a.ldAAddr(VAR_FRAME);
  a.incA();
  a.ldAddrA(VAR_FRAME);

  // Read Joypad
  // D-Pad (P14=0 -> write 0x20)
  a.ldA(0x20).ldhWrite(0x00);
  a.ldhRead(0x00).ldhRead(0x00);
  a.cpl().andA(0x0f);
  a.ldAddrA(VAR_DPAD);

  // Buttons (P15=0 -> write 0x10)
  a.ldA(0x10).ldhWrite(0x00);
  a.ldhRead(0x00).ldhRead(0x00);
  a.cpl().andA(0x0f);
  a.ldAddrA(VAR_BTN);

  // Check Start (bit 3) to reset match
  a.bitA(3);
  a.jrZ('no_reset');
  a.call('reset_match');
  a.label('no_reset');

  // Move Player 1 paddle (Up = bit 2, Down = bit 3)
  a.ldAAddr(VAR_DPAD);
  a.ldBA();
  a.ldAAddr(VAR_P1_Y);
  // Check Up
  a.ldCA(); // C = P1_Y
  a.ldAB();
  a.bitA(2);
  a.jrZ('p1_check_down');
  a.ldAC();
  a.cpA(42);
  a.jrC('p1_check_down');
  a.subA(2);
  a.ldCA();

  a.label('p1_check_down');
  a.ldAB();
  a.bitA(3);
  a.jrZ('p1_store');
  a.ldAC();
  a.cpA(126);
  a.jrNC('p1_store');
  a.addA(2);
  a.ldCA();

  a.label('p1_store');
  a.ldAC();
  a.ldAddrA(VAR_P1_Y);

  // ---- Serial Link Cable Exchange ----
  // Check SC (0xFF02) bit 7: if a transfer is still in flight, do NOT read SB (which holds our own P1_Y!)
  a.ldhRead(0x02);
  a.bitA(7);
  a.jrNZ('serial_after');

  // Transfer completed! Read peer byte from SB (0xFF01)
  a.ldhRead(0x01);
  a.cpA(0xff);
  a.jrZ('serial_no_peer');
  a.cpA(38);
  a.jrC('serial_no_peer');
  a.cpA(136);
  a.jrNC('serial_no_peer');
  // Valid peer paddle Y received over Link Cable!
  a.ldAddrA(VAR_P2_Y);
  a.ldA(1);
  a.ldAddrA(VAR_LINKED);
  a.ldA(45);
  a.ldAddrA(VAR_LINK_HOLD);
  a.jr('serial_send');

  a.label('serial_no_peer');
  a.ldAAddr(VAR_LINK_HOLD);
  a.orA(0);
  a.jrZ('mark_unlinked');
  a.decA();
  a.ldAddrA(VAR_LINK_HOLD);
  a.jr('serial_send');

  a.label('mark_unlinked');
  a.xorA();
  a.ldAddrA(VAR_LINKED);

  // Start next transfer with our current P1_Y (SB = P1_Y, SC = 0x81)
  a.label('serial_send');
  a.ldAAddr(VAR_P1_Y);
  a.ldhWrite(0x01);
  a.ldA(0x81);
  a.ldhWrite(0x02);

  // If solo (not linked), run fair CPU AI for right paddle; if linked, keep P2 rock-steady
  a.label('serial_after');
  a.ldAAddr(VAR_LINKED);
  a.orA(0);
  a.jrNZ('ball_physics');

  a.ldAAddr(VAR_FRAME);
  a.andA(0x01); // move slightly slower than ball for fair play
  a.jrZ('ball_physics');

  a.ldAAddr(VAR_P2_Y);
  a.addA(10); // paddle center
  a.ldBA();   // B = P2 center
  a.ldAAddr(VAR_BALL_Y);
  a.cpB();
  a.jrZ('ball_physics');
  a.jrC('cpu_up');
  // CPU down
  a.ldAAddr(VAR_P2_Y);
  a.cpA(126);
  a.jrNC('ball_physics');
  a.addA(2);
  a.ldAddrA(VAR_P2_Y);
  a.jr('ball_physics');

  a.label('cpu_up');
  a.ldAAddr(VAR_P2_Y);
  a.cpA(42);
  a.jrC('ball_physics');
  a.subA(2);
  a.ldAddrA(VAR_P2_Y);

  // ---- Ball Physics ----
  a.label('ball_physics');
  // Ball X += VX
  a.ldAAddr(VAR_BALL_VX);
  a.ldBA();
  a.ldAAddr(VAR_BALL_X);
  a.addAB();
  a.ldAddrA(VAR_BALL_X);

  // Ball Y += VY
  a.ldAAddr(VAR_BALL_VY);
  a.ldBA();
  a.ldAAddr(VAR_BALL_Y);
  a.addAB();
  a.ldAddrA(VAR_BALL_Y);

  // Bounce Top wall (Y <= 40)
  a.cpA(41);
  a.jrNC('check_bot_wall');
  a.ldA(1);
  a.ldAddrA(VAR_BALL_VY);
  a.call('sfx_beep_low');
  a.jr('check_p1_hit');

  // Bounce Bottom wall (Y >= 144)
  a.label('check_bot_wall');
  a.cpA(144);
  a.jrC('check_p1_hit');
  a.ldA(0xff);
  a.ldAddrA(VAR_BALL_VY);
  a.call('sfx_beep_low');

  // Check Paddle 1 collision (X <= 24 && X >= 18)
  a.label('check_p1_hit');
  a.ldAAddr(VAR_BALL_X);
  a.cpA(24);
  a.jrNC('check_p2_hit');
  a.cpA(17);
  a.jrC('check_score_p2');
  // Check Y within [P1_Y - 5 .. P1_Y + 25]
  a.ldAAddr(VAR_P1_Y);
  a.subA(5);
  a.ldBA();
  a.ldAAddr(VAR_BALL_Y);
  a.cpB();
  a.jrC('check_score_p2');
  a.ldAAddr(VAR_P1_Y);
  a.addA(26);
  a.ldBA();
  a.ldAAddr(VAR_BALL_Y);
  a.cpB();
  a.jrNC('check_score_p2');
  // Hit P1!
  a.ldA(2); // fast bounce right (or 1)
  a.ldA(1);
  a.ldAddrA(VAR_BALL_VX);
  a.ldA(25);
  a.ldAddrA(VAR_BALL_X);
  a.call('sfx_beep_high');
  a.jp('main_loop');

  // Check Paddle 2 collision (X >= 144 && X <= 152)
  a.label('check_p2_hit');
  a.ldAAddr(VAR_BALL_X);
  a.cpA(144);
  a.jrC('done_ball');
  a.cpA(153);
  a.jrNC('check_score_p1');
  a.ldAAddr(VAR_P2_Y);
  a.subA(5);
  a.ldBA();
  a.ldAAddr(VAR_BALL_Y);
  a.cpB();
  a.jrC('check_score_p1');
  a.ldAAddr(VAR_P2_Y);
  a.addA(26);
  a.ldBA();
  a.ldAAddr(VAR_BALL_Y);
  a.cpB();
  a.jrNC('check_score_p1');
  // Hit P2!
  a.ldA(0xff);
  a.ldAddrA(VAR_BALL_VX);
  a.ldA(143);
  a.ldAddrA(VAR_BALL_X);
  a.call('sfx_beep_high');
  a.jp('main_loop');

  // Score for P2 (ball went past left edge < 10)
  a.label('check_score_p2');
  a.ldAAddr(VAR_BALL_X);
  a.cpA(10);
  a.jrNC('done_ball');
  a.ldAAddr(VAR_SCORE2);
  a.incA();
  a.cpA(10);
  a.jrC('s2_ok');
  a.xorA();
  a.label('s2_ok');
  a.ldAddrA(VAR_SCORE2);
  a.call('sfx_score');
  a.call('serve_ball');
  a.jp('main_loop');

  // Score for P1 (ball went past right edge > 160)
  a.label('check_score_p1');
  a.ldAAddr(VAR_BALL_X);
  a.cpA(160);
  a.jrC('done_ball');
  a.ldAAddr(VAR_SCORE1);
  a.incA();
  a.cpA(10);
  a.jrC('s1_ok');
  a.xorA();
  a.label('s1_ok');
  a.ldAddrA(VAR_SCORE1);
  a.call('sfx_score');
  a.call('serve_ball');

  a.label('done_ball');
  a.jp('main_loop');

  // ---- Subroutines ----
  a.label('reset_match');
  a.xorA();
  a.ldAddrA(VAR_SCORE1);
  a.ldAddrA(VAR_SCORE2);
  a.ldAddrA(VAR_LINKED);
  a.ldAddrA(VAR_LINK_HOLD);
  a.ldA(80);
  a.ldAddrA(VAR_P1_Y);
  a.ldAddrA(VAR_P2_Y);
  a.call('serve_ball');
  a.ret();

  a.label('serve_ball');
  a.ldA(84);
  a.ldAddrA(VAR_BALL_X);
  a.ldA(90);
  a.ldAddrA(VAR_BALL_Y);
  a.ldAAddr(VAR_FRAME);
  a.andA(1);
  a.jrZ('serve_right');
  a.ldA(0xff);
  a.jr('serve_set_vx');
  a.label('serve_right');
  a.ldA(1);
  a.label('serve_set_vx');
  a.ldAddrA(VAR_BALL_VX);
  a.ldA(1);
  a.ldAddrA(VAR_BALL_VY);
  a.ret();

  a.label('sfx_beep_high');
  a.ldA(0x00).ldhWrite(0x10);
  a.ldA(0x82).ldhWrite(0x11);
  a.ldA(0xa2).ldhWrite(0x12);
  a.ldA(0x90).ldhWrite(0x13);
  a.ldA(0xc6).ldhWrite(0x14);
  a.ret();

  a.label('sfx_beep_low');
  a.ldA(0x00).ldhWrite(0x10);
  a.ldA(0x82).ldhWrite(0x11);
  a.ldA(0x82).ldhWrite(0x12);
  a.ldA(0x40).ldhWrite(0x13);
  a.ldA(0xc5).ldhWrite(0x14);
  a.ret();

  a.label('sfx_score');
  a.ldA(0x25).ldhWrite(0x10);
  a.ldA(0x80).ldhWrite(0x11);
  a.ldA(0xc3).ldhWrite(0x12);
  a.ldA(0x20).ldhWrite(0x13);
  a.ldA(0xc6).ldhWrite(0x14);
  a.ret();

  // ---- Tile Graphics (17 tiles x 16 bytes) ----
  a.label('tile_data');
  // Tile 0: Empty background
  a.db(...encodeTile(['........', '........', '........', '........', '........', '........', '........', '........']));
  // Tiles 1..10: Digits 0..9
  for (const d of DIGIT_TILES) {
    a.db(...encodeTile(d));
  }
  // Tile 11: Court wall brick
  a.db(...encodeTile(['33333333', '22222222', '22111122', '22222222', '33333333', '........', '........', '........']));
  // Tile 12: Dashed center net
  a.db(...encodeTile(['...22...', '...22...', '...22...', '........', '........', '...22...', '...22...', '...22...']));
  // Tile 13: Paddle segment
  a.db(...encodeTile(['..3333..', '..3113..', '..3113..', '..3113..', '..3113..', '..3113..', '..3113..', '..3333..']));
  // Tile 14: Ball
  a.db(...encodeTile(['........', '..3333..', '.311233.', '.312233.', '.322333.', '..3333..', '........', '........']));
  // Tile 15: Link Cable Connected emblem
  a.db(...encodeTile(['.333333.', '33....33', '33.33.33', '33333333', '33.33.33', '33....33', '.333333.', '........']));
  // Tile 16: Solo mode emblem (vs CPU dot)
  a.db(...encodeTile(['........', '..2222..', '.2....2.', '.2.22.2.', '.2....2.', '..2222..', '........', '........']));

  return a.finalize('PONG');
}

/**
 * Cartridge 2: SNAKE
 * 2-Player Game Boy Link Cable Snake Arena Duel.
 * Steer with D-Pad to outmaneuver and trap your opponent!
 * Works solo vs smart CPU AI or live 2P over WebRTC Link Cable.
 */
function buildSnakeRom(): Uint8Array {
  const a = new MiniAsm();

  // WRAM Variables
  const VAR_P1_COL = 0xc000;
  const VAR_P1_ROW = 0xc001;
  const VAR_P1_DIR = 0xc002; // 0=R, 1=L, 2=U, 3=D
  const VAR_P1_NDIR = 0xc003;
  const VAR_P2_COL = 0xc004;
  const VAR_P2_ROW = 0xc005;
  const VAR_P2_DIR = 0xc006;
  const VAR_SCORE1 = 0xc007;
  const VAR_SCORE2 = 0xc008;
  const VAR_DPAD = 0xc009;
  const VAR_BTN = 0xc00a;
  const VAR_STEP_CNT = 0xc00b;
  const VAR_LINKED = 0xc00c;
  const VAR_LINK_HOLD = 0xc00d;
  const VAR_RESET_TMR = 0xc00e;
  const VAR_CRASH_TX = 0xc00f; // >0 sends 0xFC crash signal to peer
  const VAR_VBLANK = 0xc010;
  const VAR_NEED_CLEAR = 0xc011;
  const VAR_DRAW1_FLAG = 0xc012;
  const VAR_DRAW1_COL = 0xc013;
  const VAR_DRAW1_ROW = 0xc014;
  const VAR_DRAW2_FLAG = 0xc015;
  const VAR_DRAW2_COL = 0xc016;
  const VAR_DRAW2_ROW = 0xc017;
  const VAR_TMP_COL = 0xc018;
  const VAR_TMP_ROW = 0xc019;
  // Occupancy mirror of 32-col BG map at 0xC100..0xC33F (18 rows x 32 cols)
  const GRID_BASE_HI = 0xc1;

  // VBlank vector
  a.org(0x0040);
  a.pushAF();
  a.ldA(1);
  a.ldAddrA(VAR_VBLANK);
  a.popAF();
  a.reti();

  a.org(0x0150);
  a.label('start');
  a.di();
  a.ldSP(0xdffe);

  a.label('wait_vb_init');
  a.ldhRead(0x44).cpA(144).jrC('wait_vb_init');
  a.xorA().ldhWrite(0x40);

  // Copy 17 tiles to VRAM 0x8000
  a.ldDE_label('tile_data');
  a.ldHL(0x8000);
  a.ldBC(17 * 16);
  a.label('copy_tiles');
  a.ldADE().ldHLiA().incDE().decBC();
  a.ldAB().orC().jrNZ('copy_tiles');

  // Clear entire BG tilemap 0x9800..0x9BFF
  a.ldHL(0x9800);
  a.ldBC(0x0400);
  a.label('clear_bg_all');
  a.xorA().ldHLiA().decBC();
  a.ldAB().orC().jrNZ('clear_bg_all');

  // Draw outer walls in BG (rows 2 & 17, cols 0 & 19)
  a.ldHL(0x9800 + 2 * 32);
  a.ldB(20);
  a.ldA(11);
  a.label('nc_top_w');
  a.ldHLiA().decB().jrNZ('nc_top_w');

  a.ldHL(0x9800 + 17 * 32);
  a.ldB(20);
  a.ldA(11);
  a.label('nc_bot_w');
  a.ldHLiA().decB().jrNZ('nc_bot_w');

  a.ldHL(0x9800 + 2 * 32);
  a.ldB(16);
  a.ldDE(32);
  a.label('nc_side_w');
  a.ldA(11).ldHLA();
  a.pushHL();
  a.ldA(19);
  // HL + 19
  a.pushDE();
  a.ldDE(19);
  a.addHLDE();
  a.ldA(11).ldHLA();
  a.popDE();
  a.popHL();
  a.addHLDE();
  a.decB().jrNZ('nc_side_w');

  // Clear OAM
  a.ldHL(0xfe00);
  a.ldB(160);
  a.xorA();
  a.label('nc_clear_oam');
  a.ldHLiA().decB().jrNZ('nc_clear_oam');

  // Sound init
  a.ldA(0x80).ldhWrite(0x26);
  a.ldA(0x77).ldhWrite(0x24);
  a.ldA(0xff).ldhWrite(0x25);

  // Init match scores & round
  a.xorA();
  a.ldAddrA(VAR_SCORE1);
  a.ldAddrA(VAR_SCORE2);
  a.ldAddrA(VAR_LINKED);
  a.ldAddrA(VAR_LINK_HOLD);
  a.call('reset_round_wram');
  a.call('clear_arena_vram');

  // Palettes & LCD on
  a.ldA(0xe4).ldhWrite(0x47).ldhWrite(0x48).ldhWrite(0x49);
  a.xorA().ldhWrite(0x42).ldhWrite(0x43);
  a.ldA(0x93).ldhWrite(0x40);
  a.ldA(0x01).ldhWrite(0xff);
  a.ei();

  // ================= MAIN LOOP =================
  a.label('main_loop');
  a.xorA().ldAddrA(VAR_VBLANK);
  a.label('wait_vb');
  a.halt();
  a.ldAAddr(VAR_VBLANK).orA(0).jrZ('wait_vb');

  // If round reset requested, briefly turn LCD off during VBlank, clear arena, turn LCD back on
  a.ldAAddr(VAR_NEED_CLEAR).orA(0).jpZ('vblank_hud');
  a.xorA().ldAddrA(VAR_NEED_CLEAR);
  a.ldhWrite(0x40); // LCD off safely in VBlank
  a.call('clear_arena_vram');
  a.ldA(0x93).ldhWrite(0x40); // LCD back on

  // ---- VBlank HUD & Queued Trail Writes ----
  a.label('vblank_hud');
  a.ldAAddr(VAR_SCORE1).addA(1).ldAddrA(0x9800 + 1 * 32 + 5);
  a.ldAAddr(VAR_SCORE2).addA(1).ldAddrA(0x9800 + 1 * 32 + 14);
  a.ldAAddr(VAR_LINKED).orA(0).jrZ('nc_solo_icon');
  a.ldA(15);
  a.jr('nc_put_icon');
  a.label('nc_solo_icon');
  a.ldA(16);
  a.label('nc_put_icon');
  a.ldAddrA(0x9800 + 1 * 32 + 10);

  // Stamp queued P1 trail tile in VRAM
  a.ldAAddr(VAR_DRAW1_FLAG).orA(0).jrZ('chk_draw2');
  a.xorA().ldAddrA(VAR_DRAW1_FLAG);
  a.ldAAddr(VAR_DRAW1_COL).ldBA();
  a.ldAAddr(VAR_DRAW1_ROW).ldCA();
  a.call('calc_vram_hl');
  a.ldA(12).ldHLA();

  // Stamp queued P2 trail tile in VRAM
  a.label('chk_draw2');
  a.ldAAddr(VAR_DRAW2_FLAG).orA(0).jrZ('update_oam');
  a.xorA().ldAddrA(VAR_DRAW2_FLAG);
  a.ldAAddr(VAR_DRAW2_COL).ldBA();
  a.ldAAddr(VAR_DRAW2_ROW).ldCA();
  a.call('calc_vram_hl');
  a.ldA(13).ldHLA();

  // ---- Update OAM Sprites ----
  a.label('update_oam');
  a.ldHL(0xfe00);
  // Sprite 0: P1 Cycle (Y = row*8 + 16, X = col*8 + 8)
  a.ldAAddr(VAR_P1_ROW).slaA().slaA().slaA().addA(16).ldHLiA();
  a.ldAAddr(VAR_P1_COL).slaA().slaA().slaA().addA(8).ldHLiA();
  a.ldA(14).ldHLiA();
  a.xorA().ldHLiA();
  // Sprite 1: P2 Cycle (X-flipped)
  a.ldAAddr(VAR_P2_ROW).slaA().slaA().slaA().addA(16).ldHLiA();
  a.ldAAddr(VAR_P2_COL).slaA().slaA().slaA().addA(8).ldHLiA();
  a.ldA(14).ldHLiA();
  a.ldA(0x20).ldHLiA();

  // ---- Read Joypad ----
  a.ldA(0x20).ldhWrite(0x00);
  a.ldhRead(0x00).ldhRead(0x00).cpl().andA(0x0f).ldAddrA(VAR_DPAD);
  a.ldA(0x10).ldhWrite(0x00);
  a.ldhRead(0x00).ldhRead(0x00).cpl().andA(0x0f).ldAddrA(VAR_BTN);

  // Start resets scores & round
  a.bitA(3).jrZ('chk_dpad_steer');
  a.xorA().ldAddrA(VAR_SCORE1).ldAddrA(VAR_SCORE2);
  a.call('reset_round_wram');
  a.ldA(1).ldAddrA(VAR_NEED_CLEAR);
  a.jp('main_loop');

  // Update P1 next direction (blocking 180-degree self-reversal)
  a.label('chk_dpad_steer');
  a.ldAAddr(VAR_DPAD).ldBA(); // B = dpad
  a.ldAAddr(VAR_P1_DIR).ldCA(); // C = current dir

  // Right (bit 0) allowed if current dir != 1 (Left)
  a.ldAB().bitA(0).jrZ('steer_left');
  a.ldAC().cpA(1).jrZ('steer_left');
  a.xorA().ldAddrA(VAR_P1_NDIR);
  a.jr('steer_done');

  a.label('steer_left');
  a.ldAB().bitA(1).jrZ('steer_up');
  a.ldAC().cpA(0).jrZ('steer_up');
  a.ldA(1).ldAddrA(VAR_P1_NDIR);
  a.jr('steer_done');

  a.label('steer_up');
  a.ldAB().bitA(2).jrZ('steer_down');
  a.ldAC().cpA(3).jrZ('steer_down');
  a.ldA(2).ldAddrA(VAR_P1_NDIR);
  a.jr('steer_done');

  a.label('steer_down');
  a.ldAB().bitA(3).jrZ('steer_done');
  a.ldAC().cpA(2).jrZ('steer_done');
  a.ldA(3).ldAddrA(VAR_P1_NDIR);

  a.label('steer_done');

  // ---- Non-Blocking Link Cable Serial Exchange (bit 7 of SC checked first) ----
  a.ldhRead(0x02);
  a.bitA(7);
  a.jpNZ('nc_serial_busy');

  // Read completed peer byte
  a.ldhRead(0x01);
  a.cpA(0xff).jpZ('nc_serial_unlinked');

  // Valid peer byte arrived!
  a.ldBA(); // save received byte in B
  a.ldA(1).ldAddrA(VAR_LINKED);
  a.ldA(90).ldAddrA(VAR_LINK_HOLD);

  // Check if peer crashed (0xFC)
  a.ldAB().cpA(0xfc).jrNZ('nc_peer_pos');
  a.ldAAddr(VAR_RESET_TMR).orA(0).jpNZ('nc_start_next_tx');
  // Peer crashed -> P1 scores!
  a.ldAAddr(VAR_SCORE1).incA().cpA(10).jrC('nc_s1_ok');
  a.xorA();
  a.label('nc_s1_ok');
  a.ldAddrA(VAR_SCORE1);
  a.call('sfx_win');
  a.ldA(42).ldAddrA(VAR_RESET_TMR);
  a.jp('nc_start_next_tx');

  // Decode peer cell index 0..251 -> row = 3 + (B / 18), col = 1 + (B % 18)
  a.label('nc_peer_pos');
  a.ldAB().cpA(252).jpNC('nc_start_next_tx');
  a.ldC(0); // quotient = row offset
  a.label('nc_div18');
  a.cpA(18).jrC('nc_div18_done');
  a.subA(18).incC().jr('nc_div18');
  a.label('nc_div18_done');
  // A = peer_col - 1 (0..17), mirror -> p2_col = 18 - A (1..18)
  a.ldBA();
  a.ldA(18).subB();
  a.ldAddrA(VAR_TMP_COL);
  // row = C + 3
  a.ldAC().addA(3);
  a.ldAddrA(VAR_TMP_ROW);

  // If peer moved to a new cell (and not mid-reset), stamp P2 trail & update pos
  a.ldAAddr(VAR_RESET_TMR).orA(0).jpNZ('nc_start_next_tx');
  a.ldAAddr(VAR_P2_COL).ldBA();
  a.ldAAddr(VAR_TMP_COL).cpB().jrNZ('nc_p2_moved');
  a.ldAAddr(VAR_P2_ROW).ldBA();
  a.ldAAddr(VAR_TMP_ROW).cpB().jpZ('nc_start_next_tx');

  a.label('nc_p2_moved');
  // Mark old P2 cell as trail in WRAM & VRAM queue
  a.ldAAddr(VAR_P2_COL).ldAddrA(VAR_DRAW2_COL).ldBA();
  a.ldAAddr(VAR_P2_ROW).ldAddrA(VAR_DRAW2_ROW).ldCA();
  a.ldA(1).ldAddrA(VAR_DRAW2_FLAG);
  a.call('calc_grid_hl');
  a.ldA(2).ldHLA();
  // Move P2 to new cell and mark occupied
  a.ldAAddr(VAR_TMP_COL).ldAddrA(VAR_P2_COL).ldBA();
  a.ldAAddr(VAR_TMP_ROW).ldAddrA(VAR_P2_ROW).ldCA();
  a.call('calc_grid_hl');
  a.ldA(2).ldHLA();
  a.jp('nc_start_next_tx');

  a.label('nc_serial_unlinked');
  a.ldAAddr(VAR_LINK_HOLD).orA(0).jrZ('nc_mark_solo');
  a.decA().ldAddrA(VAR_LINK_HOLD);
  a.jr('nc_start_next_tx');
  a.label('nc_mark_solo');
  a.xorA().ldAddrA(VAR_LINKED);

  // Start next outgoing serial byte: 0xFC if crashed, else (P1_ROW-3)*18 + (P1_COL-1)
  a.label('nc_start_next_tx');
  a.ldAAddr(VAR_CRASH_TX).orA(0).jrZ('nc_pack_pos');
  a.decA().ldAddrA(VAR_CRASH_TX);
  a.ldA(0xfc);
  a.jr('nc_emit_sb');

  a.label('nc_pack_pos');
  a.ldAAddr(VAR_P1_ROW).subA(3).ldBA(); // B = row-3
  a.xorA();
  a.label('nc_mul18');
  a.ldCA();
  a.ldAB().orA(0).jrZ('nc_mul18_done');
  a.decB();
  a.ldAC().addA(18);
  a.jr('nc_mul18');
  a.label('nc_mul18_done');
  a.ldAAddr(VAR_P1_COL).decA().addAC();

  a.label('nc_emit_sb');
  a.ldhWrite(0x01);
  a.ldA(0x81).ldhWrite(0x02);

  a.label('nc_serial_busy');

  // ---- Round Reset Countdown ----
  a.ldAAddr(VAR_RESET_TMR).orA(0).jrZ('nc_step_game');
  a.decA().ldAddrA(VAR_RESET_TMR);
  a.orA(0).jpNZ('main_loop');
  a.call('reset_round_wram');
  a.ldA(1).ldAddrA(VAR_NEED_CLEAR);
  a.jp('main_loop');

  // ---- Step Cycles Every 8 Frames (~7.5 cells/sec) ----
  a.label('nc_step_game');
  a.ldAAddr(VAR_STEP_CNT).incA().ldAddrA(VAR_STEP_CNT);
  a.cpA(8).jpC('main_loop');
  a.xorA().ldAddrA(VAR_STEP_CNT);

  // Commit P1 direction & leave trail on current cell
  a.ldAAddr(VAR_P1_NDIR).ldAddrA(VAR_P1_DIR);
  a.ldAAddr(VAR_P1_COL).ldAddrA(VAR_DRAW1_COL).ldBA();
  a.ldAAddr(VAR_P1_ROW).ldAddrA(VAR_DRAW1_ROW).ldCA();
  a.ldA(1).ldAddrA(VAR_DRAW1_FLAG);
  a.call('calc_grid_hl');
  a.ldA(1).ldHLA();

  // Compute next P1 (B=col, C=row)
  a.ldAAddr(VAR_P1_COL).ldBA();
  a.ldAAddr(VAR_P1_ROW).ldCA();
  a.ldAAddr(VAR_P1_DIR);
  a.call('step_dir_bc');
  a.ldAB().ldAddrA(VAR_P1_COL);
  a.ldAC().ldAddrA(VAR_P1_ROW);

  // Check collision in WRAM grid
  a.call('calc_grid_hl');
  a.ldAHL().orA(0).jrZ('nc_p1_alive');

  // P1 crashed!
  a.ldAAddr(VAR_SCORE2).incA().cpA(10).jrC('nc_s2_ok');
  a.xorA();
  a.label('nc_s2_ok');
  a.ldAddrA(VAR_SCORE2);
  a.ldA(3).ldAddrA(VAR_CRASH_TX);
  a.ldA(42).ldAddrA(VAR_RESET_TMR);
  a.call('sfx_crash');
  a.jp('main_loop');

  a.label('nc_p1_alive');
  a.ldA(1).ldHLA();
  a.call('sfx_tick');

  // ---- Solo CPU AI for P2 when not linked ----
  a.ldAAddr(VAR_LINKED).orA(0).jpNZ('main_loop');

  // Leave P2 trail on current cell
  a.ldAAddr(VAR_P2_COL).ldAddrA(VAR_DRAW2_COL).ldBA();
  a.ldAAddr(VAR_P2_ROW).ldAddrA(VAR_DRAW2_ROW).ldCA();
  a.ldA(1).ldAddrA(VAR_DRAW2_FLAG);
  a.call('calc_grid_hl');
  a.ldA(2).ldHLA();

  // Try current P2 dir first; if blocked try all 4 dirs (0,1,2,3)
  a.ldAAddr(VAR_P2_COL).ldBA();
  a.ldAAddr(VAR_P2_ROW).ldCA();
  a.ldAAddr(VAR_P2_DIR);
  a.call('step_dir_bc');
  a.call('calc_grid_hl');
  a.ldAHL().orA(0).jrZ('nc_ai_commit');

  // Scan dirs D=0..3 for a free cell
  a.ldD(0);
  a.label('nc_ai_scan');
  a.ldAAddr(VAR_P2_COL).ldBA();
  a.ldAAddr(VAR_P2_ROW).ldCA();
  a.ldAD();
  a.call('step_dir_bc');
  a.call('calc_grid_hl');
  a.ldAHL().orA(0).jrZ('nc_ai_found');
  a.incD();
  a.ldAD().cpA(4).jrC('nc_ai_scan');

  // CPU boxed in -> CPU crashed -> P1 scores!
  a.ldAAddr(VAR_SCORE1).incA().cpA(10).jrC('nc_ai_s1_ok');
  a.xorA();
  a.label('nc_ai_s1_ok');
  a.ldAddrA(VAR_SCORE1);
  a.ldA(42).ldAddrA(VAR_RESET_TMR);
  a.call('sfx_win');
  a.jp('main_loop');

  a.label('nc_ai_found');
  a.ldAD().ldAddrA(VAR_P2_DIR);

  a.label('nc_ai_commit');
  a.ldAB().ldAddrA(VAR_P2_COL);
  a.ldAC().ldAddrA(VAR_P2_ROW);
  a.call('calc_grid_hl');
  a.ldA(2).ldHLA();
  a.jp('main_loop');

  // ================= SUBROUTINES =================
  // Input: A = dir (0=R,1=L,2=U,3=D), B = col, C = row -> Output: B, C updated
  a.label('step_dir_bc');
  a.cpA(0).jrNZ('sd_chk1');
  a.incB().ret();
  a.label('sd_chk1');
  a.cpA(1).jrNZ('sd_chk2');
  a.decB().ret();
  a.label('sd_chk2');
  a.cpA(2).jrNZ('sd_chk3');
  a.decC().ret();
  a.label('sd_chk3');
  a.incC().ret();

  // Input: B = col (0..19), C = row (0..17) -> Output: HL = 0xC100 + row*32 + col (preserves B, C)
  a.label('calc_grid_hl');
  a.pushBC();
  a.ldHL(GRID_BASE_HI << 8);
  a.ldDE(32);
  a.label('cg_row_loop');
  a.ldAC().orA(0).jrZ('cg_add_col');
  a.addHLDE();
  a.decC();
  a.jr('cg_row_loop');
  a.label('cg_add_col');
  a.ldD(0).ldE(0);
  a.ldAB().ldEA();
  a.addHLDE();
  a.popBC();
  a.ret();

  // Input: B = col, C = row -> Output: HL = 0x9800 + row*32 + col (preserves B, C)
  a.label('calc_vram_hl');
  a.pushBC();
  a.ldHL(0x9800);
  a.ldDE(32);
  a.label('cv_row_loop');
  a.ldAC().orA(0).jrZ('cv_add_col');
  a.addHLDE();
  a.decC();
  a.jr('cv_row_loop');
  a.label('cv_add_col');
  a.ldD(0);
  a.ldAB().ldEA();
  a.addHLDE();
  a.popBC();
  a.ret();

  // Reset WRAM occupancy grid (walls = 3, interior = 0) & starting cycle positions
  a.label('reset_round_wram');
  a.ldHL(GRID_BASE_HI << 8);
  a.ldBC(18 * 32);
  a.label('rr_zero');
  a.xorA().ldHLiA().decBC();
  a.ldAB().orC().jrNZ('rr_zero');

  // Mark top/bottom walls (rows 2 & 17)
  a.ldHL((GRID_BASE_HI << 8) + 2 * 32);
  a.ldB(20).ldA(3);
  a.label('rr_top');
  a.ldHLiA().decB().jrNZ('rr_top');

  a.ldHL((GRID_BASE_HI << 8) + 17 * 32);
  a.ldB(20).ldA(3);
  a.label('rr_bot');
  a.ldHLiA().decB().jrNZ('rr_bot');

  // Mark left/right walls (cols 0 & 19, rows 2..17)
  a.ldHL((GRID_BASE_HI << 8) + 2 * 32);
  a.ldB(16);
  a.ldDE(32);
  a.label('rr_sides');
  a.ldA(3).ldHLA();
  a.pushHL();
  a.pushDE();
  a.ldDE(19);
  a.addHLDE();
  a.ldA(3).ldHLA();
  a.popDE();
  a.popHL();
  a.addHLDE();
  a.decB().jrNZ('rr_sides');

  // Starting positions
  a.ldA(3).ldAddrA(VAR_P1_COL);
  a.ldA(9).ldAddrA(VAR_P1_ROW);
  a.xorA().ldAddrA(VAR_P1_DIR).ldAddrA(VAR_P1_NDIR);
  a.ldA(16).ldAddrA(VAR_P2_COL);
  a.ldA(9).ldAddrA(VAR_P2_ROW);
  a.ldA(1).ldAddrA(VAR_P2_DIR);
  a.xorA().ldAddrA(VAR_STEP_CNT).ldAddrA(VAR_RESET_TMR).ldAddrA(VAR_CRASH_TX);
  a.ldAddrA(VAR_DRAW1_FLAG).ldAddrA(VAR_DRAW2_FLAG);

  // Mark starting cells occupied
  a.ldB(3).ldC(9).call('calc_grid_hl').ldA(1).ldHLA();
  a.ldB(16).ldC(9).call('calc_grid_hl').ldA(2).ldHLA();
  a.ret();

  // Clear interior BG VRAM rows 3..16, cols 1..18 (called with LCD off)
  a.label('clear_arena_vram');
  a.ldC(3);
  a.label('ca_row');
  a.ldB(1);
  a.call('calc_vram_hl');
  a.ldD(18);
  a.xorA();
  a.label('ca_col');
  a.ldHLiA().decD().jrNZ('ca_col');
  a.incC();
  a.ldAC().cpA(17).jrC('ca_row');
  a.ret();

  a.label('sfx_tick');
  a.ldA(0x00).ldhWrite(0x10);
  a.ldA(0x41).ldhWrite(0x11);
  a.ldA(0x41).ldhWrite(0x12);
  a.ldA(0xc0).ldhWrite(0x13);
  a.ldA(0xc6).ldhWrite(0x14);
  a.ret();

  a.label('sfx_win');
  a.ldA(0x26).ldhWrite(0x10);
  a.ldA(0x80).ldhWrite(0x11);
  a.ldA(0xc3).ldhWrite(0x12);
  a.ldA(0x50).ldhWrite(0x13);
  a.ldA(0xc6).ldhWrite(0x14);
  a.ret();

  a.label('sfx_crash');
  a.ldA(0x00).ldhWrite(0x20);
  a.ldA(0xe3).ldhWrite(0x21);
  a.ldA(0x54).ldhWrite(0x22);
  a.ldA(0x80).ldhWrite(0x23);
  a.ret();

  // ---- Tile Graphics (17 tiles) ----
  a.label('tile_data');
  // 0: Empty floor
  a.db(...encodeTile(['........', '........', '........', '........', '........', '........', '........', '........']));
  // 1..10: Digits 0..9
  for (const d of DIGIT_TILES) {
    a.db(...encodeTile(d));
  }
  // 11: Arena steel wall brick
  a.db(...encodeTile(['33333333', '32222223', '32111123', '32122123', '32122123', '32111123', '32222223', '33333333']));
  // 12: P1 Light-Cycle solid neon trail
  a.db(...encodeTile(['.333333.', '33111133', '31122113', '31222213', '31222213', '31122113', '33111133', '.333333.']));
  // 13: P2 Light-Cycle striped neon trail
  a.db(...encodeTile(['.222222.', '22333322', '23111132', '23133132', '23133132', '23111132', '22333322', '.222222.']));
  // 14: Light-Cycle Head Sprite
  a.db(...encodeTile(['..3333..', '.331133.', '33111133', '31133113', '31133113', '33111133', '.331133.', '..3333..']));
  // 15: Link Connected icon
  a.db(...encodeTile(['.333333.', '33....33', '33.33.33', '33333333', '33.33.33', '33....33', '.333333.', '........']));
  // 16: Solo icon
  a.db(...encodeTile(['........', '..2222..', '.2....2.', '.2.22.2.', '.2....2.', '..2222..', '........', '........']));

  return a.finalize('SNAKE');
}

/**
 * Cartridge 3: TANK DUEL
 * Full-Map 2-Player Game Boy Link Cable Tank Battle Arena.
 * - Roam the entire map freely in all 4 directions to flank and hunt your opponent!
 * - Destructible brick blocks hide 3 power-ups:
 *     [R] Long-Range Sniper: unlocks full-map long-range cannon shots (default shots are short-range!)
 *     [B] Bomb Crate: +2 timed/proximity Bombs that blast 3x3 blocks and kill enemies
 *     [G] Sticky Glue: +2 Glue Traps that freeze enemies solid for 3 seconds!
 * - Controls: D-Pad = drive/aim, A = shoot cannon, B = drop Bomb or Sticky Glue,
 *             SELECT = switch between Bomb & Glue, START = reset match.
 * - Works solo vs smart CPU Tank or live 2P over WebRTC Link Cable.
 */
function buildTankDuelRom(): Uint8Array {
  const a = new MiniAsm();

  // WRAM Layout (0xC000..0xC05F)
  const VAR_P1_X = 0xc000;
  const VAR_P1_Y = 0xc001;
  const VAR_P1_DIR = 0xc002; // 0=R, 1=L, 2=U, 3=D
  const VAR_P1_RANGE = 0xc003; // Long-range sniper timer (>0 = full-map shots)
  const VAR_P1_BOMBS = 0xc004; // 0..9
  const VAR_P1_GLUE = 0xc005; // 0..9
  const VAR_P1_GADGET = 0xc006; // 0=Bomb, 1=Glue
  const VAR_P1_FREEZE = 0xc007; // 180 = 3.0s frozen in sticky glue

  const VAR_P2_X = 0xc008;
  const VAR_P2_Y = 0xc009;
  const VAR_P2_DIR = 0xc00a;
  const VAR_P2_RANGE = 0xc00b;
  const VAR_P2_FREEZE = 0xc00c; // 180 = 3.0s frozen in sticky glue

  const VAR_B1_ACT = 0xc010; // 0=off, 1=short-range, 2=long-range
  const VAR_B1_X = 0xc011;
  const VAR_B1_Y = 0xc012;
  const VAR_B1_DIR = 0xc013;
  const VAR_B1_LIFE = 0xc014;

  const VAR_B2_ACT = 0xc015;
  const VAR_B2_X = 0xc016;
  const VAR_B2_Y = 0xc017;
  const VAR_B2_DIR = 0xc018;
  const VAR_B2_LIFE = 0xc019;

  const VAR_M1_ACT = 0xc01a; // 0=off, 1=armed bomb, 2=exploding
  const VAR_M1_X = 0xc01b;
  const VAR_M1_Y = 0xc01c;
  const VAR_M1_TMR = 0xc01d;

  const VAR_M2_ACT = 0xc01e;
  const VAR_M2_X = 0xc01f;
  const VAR_M2_Y = 0xc020;
  const VAR_M2_TMR = 0xc021;

  const VAR_SCORE1 = 0xc022;
  const VAR_SCORE2 = 0xc023;
  const VAR_DPAD = 0xc024;
  const VAR_BTN = 0xc025;
  const VAR_PREV_BTN = 0xc026;
  const VAR_NEW_BTN = 0xc027;
  const VAR_FRAME = 0xc028;
  const VAR_VBLANK = 0xc029;
  const VAR_LINKED = 0xc02a;
  const VAR_LINK_HOLD = 0xc02b;
  const VAR_TX_PHASE = 0xc02c;
  const VAR_TX_EVENT = 0xc02d;
  const VAR_TX_DEAD_CNT = 0xc02e;
  const VAR_AI_CD = 0xc02f;
  const VAR_AI_DIR_TMR = 0xc030;
  const VAR_AI_GAD_CD = 0xc031;
  const VAR_DIRTY_CNT = 0xc032;
  const VAR_REDRAW_STAGE = 0xc033;
  const VAR_TMP_X = 0xc034;
  const VAR_TMP_Y = 0xc035;
  const VAR_TMP_COL = 0xc036;
  const VAR_TMP_ROW = 0xc037;
  const VAR_TMP_VAL = 0xc038;
  const VAR_ROUND_WAIT = 0xc039;
  const VAR_DEAD_ACK = 0xc03a; // Debounce peer 0xC3 death burst
  const VAR_BOMB_OWNER = 0xc03b;

  const DIRTY_QUEUE = 0xc100; // 16 entries * 3 bytes [offLo, offHi, tile]
  const MAP_BASE = 0xc200; // 18 rows * 32 bytes stride

  // Tile indices (32 tiles total)
  const T_EMPTY = 0;
  const T_WALL = 11;
  const T_BRICK = 12;
  const T_BRICK_RNG = 13;
  const T_BRICK_BMB = 14;
  const T_BRICK_GLU = 15;
  const T_PU_RANGE = 16;
  const T_PU_BOMB = 17;
  const T_PU_GLUE = 18;
  const T_GLUE_P1 = 19;
  const T_GLUE_P2 = 20;
  const T_TANK_H = 21;
  const T_TANK_V = 22;
  const T_SHELL = 23;
  const T_SNIPER = 24;
  const T_BOMB = 25;
  const T_BOMB_LIT = 26;
  const T_BOOM = 27;
  const T_LINK = 28;
  const T_SOLO = 29;
  const T_SEL = 30;
  const T_GLUE_FX = 31;
  const TOTAL_TILES = 32;

  // Symmetrical 18-col x 14-row interior arena template (rows 3..16, cols 1..18)
  const ARENA_ROWS: string[] = [
    '..#...B....B...#..', // row 3
    '.#W#...#..#...#W#.', // row 4
    '....G..#..#..G....', // row 5
    '.#..#..R..R..#..#.', // row 6
    '..#............#..', // row 7
    '....#..#..#..#....', // row 8
    '......B....B......', // row 9 (P1 at col 2, P2 at col 17)
    '....#..#..#..#....', // row 10
    '..#............#..', // row 11
    '.#..#..G..G..#..#.', // row 12
    '....B..#..#..B....', // row 13
    '.#W#...#..#...#W#.', // row 14
    '..#...R....R...#..', // row 15
    '..................', // row 16
  ];

  // VBlank vector
  a.org(0x0040);
  a.pushAF();
  a.ldA(1).ldAddrA(VAR_VBLANK);
  a.popAF();
  a.reti();

  a.org(0x0150);
  a.label('start');
  a.di();
  a.ldSP(0xdffe);

  a.label('wait_vb_init');
  a.ldhRead(0x44).cpA(144).jrC('wait_vb_init');
  a.xorA().ldhWrite(0x40);

  // Copy 32 tiles into VRAM 0x8000
  a.ldDE_label('tile_data');
  a.ldHL(0x8000);
  a.ldBC(TOTAL_TILES * 16);
  a.label('td_copy_tiles');
  a.ldADE().ldHLiA().incDE().decBC();
  a.ldAB().orC().jrNZ('td_copy_tiles');

  // Clear BG VRAM 0x9800..0x9BFF
  a.ldHL(0x9800);
  a.ldBC(0x0400);
  a.label('td_clear_bg');
  a.xorA().ldHLiA().decBC();
  a.ldAB().orC().jrNZ('td_clear_bg');

  // Clear OAM
  a.ldHL(0xfe00);
  a.ldB(160).xorA();
  a.label('td_clear_oam');
  a.ldHLiA().decB().jrNZ('td_clear_oam');

  // Sound init
  a.ldA(0x80).ldhWrite(0x26);
  a.ldA(0x77).ldhWrite(0x24);
  a.ldA(0xff).ldhWrite(0x25);

  // Draw outer walls in VRAM (row 2, row 17, col 0, col 19)
  a.ldHL(0x9800 + 2 * 32);
  a.ldB(20).ldA(T_WALL);
  a.label('td_top_w');
  a.ldHLiA().decB().jrNZ('td_top_w');

  a.ldHL(0x9800 + 17 * 32);
  a.ldB(20).ldA(T_WALL);
  a.label('td_bot_w');
  a.ldHLiA().decB().jrNZ('td_bot_w');

  a.ldHL(0x9800 + 2 * 32);
  a.ldB(16).ldDE(32);
  a.label('td_side_w');
  a.ldA(T_WALL).ldHLA();
  a.pushHL().pushDE().ldDE(19).addHLDE().ldA(T_WALL).ldHLA().popDE().popHL();
  a.addHLDE().decB().jrNZ('td_side_w');

  // Static HUD icons on Row 1: col 4 = Bomb, col 8 = Glue
  a.ldA(T_PU_BOMB).ldAddrA(0x9800 + 1 * 32 + 4);
  a.ldA(T_PU_GLUE).ldAddrA(0x9800 + 1 * 32 + 8);

  // Initialize match, populate WRAM map, and copy full arena into VRAM while LCD is off
  a.call('reset_match');
  a.call('copy_map_rows_3_to_9');
  a.call('copy_map_rows_10_to_16');
  a.xorA().ldAddrA(VAR_REDRAW_STAGE);

  // Palettes & LCD ON
  a.ldA(0xe4).ldhWrite(0x47).ldhWrite(0x48);
  a.ldA(0xd2).ldhWrite(0x49); // OBP1 inverted/highlighted palette for frozen/sniper feedback
  a.xorA().ldhWrite(0x42).ldhWrite(0x43);
  a.ldA(0x93).ldhWrite(0x40);
  a.ldA(0x01).ldhWrite(0xff);
  a.ei();

  // ================= MAIN LOOP =================
  a.label('main_loop');
  a.xorA().ldAddrA(VAR_VBLANK);
  a.label('wait_vb');
  a.halt();
  a.ldAAddr(VAR_VBLANK).orA(0).jrZ('wait_vb');

  // ---- VBlank VRAM Updates ----
  // 1. Staged full-arena redraw after round reset
  a.ldAAddr(VAR_REDRAW_STAGE);
  a.cpA(2).jrZ('vb_stage2');
  a.cpA(1).jrZ('vb_stage1');
  a.jr('vb_flush_dirty');

  a.label('vb_stage2');
  a.call('copy_map_rows_3_to_9');
  a.ldA(1).ldAddrA(VAR_REDRAW_STAGE);
  a.jr('vb_hud');

  a.label('vb_stage1');
  a.call('copy_map_rows_10_to_16');
  a.xorA().ldAddrA(VAR_REDRAW_STAGE);
  a.jr('vb_hud');

  // 2. Incremental dirty-tile flush (bricks broken, power-ups spawned/picked up, glue placed)
  a.label('vb_flush_dirty');
  a.ldAAddr(VAR_DIRTY_CNT).orA(0).jrZ('vb_hud');
  a.ldBA();
  a.xorA().ldAddrA(VAR_DIRTY_CNT);
  a.ldHL(DIRTY_QUEUE);
  a.label('vb_dirty_loop');
  a.ldAHLi().ldEA();
  a.ldAHLi().ldDA();
  a.ldAHLi(); // A = tile
  a.pushHL();
  a.ldHL(0x9800);
  a.addHLDE();
  a.ldHLA();
  a.popHL();
  a.decB().jrNZ('vb_dirty_loop');

  // 3. Top HUD (Row 1)
  a.label('vb_hud');
  a.ldAAddr(VAR_SCORE1).addA(1).ldAddrA(0x9800 + 1 * 32 + 1);
  a.ldAAddr(VAR_P1_BOMBS).addA(1).ldAddrA(0x9800 + 1 * 32 + 5);
  a.ldAAddr(VAR_P1_GLUE).addA(1).ldAddrA(0x9800 + 1 * 32 + 9);
  a.ldAAddr(VAR_SCORE2).addA(1).ldAddrA(0x9800 + 1 * 32 + 18);

  // Selected gadget indicator '>' at col 3 (Bomb) or col 7 (Glue)
  a.ldAAddr(VAR_P1_GADGET).orA(0).jrNZ('hud_sel_glue');
  a.ldA(T_SEL).ldAddrA(0x9800 + 1 * 32 + 3);
  a.xorA().ldAddrA(0x9800 + 1 * 32 + 7);
  a.jr('hud_rng_chk');
  a.label('hud_sel_glue');
  a.xorA().ldAddrA(0x9800 + 1 * 32 + 3);
  a.ldA(T_SEL).ldAddrA(0x9800 + 1 * 32 + 7);

  // Long-range Sniper icon at col 11 when active
  a.label('hud_rng_chk');
  a.ldAAddr(VAR_P1_RANGE).orA(0).jrZ('hud_rng_off');
  a.ldA(T_PU_RANGE).ldAddrA(0x9800 + 1 * 32 + 11);
  a.jr('hud_link_chk');
  a.label('hud_rng_off');
  a.xorA().ldAddrA(0x9800 + 1 * 32 + 11);

  // Link / Solo icon at col 14
  a.label('hud_link_chk');
  a.ldAAddr(VAR_LINKED).orA(0).jrZ('hud_solo_ic');
  a.ldA(T_LINK);
  a.jr('hud_put_ic');
  a.label('hud_solo_ic');
  a.ldA(T_SOLO);
  a.label('hud_put_ic');
  a.ldAddrA(0x9800 + 1 * 32 + 14);

  // ---- Update OAM Sprites (8 sprites) ----
  a.ldHL(0xfe00);
  // Sprite 0: P1 Tank
  a.ldAAddr(VAR_P1_Y).ldHLiA();
  a.ldAAddr(VAR_P1_X).ldHLiA();
  a.ldAAddr(VAR_P1_DIR).call('emit_tank_tile_attr');

  // Sprite 1: P2 Tank
  a.ldAAddr(VAR_P2_Y).ldHLiA();
  a.ldAAddr(VAR_P2_X).ldHLiA();
  a.ldAAddr(VAR_P2_DIR).call('emit_tank_tile_attr');

  // Sprite 2: P1 Shell
  a.ldAAddr(VAR_B1_ACT).orA(0).jrZ('oam_hide_b1');
  a.ldBA();
  a.ldAAddr(VAR_B1_Y).ldHLiA();
  a.ldAAddr(VAR_B1_X).ldHLiA();
  a.ldAB().cpA(2).jrZ('oam_b1_sniper');
  a.ldA(T_SHELL).ldHLiA();
  a.xorA().ldHLiA();
  a.jr('oam_b2');
  a.label('oam_b1_sniper');
  a.ldA(T_SNIPER).ldHLiA();
  a.ldA(0x10).ldHLiA();
  a.jr('oam_b2');
  a.label('oam_hide_b1');
  a.xorA().ldHLiA().ldHLiA().ldHLiA().ldHLiA();

  // Sprite 3: P2 Shell
  a.label('oam_b2');
  a.ldAAddr(VAR_B2_ACT).orA(0).jrZ('oam_hide_b2');
  a.ldBA();
  a.ldAAddr(VAR_B2_Y).ldHLiA();
  a.ldAAddr(VAR_B2_X).ldHLiA();
  a.ldAB().cpA(2).jrZ('oam_b2_sniper');
  a.ldA(T_SHELL).ldHLiA();
  a.xorA().ldHLiA();
  a.jr('oam_m1');
  a.label('oam_b2_sniper');
  a.ldA(T_SNIPER).ldHLiA();
  a.ldA(0x10).ldHLiA();
  a.jr('oam_m1');
  a.label('oam_hide_b2');
  a.xorA().ldHLiA().ldHLiA().ldHLiA().ldHLiA();

  // Sprite 4: P1 Bomb / Explosion
  a.label('oam_m1');
  a.ldAAddr(VAR_M1_ACT).orA(0).jrZ('oam_hide_m1');
  a.ldBA();
  a.ldAAddr(VAR_M1_Y).ldHLiA();
  a.ldAAddr(VAR_M1_X).ldHLiA();
  a.ldAB().cpA(2).jrZ('oam_m1_boom');
  a.ldAAddr(VAR_FRAME).bitA(2).jrZ('oam_m1_dark');
  a.ldA(T_BOMB_LIT).ldHLiA();
  a.xorA().ldHLiA();
  a.jr('oam_m2');
  a.label('oam_m1_dark');
  a.ldA(T_BOMB).ldHLiA();
  a.xorA().ldHLiA();
  a.jr('oam_m2');
  a.label('oam_m1_boom');
  a.ldA(T_BOOM).ldHLiA();
  a.ldA(0x10).ldHLiA();
  a.jr('oam_m2');
  a.label('oam_hide_m1');
  a.xorA().ldHLiA().ldHLiA().ldHLiA().ldHLiA();

  // Sprite 5: P2 Bomb / Explosion
  a.label('oam_m2');
  a.ldAAddr(VAR_M2_ACT).orA(0).jrZ('oam_hide_m2');
  a.ldBA();
  a.ldAAddr(VAR_M2_Y).ldHLiA();
  a.ldAAddr(VAR_M2_X).ldHLiA();
  a.ldAB().cpA(2).jrZ('oam_m2_boom');
  a.ldAAddr(VAR_FRAME).bitA(2).jrZ('oam_m2_dark');
  a.ldA(T_BOMB_LIT).ldHLiA();
  a.xorA().ldHLiA();
  a.jr('oam_frz1');
  a.label('oam_m2_dark');
  a.ldA(T_BOMB).ldHLiA();
  a.xorA().ldHLiA();
  a.jr('oam_frz1');
  a.label('oam_m2_boom');
  a.ldA(T_BOOM).ldHLiA();
  a.ldA(0x10).ldHLiA();
  a.jr('oam_frz1');
  a.label('oam_hide_m2');
  a.xorA().ldHLiA().ldHLiA().ldHLiA().ldHLiA();

  // Sprite 6: P1 Frozen Sticky-Glue Overlay (visible while VAR_P1_FREEZE > 0)
  a.label('oam_frz1');
  a.ldAAddr(VAR_P1_FREEZE).orA(0).jrZ('oam_hide_frz1');
  a.ldAAddr(VAR_FRAME).bitA(3).jrZ('oam_hide_frz1');
  a.ldAAddr(VAR_P1_Y).ldHLiA();
  a.ldAAddr(VAR_P1_X).ldHLiA();
  a.ldA(T_GLUE_FX).ldHLiA();
  a.ldA(0x10).ldHLiA();
  a.jr('oam_frz2');
  a.label('oam_hide_frz1');
  a.xorA().ldHLiA().ldHLiA().ldHLiA().ldHLiA();

  // Sprite 7: P2 Frozen Sticky-Glue Overlay (visible while VAR_P2_FREEZE > 0)
  a.label('oam_frz2');
  a.ldAAddr(VAR_P2_FREEZE).orA(0).jrZ('oam_hide_frz2');
  a.ldAAddr(VAR_FRAME).bitA(3).jrZ('oam_hide_frz2');
  a.ldAAddr(VAR_P2_Y).ldHLiA();
  a.ldAAddr(VAR_P2_X).ldHLiA();
  a.ldA(T_GLUE_FX).ldHLiA();
  a.ldA(0x10).ldHLiA();
  a.jr('td_tick');
  a.label('oam_hide_frz2');
  a.xorA().ldHLiA().ldHLiA().ldHLiA().ldHLiA();

  // ---- Frame Tick & Timers ----
  a.label('td_tick');
  a.ldAAddr(VAR_FRAME).incA().ldAddrA(VAR_FRAME);

  // Round-end celebration wait
  a.ldAAddr(VAR_ROUND_WAIT).orA(0).jrZ('td_timers');
  a.decA().ldAddrA(VAR_ROUND_WAIT);
  a.orA(0).jpNZ('td_serial');
  a.call('reset_round');
  a.jp('td_serial');

  a.label('td_timers');
  // Decrement dead debounce
  a.ldAAddr(VAR_DEAD_ACK).orA(0).jrZ('td_tmr_frz1');
  a.decA().ldAddrA(VAR_DEAD_ACK);

  // Decrement P1 Freeze (180 frames = 3.0s)
  a.label('td_tmr_frz1');
  a.ldAAddr(VAR_P1_FREEZE).orA(0).jrZ('td_tmr_frz2');
  a.decA().ldAddrA(VAR_P1_FREEZE);

  // Decrement P2 Freeze (180 frames = 3.0s)
  a.label('td_tmr_frz2');
  a.ldAAddr(VAR_P2_FREEZE).orA(0).jrZ('td_tmr_rng');
  a.decA().ldAddrA(VAR_P2_FREEZE);

  // Decrement Long-Range Sniper timers every 4 frames (200 * 4 = 800 frames ~ 13.3s)
  a.label('td_tmr_rng');
  a.ldAAddr(VAR_FRAME).andA(0x03).jrNZ('td_read_joy');
  a.ldAAddr(VAR_P1_RANGE).orA(0).jrZ('td_tmr_rng2');
  a.decA().ldAddrA(VAR_P1_RANGE);
  a.label('td_tmr_rng2');
  a.ldAAddr(VAR_P2_RANGE).orA(0).jrZ('td_read_joy');
  a.decA().ldAddrA(VAR_P2_RANGE);

  // ---- Read Joypad ----
  a.label('td_read_joy');
  a.ldA(0x20).ldhWrite(0x00);
  a.ldhRead(0x00).ldhRead(0x00).cpl().andA(0x0f).ldAddrA(VAR_DPAD);
  a.ldA(0x10).ldhWrite(0x00);
  a.ldhRead(0x00).ldhRead(0x00).cpl().andA(0x0f).ldAddrA(VAR_BTN);

  // Rising edge for buttons (A=0, B=1, SELECT=2, START=3)
  a.ldAAddr(VAR_PREV_BTN).cpl().ldBA();
  a.ldAAddr(VAR_BTN).ldAddrA(VAR_PREV_BTN);
  a.emit(0xa0); // AND B
  a.ldAddrA(VAR_NEW_BTN);

  // START resets match
  a.bitA(3).jrZ('td_chk_select');
  a.call('reset_match');
  a.jp('td_serial');

  // SELECT toggles Bomb <-> Glue gadget
  a.label('td_chk_select');
  a.ldAAddr(VAR_NEW_BTN).bitA(2).jrZ('td_move_p1');
  a.ldAAddr(VAR_P1_GADGET).incA().andA(0x01).ldAddrA(VAR_P1_GADGET);
  a.call('sfx_click');

  // ---- Move P1 Tank (Full Map: X=16..152, Y=40..144; blocked while frozen in glue!) ----
  a.label('td_move_p1');
  a.ldAAddr(VAR_P1_FREEZE).orA(0).jpNZ('td_p1_actions');
  a.ldAAddr(VAR_DPAD).ldBA();

  // Check Right (bit 0)
  a.ldAB().bitA(0).jrZ('td_try_left');
  a.ldA(0).ldAddrA(VAR_P1_DIR);
  a.ldAAddr(VAR_P1_X).incA().ldAddrA(VAR_TMP_X);
  a.ldAAddr(VAR_P1_Y).ldAddrA(VAR_TMP_Y);
  a.pushBC().call('can_tank_stand').popBC();
  a.orA(0).jrZ('td_try_left');
  a.ldAAddr(VAR_TMP_X).ldAddrA(VAR_P1_X);
  a.jr('td_p1_floor_check');

  // Check Left (bit 1)
  a.label('td_try_left');
  a.ldAB().bitA(1).jrZ('td_try_up');
  a.ldA(1).ldAddrA(VAR_P1_DIR);
  a.ldAAddr(VAR_P1_X).decA().ldAddrA(VAR_TMP_X);
  a.ldAAddr(VAR_P1_Y).ldAddrA(VAR_TMP_Y);
  a.pushBC().call('can_tank_stand').popBC();
  a.orA(0).jrZ('td_try_up');
  a.ldAAddr(VAR_TMP_X).ldAddrA(VAR_P1_X);
  a.jr('td_p1_floor_check');

  // Check Up (bit 2)
  a.label('td_try_up');
  a.ldAB().bitA(2).jrZ('td_try_down');
  a.ldA(2).ldAddrA(VAR_P1_DIR);
  a.ldAAddr(VAR_P1_X).ldAddrA(VAR_TMP_X);
  a.ldAAddr(VAR_P1_Y).decA().ldAddrA(VAR_TMP_Y);
  a.pushBC().call('can_tank_stand').popBC();
  a.orA(0).jrZ('td_try_down');
  a.ldAAddr(VAR_TMP_Y).ldAddrA(VAR_P1_Y);
  a.jr('td_p1_floor_check');

  // Check Down (bit 3)
  a.label('td_try_down');
  a.ldAB().bitA(3).jrZ('td_p1_floor_check');
  a.ldA(3).ldAddrA(VAR_P1_DIR);
  a.ldAAddr(VAR_P1_X).ldAddrA(VAR_TMP_X);
  a.ldAAddr(VAR_P1_Y).incA().ldAddrA(VAR_TMP_Y);
  a.pushBC().call('can_tank_stand').popBC();
  a.orA(0).jrZ('td_p1_floor_check');
  a.ldAAddr(VAR_TMP_Y).ldAddrA(VAR_P1_Y);

  // ---- Check P1 Power-Ups & Enemy Sticky Glue Under Center Tile ----
  a.label('td_p1_floor_check');
  a.ldAAddr(VAR_P1_X).subA(4).srlA().srlA().srlA().ldBA();
  a.ldAAddr(VAR_P1_Y).subA(12).srlA().srlA().srlA().ldCA();
  a.call('get_tile');

  a.cpA(T_PU_RANGE).jrZ('p1_got_range');
  a.cpA(T_PU_BOMB).jrZ('p1_got_bomb');
  a.cpA(T_PU_GLUE).jrZ('p1_got_glue');
  a.cpA(T_GLUE_P2).jrZ('p1_stepped_glue');
  a.jr('td_p1_actions');

  a.label('p1_got_range');
  a.xorA().call('set_tile');
  a.ldA(200).ldAddrA(VAR_P1_RANGE); // ~13 seconds of full-map sniper shots
  a.call('sfx_powerup');
  a.jr('td_p1_actions');

  a.label('p1_got_bomb');
  a.xorA().call('set_tile');
  a.ldAAddr(VAR_P1_BOMBS).addA(2).cpA(10).jrC('p1_bmb_ok');
  a.ldA(9);
  a.label('p1_bmb_ok');
  a.ldAddrA(VAR_P1_BOMBS);
  a.call('sfx_powerup');
  a.jr('td_p1_actions');

  a.label('p1_got_glue');
  a.xorA().call('set_tile');
  a.ldAAddr(VAR_P1_GLUE).addA(2).cpA(10).jrC('p1_glu_ok');
  a.ldA(9);
  a.label('p1_glu_ok');
  a.ldAddrA(VAR_P1_GLUE);
  a.call('sfx_powerup');
  a.jr('td_p1_actions');

  a.label('p1_stepped_glue');
  a.xorA().call('set_tile');
  a.ldA(180).ldAddrA(VAR_P1_FREEZE); // Frozen for 3.0 seconds!
  a.call('sfx_glue');

  // ---- P1 Actions: A = Shoot Cannon, B = Drop Bomb or Sticky Glue ----
  a.label('td_p1_actions');
  // A (bit 0): Fire cannon
  a.ldAAddr(VAR_NEW_BTN).bitA(0).jrZ('td_p1_chk_b');
  a.ldAAddr(VAR_B1_ACT).orA(0).jrNZ('td_p1_chk_b');
  a.ldAAddr(VAR_P1_X).ldAddrA(VAR_B1_X);
  a.ldAAddr(VAR_P1_Y).ldAddrA(VAR_B1_Y);
  a.ldAAddr(VAR_P1_DIR).ldAddrA(VAR_B1_DIR);
  a.ldAAddr(VAR_P1_RANGE).orA(0).jrNZ('p1_fire_long');
  // Short-range default shot (24 frames * 2px = 48px — cannot shoot across map!)
  a.ldA(1).ldAddrA(VAR_B1_ACT);
  a.ldA(24).ldAddrA(VAR_B1_LIFE);
  a.ldAAddr(VAR_P1_DIR).orA(0xb0).ldAddrA(VAR_TX_EVENT);
  a.call('sfx_fire');
  a.jr('td_p1_chk_b');

  a.label('p1_fire_long');
  // Long-range sniper shot (60 frames * 3px = 180px — shoots all the way across map!)
  a.ldA(2).ldAddrA(VAR_B1_ACT);
  a.ldA(60).ldAddrA(VAR_B1_LIFE);
  a.ldAAddr(VAR_P1_DIR).orA(0xb4).ldAddrA(VAR_TX_EVENT);
  a.call('sfx_sniper');

  // B (bit 1): Drop Bomb or Sticky Glue (auto-falls back to whichever you have left!)
  a.label('td_p1_chk_b');
  a.ldAAddr(VAR_NEW_BTN).bitA(1).jpZ('td_serial');
  a.ldAAddr(VAR_P1_GADGET).orA(0).jrNZ('p1_want_glue');

  // Wants Bomb first; fallback to Glue if 0 bombs
  a.ldAAddr(VAR_P1_BOMBS).orA(0).jrNZ('p1_drop_bomb');
  a.ldAAddr(VAR_P1_GLUE).orA(0).jpNZ('p1_drop_glue');
  a.jp('td_serial');

  a.label('p1_want_glue');
  a.ldAAddr(VAR_P1_GLUE).orA(0).jrNZ('p1_drop_glue');
  a.ldAAddr(VAR_P1_BOMBS).orA(0).jpZ('td_serial');

  a.label('p1_drop_bomb');
  a.ldAAddr(VAR_M1_ACT).orA(0).jpNZ('td_serial');
  a.ldAAddr(VAR_P1_BOMBS).decA().ldAddrA(VAR_P1_BOMBS);
  a.ldA(1).ldAddrA(VAR_M1_ACT);
  a.ldAAddr(VAR_P1_X).ldAddrA(VAR_M1_X);
  a.ldAAddr(VAR_P1_Y).ldAddrA(VAR_M1_Y);
  a.ldA(100).ldAddrA(VAR_M1_TMR); // ~1.65s fuse (or proximity detonation!)
  a.ldA(0xc0).ldAddrA(VAR_TX_EVENT);
  a.call('sfx_drop');
  a.jp('td_serial');

  a.label('p1_drop_glue');
  a.ldAAddr(VAR_P1_X).subA(4).srlA().srlA().srlA().ldBA();
  a.ldAAddr(VAR_P1_Y).subA(12).srlA().srlA().srlA().ldCA();
  a.call('get_tile');
  a.orA(0).jpNZ('td_serial'); // only drop glue on open floor tile
  a.ldAAddr(VAR_P1_GLUE).decA().ldAddrA(VAR_P1_GLUE);
  a.ldA(T_GLUE_P1).call('set_tile');
  a.ldA(0xc1).ldAddrA(VAR_TX_EVENT);
  a.call('sfx_glue');

  // ================= NON-BLOCKING 2P LINK CABLE SYNC =================
  a.label('td_serial');
  a.ldhRead(0x02).bitA(7).jpNZ('td_serial_busy');

  a.ldhRead(0x01);
  a.cpA(0xff).jpZ('td_serial_unlinked');

  a.ldBA(); // B = incoming packet
  a.ldA(1).ldAddrA(VAR_LINKED);
  a.ldA(90).ldAddrA(VAR_LINK_HOLD);

  // 0x00..0x4F: Peer X bin (0..68) -> mirrored P2_X = 152 - (xBin << 1)
  a.ldAB().cpA(0x50).jrNC('rx_chk_y');
  a.cpA(69).jrC('rx_x_ok');
  a.ldA(68);
  a.label('rx_x_ok');
  a.slaA().ldCA();
  a.ldA(152).subC().ldAddrA(VAR_P2_X);
  a.jp('td_start_tx');

  // 0x50..0x9F: Peer Y bin (0..52) -> P2_Y = 40 + (yBin << 1)
  a.label('rx_chk_y');
  a.ldAB().cpA(0xa0).jrNC('rx_chk_dir');
  a.subA(0x50);
  a.cpA(53).jrC('rx_y_ok');
  a.ldA(52);
  a.label('rx_y_ok');
  a.slaA().addA(40).ldAddrA(VAR_P2_Y);
  a.jp('td_start_tx');

  // 0xA0..0xA3: Peer Dir (flip L<->R: xor 1 if bit 1 == 0)
  a.label('rx_chk_dir');
  a.ldAB().cpA(0xa4).jrNC('rx_chk_fire');
  a.andA(0x03).call('mirror_dir').ldAddrA(VAR_P2_DIR);
  a.jp('td_start_tx');

  // 0xB0..0xB7: Peer Fired Shot (B0..B3 short, B4..B7 long-range)
  a.label('rx_chk_fire');
  a.ldAB().cpA(0xb0).jpC('td_start_tx');
  a.cpA(0xb8).jrNC('rx_chk_bomb');
  a.ldAAddr(VAR_P2_X).ldAddrA(VAR_B2_X);
  a.ldAAddr(VAR_P2_Y).ldAddrA(VAR_B2_Y);
  a.ldAB().andA(0x03).call('mirror_dir').ldAddrA(VAR_B2_DIR);
  a.ldAB().bitA(2).jrNZ('rx_fire_long');
  a.ldA(1).ldAddrA(VAR_B2_ACT);
  a.ldA(24).ldAddrA(VAR_B2_LIFE);
  a.call('sfx_fire');
  a.jp('td_start_tx');
  a.label('rx_fire_long');
  a.ldA(2).ldAddrA(VAR_B2_ACT);
  a.ldA(60).ldAddrA(VAR_B2_LIFE);
  a.call('sfx_sniper');
  a.jp('td_start_tx');

  // 0xC0: Peer dropped Bomb
  a.label('rx_chk_bomb');
  a.ldAB().cpA(0xc0).jrNZ('rx_chk_glue');
  a.ldA(1).ldAddrA(VAR_M2_ACT);
  a.ldAAddr(VAR_P2_X).ldAddrA(VAR_M2_X);
  a.ldAAddr(VAR_P2_Y).ldAddrA(VAR_M2_Y);
  a.ldA(100).ldAddrA(VAR_M2_TMR);
  a.call('sfx_drop');
  a.jp('td_start_tx');

  // 0xC1: Peer dropped Sticky Glue
  a.label('rx_chk_glue');
  a.ldAB().cpA(0xc1).jrNZ('rx_chk_dead');
  a.ldAAddr(VAR_P2_X).subA(4).srlA().srlA().srlA().ldBA();
  a.ldAAddr(VAR_P2_Y).subA(12).srlA().srlA().srlA().ldCA();
  a.ldA(T_GLUE_P2).call('set_tile');
  a.call('sfx_glue');
  a.jp('td_start_tx');

  // 0xC3: Peer was killed -> P1 scores!
  a.label('rx_chk_dead');
  a.ldAB().cpA(0xc3).jpNZ('td_start_tx');
  a.ldAAddr(VAR_DEAD_ACK).orA(0).jpNZ('td_start_tx');
  a.ldA(40).ldAddrA(VAR_DEAD_ACK);
  a.ldAAddr(VAR_SCORE1).incA().cpA(10).jrC('rx_s1_ok');
  a.xorA();
  a.label('rx_s1_ok');
  a.ldAddrA(VAR_SCORE1);
  a.call('sfx_boom');
  a.ldA(30).ldAddrA(VAR_ROUND_WAIT);
  a.jp('td_start_tx');

  a.label('td_serial_unlinked');
  a.ldAAddr(VAR_LINK_HOLD).orA(0).jrZ('td_mark_solo');
  a.decA().ldAddrA(VAR_LINK_HOLD);
  a.jr('td_start_tx');
  a.label('td_mark_solo');
  a.xorA().ldAddrA(VAR_LINKED);

  // ---- Transmit Next Outgoing Serial Byte ----
  a.label('td_start_tx');
  // Priority 1: Authoritative death burst
  a.ldAAddr(VAR_TX_DEAD_CNT).orA(0).jrZ('tx_chk_ev');
  a.decA().ldAddrA(VAR_TX_DEAD_CNT);
  a.ldA(0xc3);
  a.jp('tx_emit');

  // Priority 2: Action event (shot / bomb / glue)
  a.label('tx_chk_ev');
  a.ldAAddr(VAR_TX_EVENT).orA(0).jrZ('tx_pos_rr');
  a.ldBA();
  a.xorA().ldAddrA(VAR_TX_EVENT);
  a.ldAB();
  a.jp('tx_emit');

  // Priority 3: Round-robin X (0..68), Y (0x50..0x84), DIR (0xA0..0xA3)
  a.label('tx_pos_rr');
  a.ldAAddr(VAR_TX_PHASE).ldBA();
  a.incA().cpA(3).jrC('tx_ph_ok');
  a.xorA();
  a.label('tx_ph_ok');
  a.ldAddrA(VAR_TX_PHASE);

  a.ldAB().cpA(0).jrZ('tx_send_x');
  a.cpA(1).jrZ('tx_send_y');
  a.ldAAddr(VAR_P1_DIR).orA(0xa0);
  a.jr('tx_emit');

  a.label('tx_send_x');
  a.ldAAddr(VAR_P1_X).subA(16).srlA();
  a.jr('tx_emit');

  a.label('tx_send_y');
  a.ldAAddr(VAR_P1_Y).subA(40).srlA().addA(0x50);

  a.label('tx_emit');
  a.ldhWrite(0x01);
  a.ldA(0x81).ldhWrite(0x02);

  a.label('td_serial_busy');

  // Skip simulation during round reset wait
  a.ldAAddr(VAR_ROUND_WAIT).orA(0).jpNZ('main_loop');

  // ---- Check P2 Floor Pickups & P1 Sticky Glue Under P2 ----
  a.ldAAddr(VAR_P2_X).subA(4).srlA().srlA().srlA().ldBA();
  a.ldAAddr(VAR_P2_Y).subA(12).srlA().srlA().srlA().ldCA();
  a.call('get_tile');
  a.cpA(T_GLUE_P1).jrZ('p2_stepped_glue');
  a.cpA(T_PU_RANGE).jrZ('p2_got_range');
  a.cpA(T_PU_BOMB).jrZ('p2_clear_pu');
  a.cpA(T_PU_GLUE).jrZ('p2_clear_pu');
  a.jr('td_ai_section');

  a.label('p2_stepped_glue');
  a.xorA().call('set_tile');
  a.ldA(180).ldAddrA(VAR_P2_FREEZE); // Enemy frozen solid for 3.0 seconds!
  a.call('sfx_glue');
  a.jr('td_ai_section');

  a.label('p2_got_range');
  a.xorA().call('set_tile');
  a.ldA(200).ldAddrA(VAR_P2_RANGE);
  a.jr('td_ai_section');

  a.label('p2_clear_pu');
  a.xorA().call('set_tile');

  // ================= SOLO CPU TANK AI (when unlinked) =================
  a.label('td_ai_section');
  a.ldAAddr(VAR_LINKED).orA(0).jpNZ('td_update_b1');
  a.ldAAddr(VAR_P2_FREEZE).orA(0).jpNZ('td_update_b1'); // AI cannot move/act while frozen in glue!

  // Move AI every other frame for fair pacing
  a.ldAAddr(VAR_FRAME).andA(0x01).jpNZ('td_ai_combat');

  // Pick direction toward P1 periodically
  a.ldAAddr(VAR_AI_DIR_TMR).orA(0).jrZ('ai_choose_dir');
  a.decA().ldAddrA(VAR_AI_DIR_TMR);
  a.jr('ai_step_move');

  a.label('ai_choose_dir');
  a.ldA(24).ldAddrA(VAR_AI_DIR_TMR);
  // Alternate between closing X gap and Y gap using frame bit 4
  a.ldAAddr(VAR_FRAME).bitA(4).jrNZ('ai_pick_y');
  a.ldAAddr(VAR_P1_X).ldBA();
  a.ldAAddr(VAR_P2_X).cpB().jrZ('ai_pick_y');
  a.jrC('ai_face_r');
  a.ldA(1).ldAddrA(VAR_P2_DIR);
  a.jr('ai_step_move');
  a.label('ai_face_r');
  a.ldA(0).ldAddrA(VAR_P2_DIR);
  a.jr('ai_step_move');

  a.label('ai_pick_y');
  a.ldAAddr(VAR_P1_Y).ldBA();
  a.ldAAddr(VAR_P2_Y).cpB().jrZ('ai_step_move');
  a.jrC('ai_face_d');
  a.ldA(2).ldAddrA(VAR_P2_DIR);
  a.jr('ai_step_move');
  a.label('ai_face_d');
  a.ldA(3).ldAddrA(VAR_P2_DIR);

  // Attempt to move 1px in VAR_P2_DIR
  a.label('ai_step_move');
  a.ldAAddr(VAR_P2_X).ldAddrA(VAR_TMP_X);
  a.ldAAddr(VAR_P2_Y).ldAddrA(VAR_TMP_Y);
  a.ldAAddr(VAR_P2_DIR);
  a.cpA(0).jrZ('ai_mv_r');
  a.cpA(1).jrZ('ai_mv_l');
  a.cpA(2).jrZ('ai_mv_u');
  a.ldAAddr(VAR_TMP_Y).incA().ldAddrA(VAR_TMP_Y);
  a.jr('ai_chk_mv');
  a.label('ai_mv_r');
  a.ldAAddr(VAR_TMP_X).incA().ldAddrA(VAR_TMP_X);
  a.jr('ai_chk_mv');
  a.label('ai_mv_l');
  a.ldAAddr(VAR_TMP_X).decA().ldAddrA(VAR_TMP_X);
  a.jr('ai_chk_mv');
  a.label('ai_mv_u');
  a.ldAAddr(VAR_TMP_Y).decA().ldAddrA(VAR_TMP_Y);

  a.label('ai_chk_mv');
  a.call('can_tank_stand');
  a.orA(0).jrZ('ai_blocked');
  a.ldAAddr(VAR_TMP_X).ldAddrA(VAR_P2_X);
  a.ldAAddr(VAR_TMP_Y).ldAddrA(VAR_P2_Y);
  a.jr('td_ai_combat');

  // If blocked by brick/wall: rotate dir next time AND shoot the brick if cannon ready!
  a.label('ai_blocked');
  a.ldAAddr(VAR_P2_DIR).incA().andA(0x03).ldAddrA(VAR_P2_DIR);
  a.ldA(10).ldAddrA(VAR_AI_DIR_TMR);

  // AI shooting & tactical gadget drops
  a.label('td_ai_combat');
  a.ldAAddr(VAR_AI_CD).orA(0).jrZ('ai_try_shoot');
  a.decA().ldAddrA(VAR_AI_CD);
  a.jp('ai_chk_gadget');

  a.label('ai_try_shoot');
  a.ldAAddr(VAR_B2_ACT).orA(0).jpNZ('ai_chk_gadget');
  // Shoot if roughly aligned horizontally or vertically with P1 (or breaking cover)
  a.ldAAddr(VAR_P1_Y).ldBA();
  a.ldAAddr(VAR_P2_Y).subB().addA(10).cpA(21).jrC('ai_fire_horiz');
  a.ldAAddr(VAR_P1_X).ldBA();
  a.ldAAddr(VAR_P2_X).subB().addA(10).cpA(21).jpNC('ai_chk_gadget');
  // Fire vertically
  a.ldAAddr(VAR_P1_Y).ldBA();
  a.ldAAddr(VAR_P2_Y).cpB().jrC('ai_fire_dn');
  a.ldA(2).ldAddrA(VAR_P2_DIR);
  a.jr('ai_do_fire');
  a.label('ai_fire_dn');
  a.ldA(3).ldAddrA(VAR_P2_DIR);
  a.jr('ai_do_fire');

  a.label('ai_fire_horiz');
  a.ldAAddr(VAR_P1_X).ldBA();
  a.ldAAddr(VAR_P2_X).cpB().jrC('ai_fire_rt');
  a.ldA(1).ldAddrA(VAR_P2_DIR);
  a.jr('ai_do_fire');
  a.label('ai_fire_rt');
  a.ldA(0).ldAddrA(VAR_P2_DIR);

  a.label('ai_do_fire');
  a.ldAAddr(VAR_P2_X).ldAddrA(VAR_B2_X);
  a.ldAAddr(VAR_P2_Y).ldAddrA(VAR_B2_Y);
  a.ldAAddr(VAR_P2_DIR).ldAddrA(VAR_B2_DIR);
  a.ldA(48).ldAddrA(VAR_AI_CD);
  a.ldAAddr(VAR_P2_RANGE).orA(0).jrNZ('ai_fire_sniper');
  a.ldA(1).ldAddrA(VAR_B2_ACT);
  a.ldA(24).ldAddrA(VAR_B2_LIFE);
  a.call('sfx_fire');
  a.jr('ai_chk_gadget');
  a.label('ai_fire_sniper');
  a.ldA(2).ldAddrA(VAR_B2_ACT);
  a.ldA(60).ldAddrA(VAR_B2_LIFE);
  a.call('sfx_sniper');

  // AI occasionally drops a Bomb or Glue when close to P1
  a.label('ai_chk_gadget');
  a.ldAAddr(VAR_AI_GAD_CD).orA(0).jrZ('ai_try_gad');
  a.decA().ldAddrA(VAR_AI_GAD_CD);
  a.jr('td_update_b1');

  a.label('ai_try_gad');
  a.ldAAddr(VAR_P1_X).ldBA();
  a.ldAAddr(VAR_P2_X).subB().addA(28).cpA(57).jrNC('td_update_b1');
  a.ldAAddr(VAR_P1_Y).ldBA();
  a.ldAAddr(VAR_P2_Y).subB().addA(28).cpA(57).jrNC('td_update_b1');
  a.ldA(180).ldAddrA(VAR_AI_GAD_CD);
  a.ldAAddr(VAR_FRAME).bitA(3).jrNZ('ai_drop_glue');
  a.ldAAddr(VAR_M2_ACT).orA(0).jrNZ('td_update_b1');
  a.ldA(1).ldAddrA(VAR_M2_ACT);
  a.ldAAddr(VAR_P2_X).ldAddrA(VAR_M2_X);
  a.ldAAddr(VAR_P2_Y).ldAddrA(VAR_M2_Y);
  a.ldA(100).ldAddrA(VAR_M2_TMR);
  a.call('sfx_drop');
  a.jr('td_update_b1');

  a.label('ai_drop_glue');
  a.ldAAddr(VAR_P2_X).subA(4).srlA().srlA().srlA().ldBA();
  a.ldAAddr(VAR_P2_Y).subA(12).srlA().srlA().srlA().ldCA();
  a.call('get_tile');
  a.orA(0).jrNZ('td_update_b1');
  a.ldA(T_GLUE_P2).call('set_tile');
  a.call('sfx_glue');

  // ================= UPDATE P1 BULLET =================
  a.label('td_update_b1');
  a.ldAAddr(VAR_B1_ACT).orA(0).jpZ('td_update_b2');
  // Decrement range life (enforces short-range default vs full-map sniper!)
  a.ldAAddr(VAR_B1_LIFE).decA().ldAddrA(VAR_B1_LIFE);
  a.orA(0).jrNZ('b1_step');
  a.xorA().ldAddrA(VAR_B1_ACT);
  a.jp('td_update_b2');

  a.label('b1_step');
  // Speed = 2px (short) or 3px (long-range)
  a.ldAAddr(VAR_B1_ACT).cpA(2).jrZ('b1_spd3');
  a.ldD(2);
  a.jr('b1_move');
  a.label('b1_spd3');
  a.ldD(3);

  a.label('b1_move');
  a.ldAAddr(VAR_B1_DIR);
  a.cpA(0).jrZ('b1_mv_r');
  a.cpA(1).jrZ('b1_mv_l');
  a.cpA(2).jrZ('b1_mv_u');
  a.ldAAddr(VAR_B1_Y).addA(0).ldBA().ldAD().addAB().ldAddrA(VAR_B1_Y);
  a.jr('b1_chk_tile');
  a.label('b1_mv_r');
  a.ldAAddr(VAR_B1_X).ldBA().ldAD().addAB().ldAddrA(VAR_B1_X);
  a.jr('b1_chk_tile');
  a.label('b1_mv_l');
  a.ldAAddr(VAR_B1_X).subA(0).ldBA().ldAB();
  // A = B1_X - D
  a.ldAD().ldCA().ldAB().subC().ldAddrA(VAR_B1_X);
  a.jr('b1_chk_tile');
  a.label('b1_mv_u');
  a.ldAAddr(VAR_B1_Y).ldBA().ldAD().ldCA().ldAB().subC().ldAddrA(VAR_B1_Y);

  // Check bounds & brick/wall collision
  a.label('b1_chk_tile');
  a.ldAAddr(VAR_B1_X).cpA(14).jrC('b1_kill');
  a.cpA(155).jrNC('b1_kill');
  a.ldAAddr(VAR_B1_Y).cpA(38).jrC('b1_kill');
  a.cpA(147).jrNC('b1_kill');

  a.ldAAddr(VAR_B1_X).subA(4).srlA().srlA().srlA().ldBA();
  a.ldAAddr(VAR_B1_Y).subA(12).srlA().srlA().srlA().ldCA();
  a.call('get_tile');
  a.cpA(T_WALL).jrZ('b1_hit_wall');
  a.cpA(T_BRICK).jrC('b1_chk_p2');
  a.cpA(T_BRICK_GLU + 1).jrNC('b1_chk_p2');
  // Hit a destructible brick! Shatter it and reveal hidden power-up if any!
  a.call('break_brick_at');
  a.xorA().ldAddrA(VAR_B1_ACT);
  a.call('sfx_crumble');
  a.jp('td_update_b2');

  a.label('b1_hit_wall');
  a.call('sfx_clank');
  a.label('b1_kill');
  a.xorA().ldAddrA(VAR_B1_ACT);
  a.jp('td_update_b2');

  // Check hit on P2 Tank
  a.label('b1_chk_p2');
  a.ldAAddr(VAR_P2_X).ldBA();
  a.ldAAddr(VAR_B1_X).subB().addA(7).cpA(15).jrNC('td_update_b2');
  a.ldAAddr(VAR_P2_Y).ldBA();
  a.ldAAddr(VAR_B1_Y).subB().addA(7).cpA(15).jrNC('td_update_b2');
  a.xorA().ldAddrA(VAR_B1_ACT);
  // In Solo mode, P1 kills P2 directly! (In Linked mode, P2 reports 0xC3 when hit)
  a.ldAAddr(VAR_LINKED).orA(0).jrNZ('td_update_b2');
  a.ldAAddr(VAR_SCORE1).incA().cpA(10).jrC('b1_s1_ok');
  a.xorA();
  a.label('b1_s1_ok');
  a.ldAddrA(VAR_SCORE1);
  a.call('sfx_boom');
  a.ldA(30).ldAddrA(VAR_ROUND_WAIT);
  a.jp('main_loop');

  // ================= UPDATE P2 BULLET =================
  a.label('td_update_b2');
  a.ldAAddr(VAR_B2_ACT).orA(0).jpZ('td_update_m1');
  a.ldAAddr(VAR_B2_LIFE).decA().ldAddrA(VAR_B2_LIFE);
  a.orA(0).jrNZ('b2_step');
  a.xorA().ldAddrA(VAR_B2_ACT);
  a.jp('td_update_m1');

  a.label('b2_step');
  a.ldAAddr(VAR_B2_ACT).cpA(2).jrZ('b2_spd3');
  a.ldD(2);
  a.jr('b2_move');
  a.label('b2_spd3');
  a.ldD(3);

  a.label('b2_move');
  a.ldAAddr(VAR_B2_DIR);
  a.cpA(0).jrZ('b2_mv_r');
  a.cpA(1).jrZ('b2_mv_l');
  a.cpA(2).jrZ('b2_mv_u');
  a.ldAAddr(VAR_B2_Y).ldBA().ldAD().addAB().ldAddrA(VAR_B2_Y);
  a.jr('b2_chk_tile');
  a.label('b2_mv_r');
  a.ldAAddr(VAR_B2_X).ldBA().ldAD().addAB().ldAddrA(VAR_B2_X);
  a.jr('b2_chk_tile');
  a.label('b2_mv_l');
  a.ldAAddr(VAR_B2_X).ldBA().ldAD().ldCA().ldAB().subC().ldAddrA(VAR_B2_X);
  a.jr('b2_chk_tile');
  a.label('b2_mv_u');
  a.ldAAddr(VAR_B2_Y).ldBA().ldAD().ldCA().ldAB().subC().ldAddrA(VAR_B2_Y);

  a.label('b2_chk_tile');
  a.ldAAddr(VAR_B2_X).cpA(14).jrC('b2_kill');
  a.cpA(155).jrNC('b2_kill');
  a.ldAAddr(VAR_B2_Y).cpA(38).jrC('b2_kill');
  a.cpA(147).jrNC('b2_kill');

  a.ldAAddr(VAR_B2_X).subA(4).srlA().srlA().srlA().ldBA();
  a.ldAAddr(VAR_B2_Y).subA(12).srlA().srlA().srlA().ldCA();
  a.call('get_tile');
  a.cpA(T_WALL).jrZ('b2_hit_wall');
  a.cpA(T_BRICK).jrC('b2_chk_p1');
  a.cpA(T_BRICK_GLU + 1).jrNC('b2_chk_p1');
  a.call('break_brick_at');
  a.xorA().ldAddrA(VAR_B2_ACT);
  a.call('sfx_crumble');
  a.jp('td_update_m1');

  a.label('b2_hit_wall');
  a.call('sfx_clank');
  a.label('b2_kill');
  a.xorA().ldAddrA(VAR_B2_ACT);
  a.jp('td_update_m1');

  // Check hit on P1 Tank (authoritative in both Solo & 2P Linked!)
  a.label('b2_chk_p1');
  a.ldAAddr(VAR_P1_X).ldBA();
  a.ldAAddr(VAR_B2_X).subB().addA(7).cpA(15).jrNC('td_update_m1');
  a.ldAAddr(VAR_P1_Y).ldBA();
  a.ldAAddr(VAR_B2_Y).subB().addA(7).cpA(15).jrNC('td_update_m1');
  a.xorA().ldAddrA(VAR_B2_ACT);
  a.call('p1_killed');
  a.jp('main_loop');

  // ================= UPDATE BOMBS (P1 & P2) =================
  a.label('td_update_m1');
  a.ldAAddr(VAR_M1_ACT).orA(0).jpZ('td_update_m2');
  a.cpA(2).jrZ('m1_exploding');
  // Ticking bomb: decrement timer OR trigger early if P2 drives within 10px (after 20f arming grace)
  a.ldAAddr(VAR_M1_TMR).decA().ldAddrA(VAR_M1_TMR);
  a.orA(0).jrZ('m1_detonate');
  a.cpA(80).jrNC('td_update_m2');
  a.ldAAddr(VAR_P2_X).ldBA();
  a.ldAAddr(VAR_M1_X).subB().addA(10).cpA(21).jrNC('td_update_m2');
  a.ldAAddr(VAR_P2_Y).ldBA();
  a.ldAAddr(VAR_M1_Y).subB().addA(10).cpA(21).jrNC('td_update_m2');

  a.label('m1_detonate');
  a.ldA(2).ldAddrA(VAR_M1_ACT);
  a.ldA(16).ldAddrA(VAR_M1_TMR);
  a.ldAAddr(VAR_M1_X).ldAddrA(VAR_TMP_X);
  a.ldAAddr(VAR_M1_Y).ldAddrA(VAR_TMP_Y);
  a.ldA(1).ldAddrA(VAR_BOMB_OWNER);
  a.call('bomb_explode');
  a.jp('td_update_m2');

  a.label('m1_exploding');
  a.ldAAddr(VAR_M1_TMR).decA().ldAddrA(VAR_M1_TMR);
  a.orA(0).jrNZ('td_update_m2');
  a.xorA().ldAddrA(VAR_M1_ACT);

  a.label('td_update_m2');
  a.ldAAddr(VAR_M2_ACT).orA(0).jpZ('main_loop');
  a.cpA(2).jrZ('m2_exploding');
  a.ldAAddr(VAR_M2_TMR).decA().ldAddrA(VAR_M2_TMR);
  a.orA(0).jrZ('m2_detonate');
  a.cpA(80).jpNC('main_loop');
  a.ldAAddr(VAR_P1_X).ldBA();
  a.ldAAddr(VAR_M2_X).subB().addA(10).cpA(21).jpNC('main_loop');
  a.ldAAddr(VAR_P1_Y).ldBA();
  a.ldAAddr(VAR_M2_Y).subB().addA(10).cpA(21).jpNC('main_loop');

  a.label('m2_detonate');
  a.ldA(2).ldAddrA(VAR_M2_ACT);
  a.ldA(16).ldAddrA(VAR_M2_TMR);
  a.ldAAddr(VAR_M2_X).ldAddrA(VAR_TMP_X);
  a.ldAAddr(VAR_M2_Y).ldAddrA(VAR_TMP_Y);
  a.ldA(2).ldAddrA(VAR_BOMB_OWNER);
  a.call('bomb_explode');
  a.jp('main_loop');

  a.label('m2_exploding');
  a.ldAAddr(VAR_M2_TMR).decA().ldAddrA(VAR_M2_TMR);
  a.orA(0).jpNZ('main_loop');
  a.xorA().ldAddrA(VAR_M2_ACT);
  a.jp('main_loop');

  // ================= SUBROUTINES =================

  // emit_tank_tile_attr: A = dir (0=R, 1=L, 2=U, 3=D), writes tile + attr to (HL+)
  a.label('emit_tank_tile_attr');
  a.cpA(0).jrZ('eta_r');
  a.cpA(1).jrZ('eta_l');
  a.cpA(2).jrZ('eta_u');
  // Down
  a.ldA(T_TANK_V).ldHLiA();
  a.ldA(0x40).ldHLiA();
  a.ret();
  a.label('eta_r');
  a.ldA(T_TANK_H).ldHLiA();
  a.xorA().ldHLiA();
  a.ret();
  a.label('eta_l');
  a.ldA(T_TANK_H).ldHLiA();
  a.ldA(0x20).ldHLiA();
  a.ret();
  a.label('eta_u');
  a.ldA(T_TANK_V).ldHLiA();
  a.xorA().ldHLiA();
  a.ret();

  // mirror_dir: A = 0..3 -> flips 0<->1, keeps 2 & 3
  a.label('mirror_dir');
  a.cpA(2).jrNC('md_keep');
  a.emit8(0xee, 0x01); // XOR 1
  a.label('md_keep');
  a.ret();

  // calc_map_offset: B = col (0..19), C = row (0..17) -> DE = (row << 5) | col (preserves BC)
  a.label('calc_map_offset');
  a.ldAC().andA(0x07).swapA().slaA().orB().ldEA();
  a.ldAC().srlA().srlA().srlA().ldDA();
  a.ret();

  // get_tile: B = col, C = row -> A = MAP_BASE[row*32 + col] (preserves BC)
  a.label('get_tile');
  a.call('calc_map_offset');
  a.ldHL(MAP_BASE);
  a.addHLDE();
  a.ldAHL();
  a.ret();

  // set_tile: B = col, C = row, A = newTile -> updates MAP_BASE & queues VBlank VRAM write (preserves BC)
  a.label('set_tile');
  a.ldAddrA(VAR_TMP_VAL);
  a.call('calc_map_offset');
  a.ldHL(MAP_BASE);
  a.addHLDE();
  a.ldAAddr(VAR_TMP_VAL);
  a.ldHLA();
  // Queue into DIRTY_QUEUE
  a.pushBC().pushDE();
  a.ldAAddr(VAR_DIRTY_CNT);
  a.cpA(16).jrNC('st_q_full');
  a.ldBA();
  a.incA().ldAddrA(VAR_DIRTY_CNT);
  a.ldAB().slaA().addAB(); // old_cnt * 3
  a.ldEA().ldD(0);
  a.ldHL(DIRTY_QUEUE);
  a.addHLDE();
  a.popDE();
  a.ldAE().ldHLiA();
  a.ldAD().ldHLiA();
  a.ldAAddr(VAR_TMP_VAL).ldHLA();
  a.popBC();
  a.ret();
  a.label('st_q_full');
  a.popDE().popBC();
  a.ret();

  // break_brick_at: B = col, C = row -> converts brick (12..15) into empty or hidden power-up (16..18)
  a.label('break_brick_at');
  a.ldAB().cpA(1).jrC('bb_none');
  a.cpA(19).jrNC('bb_none');
  a.ldAC().cpA(3).jrC('bb_none');
  a.cpA(17).jrNC('bb_none');
  a.call('get_tile');
  a.cpA(T_BRICK).jrZ('bb_empty');
  a.cpA(T_BRICK_RNG).jrZ('bb_rng');
  a.cpA(T_BRICK_BMB).jrZ('bb_bmb');
  a.cpA(T_BRICK_GLU).jrZ('bb_glu');
  a.label('bb_none');
  a.xorA().ret();
  a.label('bb_empty');
  a.xorA().call('set_tile');
  a.ldA(1).ret();
  a.label('bb_rng');
  a.ldA(T_PU_RANGE).call('set_tile');
  a.ldA(1).ret();
  a.label('bb_bmb');
  a.ldA(T_PU_BOMB).call('set_tile');
  a.ldA(1).ret();
  a.label('bb_glu');
  a.ldA(T_PU_GLUE).call('set_tile');
  a.ldA(1).ret();

  // can_tank_stand: VAR_TMP_X, VAR_TMP_Y -> A = 1 if clear, 0 if blocked
  a.label('can_tank_stand');
  a.ldAAddr(VAR_TMP_X).cpA(16).jrC('cts_no');
  a.cpA(153).jrNC('cts_no');
  a.ldAAddr(VAR_TMP_Y).cpA(40).jrC('cts_no');
  a.cpA(145).jrNC('cts_no');

  // Corner 1: (colL, rowT)
  a.ldAAddr(VAR_TMP_X).subA(7).srlA().srlA().srlA().ldBA();
  a.ldAAddr(VAR_TMP_Y).subA(15).srlA().srlA().srlA().ldCA();
  a.call('get_tile').call('is_solid_tile').orA(0).jrNZ('cts_no');
  // Corner 2: (colR, rowT)
  a.ldAAddr(VAR_TMP_X).subA(2).srlA().srlA().srlA().ldBA();
  a.call('get_tile').call('is_solid_tile').orA(0).jrNZ('cts_no');
  // Corner 3: (colR, rowB)
  a.ldAAddr(VAR_TMP_Y).subA(10).srlA().srlA().srlA().ldCA();
  a.call('get_tile').call('is_solid_tile').orA(0).jrNZ('cts_no');
  // Corner 4: (colL, rowB)
  a.ldAAddr(VAR_TMP_X).subA(7).srlA().srlA().srlA().ldBA();
  a.call('get_tile').call('is_solid_tile').orA(0).jrNZ('cts_no');
  a.ldA(1).ret();
  a.label('cts_no');
  a.xorA().ret();

  // is_solid_tile: A = tile -> A = 1 if wall/brick (11..15), else 0 (preserves BC)
  a.label('is_solid_tile');
  a.cpA(T_WALL).jrC('ist_no');
  a.cpA(T_BRICK_GLU + 1).jrNC('ist_no');
  a.ldA(1).ret();
  a.label('ist_no');
  a.xorA().ret();

  // bomb_explode: VAR_TMP_X, VAR_TMP_Y, VAR_BOMB_OWNER (1=P1 bomb, 2=P2 bomb)
  a.label('bomb_explode');
  a.call('sfx_boom');
  // Blast 3x3 grid of bricks centered on bomb tile
  a.ldAAddr(VAR_TMP_X).subA(4).srlA().srlA().srlA().ldAddrA(VAR_TMP_COL);
  a.ldAAddr(VAR_TMP_Y).subA(12).srlA().srlA().srlA().ldAddrA(VAR_TMP_ROW);
  for (const dr of [-1, 0, 1]) {
    for (const dc of [-1, 0, 1]) {
      a.ldAAddr(VAR_TMP_COL);
      if (dc === -1) a.decA();
      else if (dc === 1) a.incA();
      a.ldBA();
      a.ldAAddr(VAR_TMP_ROW);
      if (dr === -1) a.decA();
      else if (dr === 1) a.incA();
      a.ldCA();
      a.call('break_brick_at');
    }
  }
  // Check blast kill radius (20px) on opponent
  a.ldAAddr(VAR_BOMB_OWNER).cpA(1).jrZ('be_chk_p2');
  // P2's bomb -> check hit on P1
  a.ldAAddr(VAR_P1_X).ldBA();
  a.ldAAddr(VAR_TMP_X).subB().addA(20).cpA(41).jrNC('be_done');
  a.ldAAddr(VAR_P1_Y).ldBA();
  a.ldAAddr(VAR_TMP_Y).subB().addA(20).cpA(41).jrNC('be_done');
  a.call('p1_killed');
  a.ret();

  a.label('be_chk_p2');
  // P1's bomb -> in Solo mode check hit on P2 (in 2P linked, P2 checks mirrored P2 bomb)
  a.ldAAddr(VAR_LINKED).orA(0).jrNZ('be_done');
  a.ldAAddr(VAR_P2_X).ldBA();
  a.ldAAddr(VAR_TMP_X).subB().addA(20).cpA(41).jrNC('be_done');
  a.ldAAddr(VAR_P2_Y).ldBA();
  a.ldAAddr(VAR_TMP_Y).subB().addA(20).cpA(41).jrNC('be_done');
  a.ldAAddr(VAR_SCORE1).incA().cpA(10).jrC('be_s1_ok');
  a.xorA();
  a.label('be_s1_ok');
  a.ldAddrA(VAR_SCORE1);
  a.ldA(30).ldAddrA(VAR_ROUND_WAIT);
  a.label('be_done');
  a.ret();

  // p1_killed: P1 took a fatal shell or bomb hit
  a.label('p1_killed');
  a.ldAAddr(VAR_SCORE2).incA().cpA(10).jrC('pk_s2_ok');
  a.xorA();
  a.label('pk_s2_ok');
  a.ldAddrA(VAR_SCORE2);
  a.call('sfx_boom');
  a.ldA(8).ldAddrA(VAR_TX_DEAD_CNT);
  a.ldA(30).ldAddrA(VAR_ROUND_WAIT);
  a.ret();

  // reset_match: Zero scores & link state, reset round
  a.label('reset_match');
  a.xorA().ldAddrA(VAR_SCORE1).ldAddrA(VAR_SCORE2).ldAddrA(VAR_LINKED).ldAddrA(VAR_LINK_HOLD);
  a.call('reset_round');
  a.ret();

  // reset_round: Rebuild fresh symmetrical brick/power-up arena & spawn positions
  a.label('reset_round');
  // Clear MAP_BASE
  a.ldHL(MAP_BASE);
  a.ldBC(18 * 32);
  a.label('rr_clr_map');
  a.xorA().ldHLiA().decBC();
  a.ldAB().orC().jrNZ('rr_clr_map');

  // Populate outer walls in MAP_BASE
  for (let col = 0; col < 20; col++) {
    a.ldA(T_WALL).ldAddrA(MAP_BASE + 2 * 32 + col);
    a.ldA(T_WALL).ldAddrA(MAP_BASE + 17 * 32 + col);
  }
  for (let row = 2; row <= 17; row++) {
    a.ldA(T_WALL).ldAddrA(MAP_BASE + row * 32 + 0);
    a.ldA(T_WALL).ldAddrA(MAP_BASE + row * 32 + 19);
  }

  // Copy ROM arena template (14 rows x 18 cols) into MAP_BASE rows 3..16, cols 1..18
  a.ldDE_label('arena_template');
  a.ldHL(MAP_BASE + 3 * 32 + 1);
  a.ldB(14);
  a.label('rr_row_loop');
  a.ldC(18);
  a.label('rr_col_loop');
  a.ldADE().ldHLiA().incDE().decC().jrNZ('rr_col_loop');
  // Advance HL by 14 bytes (32 - 18) to next row col 1
  a.pushDE();
  a.ldDE(14).addHLDE();
  a.popDE();
  a.decB().jrNZ('rr_row_loop');

  // Spawn positions & inventory (start with 1 Bomb + 1 Glue!)
  a.ldA(24).ldAddrA(VAR_P1_X);
  a.ldA(88).ldAddrA(VAR_P1_Y);
  a.ldA(0).ldAddrA(VAR_P1_DIR);
  a.ldA(1).ldAddrA(VAR_P1_BOMBS);
  a.ldA(1).ldAddrA(VAR_P1_GLUE);

  a.ldA(144).ldAddrA(VAR_P2_X);
  a.ldA(88).ldAddrA(VAR_P2_Y);
  a.ldA(1).ldAddrA(VAR_P2_DIR);

  a.xorA()
    .ldAddrA(VAR_P1_RANGE)
    .ldAddrA(VAR_P1_FREEZE)
    .ldAddrA(VAR_P1_GADGET)
    .ldAddrA(VAR_P2_RANGE)
    .ldAddrA(VAR_P2_FREEZE)
    .ldAddrA(VAR_B1_ACT)
    .ldAddrA(VAR_B2_ACT)
    .ldAddrA(VAR_M1_ACT)
    .ldAddrA(VAR_M2_ACT)
    .ldAddrA(VAR_TX_EVENT)
    .ldAddrA(VAR_AI_CD)
    .ldAddrA(VAR_AI_DIR_TMR)
    .ldAddrA(VAR_DIRTY_CNT)
    .ldAddrA(VAR_ROUND_WAIT);
  a.ldA(90).ldAddrA(VAR_AI_GAD_CD);
  a.ldA(2).ldAddrA(VAR_REDRAW_STAGE); // Redraw arena cleanly over next 2 VBlanks
  a.ret();

  // copy_map_rows_3_to_9 & copy_map_rows_10_to_16: fast VRAM copy of 7 rows (126 tiles each)
  const emitRowCopyRange = (lbl: string, startRow: number, numRows: number) => {
    a.label(lbl);
    a.ldHL(MAP_BASE + startRow * 32 + 1);
    a.ldDE(0x9800 + startRow * 32 + 1);
    a.ldB(numRows);
    a.label(`${lbl}_r`);
    a.ldC(18);
    a.label(`${lbl}_c`);
    a.ldAHLi().ldDEA().incDE().decC().jrNZ(`${lbl}_c`);
    a.pushBC();
    a.ldBC(14);
    a.addHLBC();
    // Advance DE by 14
    a.ldAE().addA(14).ldEA();
    a.jrNC(`${lbl}_nc`);
    a.incD();
    a.label(`${lbl}_nc`);
    a.popBC();
    a.decB().jrNZ(`${lbl}_r`);
    a.ret();
  };
  emitRowCopyRange('copy_map_rows_3_to_9', 3, 7);
  emitRowCopyRange('copy_map_rows_10_to_16', 10, 7);

  // ---- Sound Effects ----
  a.label('sfx_fire');
  a.ldA(0x1d).ldhWrite(0x10);
  a.ldA(0x82).ldhWrite(0x11);
  a.ldA(0xb2).ldhWrite(0x12);
  a.ldA(0x90).ldhWrite(0x13);
  a.ldA(0xc6).ldhWrite(0x14);
  a.ret();

  a.label('sfx_sniper');
  a.ldA(0x16).ldhWrite(0x10);
  a.ldA(0x41).ldhWrite(0x11);
  a.ldA(0xe2).ldhWrite(0x12);
  a.ldA(0xd0).ldhWrite(0x13);
  a.ldA(0xc7).ldhWrite(0x14);
  a.ret();

  a.label('sfx_clank');
  a.ldA(0x00).ldhWrite(0x10);
  a.ldA(0x42).ldhWrite(0x11);
  a.ldA(0x71).ldhWrite(0x12);
  a.ldA(0xc8).ldhWrite(0x13);
  a.ldA(0xc7).ldhWrite(0x14);
  a.ret();

  a.label('sfx_crumble');
  a.ldA(0x34).ldhWrite(0x20);
  a.ldA(0xc1).ldhWrite(0x21);
  a.ldA(0x43).ldhWrite(0x22);
  a.ldA(0xc0).ldhWrite(0x23);
  a.ret();

  a.label('sfx_boom');
  a.ldA(0x10).ldhWrite(0x20);
  a.ldA(0xf4).ldhWrite(0x21);
  a.ldA(0x65).ldhWrite(0x22);
  a.ldA(0xc0).ldhWrite(0x23);
  a.ret();

  a.label('sfx_powerup');
  a.ldA(0x25).ldhWrite(0x10);
  a.ldA(0x80).ldhWrite(0x11);
  a.ldA(0xd2).ldhWrite(0x12);
  a.ldA(0x60).ldhWrite(0x13);
  a.ldA(0xc7).ldhWrite(0x14);
  a.ret();

  a.label('sfx_drop');
  a.ldA(0x2c).ldhWrite(0x10);
  a.ldA(0x84).ldhWrite(0x11);
  a.ldA(0xa1).ldhWrite(0x12);
  a.ldA(0x40).ldhWrite(0x13);
  a.ldA(0xc6).ldhWrite(0x14);
  a.ret();

  a.label('sfx_glue');
  a.ldA(0x36).ldhWrite(0x10);
  a.ldA(0xc4).ldhWrite(0x11);
  a.ldA(0xc2).ldhWrite(0x12);
  a.ldA(0x20).ldhWrite(0x13);
  a.ldA(0xc5).ldhWrite(0x14);
  a.ret();

  a.label('sfx_click');
  a.ldA(0x00).ldhWrite(0x10);
  a.ldA(0x88).ldhWrite(0x11);
  a.ldA(0x91).ldhWrite(0x12);
  a.ldA(0xb0).ldhWrite(0x13);
  a.ldA(0xc7).ldhWrite(0x14);
  a.ret();

  // ---- Arena Template Data (14 x 18 = 252 bytes) ----
  a.label('arena_template');
  for (const rowStr of ARENA_ROWS) {
    for (let i = 0; i < 18; i++) {
      const ch = rowStr[i];
      const tile =
        ch === 'W'
          ? T_WALL
          : ch === '#'
            ? T_BRICK
            : ch === 'R'
              ? T_BRICK_RNG
              : ch === 'B'
                ? T_BRICK_BMB
                : ch === 'G'
                  ? T_BRICK_GLU
                  : T_EMPTY;
      a.db(tile);
    }
  }

  // ---- Tile Graphics (32 tiles) ----
  a.label('tile_data');
  // 0: Empty ground
  a.db(...encodeTile(['........', '........', '........', '........', '........', '........', '........', '........']));
  // 1..10: Digits 0..9
  for (const d of DIGIT_TILES) {
    a.db(...encodeTile(d));
  }
  // 11: Indestructible Steel Border Wall
  a.db(...encodeTile(['33333333', '32222223', '32111123', '32122123', '32122123', '32111123', '32222223', '33333333']));
  // 12..15: Destructible Brick Block (all 4 share identical brick artwork so power-ups stay hidden!)
  const BRICK_ART = ['33333333', '22232222', '21232112', '33333333', '22222322', '21122321', '22222322', '33333333'];
  a.db(...encodeTile(BRICK_ART)); // 12: empty brick
  a.db(...encodeTile(BRICK_ART)); // 13: hides Range
  a.db(...encodeTile(BRICK_ART)); // 14: hides Bomb
  a.db(...encodeTile(BRICK_ART)); // 15: hides Glue
  // 16: Long-Range Sniper Power-Up [R]
  a.db(...encodeTile(['33333333', '31111113', '31333113', '31313113', '31331113', '31313113', '31111113', '33333333']));
  // 17: Bomb Power-Up [B]
  a.db(...encodeTile(['33333333', '31112313', '31133113', '31332313', '31333313', '31133113', '31111113', '33333333']));
  // 18: Sticky Glue Power-Up [G]
  a.db(...encodeTile(['33333333', '31133113', '31311113', '31313313', '31311313', '31133113', '31111113', '33333333']));
  // 19: Sticky Glue Puddle (P1)
  a.db(...encodeTile(['........', '..222...', '.21122..', '.212122.', '..22112.', '.22122..', '..222...', '........']));
  // 20: Sticky Glue Puddle (P2)
  a.db(...encodeTile(['........', '..332...', '.31132..', '.213132.', '..32113.', '.23132..', '..233...', '........']));
  // 21: Tank Horizontal (facing Right)
  a.db(...encodeTile(['333333..', '322223..', '.31133..', '.3133333', '.3133333', '.31133..', '322223..', '333333..']));
  // 22: Tank Vertical (facing Up)
  a.db(...encodeTile(['...33...', '...33...', '33.33.33', '32333323', '32311323', '32311323', '32333323', '33....33']));
  // 23: Short-Range Shell
  a.db(...encodeTile(['........', '........', '..333...', '.31113..', '.31113..', '..333...', '........', '........']));
  // 24: Long-Range Sniper Bolt
  a.db(...encodeTile(['........', '..3333..', '.311113.', '31133113', '31133113', '.311113.', '..3333..', '........']));
  // 25: Armed Bomb (dark fuse)
  a.db(...encodeTile(['....2...', '...3....', '..3333..', '.331333.', '.333333.', '.333333.', '..3333..', '........']));
  // 26: Armed Bomb (lit flashing fuse)
  a.db(...encodeTile(['...313..', '....3...', '..3333..', '.331133.', '.331133.', '.333333.', '..3333..', '........']));
  // 27: Explosion Starburst
  a.db(...encodeTile(['3..33..3', '.311113.', '..1331..', '31311313', '31311313', '..1331..', '.311113.', '3..33..3']));
  // 28: Link Connected icon
  a.db(...encodeTile(['.333333.', '33....33', '33.33.33', '33333333', '33.33.33', '33....33', '.333333.', '........']));
  // 29: Solo icon
  a.db(...encodeTile(['........', '..2222..', '.2....2.', '.2.22.2.', '.2....2.', '..2222..', '........', '........']));
  // 30: HUD Selector Arrow '>'
  a.db(...encodeTile(['........', '.33.....', '.333....', '.3333...', '.333....', '.33.....', '........', '........']));
  // 31: Frozen Goo Overlay Sprite
  a.db(...encodeTile(['22....22', '21....12', '........', '2......2', '2......2', '........', '21....12', '22....22']));

  return a.finalize('TANK DUEL');
}

/**
 * Built-in Cartridge 4: PASS THE BEAT (2-Player Collaborative 4-Track Chiptune Sequencer)
 * - 4 real Game Boy hardware sound tracks × 16 steps:
 *     Track 1 (LD): Pulse 1 Lead Melody (C-major pentatonic, 7 notes)
 *     Track 2 (AR): Pulse 2 Chiptune Synth/Harmony (7 notes)
 *     Track 3 (BS): Wave RAM Deep Bassline (7 notes)
 *     Track 4 (DR): Noise LFSR Drum Kit (Kick, Closed Hat, Snare, Crash)
 * - Turn-based 2-player Link Cable jam:
 *     First player lays Track 1 and presses START to pass the turn over Link Cable.
 *     Second player hears Track 1 looping live, adds Track 2, presses START to pass back
 *     for Track 3, then Track 4, and can keep passing turns to evolve the beat.
 * - Controls: Left/Right = step, A or Up/Down = place/change note, B = clear step,
 *             START = end turn & pass to next track, SELECT = cycle BPM tempo.
 */
function buildPassTheBeatRom(): Uint8Array {
  const a = new MiniAsm();

  // WRAM Layout (0xC000..0xC0FF)
  const VAR_VBLANK = 0xc000;
  const VAR_DPAD = 0xc001;
  const VAR_BTN = 0xc002;
  const VAR_PREV_DPAD = 0xc003;
  const VAR_PREV_BTN = 0xc004;
  const VAR_NEW_DPAD = 0xc005;
  const VAR_NEW_BTN = 0xc006;
  const VAR_CUR_STEP = 0xc007;
  const VAR_ACTIVE_TRK = 0xc008;
  const VAR_PLAY_STEP = 0xc009;
  const VAR_TICK_CNT = 0xc00a;
  const VAR_BPM_IDX = 0xc00b;
  const VAR_MY_TURN = 0xc00c;
  const VAR_LINKED = 0xc00d;
  const VAR_LINK_HOLD = 0xc00e;
  const VAR_TX_PHASE = 0xc00f;
  const VAR_PASS_TX = 0xc010;
  const VAR_PASS_TRK = 0xc011;
  const VAR_DIRTY = 0xc012;
  const VAR_SYNC_PLAY = 0xc013;
  const VAR_PREV_PASS = 0xc014;
  const VAR_PREVIEW_TRK = 0xc015;
  const VAR_PREVIEW_VAL = 0xc016;
  const VAR_CLAIMED = 0xc017;
  const VAR_TMP_A = 0xc018;

  const GRID_BASE = 0xc100; // 4 tracks x 16 steps = 64 bytes

  const T_EMPTY = 0;
  const T_DOT = 11;
  const T_BEAT = 12;
  const T_BAR1 = 13; // 13..19 = note 1..7
  const T_PLAYHEAD = 20;
  const T_CURSOR = 21;
  const T_ARROW = 22;
  const T_LINK = 23;
  const T_SOLO = 24;
  const T_DIV = 25;
  const CHAR_MAP: Record<string, number> = {
    ' ': 0,
    '0': 1, '1': 2, '2': 3, '3': 4, '4': 5, '5': 6, '6': 7, '7': 8, '8': 9, '9': 10,
    A: 26, B: 27, C: 28, D: 29, E: 30, G: 31, I: 32, L: 33, M: 34, N: 35,
    O: 36, P: 37, R: 38, S: 39, T: 40, U: 41, W: 42, Y: 43, ':': 44, H: 45,
  };
  const TOTAL_TILES = 46;

  const emitText = (row: number, col: number, text: string) => {
    const base = 0x9800 + row * 32 + col;
    for (let i = 0; i < text.length; i++) {
      a.ldA(CHAR_MAP[text[i]] ?? 0).ldAddrA(base + i);
    }
  };

  // VBlank IRQ at 0x0040
  a.org(0x0040);
  a.pushAF();
  a.ldA(1).ldAddrA(VAR_VBLANK);
  a.popAF();
  a.reti();

  a.org(0x0150);
  a.label('start');
  a.di();
  a.ldSP(0xfffe);

  // Wait for VBlank before turning LCD off
  a.label('bl_wait_ly');
  a.ldhRead(0x44).cpA(144).jrC('bl_wait_ly');
  a.xorA().ldhWrite(0x40);

  // Master APU setup + load warm bass waveform into Wave RAM (0xFF30..0xFF3F)
  a.ldA(0x80).ldhWrite(0x26);
  a.ldA(0x77).ldhWrite(0x24);
  a.ldA(0xff).ldhWrite(0x25);
  a.ldHL_label('wave_ram_data');
  a.ldDE(0xff30);
  a.ldB(16);
  a.label('bl_copy_wave');
  a.ldAHLi().ldDEA().incDE().decB().jrNZ('bl_copy_wave');

  // Copy tile graphics into VRAM 0x8000
  a.ldHL_label('tile_data');
  a.ldDE(0x8000);
  a.ldBC(TOTAL_TILES * 16);
  a.label('bl_copy_tiles');
  a.ldAHLi().ldDEA().incDE().decBC();
  a.ldAB().orC().jrNZ('bl_copy_tiles');

  // Clear BG map 0x9800..0x9BFF
  a.ldHL(0x9800);
  a.ldBC(0x0400);
  a.label('bl_clear_bg');
  a.xorA().ldHLiA().decBC();
  a.ldAB().orC().jrNZ('bl_clear_bg');

  // Clear OAM
  a.ldHL(0xfe00);
  a.ldB(160);
  a.label('bl_clear_oam');
  a.xorA().ldHLiA().decB().jrNZ('bl_clear_oam');

  // Clear 4x16 grid & state variables
  a.ldHL(GRID_BASE);
  a.ldB(64);
  a.label('bl_clear_grid');
  a.xorA().ldHLiA().decB().jrNZ('bl_clear_grid');

  a.xorA();
  a.ldAddrA(VAR_CUR_STEP);
  a.ldAddrA(VAR_ACTIVE_TRK);
  a.ldAddrA(VAR_PLAY_STEP);
  a.ldAddrA(VAR_TICK_CNT);
  a.ldAddrA(VAR_LINKED);
  a.ldAddrA(VAR_LINK_HOLD);
  a.ldAddrA(VAR_TX_PHASE);
  a.ldAddrA(VAR_PASS_TX);
  a.ldAddrA(VAR_PASS_TRK);
  a.ldAddrA(VAR_SYNC_PLAY);
  a.ldAddrA(VAR_PREV_DPAD);
  a.ldAddrA(VAR_PREV_BTN);
  a.ldAddrA(VAR_CLAIMED);
  a.ldA(1).ldAddrA(VAR_BPM_IDX);
  a.ldA(1).ldAddrA(VAR_MY_TURN);
  a.ldA(0xff).ldAddrA(VAR_PREV_PASS);
  a.ldA(1).ldAddrA(VAR_DIRTY);

  // Static Studio UI
  emitText(1, 0, 'PASS THE BEAT');
  emitText(1, 14, 'BPM');
  for (let col = 0; col < 20; col++) {
    a.ldA(T_DIV).ldAddrA(0x9800 + 2 * 32 + col);
    a.ldA(T_DIV).ldAddrA(0x9800 + 12 * 32 + col);
  }
  emitText(4, 0, 'LD');
  emitText(6, 0, 'AR');
  emitText(8, 0, 'BS');
  emitText(10, 0, 'DR');
  emitText(15, 1, 'A:NOTE  B:CLR');
  emitText(16, 1, 'ST:PASS  SL:BPM');

  a.call('redraw_grid_and_hud');

  // Palettes & LCD on (BG + OBJ)
  a.ldA(0xe4).ldhWrite(0x47).ldhWrite(0x48).ldhWrite(0x49);
  a.xorA().ldhWrite(0x42).ldhWrite(0x43);
  a.ldA(0x93).ldhWrite(0x40);
  a.ldA(0x01).ldhWrite(0xff); // VBlank IRQ only (locked 60 FPS)
  a.ei();

  // ================= MAIN LOOP =================
  a.label('main_loop');
  a.xorA().ldAddrA(VAR_VBLANK);
  a.label('wait_vb');
  a.halt();
  a.ldAAddr(VAR_VBLANK).orA(0).jrZ('wait_vb');

  // ---- VBlank VRAM Update ----
  a.ldAAddr(VAR_DIRTY).orA(0).jrZ('bl_update_oam');
  a.xorA().ldAddrA(VAR_DIRTY);
  a.call('redraw_grid_and_hud');

  // ---- Update OAM Sprites ----
  a.label('bl_update_oam');
  a.ldHL(0xfe00);
  // Sprite 0: Playhead arrow at row 3, col = 3 + play_step
  a.ldA(3 * 8 + 16).ldHLiA();
  a.ldAAddr(VAR_PLAY_STEP).addA(3).slaA().slaA().slaA().addA(8).ldHLiA();
  a.ldA(T_PLAYHEAD).ldHLiA();
  a.xorA().ldHLiA();

  // Sprite 1: Edit Cursor bracket (visible when MY_TURN == 1)
  a.ldAAddr(VAR_MY_TURN).orA(0).jrZ('bl_hide_cursor');
  a.ldAAddr(VAR_ACTIVE_TRK).slaA().addA(4).slaA().slaA().slaA().addA(16).ldHLiA();
  a.ldAAddr(VAR_CUR_STEP).addA(3).slaA().slaA().slaA().addA(8).ldHLiA();
  a.ldA(T_CURSOR).ldHLiA();
  a.xorA().ldHLiA();
  a.jr('bl_read_joy');

  a.label('bl_hide_cursor');
  a.xorA().ldHLiA().ldHLiA().ldHLiA().ldHLiA();

  // ---- Read Joypad & Compute Rising Edges ----
  a.label('bl_read_joy');
  a.ldA(0x20).ldhWrite(0x00);
  a.ldhRead(0x00).ldhRead(0x00).cpl().andA(0x0f).ldAddrA(VAR_DPAD);
  a.ldA(0x10).ldhWrite(0x00);
  a.ldhRead(0x00).ldhRead(0x00).cpl().andA(0x0f).ldAddrA(VAR_BTN);

  a.ldAAddr(VAR_PREV_DPAD).cpl().ldBA();
  a.ldAAddr(VAR_DPAD).ldAddrA(VAR_PREV_DPAD);
  a.emit(0xa0); // AND B
  a.ldAddrA(VAR_NEW_DPAD);

  a.ldAAddr(VAR_PREV_BTN).cpl().ldBA();
  a.ldAAddr(VAR_BTN).ldAddrA(VAR_PREV_BTN);
  a.emit(0xa0); // AND B
  a.ldAddrA(VAR_NEW_BTN);

  // Only process edits when it's your turn
  a.ldAAddr(VAR_MY_TURN).orA(0).jpZ('bl_input_done');

  // SELECT: Cycle BPM (1 / 2 / 3)
  a.ldAAddr(VAR_NEW_BTN).bitA(2).jrZ('bl_chk_start');
  a.ldAAddr(VAR_BPM_IDX).incA().cpA(3).jrC('bl_bpm_ok');
  a.xorA();
  a.label('bl_bpm_ok');
  a.ldAddrA(VAR_BPM_IDX);
  a.ldA(1).ldAddrA(VAR_DIRTY);

  // START: End Turn & Pass to Friend (or next track in Solo mode)
  a.label('bl_chk_start');
  a.ldAAddr(VAR_NEW_BTN).bitA(3).jrZ('bl_chk_left');
  a.xorA().ldAddrA(VAR_CUR_STEP);
  a.call('sfx_turn_chime');
  a.ldAAddr(VAR_LINKED).orA(0).jrNZ('bl_start_pass_2p');
  // Solo mode: advance directly to next track
  a.ldAAddr(VAR_ACTIVE_TRK).incA().andA(0x03).ldAddrA(VAR_ACTIVE_TRK);
  a.ldA(1).ldAddrA(VAR_DIRTY);
  a.jr('bl_chk_left');

  a.label('bl_start_pass_2p');
  // Linked 2P mode: flush all 16 steps of finished track (PASS_TX 30..15), then broadcast PASS (14..1)
  a.ldAAddr(VAR_ACTIVE_TRK).incA().andA(0x03).ldAddrA(VAR_PASS_TRK);
  a.xorA().ldAddrA(VAR_MY_TURN);
  a.ldA(1).ldAddrA(VAR_CLAIMED);
  a.ldA(30).ldAddrA(VAR_PASS_TX);
  a.ldA(1).ldAddrA(VAR_DIRTY);
  a.jp('bl_input_done');

  // LEFT
  a.label('bl_chk_left');
  a.ldAAddr(VAR_NEW_DPAD).bitA(1).jrZ('bl_chk_right');
  a.ldAAddr(VAR_CUR_STEP).decA().andA(0x0f).ldAddrA(VAR_CUR_STEP);

  // RIGHT
  a.label('bl_chk_right');
  a.ldAAddr(VAR_NEW_DPAD).bitA(0).jrZ('bl_chk_a_up');
  a.ldAAddr(VAR_CUR_STEP).incA().andA(0x0f).ldAddrA(VAR_CUR_STEP);

  // A or UP: Place / increment note
  a.label('bl_chk_a_up');
  a.ldAAddr(VAR_NEW_BTN).bitA(0).jrNZ('bl_do_inc_note');
  a.ldAAddr(VAR_NEW_DPAD).bitA(2).jrZ('bl_chk_down');

  a.label('bl_do_inc_note');
  a.ldA(1).ldAddrA(VAR_CLAIMED);
  a.ldAAddr(VAR_ACTIVE_TRK).ldAddrA(VAR_PREVIEW_TRK);
  a.ldAAddr(VAR_CUR_STEP);
  a.call('read_grid_cell');
  a.incA();
  a.ldCA();
  a.ldAAddr(VAR_ACTIVE_TRK).cpA(3).jrZ('bl_max_drum');
  a.ldAC().cpA(8).jrC('bl_store_note');
  a.ldA(1);
  a.jr('bl_store_note');
  a.label('bl_max_drum');
  a.ldAC().cpA(5).jrC('bl_store_note');
  a.ldA(1);

  a.label('bl_store_note');
  a.ldAddrA(VAR_PREVIEW_VAL);
  a.ldAAddr(VAR_ACTIVE_TRK).ldBA();
  a.ldAAddr(VAR_CUR_STEP).ldCA();
  a.ldAAddr(VAR_PREVIEW_VAL).ldDA();
  a.call('write_grid_cell_bcd');
  a.call('play_note_sfx');
  a.jr('bl_input_done');

  // DOWN: Decrement note pitch
  a.label('bl_chk_down');
  a.ldAAddr(VAR_NEW_DPAD).bitA(3).jrZ('bl_chk_b');
  a.ldA(1).ldAddrA(VAR_CLAIMED);
  a.ldAAddr(VAR_ACTIVE_TRK).ldAddrA(VAR_PREVIEW_TRK);
  a.ldAAddr(VAR_CUR_STEP);
  a.call('read_grid_cell');
  a.cpA(2).jrC('bl_down_wrap');
  a.decA();
  a.jr('bl_store_note');
  a.label('bl_down_wrap');
  a.ldAAddr(VAR_ACTIVE_TRK).cpA(3).jrZ('bl_down_drum');
  a.ldA(7);
  a.jr('bl_store_note');
  a.label('bl_down_drum');
  a.ldA(4);
  a.jr('bl_store_note');

  // B: Clear note
  a.label('bl_chk_b');
  a.ldAAddr(VAR_NEW_BTN).bitA(1).jrZ('bl_input_done');
  a.ldA(1).ldAddrA(VAR_CLAIMED);
  a.ldAAddr(VAR_ACTIVE_TRK).ldBA();
  a.ldAAddr(VAR_CUR_STEP).ldCA();
  a.ldD(0);
  a.call('write_grid_cell_bcd');

  a.label('bl_input_done');

  // ---- Step Sequencer Playback Clock ----
  a.ldAAddr(VAR_TICK_CNT).incA().ldAddrA(VAR_TICK_CNT);
  a.ldBA();
  a.ldAAddr(VAR_BPM_IDX).cpA(0).jrZ('bl_bpm_slow');
  a.cpA(1).jrZ('bl_bpm_mid');
  a.ldA(6);
  a.jr('bl_bpm_cmp');
  a.label('bl_bpm_slow');
  a.ldA(10);
  a.jr('bl_bpm_cmp');
  a.label('bl_bpm_mid');
  a.ldA(8);
  a.label('bl_bpm_cmp');
  a.ldCA();
  a.ldAB().cpC().jrC('bl_serial_poll');

  a.xorA().ldAddrA(VAR_TICK_CNT);
  a.ldAAddr(VAR_PLAY_STEP).incA().andA(0x0f).ldAddrA(VAR_PLAY_STEP);
  a.orA(0).jrNZ('bl_trigger_tracks');
  a.ldA(1).ldAddrA(VAR_SYNC_PLAY);

  a.label('bl_trigger_tracks');
  a.ldD(0);
  a.label('bl_trk_loop');
  a.ldAD().ldAddrA(VAR_PREVIEW_TRK);
  a.ldAAddr(VAR_PLAY_STEP);
  a.call('read_grid_cell');
  a.orA(0).jrZ('bl_trk_next');
  a.ldAddrA(VAR_PREVIEW_VAL);
  a.pushDE();
  a.call('play_note_sfx');
  a.popDE();
  a.label('bl_trk_next');
  a.incD();
  a.ldAD().cpA(4).jrC('bl_trk_loop');

  // ---- Non-Blocking Link Cable Sync ----
  a.label('bl_serial_poll');
  a.ldhRead(0x02).bitA(7).jpNZ('bl_serial_busy');

  a.ldhRead(0x01);
  a.cpA(0xff).jpZ('bl_serial_unlinked');

  a.ldBA();
  a.ldAAddr(VAR_LINKED).orA(0).jrNZ('bl_already_linked');
  a.ldA(1).ldAddrA(VAR_LINKED);
  a.ldA(1).ldAddrA(VAR_DIRTY);
  a.label('bl_already_linked');
  a.ldA(120).ldAddrA(VAR_LINK_HOLD);

  // 0x00..0x7F: Cell update for peer's active track
  a.ldAB().bitA(7).jrNZ('bl_rx_ctrl');
  a.ldAAddr(VAR_MY_TURN).orA(0).jpNZ('bl_start_tx');
  a.ldAB().srlA().srlA().srlA().andA(0x0f).ldCA();
  a.ldAB().andA(0x07).ldDA();
  a.ldAAddr(VAR_ACTIVE_TRK).ldBA();
  a.call('write_grid_cell_bcd');
  a.jp('bl_start_tx');

  a.label('bl_rx_ctrl');
  a.ldAB().cpA(0x80).jpZ('bl_start_tx');

  // 0x90..0x93: Peer owns active track 0..3
  a.ldAB().andA(0xfc).cpA(0x90).jrNZ('bl_rx_chk_pass');
  a.ldAAddr(VAR_PASS_TX).orA(0).jpNZ('bl_start_tx');
  a.ldAAddr(VAR_CLAIMED).orA(0).jrZ('bl_yield_to_peer');
  a.ldAAddr(VAR_MY_TURN).orA(0).jpNZ('bl_start_tx');
  a.label('bl_yield_to_peer');
  a.ldA(0xff).ldAddrA(VAR_PREV_PASS);
  a.ldAB().andA(0x03).ldCA();
  a.ldAAddr(VAR_ACTIVE_TRK).cpC().jrNZ('bl_yield_apply');
  a.ldAAddr(VAR_MY_TURN).orA(0).jpZ('bl_start_tx');
  a.label('bl_yield_apply');
  a.ldAC().ldAddrA(VAR_ACTIVE_TRK);
  a.xorA().ldAddrA(VAR_MY_TURN);
  a.ldA(1).ldAddrA(VAR_CLAIMED);
  a.ldA(1).ldAddrA(VAR_DIRTY);
  a.jp('bl_start_tx');

  // 0xA0..0xA3: Peer PASSED TURN to us!
  a.label('bl_rx_chk_pass');
  a.ldAB().andA(0xfc).cpA(0xa0).jrNZ('bl_rx_chk_bpm');
  a.ldAAddr(VAR_PREV_PASS).cpB().jpZ('bl_start_tx');
  a.ldAB().ldAddrA(VAR_PREV_PASS);
  a.andA(0x03).ldAddrA(VAR_ACTIVE_TRK);
  a.ldA(1).ldAddrA(VAR_MY_TURN);
  a.ldA(1).ldAddrA(VAR_CLAIMED);
  a.xorA().ldAddrA(VAR_CUR_STEP);
  a.ldA(1).ldAddrA(VAR_DIRTY);
  a.call('sfx_turn_chime');
  a.jp('bl_start_tx');

  // 0xB0..0xB2: BPM sync
  a.label('bl_rx_chk_bpm');
  a.ldAB().andA(0xfc).cpA(0xb0).jrNZ('bl_rx_chk_beat');
  a.ldAB().andA(0x03).cpA(3).jpNC('bl_start_tx');
  a.ldCA();
  a.ldAAddr(VAR_BPM_IDX).cpC().jpZ('bl_start_tx');
  a.ldAC().ldAddrA(VAR_BPM_IDX);
  a.ldA(1).ldAddrA(VAR_DIRTY);
  a.jp('bl_start_tx');

  // 0xC0: Playhead downbeat sync
  a.label('bl_rx_chk_beat');
  a.ldAB().cpA(0xc0).jpNZ('bl_start_tx');
  a.ldAAddr(VAR_MY_TURN).orA(0).jpNZ('bl_start_tx');
  a.xorA().ldAddrA(VAR_PLAY_STEP).ldAddrA(VAR_TICK_CNT);
  a.jp('bl_start_tx');

  a.label('bl_serial_unlinked');
  a.ldAAddr(VAR_LINK_HOLD).orA(0).jrZ('bl_mark_solo');
  a.decA().ldAddrA(VAR_LINK_HOLD);
  a.jr('bl_start_tx');
  a.label('bl_mark_solo');
  a.ldAAddr(VAR_LINKED).orA(0).jrZ('bl_start_tx');
  a.xorA().ldAddrA(VAR_LINKED).ldAddrA(VAR_CLAIMED);
  a.ldA(1).ldAddrA(VAR_MY_TURN);
  a.ldA(1).ldAddrA(VAR_DIRTY);

  // ---- Start Next Outgoing Serial Byte ----
  a.label('bl_start_tx');
  a.ldAAddr(VAR_PASS_TX).orA(0).jrZ('bl_tx_chk_owner');
  a.decA().ldAddrA(VAR_PASS_TX);
  a.cpA(14).jrC('bl_tx_send_pass');
  // PASS_TX was 30..15 -> now 29..14 -> step = PASS_TX - 14 (15..0) of finished track
  a.subA(14).ldBA();
  a.jr('bl_tx_cell');

  a.label('bl_tx_send_pass');
  // Switch local active track pointer when entering pass-broadcast phase
  a.ldAAddr(VAR_PASS_TRK).ldCA();
  a.ldAAddr(VAR_ACTIVE_TRK).cpC().jrZ('bl_tx_emit_pass');
  a.ldAC().ldAddrA(VAR_ACTIVE_TRK);
  a.ldA(1).ldAddrA(VAR_DIRTY);
  a.label('bl_tx_emit_pass');
  a.ldAAddr(VAR_PASS_TRK).orA(0xa0);
  a.jp('bl_emit_sb');

  a.label('bl_tx_chk_owner');
  a.ldAAddr(VAR_MY_TURN).orA(0).jrZ('bl_tx_idle');
  a.ldAAddr(VAR_CLAIMED).orA(0).jrNZ('bl_tx_active');
  a.label('bl_tx_idle');
  a.ldA(0x80);
  a.jp('bl_emit_sb');

  a.label('bl_tx_active');
  a.ldAAddr(VAR_SYNC_PLAY).orA(0).jrZ('bl_tx_rr');
  a.xorA().ldAddrA(VAR_SYNC_PLAY);
  a.ldA(0xc0);
  a.jr('bl_emit_sb');

  a.label('bl_tx_rr');
  a.ldAAddr(VAR_TX_PHASE).ldBA();
  a.incA().cpA(18).jrC('bl_tx_ph_ok');
  a.xorA();
  a.label('bl_tx_ph_ok');
  a.ldAddrA(VAR_TX_PHASE);

  // Phase 0 = owner claim (0x90..0x93), Phase 1 = BPM (0xB0..0xB2), Phases 2..17 = steps 0..15
  a.ldAB().cpA(0).jrZ('bl_tx_claim');
  a.cpA(1).jrZ('bl_tx_bpm');
  a.subA(2).ldBA();
  a.jr('bl_tx_cell');

  a.label('bl_tx_bpm');
  a.ldAAddr(VAR_BPM_IDX).orA(0xb0);
  a.jr('bl_emit_sb');

  a.label('bl_tx_claim');
  a.ldAAddr(VAR_ACTIVE_TRK).orA(0x90);
  a.jr('bl_emit_sb');

  a.label('bl_tx_cell');
  a.pushBC();
  a.ldAAddr(VAR_ACTIVE_TRK).ldAddrA(VAR_PREVIEW_TRK);
  a.ldAB();
  a.call('read_grid_cell');
  a.popBC();
  a.ldCA();
  a.ldAB().slaA().slaA().slaA().orC().andA(0x7f);

  a.label('bl_emit_sb');
  a.ldhWrite(0x01);
  a.ldA(0x81).ldhWrite(0x02);

  a.label('bl_serial_busy');
  a.jp('main_loop');

  // ================= SUBROUTINES =================

  // read_grid_cell: Input VAR_PREVIEW_TRK (0..3), A = step (0..15) -> Output A = value (0..7)
  // Preserves DE so track loops don't get clobbered.
  a.label('read_grid_cell');
  a.pushDE();
  a.andA(0x0f).ldCA();
  a.ldAAddr(VAR_PREVIEW_TRK).andA(0x03).swapA().orC();
  a.ldEA();
  a.ldD(0);
  a.ldHL(GRID_BASE);
  a.addHLDE();
  a.ldAHL();
  a.popDE();
  a.ret();

  // write_grid_cell_bcd: B=track(0..3), C=step(0..15), D=val(0..7); sets VAR_DIRTY if changed
  a.label('write_grid_cell_bcd');
  a.pushDE();
  a.ldAB().andA(0x03).swapA().ldAddrA(VAR_TMP_A);
  a.ldAC().andA(0x0f).ldBA();
  a.ldAAddr(VAR_TMP_A).orB();
  a.ldEA();
  a.ldD(0);
  a.ldHL(GRID_BASE);
  a.addHLDE();
  a.popDE();
  a.ldAHL().cpD().jrZ('wgc_same');
  a.ldAD().ldHLA();
  a.ldA(1).ldAddrA(VAR_DIRTY);
  a.label('wgc_same');
  a.ret();

  // redraw_grid_and_hud: Draws BPM digit, Link icon, active track arrow, 4x16 grid, and turn status
  a.label('redraw_grid_and_hud');
  // BPM level '1'..'3' at row 1, col 17
  a.ldAAddr(VAR_BPM_IDX).addA(2).ldAddrA(0x9800 + 1 * 32 + 17);
  // Link / Solo icon at row 1, col 19
  a.ldAAddr(VAR_LINKED).orA(0).jrZ('hud_solo');
  a.ldA(T_LINK);
  a.jr('hud_put_icon');
  a.label('hud_solo');
  a.ldA(T_SOLO);
  a.label('hud_put_icon');
  a.ldAddrA(0x9800 + 1 * 32 + 19);

  // Active track '>' pointer at col 2 of rows 4, 6, 8, 10
  for (let trk = 0; trk < 4; trk++) {
    const vramRow = 4 + trk * 2;
    a.ldAAddr(VAR_ACTIVE_TRK).cpA(trk).jrZ(`trk_arr_on_${trk}`);
    a.ldA(T_EMPTY);
    a.jr(`trk_arr_put_${trk}`);
    a.label(`trk_arr_on_${trk}`);
    a.ldA(T_ARROW);
    a.label(`trk_arr_put_${trk}`);
    a.ldAddrA(0x9800 + vramRow * 32 + 2);
  }

  // Draw all 4 tracks x 16 steps (unrolled by track for ultra-fast VBlank completion!)
  for (let trk = 0; trk < 4; trk++) {
    const vramBase = 0x9800 + (4 + trk * 2) * 32 + 3;
    a.ldHL(GRID_BASE + trk * 16);
    a.ldDE(vramBase);
    a.ldB(0); // step 0..15
    a.label(`draw_t${trk}_loop`);
    a.ldAHLi(); // A = val 0..7
    a.orA(0).jrNZ(`draw_t${trk}_bar`);
    // Empty cell: downbeat (step & 3 == 0) gets T_BEAT else T_DOT
    a.ldAB().andA(0x03).jrZ(`draw_t${trk}_beat`);
    a.ldA(T_DOT);
    a.jr(`draw_t${trk}_put`);
    a.label(`draw_t${trk}_beat`);
    a.ldA(T_BEAT);
    a.jr(`draw_t${trk}_put`);
    a.label(`draw_t${trk}_bar`);
    a.addA(T_BAR1 - 1);
    a.label(`draw_t${trk}_put`);
    a.ldDEA();
    a.incDE();
    a.incB();
    a.ldAB().cpA(16).jrC(`draw_t${trk}_loop`);
  }

  // Turn banner at Row 13 ("YOUR TURN   T1" or "WAIT P2     T2")
  a.ldAAddr(VAR_MY_TURN).orA(0).jrZ('hud_wait_banner');
  emitText(13, 1, 'YOUR TURN    T');
  a.jr('hud_trk_num');
  a.label('hud_wait_banner');
  emitText(13, 1, 'WAIT PEER    T');
  a.label('hud_trk_num');
  a.ldAAddr(VAR_ACTIVE_TRK).addA(2).ldAddrA(0x9800 + 13 * 32 + 15);
  a.ret();

  // play_note_sfx: Plays note VAR_PREVIEW_VAL (1..7) on hardware channel VAR_PREVIEW_TRK (0..3)
  a.label('play_note_sfx');
  a.ldAAddr(VAR_PREVIEW_TRK);
  a.cpA(0).jrZ('sfx_ch1_lead');
  a.cpA(1).jpZ('sfx_ch2_synth');
  a.cpA(2).jpZ('sfx_ch3_bass');
  a.jp('sfx_ch4_drums');

  // Track 0: Lead Pulse 1 (C5 D5 E5 G5 A5 C6 D6 — warm 50% duty square)
  a.label('sfx_ch1_lead');
  a.ldAAddr(VAR_PREVIEW_VAL).decA().slaA(); // (val-1)*2
  a.ldEA().ldD(0);
  a.ldHL_label('lead_freq_table');
  a.addHLDE();
  a.xorA().ldhWrite(0x10); // NR10 no sweep
  a.ldA(0x88).ldhWrite(0x11); // NR11 50% duty, crisp length
  a.ldA(0xd2).ldhWrite(0x12); // NR12 vol 13, smooth decay
  a.ldAHLi().ldhWrite(0x13); // NR13 freq lo
  a.ldAHL().orA(0xc0).ldhWrite(0x14); // NR14 trigger + length enable
  a.ret();

  // Track 1: Synth Pulse 2 (C4 E4 G4 A4 B4 C5 D5 — punchy 25% duty chiptune arp)
  a.label('sfx_ch2_synth');
  a.ldAAddr(VAR_PREVIEW_VAL).decA().slaA();
  a.ldEA().ldD(0);
  a.ldHL_label('synth_freq_table');
  a.addHLDE();
  a.ldA(0x4a).ldhWrite(0x16); // NR21 25% duty
  a.ldA(0xb2).ldhWrite(0x17); // NR22 vol 11, decay
  a.ldAHLi().ldhWrite(0x18); // NR23 freq lo
  a.ldAHL().orA(0xc0).ldhWrite(0x19); // NR24 trigger
  a.ret();

  // Track 2: Bass Wave RAM (C3 D3 E3 F3 G3 A3 C4 — deep retro bass)
  a.label('sfx_ch3_bass');
  a.ldAAddr(VAR_PREVIEW_VAL).decA().slaA();
  a.ldEA().ldD(0);
  a.ldHL_label('bass_freq_table');
  a.addHLDE();
  a.ldA(0x80).ldhWrite(0x1a); // NR30 DAC on
  a.ldA(0xd0).ldhWrite(0x1b); // NR31 crisp bass length
  a.ldA(0x20).ldhWrite(0x1c); // NR32 100% volume
  a.ldAHLi().ldhWrite(0x1d); // NR33 freq lo
  a.ldAHL().orA(0xc0).ldhWrite(0x1e); // NR34 trigger
  a.ret();

  // Track 3: Drums Noise LFSR (1=Kick, 2=Closed Hat, 3=Snare, 4=Open Crash)
  a.label('sfx_ch4_drums');
  a.ldAAddr(VAR_PREVIEW_VAL);
  a.cpA(1).jrZ('drum_kick');
  a.cpA(2).jrZ('drum_hat');
  a.cpA(3).jrZ('drum_snare');
  // 4: Open Crash
  a.ldA(0x24).ldhWrite(0x20);
  a.ldA(0xc2).ldhWrite(0x21);
  a.ldA(0x22).ldhWrite(0x22);
  a.ldA(0xc0).ldhWrite(0x23);
  a.ret();

  a.label('drum_kick');
  a.ldA(0x36).ldhWrite(0x20);
  a.ldA(0xf1).ldhWrite(0x21);
  a.ldA(0x64).ldhWrite(0x22);
  a.ldA(0xc0).ldhWrite(0x23);
  a.ret();

  a.label('drum_hat');
  a.ldA(0x3a).ldhWrite(0x20);
  a.ldA(0xa1).ldhWrite(0x21);
  a.ldA(0x01).ldhWrite(0x22);
  a.ldA(0xc0).ldhWrite(0x23);
  a.ret();

  a.label('drum_snare');
  a.ldA(0x30).ldhWrite(0x20);
  a.ldA(0xe1).ldhWrite(0x21);
  a.ldA(0x43).ldhWrite(0x22);
  a.ldA(0xc0).ldhWrite(0x23);
  a.ret();

  // Turn pass chime (brief cheerful sparkle on Ch1)
  a.label('sfx_turn_chime');
  a.ldA(0x16).ldhWrite(0x10);
  a.ldA(0x80).ldhWrite(0x11);
  a.ldA(0xc2).ldhWrite(0x12);
  a.ldA(0x83).ldhWrite(0x13);
  a.ldA(0xc7).ldhWrite(0x14);
  a.ret();

  // ================= MUSICAL FREQUENCY TABLES =================
  // GB Pulse freq = 2048 - (131072 / Hz)
  // C5=523, D5=587, E5=659, G5=784, A5=880, C6=1047, D6=1175
  a.label('lead_freq_table');
  a.dw(1797).dw(1825).dw(1849).dw(1881).dw(1899).dw(1923).dw(1936);

  // C4=262, E4=330, G4=392, A4=440, B4=494, C5=523, D5=587
  a.label('synth_freq_table');
  a.dw(1547).dw(1651).dw(1714).dw(1750).dw(1783).dw(1797).dw(1825);

  // GB Wave freq = 2048 - (65536 / Hz)
  // C3=131, D3=147, E3=165, F3=175, G3=196, A3=220, C4=262
  a.label('bass_freq_table');
  a.dw(1548).dw(1602).dw(1651).dw(1674).dw(1714).dw(1750).dw(1798);

  // Punchy retro triangle-saw hybrid bass waveform (32 4-bit samples = 16 bytes)
  a.label('wave_ram_data');
  a.db(
    0x02, 0x46, 0x8a, 0xce, 0xff, 0xee, 0xdc, 0xba,
    0x98, 0x76, 0x54, 0x32, 0x10, 0x01, 0x12, 0x21
  );

  // ================= TILE GRAPHICS (45 TILES) =================
  a.label('tile_data');
  // 0: Empty
  a.db(...encodeTile(['........', '........', '........', '........', '........', '........', '........', '........']));
  // 1..10: Digits 0..9
  for (const d of DIGIT_TILES) {
    a.db(...encodeTile(d));
  }
  // 11: Empty off-beat dot
  a.db(...encodeTile(['........', '........', '........', '...11...', '...11...', '........', '........', '........']));
  // 12: Empty downbeat marker
  a.db(...encodeTile(['........', '........', '..2222..', '..2..2..', '..2..2..', '..2222..', '........', '........']));
  // 13..19: Pitch / drum blocks 1..7 (visually rising step bars!)
  a.db(...encodeTile(['........', '........', '........', '........', '........', '.222222.', '.333333.', '........']));
  a.db(...encodeTile(['........', '........', '........', '........', '.222222.', '.322223.', '.333333.', '........']));
  a.db(...encodeTile(['........', '........', '........', '.222222.', '.322223.', '.322223.', '.333333.', '........']));
  a.db(...encodeTile(['........', '........', '.222222.', '.322223.', '.323323.', '.322223.', '.333333.', '........']));
  a.db(...encodeTile(['........', '.222222.', '.322223.', '.323323.', '.323323.', '.322223.', '.333333.', '........']));
  a.db(...encodeTile(['.222222.', '.323323.', '.322223.', '.323323.', '.322223.', '.323323.', '.333333.', '........']));
  a.db(...encodeTile(['.333333.', '.311113.', '.313313.', '.313313.', '.313313.', '.311113.', '.333333.', '........']));
  // 20: Playhead arrow (down triangle)
  a.db(...encodeTile(['........', '.333333.', '.322223.', '..3223..', '...33...', '........', '........', '........']));
  // 21: Edit cursor corner bracket
  a.db(...encodeTile(['333..333', '3......3', '3......3', '........', '........', '3......3', '3......3', '333..333']));
  // 22: Active track pointer '>'
  a.db(...encodeTile(['........', '.33.....', '.333....', '.3333...', '.333....', '.33.....', '........', '........']));
  // 23: Link Connected icon
  a.db(...encodeTile(['.333333.', '33....33', '33.33.33', '33333333', '33.33.33', '33....33', '.333333.', '........']));
  // 24: Solo icon
  a.db(...encodeTile(['........', '..2222..', '.2....2.', '.2.22.2.', '.2....2.', '..2222..', '........', '........']));
  // 25: Studio divider
  a.db(...encodeTile(['........', '........', '........', '22222222', '11111111', '........', '........', '........']));

  // 26..44: Crisp 8x8 pixel letters
  const LETTERS: string[][] = [
    // 26: A
    ['..3333..', '.33..33.', '33....33', '33333333', '33....33', '33....33', '33....33', '........'],
    // 27: B
    ['333333..', '33...33.', '33...33.', '333333..', '33...33.', '33...33.', '333333..', '........'],
    // 28: C
    ['.33333..', '33...33.', '33......', '33......', '33......', '33...33.', '.33333..', '........'],
    // 29: D
    ['33333...', '33..33..', '33...33.', '33...33.', '33...33.', '33..33..', '33333...', '........'],
    // 30: E
    ['3333333.', '33......', '33......', '333333..', '33......', '33......', '3333333.', '........'],
    // 31: G
    ['.33333..', '33...33.', '33......', '33..333.', '33...33.', '33...33.', '.33333..', '........'],
    // 32: I
    ['.33333..', '...33...', '...33...', '...33...', '...33...', '...33...', '.33333..', '........'],
    // 33: L
    ['33......', '33......', '33......', '33......', '33......', '33......', '3333333.', '........'],
    // 34: M
    ['33...33.', '333.333.', '3333333.', '33.3.33.', '33...33.', '33...33.', '33...33.', '........'],
    // 35: N
    ['33...33.', '333..33.', '3333.33.', '33.3333.', '33..333.', '33...33.', '33...33.', '........'],
    // 36: O
    ['.33333..', '33...33.', '33...33.', '33...33.', '33...33.', '33...33.', '.33333..', '........'],
    // 37: P
    ['333333..', '33...33.', '33...33.', '333333..', '33......', '33......', '33......', '........'],
    // 38: R
    ['333333..', '33...33.', '33...33.', '333333..', '33..33..', '33...33.', '33...33.', '........'],
    // 39: S
    ['.33333..', '33...33.', '33......', '.33333..', '.....33.', '33...33.', '.33333..', '........'],
    // 40: T
    ['3333333.', '...33...', '...33...', '...33...', '...33...', '...33...', '...33...', '........'],
    // 41: U
    ['33...33.', '33...33.', '33...33.', '33...33.', '33...33.', '33...33.', '.33333..', '........'],
    // 42: W
    ['33...33.', '33...33.', '33...33.', '33.3.33.', '3333333.', '333.333.', '33...33.', '........'],
    // 43: Y
    ['33...33.', '33...33.', '.33.33..', '..333...', '...33...', '...33...', '...33...', '........'],
    // 44: ':'
    ['........', '...33...', '...33...', '........', '...33...', '...33...', '........', '........'],
    // 45: H
    ['33...33.', '33...33.', '33...33.', '3333333.', '33...33.', '33...33.', '33...33.', '........'],
  ];
  for (const glyph of LETTERS) {
    a.db(...encodeTile(glyph));
  }

  return a.finalize('PASS THE BEAT');
}

export const BUILTIN_CARTRIDGES: BuiltinCartridge[] = [
  {
    id: 'pong',
    title: 'PONG',
    fileName: 'pong.gb',
    subtitle: '2-Player Link Cable Paddle Duel',
    supportsLinkCable: true,
    buildRom: buildPongRom,
  },
  {
    id: 'snake',
    title: 'SNAKE',
    fileName: 'snake.gb',
    subtitle: '2-Player Link Cable Snake Arena',
    supportsLinkCable: true,
    buildRom: buildSnakeRom,
  },
  {
    id: 'tank-duel',
    title: 'TANK DUEL',
    fileName: 'tank-duel.gb',
    subtitle: 'Full-Map 2P Tanks · Power-Ups, Bombs & Glue',
    supportsLinkCable: true,
    buildRom: buildTankDuelRom,
  },
  {
    id: 'pass-the-beat',
    title: 'PASS THE BEAT',
    fileName: 'pass-the-beat.gb',
    subtitle: '4-Track Turn-Based 2P Music Maker',
    supportsLinkCable: true,
    buildRom: buildPassTheBeatRom,
  },
];
