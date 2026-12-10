import type { GBButton } from '../types';
import type { GameBoyAPU } from './apu';

export interface SerialLinkCallbacks {
  /** Called when this Game Boy initiates a master-clock serial transfer (SC = 0x81). */
  onMasterTransfer: (seq: number, outByte: number) => void;
  /** Called when this Game Boy consumes a peer master byte as slave and returns its SB byte. */
  onSlaveReply: (seq: number, replyByte: number) => void;
  /** Called when this Game Boy arms external-clock slave mode (SC = 0x80) with its SB byte. */
  onSlaveArm?: (armId: number, byte: number) => void;
  /** True when a remote Game Boy peer is linked. */
  isLinked: () => boolean;
}

const TIMER_THRESHOLDS = [1024, 16, 64, 256];
const SERIAL_WATCHDOG_POLLING_MS = 600;
const SERIAL_WATCHDOG_PROBE_MS = 450;
const SERIAL_WATCHDOG_LOCKSTEP_MS = 2500;
const SERIAL_INBOX_IDLE_TTL_MS = 2500;
const SERIAL_INBOX_BURST_TTL_MS = 15_000;
const SERIAL_INBOX_MAX = 2048;
const MAX_PIPELINED_BURST = 48;

function isAlwaysStrictControlByte(b: number): boolean {
  // Handshake, round-start, game-over, and disconnect bytes always barrier-sync 1-to-1
  return b === 0x29 || b === 0x55 || b === 0x30 || b === 0xaa || b === 0xff;
}

function isTransitionControlByte(b: number): boolean {
  // Menu confirm bytes barrier-sync on initial press, then allow full-speed polling while waiting
  return b === 0x50 || b === 0x60 || b === 0x20;
}

function isSteadyStateSlaveByte(b: number): boolean {
  // Steady-state polling values (stack heights 0x00..0x14, cursors 0x00..0x05 / 0x1C..0x1F, idle 0x00, bulk ack 0x80)
  return b <= 0x1f || b === 0x80;
}

interface QueuedSerialByte {
  seq: number;
  byte: number;
  ts: number;
}

export class GameBoyMMU {
  public rom: Uint8Array = new Uint8Array(0x8000);
  public vram = new Uint8Array(0x2000);
  public eram = new Uint8Array(0x8000); // up to 32KB external battery RAM
  public wram = new Uint8Array(0x2000);
  public oam = new Uint8Array(0xa0);
  public io = new Uint8Array(0x80);
  public hram = new Uint8Array(0x7f);
  public ie = 0;

  // MBC state
  public mbcType = 0;
  public romBank = 1;
  public ramBank = 0;
  public ramEnabled = false;
  public mbc1Mode = 0;

  // Joypad active-low state: bit=0 means pressed, bit=1 means released
  // actionBits: bit0=A, bit1=B, bit2=Select, bit3=Start
  // dpadBits:   bit0=Right, bit1=Left, bit2=Up, bit3=Down
  public actionBits = 0x0f;
  public dpadBits = 0x0f;

  // Timers
  public divCounter = 0;
  public timaCounter = 0;

  // Serial Link Cable lockstep & burst-pipelining state
  public serialTransferCycles = 0;
  public serialPending = false;
  public serialLastOutgoingByte = 0xff;
  private serialSeq = 0;
  private serialPendingSeq = -1;
  private serialResolvedByte: number | null = null;
  private serialWaitDeadline = 0;
  private serialTimeoutStreak = 0;
  private hasLinkedSerialPeer = false;
  private serialSlaveArmId = 0;
  private pipelinedSeqs = new Set<number>();
  private hasSteadySlaveReply = false;
  private lastSteadySlaveByte = 0x00;
  private lastMasterOutByte = -1;
  private lateSlaveReplies: number[] = [];
  private serialInboxQueue: QueuedSerialByte[] = [];
  private serialCallbacks: SerialLinkCallbacks | null = null;

  public apu: GameBoyAPU;

  constructor(apu: GameBoyAPU) {
    this.apu = apu;
    this.reset();
  }

  public setSerialCallbacks(cb: SerialLinkCallbacks | null): void {
    this.serialCallbacks = cb;
  }

  public loadRom(data: Uint8Array): void {
    // Pad small ROMs to at least 32KB
    if (data.length < 0x8000) {
      this.rom = new Uint8Array(0x8000);
      this.rom.set(data);
    } else {
      this.rom = new Uint8Array(data);
    }
    this.mbcType = this.rom[0x0147] ?? 0;
    this.reset();
  }

  public reset(): void {
    this.vram.fill(0);
    this.wram.fill(0);
    this.oam.fill(0);
    this.io.fill(0);
    this.hram.fill(0);
    this.ie = 0;

    this.romBank = 1;
    this.ramBank = 0;
    this.ramEnabled = false;
    this.mbc1Mode = 0;

    this.actionBits = 0x0f;
    this.dpadBits = 0x0f;

    this.divCounter = 0xabcc;
    this.timaCounter = 0;

    this.serialTransferCycles = 0;
    this.serialPending = false;
    this.serialLastOutgoingByte = 0xff;
    this.serialSeq = 0;
    this.serialPendingSeq = -1;
    this.serialResolvedByte = null;
    this.serialWaitDeadline = 0;
    this.serialTimeoutStreak = 0;
    this.hasLinkedSerialPeer = false;
    this.serialSlaveArmId = 0;
    this.pipelinedSeqs.clear();
    this.hasSteadySlaveReply = false;
    this.lastSteadySlaveByte = 0x00;
    this.lastMasterOutByte = -1;
    this.lateSlaveReplies = [];
    this.serialInboxQueue = [];

    // Post-boot DMG hardware register defaults
    this.io[0x00] = 0xcf; // P1
    this.io[0x01] = 0x00; // SB
    this.io[0x02] = 0x7e; // SC
    this.io[0x04] = 0xab; // DIV
    this.io[0x05] = 0x00; // TIMA
    this.io[0x06] = 0x00; // TMA
    this.io[0x07] = 0xf8; // TAC
    this.io[0x0f] = 0xe1; // IF
    this.io[0x40] = 0x91; // LCDC
    this.io[0x41] = 0x85; // STAT
    this.io[0x42] = 0x00; // SCY
    this.io[0x43] = 0x00; // SCX
    this.io[0x44] = 0x00; // LY
    this.io[0x45] = 0x00; // LYC
    this.io[0x47] = 0xfc; // BGP
    this.io[0x48] = 0xff; // OBP0
    this.io[0x49] = 0xff; // OBP1
    this.io[0x4a] = 0x00; // WY
    this.io[0x4b] = 0x00; // WX

    this.apu.reset();
  }

  public setButton(button: GBButton, pressed: boolean): void {
    const prevAction = this.actionBits;
    const prevDpad = this.dpadBits;

    switch (button) {
      case 'right':
        this.dpadBits = pressed ? this.dpadBits & ~0x01 : this.dpadBits | 0x01;
        break;
      case 'left':
        this.dpadBits = pressed ? this.dpadBits & ~0x02 : this.dpadBits | 0x02;
        break;
      case 'up':
        this.dpadBits = pressed ? this.dpadBits & ~0x04 : this.dpadBits | 0x04;
        break;
      case 'down':
        this.dpadBits = pressed ? this.dpadBits & ~0x08 : this.dpadBits | 0x08;
        break;
      case 'a':
        this.actionBits = pressed ? this.actionBits & ~0x01 : this.actionBits | 0x01;
        break;
      case 'b':
        this.actionBits = pressed ? this.actionBits & ~0x02 : this.actionBits | 0x02;
        break;
      case 'select':
        this.actionBits = pressed ? this.actionBits & ~0x04 : this.actionBits | 0x04;
        break;
      case 'start':
        this.actionBits = pressed ? this.actionBits & ~0x08 : this.actionBits | 0x08;
        break;
    }

    // Trigger joypad interrupt on high->low transition
    if (pressed && (this.actionBits !== prevAction || this.dpadBits !== prevDpad)) {
      this.io[0x0f] |= 0x10;
    }
  }

  public clearAllButtons(): void {
    this.actionBits = 0x0f;
    this.dpadBits = 0x0f;
  }

  private readJoypad(): number {
    const sel = this.io[0x00] & 0x30;
    let low = 0x0f;
    if ((sel & 0x10) === 0) low &= this.dpadBits;
    if ((sel & 0x20) === 0) low &= this.actionBits;
    return 0xc0 | sel | low;
  }

  private nowMs(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  private pruneSerialInbox(): void {
    if (this.serialInboxQueue.length === 0) return;
    const ttl =
      this.serialInboxQueue.length > 1
        ? SERIAL_INBOX_BURST_TTL_MS
        : SERIAL_INBOX_IDLE_TTL_MS;
    const cutoff = this.nowMs() - ttl;
    while (this.serialInboxQueue.length > 0 && this.serialInboxQueue[0].ts < cutoff) {
      this.serialInboxQueue.shift();
    }
  }

  public resetSerialLinkSession(): void {
    this.hasLinkedSerialPeer = false;
    this.serialTimeoutStreak = 0;
    this.pipelinedSeqs.clear();
    this.hasSteadySlaveReply = false;
    this.lastSteadySlaveByte = 0x00;
    this.lastMasterOutByte = -1;
    this.lateSlaveReplies = [];
    this.serialInboxQueue = [];
  }

  private completeLocalSerialTransfer(receivedByte: number): void {
    this.io[0x01] = receivedByte & 0xff;
    this.io[0x02] &= 0x7f;
    this.io[0x0f] |= 0x08; // Serial interrupt
    this.serialPending = false;
    this.serialPendingSeq = -1;
    this.serialResolvedByte = null;
    this.serialTransferCycles = 0;
  }

  /**
   * Called when our peer arms external-clock slave mode (SC = 0x80).
   * Signals that the remote Game Boy is live on the Link Cable so lockstep uses the full watchdog.
   */
  public receiveSerialSlaveArm(_armId: number, _byte: number): void {
    this.hasLinkedSerialPeer = true;
    this.serialTimeoutStreak = 0;
  }

  /**
   * Called when our peer sends a master-clock serial transfer byte over reliable WebRTC.
   * Replies with our exact SB byte once consumed as slave (or resolves symmetric master collision).
   */
  public receiveSerialMasterByte(seq: number, incomingByte: number): void {
    const byte = incomingByte & 0xff;
    this.hasLinkedSerialPeer = true;
    this.serialTimeoutStreak = 0;
    this.pruneSerialInbox();

    // Case 1: Armed as external-clock slave (SC bit7=1, bit0=0)
    if ((this.io[0x02] & 0x81) === 0x80) {
      const myByte = this.io[0x01] & 0xff;
      this.completeLocalSerialTransfer(byte);
      this.serialCallbacks?.onSlaveReply(seq, myByte);
      return;
    }

    // Case 2: Both devices initiated master transfer simultaneously (symmetric link)
    if (this.serialPending && this.serialPendingSeq !== -1) {
      const myByte = this.serialLastOutgoingByte & 0xff;
      this.completeLocalSerialTransfer(byte);
      this.serialCallbacks?.onSlaveReply(seq, myByte);
      return;
    }

    // Case 3: Busy between transfers — queue in strict FIFO order (up to 2048 bytes for Tetris bursts)
    if (this.serialInboxQueue.length >= SERIAL_INBOX_MAX) {
      this.serialInboxQueue.shift();
    }
    this.serialInboxQueue.push({ seq, byte, ts: this.nowMs() });
  }

  /**
   * Called when our peer responds to our master transfer with its SB byte.
   */
  public receiveSerialSlaveReply(seq: number, replyByte: number): void {
    const clean = replyByte & 0xff;
    this.hasLinkedSerialPeer = true;
    this.serialTimeoutStreak = 0;

    if (this.pipelinedSeqs.has(seq)) {
      this.pipelinedSeqs.delete(seq);
      if (isSteadyStateSlaveByte(clean)) {
        const changed = !this.hasSteadySlaveReply || clean !== this.lastSteadySlaveByte;
        this.lastSteadySlaveByte = clean;
        this.hasSteadySlaveReply = true;
        if (changed && this.lateSlaveReplies[this.lateSlaveReplies.length - 1] !== clean) {
          this.lateSlaveReplies.push(clean);
        }
      } else {
        // One-shot event or state byte from Slave (e.g. 0x81..0x85 garbage attack, 0x60 confirm, 0xAA game over)
        const isRepeatableEvent = clean >= 0x81 && clean <= 0x8f;
        if (
          isRepeatableEvent ||
          this.lateSlaveReplies[this.lateSlaveReplies.length - 1] !== clean
        ) {
          this.lateSlaveReplies.push(clean);
        }
      }
      if (this.lateSlaveReplies.length > 64) {
        this.lateSlaveReplies.splice(0, this.lateSlaveReplies.length - 64);
      }
      return;
    }

    if (this.serialPending && this.serialPendingSeq === seq) {
      // Strict 1-to-1 barrier completed: Slave's live byte supersedes any pre-barrier queued replies
      this.lateSlaveReplies.length = 0;
      if (isSteadyStateSlaveByte(clean)) {
        this.lastSteadySlaveByte = clean;
        this.hasSteadySlaveReply = true;
      } else {
        this.hasSteadySlaveReply = false;
      }
      this.completeLocalSerialTransfer(clean);
    }
  }

  /**
   * Pause CPU/VBlank progression ONLY for commercial Serial-IRQ ROMs (e.g. Tetris, Pokemon)
   * during strict 1-to-1 barrier checkpoints (handshakes, screen transitions, or backpressure).
   * Non-IRQ homebrew ROMs (IE bit 3 == 0) never stall and remain locked at 60 FPS.
   */
  public shouldPauseForSerial(): boolean {
    if (!this.serialPending || this.serialPendingSeq === -1) return false;
    if ((this.ie & 0x08) === 0) return false;
    const now = this.nowMs();
    if (now >= this.serialWaitDeadline) {
      this.serialTimeoutStreak = Math.min(10, this.serialTimeoutStreak + 1);
      if (this.serialTimeoutStreak >= 3) {
        this.hasLinkedSerialPeer = false;
      }
      this.pipelinedSeqs.clear();
      this.hasSteadySlaveReply = false;
      this.lateSlaveReplies.length = 0;
      this.completeLocalSerialTransfer(0xff);
      return false;
    }
    return true;
  }

  public stepTimersAndSerial(cycles: number): void {
    // DIV increments at 16384 Hz (every 256 T-cycles)
    this.divCounter = (this.divCounter + cycles) & 0xffff;
    this.io[0x04] = (this.divCounter >> 8) & 0xff;

    // TIMA
    const tac = this.io[0x07];
    if (tac & 0x04) {
      const threshold = TIMER_THRESHOLDS[tac & 0x03];
      this.timaCounter += cycles;
      while (this.timaCounter >= threshold) {
        this.timaCounter -= threshold;
        const next = this.io[0x05] + 1;
        if (next > 0xff) {
          this.io[0x05] = this.io[0x06]; // reload TMA
          this.io[0x0f] |= 0x04; // Timer interrupt
        } else {
          this.io[0x05] = next;
        }
      }
    }

    // Serial master clock completion
    if (this.serialPending) {
      if (this.serialPendingSeq === -1) {
        // Unlinked or pipelined transfer completes in real hardware time (~4096 T-cycles)
        this.serialTransferCycles -= cycles;
        if (this.serialTransferCycles <= 0) {
          this.completeLocalSerialTransfer(this.serialResolvedByte ?? 0xff);
        }
      } else {
        // Check wall-clock watchdog every ~16,384 cycles (~4x/frame) instead of every CPU opcode
        this.serialTransferCycles -= cycles;
        if (this.serialTransferCycles <= 0) {
          this.serialTransferCycles = 16384;
          if (this.nowMs() >= this.serialWaitDeadline) {
            this.serialTimeoutStreak = Math.min(10, this.serialTimeoutStreak + 1);
            if (this.serialTimeoutStreak >= 3) {
              this.hasLinkedSerialPeer = false;
            }
            this.pipelinedSeqs.clear();
            this.hasSteadySlaveReply = false;
            this.lateSlaveReplies.length = 0;
            this.completeLocalSerialTransfer(0xff);
          }
        }
      }
    }
  }

  public read8(addr: number): number {
    addr &= 0xffff;

    // ROM Bank 0 (0x0000 - 0x3FFF)
    if (addr < 0x4000) {
      if (this.mbcType >= 0x01 && this.mbcType <= 0x03 && this.mbc1Mode === 1) {
        const bank0 = (this.ramBank << 5) % Math.max(1, this.rom.length >>> 14);
        return this.rom[(bank0 << 14) | addr] ?? 0xff;
      }
      return this.rom[addr] ?? 0xff;
    }

    // Switchable ROM Bank (0x4000 - 0x7FFF)
    if (addr < 0x8000) {
      const totalBanks = Math.max(1, this.rom.length >>> 14);
      const bank = this.romBank % totalBanks;
      return this.rom[(bank << 14) | (addr & 0x3fff)] ?? 0xff;
    }

    // VRAM (0x8000 - 0x9FFF)
    if (addr < 0xa000) {
      return this.vram[addr - 0x8000];
    }

    // External Cartridge RAM (0xA000 - 0xBFFF)
    if (addr < 0xc000) {
      if (!this.ramEnabled) return 0xff;
      const bankOffset = (this.ramBank & 3) * 0x2000;
      return this.eram[bankOffset + (addr - 0xa000)] ?? 0xff;
    }

    // WRAM (0xC000 - 0xDFFF)
    if (addr < 0xe000) {
      return this.wram[addr - 0xc000];
    }

    // Echo RAM (0xE000 - 0xFDFF)
    if (addr < 0xfe00) {
      return this.wram[addr - 0xe000];
    }

    // OAM (0xFE00 - 0xFE9F)
    if (addr < 0xfea0) {
      return this.oam[addr - 0xfe00];
    }

    // Unusable memory (0xFEA0 - 0xFEFF)
    if (addr < 0xff00) {
      return 0x00;
    }

    // IO Registers (0xFF00 - 0xFF7F)
    if (addr < 0xff80) {
      if (addr === 0xff00) return this.readJoypad();
      if (addr === 0xff0f) return this.io[0x0f] | 0xe0;
      if (addr >= 0xff10 && addr <= 0xff3f) return this.apu.readRegister(addr);
      return this.io[addr - 0xff00];
    }

    // HRAM (0xFF80 - 0xFFFE)
    if (addr < 0xffff) {
      return this.hram[addr - 0xff80];
    }

    // Interrupt Enable (0xFFFF)
    return this.ie;
  }

  public write8(addr: number, val: number): void {
    addr &= 0xffff;
    val &= 0xff;

    // Cartridge MBC Register Writes (0x0000 - 0x7FFF)
    if (addr < 0x8000) {
      this.handleMbcWrite(addr, val);
      return;
    }

    // VRAM
    if (addr < 0xa000) {
      this.vram[addr - 0x8000] = val;
      return;
    }

    // External Cartridge RAM
    if (addr < 0xc000) {
      if (!this.ramEnabled) return;
      const bankOffset = (this.ramBank & 3) * 0x2000;
      this.eram[bankOffset + (addr - 0xa000)] = val;
      return;
    }

    // WRAM
    if (addr < 0xe000) {
      this.wram[addr - 0xc000] = val;
      return;
    }

    // Echo RAM
    if (addr < 0xfe00) {
      this.wram[addr - 0xe000] = val;
      return;
    }

    // OAM
    if (addr < 0xfea0) {
      this.oam[addr - 0xfe00] = val;
      return;
    }

    // Unusable
    if (addr < 0xff00) {
      return;
    }

    // IO Registers
    if (addr < 0xff80) {
      if (addr === 0xff00) {
        this.io[0x00] = (this.io[0x00] & 0xcf) | (val & 0x30);
        return;
      }
      if (addr === 0xff01) {
        this.io[0x01] = val;
        this.serialLastOutgoingByte = val;
        return;
      }
      if (addr === 0xff02) {
        this.io[0x02] = val | 0x7e;
        this.pruneSerialInbox();

        // Bit 7 = start transfer, Bit 0 = internal clock (master)
        if ((val & 0x81) === 0x81) {
          const linked = this.serialCallbacks?.isLinked() ?? false;
          const isIrqLockstep = (this.ie & 0x08) !== 0;
          const outByte = this.io[0x01] & 0xff;

          if (!linked) {
            this.serialPending = true;
            this.serialPendingSeq = -1;
            this.serialResolvedByte = 0xff;
            this.serialTransferCycles = 4096;
            this.hasSteadySlaveReply = false;
          } else if (this.serialInboxQueue.length > 0) {
            // Peer already initiated a master transfer while we prepared ours (symmetric link)
            const queued = this.serialInboxQueue.shift()!;
            this.serialCallbacks?.onSlaveReply(queued.seq, outByte);
            this.serialPending = true;
            this.serialPendingSeq = -1;
            this.serialResolvedByte = queued.byte;
            this.serialTransferCycles = 4096;
          } else if (!isIrqLockstep && this.serialPending && this.serialPendingSeq !== -1) {
            // Non-blocking polling ROM: keep waiting for its matching reply instead of ghosting
            return;
          } else {
            const needsStrictBarrier =
              isAlwaysStrictControlByte(outByte) ||
              (isTransitionControlByte(outByte) && outByte !== this.lastMasterOutByte);

            const canPipelineSteady =
              isIrqLockstep &&
              this.hasLinkedSerialPeer &&
              this.serialTimeoutStreak === 0 &&
              this.hasSteadySlaveReply &&
              !needsStrictBarrier &&
              this.pipelinedSeqs.size < MAX_PIPELINED_BURST;

            this.lastMasterOutByte = outByte;
            this.serialSeq = (this.serialSeq + 1) & 0x7fffffff;

            if (canPipelineSteady) {
              const deliveredByte =
                this.lateSlaveReplies.length > 0
                  ? this.lateSlaveReplies.shift()!
                  : this.lastSteadySlaveByte;
              this.pipelinedSeqs.add(this.serialSeq);
              this.serialPending = true;
              this.serialPendingSeq = -1;
              this.serialResolvedByte = deliveredByte;
              this.serialTransferCycles = 4096;
              this.serialCallbacks?.onMasterTransfer(this.serialSeq, outByte);
            } else {
              // Strict 1-to-1 ordered lockstep barrier over reliable WebRTC
              const now = this.nowMs();
              const watchdogMs = !isIrqLockstep
                ? SERIAL_WATCHDOG_POLLING_MS
                : this.hasLinkedSerialPeer && this.serialTimeoutStreak === 0
                  ? SERIAL_WATCHDOG_LOCKSTEP_MS
                  : SERIAL_WATCHDOG_PROBE_MS;
              this.serialPending = true;
              this.serialPendingSeq = this.serialSeq;
              this.serialResolvedByte = null;
              this.serialTransferCycles = 16384;
              this.serialWaitDeadline = now + watchdogMs;
              this.serialCallbacks?.onMasterTransfer(this.serialSeq, outByte);
            }
          }
        } else if ((val & 0x81) === 0x80) {
          // External clock (Slave) armed
          if (this.serialInboxQueue.length > 0) {
            const queued = this.serialInboxQueue.shift()!;
            const myByte = this.io[0x01] & 0xff;
            this.completeLocalSerialTransfer(queued.byte);
            this.serialCallbacks?.onSlaveReply(queued.seq, myByte);
          } else if (this.serialCallbacks?.isLinked() ?? false) {
            this.serialSlaveArmId = (this.serialSlaveArmId + 1) & 0x7fffffff;
            this.serialCallbacks?.onSlaveArm?.(this.serialSlaveArmId, this.io[0x01] & 0xff);
          }
        }
        return;
      }
      if (addr === 0xff04) {
        this.divCounter = 0;
        this.io[0x04] = 0;
        return;
      }
      if (addr === 0xff07) {
        this.io[0x07] = val | 0xf8;
        return;
      }
      if (addr === 0xff0f) {
        this.io[0x0f] = (val & 0x1f) | 0xe0;
        return;
      }
      if (addr >= 0xff10 && addr <= 0xff3f) {
        this.apu.writeRegister(addr, val);
        this.io[addr - 0xff00] = val;
        return;
      }
      if (addr === 0xff41) {
        // Lower 3 bits of STAT are read-only
        this.io[0x41] = (this.io[0x41] & 0x07) | (val & 0x78) | 0x80;
        return;
      }
      if (addr === 0xff44) {
        this.io[0x44] = 0;
        return;
      }
      if (addr === 0xff46) {
        // OAM DMA transfer (160 bytes from val*0x100)
        this.io[0x46] = val;
        const base = val << 8;
        for (let i = 0; i < 0xa0; i++) {
          this.oam[i] = this.read8(base + i);
        }
        return;
      }

      this.io[addr - 0xff00] = val;
      return;
    }

    // HRAM
    if (addr < 0xffff) {
      this.hram[addr - 0xff80] = val;
      return;
    }

    // IE
    this.ie = val & 0x1f;
  }

  private handleMbcWrite(addr: number, val: number): void {
    // ROM only
    if (this.mbcType === 0x00) return;

    // MBC1 (0x01 - 0x03)
    if (this.mbcType >= 0x01 && this.mbcType <= 0x03) {
      if (addr < 0x2000) {
        this.ramEnabled = (val & 0x0f) === 0x0a;
      } else if (addr < 0x4000) {
        let low5 = val & 0x1f;
        if (low5 === 0) low5 = 1;
        this.romBank = (this.romBank & 0x60) | low5;
      } else if (addr < 0x6000) {
        const high2 = val & 0x03;
        if (this.mbc1Mode === 0) {
          this.romBank = (this.romBank & 0x1f) | (high2 << 5);
        } else {
          this.ramBank = high2;
        }
      } else {
        this.mbc1Mode = val & 0x01;
      }
      return;
    }

    // MBC2 (0x05 - 0x06)
    if (this.mbcType === 0x05 || this.mbcType === 0x06) {
      if (addr < 0x4000) {
        if ((addr & 0x0100) === 0) {
          this.ramEnabled = (val & 0x0f) === 0x0a;
        } else {
          this.romBank = val & 0x0f;
          if (this.romBank === 0) this.romBank = 1;
        }
      }
      return;
    }

    // MBC3 (0x0F - 0x13)
    if (this.mbcType >= 0x0f && this.mbcType <= 0x13) {
      if (addr < 0x2000) {
        this.ramEnabled = (val & 0x0f) === 0x0a;
      } else if (addr < 0x4000) {
        let bank = val & 0x7f;
        if (bank === 0) bank = 1;
        this.romBank = bank;
      } else if (addr < 0x6000) {
        if (val <= 0x03) {
          this.ramBank = val;
        }
      }
      return;
    }

    // MBC5 (0x19 - 0x1E)
    if (this.mbcType >= 0x19 && this.mbcType <= 0x1e) {
      if (addr < 0x2000) {
        this.ramEnabled = (val & 0x0f) === 0x0a;
      } else if (addr < 0x3000) {
        this.romBank = (this.romBank & 0x100) | val;
      } else if (addr < 0x4000) {
        this.romBank = (this.romBank & 0xff) | ((val & 0x01) << 8);
      } else if (addr < 0x6000) {
        this.ramBank = val & 0x0f;
      }
    }
  }

  public getStateSize(): number {
    return (
      this.vram.length +
      this.eram.length +
      this.wram.length +
      this.oam.length +
      this.io.length +
      this.hram.length +
      this.apu.regs.length +
      32
    );
  }

  public serialize(out: Uint8Array, offset: number): number {
    const view = new DataView(out.buffer, out.byteOffset + offset, 32);
    view.setUint8(0, this.ie);
    view.setUint16(2, this.romBank, true);
    view.setUint8(4, this.ramBank);
    view.setUint8(5, this.ramEnabled ? 1 : 0);
    view.setUint8(6, this.mbc1Mode);
    view.setUint16(8, this.divCounter, true);
    view.setUint32(12, this.timaCounter, true);
    view.setUint8(16, this.serialPending ? 1 : 0);
    view.setInt32(20, this.serialTransferCycles, true);
    offset += 32;

    out.set(this.vram, offset); offset += this.vram.length;
    out.set(this.eram, offset); offset += this.eram.length;
    out.set(this.wram, offset); offset += this.wram.length;
    out.set(this.oam, offset); offset += this.oam.length;
    out.set(this.io, offset); offset += this.io.length;
    out.set(this.hram, offset); offset += this.hram.length;
    out.set(this.apu.regs, offset); offset += this.apu.regs.length;
    return offset;
  }

  public deserialize(input: Uint8Array, offset: number): number {
    const view = new DataView(input.buffer, input.byteOffset + offset, 32);
    this.ie = view.getUint8(0);
    this.romBank = view.getUint16(2, true);
    this.ramBank = view.getUint8(4);
    this.ramEnabled = view.getUint8(5) !== 0;
    this.mbc1Mode = view.getUint8(6);
    this.divCounter = view.getUint16(8, true);
    this.timaCounter = view.getUint32(12, true);
    this.serialPending = view.getUint8(16) !== 0;
    this.serialTransferCycles = view.getInt32(20, true);
    offset += 32;

    this.vram.set(input.subarray(offset, offset + this.vram.length)); offset += this.vram.length;
    this.eram.set(input.subarray(offset, offset + this.eram.length)); offset += this.eram.length;
    this.wram.set(input.subarray(offset, offset + this.wram.length)); offset += this.wram.length;
    this.oam.set(input.subarray(offset, offset + this.oam.length)); offset += this.oam.length;
    this.io.set(input.subarray(offset, offset + this.io.length)); offset += this.io.length;
    this.hram.set(input.subarray(offset, offset + this.hram.length)); offset += this.hram.length;
    this.apu.regs.set(input.subarray(offset, offset + this.apu.regs.length)); offset += this.apu.regs.length;
    return offset;
  }
}
