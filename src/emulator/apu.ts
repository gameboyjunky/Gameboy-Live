import { Mp3Encoder } from '@breezystack/lamejs';

export interface RecordedAudioResult {
  blob: Blob;
  ext: 'mp3' | 'wav';
  mimeType: string;
}

/**
 * Game Boy 4-channel APU synthesizer using Web Audio API.
 * Runs off the main thread in an AudioWorkletProcessor (with automatic ScriptProcessorNode fallback)
 * so mobile browsers achieve locked 60 FPS video and stutter-free audio simultaneously.
 */
const DUTY_TABLES: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 1], // 12.5%
  [1, 0, 0, 0, 0, 0, 0, 1], // 25%
  [1, 0, 0, 0, 0, 1, 1, 1], // 50%
  [0, 1, 1, 1, 1, 1, 1, 0], // 75%
];

const APU_WORKLET_CODE = `
const DUTY_TABLES = [
  [0, 0, 0, 0, 0, 0, 0, 1],
  [1, 0, 0, 0, 0, 0, 0, 1],
  [1, 0, 0, 0, 0, 1, 1, 1],
  [0, 1, 1, 1, 1, 1, 1, 0],
];

class GameBoyAPUProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.regs = new Uint8Array(0x30);
    this.enabled = true;
    this.muted = false;
    this.recording = false;
    this.recL = new Float32Array(2048);
    this.recR = new Float32Array(2048);
    this.recPos = 0;
    this.resetState();

    this.port.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg) return;
      if (msg.type === 'batch') {
        const pairs = msg.pairs;
        for (let i = 0; i < pairs.length; i += 2) {
          this.writeRegister(0xff10 + pairs[i], pairs[i + 1]);
        }
      } else if (msg.type === 'reset') {
        this.resetState();
      } else if (msg.type === 'mute') {
        this.muted = Boolean(msg.muted);
      } else if (msg.type === 'rec-start') {
        this.recording = true;
        this.recPos = 0;
      } else if (msg.type === 'rec-stop') {
        if (this.recording && this.recPos > 0) {
          const outL = this.recL.slice(0, this.recPos);
          const outR = this.recR.slice(0, this.recPos);
          this.port.postMessage(
            { type: 'rec-chunk', left: outL, right: outR, sampleRate: sampleRate || 44100 },
            [outL.buffer, outR.buffer]
          );
          this.recPos = 0;
        }
        this.recording = false;
        this.port.postMessage({ type: 'rec-done' });
      } else if (msg.type === 'sync') {
        const snapshot = msg.regs;
        this.resetState();
        if (snapshot && snapshot.length >= 0x30) {
          this.writeRegister(0xff26, snapshot[0x16]);
          for (let i = 0; i < 0x30; i++) {
            if (i === 0x16) continue;
            // Avoid re-triggering channel start bits on bulk sync
            let val = snapshot[i];
            if (i === 0x04 || i === 0x09 || i === 0x0e || i === 0x13) val &= 0x7f;
            this.writeRegister(0xff10 + i, val);
          }
        }
      }
    };
  }

  captureBlock(left, right) {
    if (!this.recording) return;
    const len = left.length;
    for (let i = 0; i < len; i++) {
      this.recL[this.recPos] = left[i];
      this.recR[this.recPos] = right[i];
      this.recPos++;
      if (this.recPos >= this.recL.length) {
        const outL = this.recL.slice();
        const outR = this.recR.slice();
        this.port.postMessage(
          { type: 'rec-chunk', left: outL, right: outR, sampleRate: sampleRate || 44100 },
          [outL.buffer, outR.buffer]
        );
        this.recPos = 0;
      }
    }
  }

  resetState() {
    this.regs.fill(0);
    this.regs[0x16] = 0x80;
    this.regs[0x14] = 0x77;
    this.regs[0x15] = 0xf3;
    this.enabled = true;

    this.ch1Enabled = false;
    this.ch1Freq = 0;
    this.ch1Phase = 0;
    this.ch1Duty = 2;
    this.ch1Vol = 0;
    this.ch1EnvTimer = 0;
    this.ch1EnvPeriod = 0;
    this.ch1EnvDir = 0;
    this.ch1Len = 0;
    this.ch1LenEn = false;

    this.ch2Enabled = false;
    this.ch2Freq = 0;
    this.ch2Phase = 0;
    this.ch2Duty = 2;
    this.ch2Vol = 0;
    this.ch2EnvTimer = 0;
    this.ch2EnvPeriod = 0;
    this.ch2EnvDir = 0;
    this.ch2Len = 0;
    this.ch2LenEn = false;

    this.ch3Enabled = false;
    this.ch3Dac = false;
    this.ch3Freq = 0;
    this.ch3Phase = 0;
    this.ch3VolShift = 0;
    this.ch3Len = 0;
    this.ch3LenEn = false;

    this.ch4Enabled = false;
    this.ch4Lfsr = 0x7fff;
    this.ch4Phase = 0;
    this.ch4Rate = 4096;
    this.ch4Vol = 0;
    this.ch4EnvTimer = 0;
    this.ch4EnvPeriod = 0;
    this.ch4EnvDir = 0;
    this.ch4Len = 0;
    this.ch4LenEn = false;
    this.ch4Width7 = false;

    this.frameSeqAccum = 0;
    this.frameSeqStep = 0;
  }

  writeRegister(addr, val) {
    const idx = addr - 0xff10;
    if (idx < 0 || idx >= 0x30) return;

    if (addr === 0xff26) {
      this.enabled = (val & 0x80) !== 0;
      this.regs[idx] = val & 0x80;
      if (!this.enabled) {
        this.ch1Enabled = false;
        this.ch2Enabled = false;
        this.ch3Enabled = false;
        this.ch4Enabled = false;
      }
      return;
    }

    if (!this.enabled && addr < 0xff30) return;
    this.regs[idx] = val;

    switch (addr) {
      case 0xff11:
        this.ch1Duty = (val >> 6) & 3;
        this.ch1Len = 64 - (val & 0x3f);
        break;
      case 0xff12:
        if ((val & 0xf8) === 0) this.ch1Enabled = false;
        break;
      case 0xff13:
        this.ch1Freq = (this.ch1Freq & 0x700) | val;
        break;
      case 0xff14:
        this.ch1Freq = (this.ch1Freq & 0xff) | ((val & 7) << 8);
        this.ch1LenEn = (val & 0x40) !== 0;
        if (val & 0x80) {
          this.ch1Enabled = (this.regs[0x02] & 0xf8) !== 0;
          if (this.ch1Len === 0) this.ch1Len = 64;
          this.ch1Vol = (this.regs[0x02] >> 4) & 0x0f;
          this.ch1EnvDir = (this.regs[0x02] & 0x08) ? 1 : -1;
          this.ch1EnvPeriod = this.regs[0x02] & 0x07;
          this.ch1EnvTimer = this.ch1EnvPeriod;
        }
        break;

      case 0xff16:
        this.ch2Duty = (val >> 6) & 3;
        this.ch2Len = 64 - (val & 0x3f);
        break;
      case 0xff17:
        if ((val & 0xf8) === 0) this.ch2Enabled = false;
        break;
      case 0xff18:
        this.ch2Freq = (this.ch2Freq & 0x700) | val;
        break;
      case 0xff19:
        this.ch2Freq = (this.ch2Freq & 0xff) | ((val & 7) << 8);
        this.ch2LenEn = (val & 0x40) !== 0;
        if (val & 0x80) {
          this.ch2Enabled = (this.regs[0x07] & 0xf8) !== 0;
          if (this.ch2Len === 0) this.ch2Len = 64;
          this.ch2Vol = (this.regs[0x07] >> 4) & 0x0f;
          this.ch2EnvDir = (this.regs[0x07] & 0x08) ? 1 : -1;
          this.ch2EnvPeriod = this.regs[0x07] & 0x07;
          this.ch2EnvTimer = this.ch2EnvPeriod;
        }
        break;

      case 0xff1a:
        this.ch3Dac = (val & 0x80) !== 0;
        if (!this.ch3Dac) this.ch3Enabled = false;
        break;
      case 0xff1b:
        this.ch3Len = 256 - val;
        break;
      case 0xff1c: {
        const code = (val >> 5) & 3;
        this.ch3VolShift = code === 0 ? 4 : code - 1;
        break;
      }
      case 0xff1d:
        this.ch3Freq = (this.ch3Freq & 0x700) | val;
        break;
      case 0xff1e:
        this.ch3Freq = (this.ch3Freq & 0xff) | ((val & 7) << 8);
        this.ch3LenEn = (val & 0x40) !== 0;
        if (val & 0x80) {
          this.ch3Enabled = this.ch3Dac;
          if (this.ch3Len === 0) this.ch3Len = 256;
          this.ch3Phase = 0;
        }
        break;

      case 0xff20:
        this.ch4Len = 64 - (val & 0x3f);
        break;
      case 0xff21:
        if ((val & 0xf8) === 0) this.ch4Enabled = false;
        break;
      case 0xff22: {
        const shift = (val >> 4) & 0x0f;
        this.ch4Width7 = (val & 0x08) !== 0;
        const divCode = val & 0x07;
        const divisor = divCode === 0 ? 8 : divCode * 16;
        this.ch4Rate = 4194304 / (divisor << shift);
        break;
      }
      case 0xff23:
        this.ch4LenEn = (val & 0x40) !== 0;
        if (val & 0x80) {
          this.ch4Enabled = (this.regs[0x11] & 0xf8) !== 0;
          if (this.ch4Len === 0) this.ch4Len = 64;
          this.ch4Vol = (this.regs[0x11] >> 4) & 0x0f;
          this.ch4EnvDir = (this.regs[0x11] & 0x08) ? 1 : -1;
          this.ch4EnvPeriod = this.regs[0x11] & 0x07;
          this.ch4EnvTimer = this.ch4EnvPeriod;
          this.ch4Lfsr = 0x7fff;
        }
        break;
    }
  }

  clockFrameSequencer() {
    if ((this.frameSeqStep & 1) === 0) {
      if (this.ch1LenEn && this.ch1Len > 0 && --this.ch1Len === 0) this.ch1Enabled = false;
      if (this.ch2LenEn && this.ch2Len > 0 && --this.ch2Len === 0) this.ch2Enabled = false;
      if (this.ch3LenEn && this.ch3Len > 0 && --this.ch3Len === 0) this.ch3Enabled = false;
      if (this.ch4LenEn && this.ch4Len > 0 && --this.ch4Len === 0) this.ch4Enabled = false;
    }
    if (this.frameSeqStep === 7) {
      if (this.ch1Enabled && this.ch1EnvPeriod > 0 && --this.ch1EnvTimer <= 0) {
        this.ch1EnvTimer = this.ch1EnvPeriod;
        const next = this.ch1Vol + this.ch1EnvDir;
        if (next >= 0 && next <= 15) this.ch1Vol = next;
      }
      if (this.ch2Enabled && this.ch2EnvPeriod > 0 && --this.ch2EnvTimer <= 0) {
        this.ch2EnvTimer = this.ch2EnvPeriod;
        const next = this.ch2Vol + this.ch2EnvDir;
        if (next >= 0 && next <= 15) this.ch2Vol = next;
      }
      if (this.ch4Enabled && this.ch4EnvPeriod > 0 && --this.ch4EnvTimer <= 0) {
        this.ch4EnvTimer = this.ch4EnvPeriod;
        const next = this.ch4Vol + this.ch4EnvDir;
        if (next >= 0 && next <= 15) this.ch4Vol = next;
      }
    }
    this.frameSeqStep = (this.frameSeqStep + 1) & 7;
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const left = out[0];
    const right = out[1] || left;

    if (
      !this.enabled ||
      this.muted ||
      (!this.ch1Enabled && !this.ch2Enabled && !this.ch3Enabled && !this.ch4Enabled)
    ) {
      left.fill(0);
      if (right !== left) right.fill(0);
      this.captureBlock(left, right);
      return true;
    }

    const sr = sampleRate || 44100;
    const seqInc = 512 / sr;
    const ch1Hz = this.ch1Freq < 2048 ? 131072 / (2048 - this.ch1Freq) : 0;
    const ch2Hz = this.ch2Freq < 2048 ? 131072 / (2048 - this.ch2Freq) : 0;
    const ch3Hz = this.ch3Freq < 2048 ? 65536 / (2048 - this.ch3Freq) : 0;
    const ch1Inc = (ch1Hz * 8) / sr;
    const ch2Inc = (ch2Hz * 8) / sr;
    const ch3Inc = (ch3Hz * 32) / sr;
    const ch4Inc = this.ch4Rate / sr;
    const nr51 = this.regs[0x15];
    const duty1 = DUTY_TABLES[this.ch1Duty];
    const duty2 = DUTY_TABLES[this.ch2Duty];

    for (let i = 0; i < left.length; i++) {
      this.frameSeqAccum += seqInc;
      if (this.frameSeqAccum >= 1) {
        this.frameSeqAccum -= 1;
        this.clockFrameSequencer();
      }

      let s1 = 0;
      if (this.ch1Enabled && ch1Hz > 20 && ch1Hz < 18000) {
        this.ch1Phase += ch1Inc;
        if (this.ch1Phase >= 8) this.ch1Phase -= 8 * ((this.ch1Phase / 8) | 0);
        s1 = (duty1[this.ch1Phase | 0] ? 1 : -1) * (this.ch1Vol / 15);
      }

      let s2 = 0;
      if (this.ch2Enabled && ch2Hz > 20 && ch2Hz < 18000) {
        this.ch2Phase += ch2Inc;
        if (this.ch2Phase >= 8) this.ch2Phase -= 8 * ((this.ch2Phase / 8) | 0);
        s2 = (duty2[this.ch2Phase | 0] ? 1 : -1) * (this.ch2Vol / 15);
      }

      let s3 = 0;
      if (this.ch3Enabled && this.ch3Dac && ch3Hz > 20 && ch3Hz < 18000) {
        this.ch3Phase += ch3Inc;
        if (this.ch3Phase >= 32) this.ch3Phase -= 32 * ((this.ch3Phase / 32) | 0);
        const sampleIdx = this.ch3Phase | 0;
        const waveByte = this.regs[0x20 + (sampleIdx >> 1)];
        const nibble = (sampleIdx & 1) === 0 ? (waveByte >> 4) & 0x0f : waveByte & 0x0f;
        const shifted = this.ch3VolShift >= 4 ? 0 : nibble >> this.ch3VolShift;
        s3 = (shifted / 7.5) - 1;
      }

      let s4 = 0;
      if (this.ch4Enabled && this.ch4Vol > 0) {
        this.ch4Phase += ch4Inc;
        while (this.ch4Phase >= 1) {
          this.ch4Phase -= 1;
          const xorBit = (this.ch4Lfsr & 1) ^ ((this.ch4Lfsr >> 1) & 1);
          this.ch4Lfsr = (this.ch4Lfsr >> 1) | (xorBit << 14);
          if (this.ch4Width7) {
            this.ch4Lfsr = (this.ch4Lfsr & ~(1 << 6)) | (xorBit << 6);
          }
        }
        s4 = ((this.ch4Lfsr & 1) === 0 ? 1 : -1) * (this.ch4Vol / 15);
      }

      let outL = 0;
      let outR = 0;
      if (nr51 & 0x10) outL += s1;
      if (nr51 & 0x20) outL += s2;
      if (nr51 & 0x40) outL += s3;
      if (nr51 & 0x80) outL += s4;
      if (nr51 & 0x01) outR += s1;
      if (nr51 & 0x02) outR += s2;
      if (nr51 & 0x04) outR += s3;
      if (nr51 & 0x08) outR += s4;

      left[i] = outL * 0.22;
      if (right !== left) right[i] = outR * 0.22;
    }

    this.captureBlock(left, right);
    return true;
  }
}

registerProcessor('gameboy-apu-processor', GameBoyAPUProcessor);
`;

export class GameBoyAPU {
  private ctx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private workletUrl: string | null = null;
  private workletLoading = false;
  private scriptNode: ScriptProcessorNode | null = null;
  private gainNode: GainNode | null = null;
  private enabled = true;
  private muted = false;
  private volume = 0.35;

  // Register mirror 0xFF10 - 0xFF3F (48 bytes)
  public regs = new Uint8Array(0x30);

  // Per-frame batched register writes sent to off-thread AudioWorklet once per frame
  private pendingWrites = new Uint8Array(512);
  private pendingWriteLen = 0;

  // Lossless stereo WAV recording buffer
  private recording = false;
  private recChunksL: Float32Array[] = [];
  private recChunksR: Float32Array[] = [];
  private recSampleRate = 44100;
  private recStopResolver: (() => void) | null = null;

  // Main-thread fallback channel state (used only if AudioWorklet is unavailable)
  private ch1Enabled = false;
  private ch1Freq = 0;
  private ch1Phase = 0;
  private ch1Duty = 2;
  private ch1Vol = 0;
  private ch1EnvTimer = 0;
  private ch1EnvPeriod = 0;
  private ch1EnvDir = 0;
  private ch1Len = 0;
  private ch1LenEn = false;

  private ch2Enabled = false;
  private ch2Freq = 0;
  private ch2Phase = 0;
  private ch2Duty = 2;
  private ch2Vol = 0;
  private ch2EnvTimer = 0;
  private ch2EnvPeriod = 0;
  private ch2EnvDir = 0;
  private ch2Len = 0;
  private ch2LenEn = false;

  private ch3Enabled = false;
  private ch3Dac = false;
  private ch3Freq = 0;
  private ch3Phase = 0;
  private ch3VolShift = 0;
  private ch3Len = 0;
  private ch3LenEn = false;

  private ch4Enabled = false;
  private ch4Lfsr = 0x7fff;
  private ch4Phase = 0;
  private ch4Rate = 4096;
  private ch4Vol = 0;
  private ch4EnvTimer = 0;
  private ch4EnvPeriod = 0;
  private ch4EnvDir = 0;
  private ch4Len = 0;
  private ch4LenEn = false;
  private ch4Width7 = false;

  private frameSeqAccum = 0;
  private frameSeqStep = 0;

  constructor() {
    this.reset();
  }

  public reset(): void {
    this.regs.fill(0);
    this.regs[0x16] = 0x80; // NR52 master on
    this.regs[0x14] = 0x77; // NR50
    this.regs[0x15] = 0xf3; // NR51
    this.enabled = true;
    this.ch1Enabled = false;
    this.ch2Enabled = false;
    this.ch3Enabled = false;
    this.ch4Enabled = false;
    this.ch4Lfsr = 0x7fff;
    this.frameSeqAccum = 0;
    this.frameSeqStep = 0;
    this.pendingWriteLen = 0;
    this.workletNode?.port.postMessage({ type: 'reset' });
  }

  public initAudio(): void {
    if (typeof window === 'undefined') return;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.ctx = ctx;
      const gain = ctx.createGain();
      gain.gain.value = this.muted ? 0 : this.volume;
      gain.connect(ctx.destination);
      this.gainNode = gain;

      if (typeof AudioWorkletNode !== 'undefined' && ctx.audioWorklet && !this.workletLoading) {
        this.workletLoading = true;
        const blob = new Blob([APU_WORKLET_CODE], { type: 'application/javascript' });
        const url = URL.createObjectURL(blob);
        this.workletUrl = url;

        ctx.audioWorklet
          .addModule(url)
          .then(() => {
            this.workletLoading = false;
            if (!this.ctx || !this.gainNode || this.ctx !== ctx) return;
            const node = new AudioWorkletNode(ctx, 'gameboy-apu-processor', {
              numberOfInputs: 0,
              numberOfOutputs: 1,
              outputChannelCount: [2],
            });
            node.port.onmessage = (ev: MessageEvent) => {
              const msg = ev.data;
              if (!msg) return;
              if (msg.type === 'rec-chunk' && msg.left && msg.right) {
                this.recChunksL.push(msg.left as Float32Array);
                this.recChunksR.push(msg.right as Float32Array);
                if (typeof msg.sampleRate === 'number' && msg.sampleRate > 0) {
                  this.recSampleRate = msg.sampleRate;
                }
              } else if (msg.type === 'rec-done') {
                const resolve = this.recStopResolver;
                this.recStopResolver = null;
                resolve?.();
              }
            };
            node.connect(this.gainNode);
            node.port.postMessage({ type: 'mute', muted: this.muted });
            node.port.postMessage({ type: 'sync', regs: new Uint8Array(this.regs) });
            if (this.recording) {
              node.port.postMessage({ type: 'rec-start' });
            }
            this.workletNode = node;
            this.pendingWriteLen = 0;
          })
          .catch(() => {
            this.workletLoading = false;
            this.initScriptProcessorFallback();
          });
      } else {
        this.initScriptProcessorFallback();
      }
    } catch {
      this.ctx = null;
    }
  }

  private initScriptProcessorFallback(): void {
    if (!this.ctx || !this.gainNode || this.scriptNode || this.workletNode) return;
    try {
      const isMobile =
        window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 768;
      this.scriptNode = this.ctx.createScriptProcessor(isMobile ? 4096 : 2048, 0, 2);
      this.scriptNode.onaudioprocess = (ev) => {
        this.fillBuffer(ev.outputBuffer);
      };
      this.scriptNode.connect(this.gainNode);
    } catch {
      // ignore fallback failure
    }
  }

  /**
   * Flush all APU register writes accumulated during this frame to the off-thread AudioWorklet
   * in a single compact message.
   */
  public flushFrame(): void {
    if (this.pendingWriteLen === 0) return;
    if (this.workletNode) {
      const slice = this.pendingWrites.slice(0, this.pendingWriteLen);
      this.workletNode.port.postMessage({ type: 'batch', pairs: slice }, [slice.buffer]);
    }
    this.pendingWriteLen = 0;
  }

  public syncRegsToWorklet(): void {
    this.pendingWriteLen = 0;
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'sync', regs: new Uint8Array(this.regs) });
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.workletNode?.port.postMessage({ type: 'mute', muted });
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setValueAtTime(muted ? 0 : this.volume, this.ctx.currentTime);
    }
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.gainNode && this.ctx && !this.muted) {
      this.gainNode.gain.setValueAtTime(this.volume, this.ctx.currentTime);
    }
  }

  public startRecording(): void {
    this.initAudio();
    this.recChunksL = [];
    this.recChunksR = [];
    this.recSampleRate = this.ctx?.sampleRate || 44100;
    this.recording = true;
    this.workletNode?.port.postMessage({ type: 'rec-start' });
  }

  public async stopRecording(): Promise<RecordedAudioResult | null> {
    if (!this.recording) return null;
    this.recording = false;

    if (this.workletNode) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => {
          this.recStopResolver = null;
          resolve();
        }, 250);
        this.recStopResolver = () => {
          window.clearTimeout(timer);
          resolve();
        };
        this.workletNode?.port.postMessage({ type: 'rec-stop' });
      });
    }

    const chunksL = this.recChunksL;
    const chunksR = this.recChunksR;
    const sampleRate = this.recSampleRate;
    this.recChunksL = [];
    this.recChunksR = [];

    try {
      const mp3Blob = encodeStereoMp3(chunksL, chunksR, sampleRate);
      if (mp3Blob) {
        return { blob: mp3Blob, ext: 'mp3', mimeType: 'audio/mpeg' };
      }
    } catch {
      // Fallback to WAV if MP3 encoding fails unexpectedly
    }

    const wavBlob = encodeStereoWav(chunksL, chunksR, sampleRate);
    if (!wavBlob) return null;
    return { blob: wavBlob, ext: 'wav', mimeType: 'audio/wav' };
  }

  public destroy(): void {
    try {
      this.workletNode?.disconnect();
      this.scriptNode?.disconnect();
      this.gainNode?.disconnect();
      if (this.workletUrl) {
        URL.revokeObjectURL(this.workletUrl);
        this.workletUrl = null;
      }
      if (this.ctx && this.ctx.state !== 'closed') {
        void this.ctx.close();
      }
    } catch {
      // ignore cleanup errors
    }
    this.workletNode = null;
    this.scriptNode = null;
    this.gainNode = null;
    this.ctx = null;
  }

  public readRegister(addr: number): number {
    const idx = addr - 0xff10;
    if (idx < 0 || idx >= 0x30) return 0xff;
    if (addr === 0xff26) {
      let status = (this.enabled ? 0x80 : 0x00) | 0x70;
      if (this.ch1Enabled) status |= 0x01;
      if (this.ch2Enabled) status |= 0x02;
      if (this.ch3Enabled) status |= 0x04;
      if (this.ch4Enabled) status |= 0x08;
      return status;
    }
    return this.regs[idx];
  }

  public writeRegister(addr: number, val: number): void {
    const idx = addr - 0xff10;
    if (idx < 0 || idx >= 0x30) return;

    // Queue for off-thread AudioWorklet batch
    if (this.workletNode) {
      if (this.pendingWriteLen + 2 > this.pendingWrites.length) {
        this.flushFrame();
      }
      this.pendingWrites[this.pendingWriteLen++] = idx;
      this.pendingWrites[this.pendingWriteLen++] = val;
    }

    if (addr === 0xff26) {
      this.enabled = (val & 0x80) !== 0;
      this.regs[idx] = val & 0x80;
      if (!this.enabled) {
        this.ch1Enabled = false;
        this.ch2Enabled = false;
        this.ch3Enabled = false;
        this.ch4Enabled = false;
      }
      return;
    }

    if (!this.enabled && addr < 0xff30) return;
    this.regs[idx] = val;

    switch (addr) {
      case 0xff11:
        this.ch1Duty = (val >> 6) & 3;
        this.ch1Len = 64 - (val & 0x3f);
        break;
      case 0xff12:
        if ((val & 0xf8) === 0) this.ch1Enabled = false;
        break;
      case 0xff13:
        this.ch1Freq = (this.ch1Freq & 0x700) | val;
        break;
      case 0xff14:
        this.ch1Freq = (this.ch1Freq & 0xff) | ((val & 7) << 8);
        this.ch1LenEn = (val & 0x40) !== 0;
        if (val & 0x80) {
          this.ch1Enabled = (this.regs[0x02] & 0xf8) !== 0;
          if (this.ch1Len === 0) this.ch1Len = 64;
          this.ch1Vol = (this.regs[0x02] >> 4) & 0x0f;
          this.ch1EnvDir = (this.regs[0x02] & 0x08) ? 1 : -1;
          this.ch1EnvPeriod = this.regs[0x02] & 0x07;
          this.ch1EnvTimer = this.ch1EnvPeriod;
        }
        break;

      case 0xff16:
        this.ch2Duty = (val >> 6) & 3;
        this.ch2Len = 64 - (val & 0x3f);
        break;
      case 0xff17:
        if ((val & 0xf8) === 0) this.ch2Enabled = false;
        break;
      case 0xff18:
        this.ch2Freq = (this.ch2Freq & 0x700) | val;
        break;
      case 0xff19:
        this.ch2Freq = (this.ch2Freq & 0xff) | ((val & 7) << 8);
        this.ch2LenEn = (val & 0x40) !== 0;
        if (val & 0x80) {
          this.ch2Enabled = (this.regs[0x07] & 0xf8) !== 0;
          if (this.ch2Len === 0) this.ch2Len = 64;
          this.ch2Vol = (this.regs[0x07] >> 4) & 0x0f;
          this.ch2EnvDir = (this.regs[0x07] & 0x08) ? 1 : -1;
          this.ch2EnvPeriod = this.regs[0x07] & 0x07;
          this.ch2EnvTimer = this.ch2EnvPeriod;
        }
        break;

      case 0xff1a:
        this.ch3Dac = (val & 0x80) !== 0;
        if (!this.ch3Dac) this.ch3Enabled = false;
        break;
      case 0xff1b:
        this.ch3Len = 256 - val;
        break;
      case 0xff1c: {
        const code = (val >> 5) & 3;
        this.ch3VolShift = code === 0 ? 4 : code - 1;
        break;
      }
      case 0xff1d:
        this.ch3Freq = (this.ch3Freq & 0x700) | val;
        break;
      case 0xff1e:
        this.ch3Freq = (this.ch3Freq & 0xff) | ((val & 7) << 8);
        this.ch3LenEn = (val & 0x40) !== 0;
        if (val & 0x80) {
          this.ch3Enabled = this.ch3Dac;
          if (this.ch3Len === 0) this.ch3Len = 256;
          this.ch3Phase = 0;
        }
        break;

      case 0xff20:
        this.ch4Len = 64 - (val & 0x3f);
        break;
      case 0xff21:
        if ((val & 0xf8) === 0) this.ch4Enabled = false;
        break;
      case 0xff22: {
        const shift = (val >> 4) & 0x0f;
        this.ch4Width7 = (val & 0x08) !== 0;
        const divCode = val & 0x07;
        const divisor = divCode === 0 ? 8 : divCode * 16;
        this.ch4Rate = 4194304 / (divisor << shift);
        break;
      }
      case 0xff23:
        this.ch4LenEn = (val & 0x40) !== 0;
        if (val & 0x80) {
          this.ch4Enabled = (this.regs[0x11] & 0xf8) !== 0;
          if (this.ch4Len === 0) this.ch4Len = 64;
          this.ch4Vol = (this.regs[0x11] >> 4) & 0x0f;
          this.ch4EnvDir = (this.regs[0x11] & 0x08) ? 1 : -1;
          this.ch4EnvPeriod = this.regs[0x11] & 0x07;
          this.ch4EnvTimer = this.ch4EnvPeriod;
          this.ch4Lfsr = 0x7fff;
        }
        break;
    }
  }

  private clockFrameSequencer(): void {
    if ((this.frameSeqStep & 1) === 0) {
      if (this.ch1LenEn && this.ch1Len > 0 && --this.ch1Len === 0) this.ch1Enabled = false;
      if (this.ch2LenEn && this.ch2Len > 0 && --this.ch2Len === 0) this.ch2Enabled = false;
      if (this.ch3LenEn && this.ch3Len > 0 && --this.ch3Len === 0) this.ch3Enabled = false;
      if (this.ch4LenEn && this.ch4Len > 0 && --this.ch4Len === 0) this.ch4Enabled = false;
    }
    if (this.frameSeqStep === 7) {
      if (this.ch1Enabled && this.ch1EnvPeriod > 0) {
        if (--this.ch1EnvTimer <= 0) {
          this.ch1EnvTimer = this.ch1EnvPeriod;
          const next = this.ch1Vol + this.ch1EnvDir;
          if (next >= 0 && next <= 15) this.ch1Vol = next;
        }
      }
      if (this.ch2Enabled && this.ch2EnvPeriod > 0) {
        if (--this.ch2EnvTimer <= 0) {
          this.ch2EnvTimer = this.ch2EnvPeriod;
          const next = this.ch2Vol + this.ch2EnvDir;
          if (next >= 0 && next <= 15) this.ch2Vol = next;
        }
      }
      if (this.ch4Enabled && this.ch4EnvPeriod > 0) {
        if (--this.ch4EnvTimer <= 0) {
          this.ch4EnvTimer = this.ch4EnvPeriod;
          const next = this.ch4Vol + this.ch4EnvDir;
          if (next >= 0 && next <= 15) this.ch4Vol = next;
        }
      }
    }
    this.frameSeqStep = (this.frameSeqStep + 1) & 7;
  }

  private fillBuffer(buffer: AudioBuffer): void {
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);
    const sampleRate = buffer.sampleRate || 44100;

    if (
      !this.enabled ||
      this.muted ||
      (!this.ch1Enabled && !this.ch2Enabled && !this.ch3Enabled && !this.ch4Enabled)
    ) {
      left.fill(0);
      right.fill(0);
      if (this.recording) {
        this.recSampleRate = sampleRate;
        this.recChunksL.push(new Float32Array(left));
        this.recChunksR.push(new Float32Array(right));
      }
      return;
    }

    const seqInc = 512 / sampleRate;
    const ch1Hz = this.ch1Freq < 2048 ? 131072 / (2048 - this.ch1Freq) : 0;
    const ch2Hz = this.ch2Freq < 2048 ? 131072 / (2048 - this.ch2Freq) : 0;
    const ch3Hz = this.ch3Freq < 2048 ? 65536 / (2048 - this.ch3Freq) : 0;

    const nr51 = this.regs[0x15];

    for (let i = 0; i < left.length; i++) {
      this.frameSeqAccum += seqInc;
      if (this.frameSeqAccum >= 1) {
        this.frameSeqAccum -= 1;
        this.clockFrameSequencer();
      }

      let s1 = 0;
      if (this.ch1Enabled && ch1Hz > 20 && ch1Hz < 18000) {
        this.ch1Phase = (this.ch1Phase + (ch1Hz * 8) / sampleRate) % 8;
        const step = DUTY_TABLES[this.ch1Duty][this.ch1Phase | 0];
        s1 = (step ? 1 : -1) * (this.ch1Vol / 15);
      }

      let s2 = 0;
      if (this.ch2Enabled && ch2Hz > 20 && ch2Hz < 18000) {
        this.ch2Phase = (this.ch2Phase + (ch2Hz * 8) / sampleRate) % 8;
        const step = DUTY_TABLES[this.ch2Duty][this.ch2Phase | 0];
        s2 = (step ? 1 : -1) * (this.ch2Vol / 15);
      }

      let s3 = 0;
      if (this.ch3Enabled && this.ch3Dac && ch3Hz > 20 && ch3Hz < 18000) {
        this.ch3Phase = (this.ch3Phase + (ch3Hz * 32) / sampleRate) % 32;
        const sampleIdx = this.ch3Phase | 0;
        const waveByte = this.regs[0x20 + (sampleIdx >> 1)];
        const nibble = (sampleIdx & 1) === 0 ? (waveByte >> 4) & 0x0f : waveByte & 0x0f;
        const shifted = this.ch3VolShift >= 4 ? 0 : nibble >> this.ch3VolShift;
        s3 = (shifted / 7.5) - 1;
      }

      let s4 = 0;
      if (this.ch4Enabled && this.ch4Vol > 0) {
        this.ch4Phase += this.ch4Rate / sampleRate;
        while (this.ch4Phase >= 1) {
          this.ch4Phase -= 1;
          const xorBit = (this.ch4Lfsr & 1) ^ ((this.ch4Lfsr >> 1) & 1);
          this.ch4Lfsr = (this.ch4Lfsr >> 1) | (xorBit << 14);
          if (this.ch4Width7) {
            this.ch4Lfsr = (this.ch4Lfsr & ~(1 << 6)) | (xorBit << 6);
          }
        }
        s4 = ((this.ch4Lfsr & 1) === 0 ? 1 : -1) * (this.ch4Vol / 15);
      }

      let outL = 0;
      let outR = 0;
      if (nr51 & 0x10) outL += s1;
      if (nr51 & 0x20) outL += s2;
      if (nr51 & 0x40) outL += s3;
      if (nr51 & 0x80) outL += s4;

      if (nr51 & 0x01) outR += s1;
      if (nr51 & 0x02) outR += s2;
      if (nr51 & 0x04) outR += s3;
      if (nr51 & 0x08) outR += s4;

      left[i] = outL * 0.22;
      right[i] = outR * 0.22;
    }

    if (this.recording) {
      this.recSampleRate = sampleRate;
      this.recChunksL.push(new Float32Array(left));
      this.recChunksR.push(new Float32Array(right));
    }
  }
}

function encodeStereoWav(
  chunksL: Float32Array[],
  chunksR: Float32Array[],
  sampleRate: number
): Blob | null {
  let totalSamples = 0;
  for (let i = 0; i < chunksL.length; i++) {
    totalSamples += chunksL[i].length;
  }
  if (totalSamples === 0) return null;

  const numChannels = 2;
  const bytesPerSample = 2;
  const dataSize = totalSamples * numChannels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true); // 16-bit
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let pos = 44;
  // Boost level gently so exported beats sit nicely at modern playback loudness
  const gain = 1.65;
  for (let c = 0; c < chunksL.length; c++) {
    const chL = chunksL[c];
    const chR = chunksR[c] || chL;
    for (let i = 0; i < chL.length; i++) {
      const sL = Math.max(-1, Math.min(1, chL[i] * gain));
      const sR = Math.max(-1, Math.min(1, chR[i] * gain));
      view.setInt16(pos, sL < 0 ? Math.round(sL * 0x8000) : Math.round(sL * 0x7fff), true);
      view.setInt16(pos + 2, sR < 0 ? Math.round(sR * 0x8000) : Math.round(sR * 0x7fff), true);
      pos += 4;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function encodeStereoMp3(
  chunksL: Float32Array[],
  chunksR: Float32Array[],
  sampleRate: number
): Blob | null {
  let totalSamples = 0;
  for (let i = 0; i < chunksL.length; i++) {
    totalSamples += chunksL[i].length;
  }
  if (totalSamples === 0) return null;

  // Flatten chunks into contiguous Float32 stereo buffers
  const flatL = new Float32Array(totalSamples);
  const flatR = new Float32Array(totalSamples);
  let offset = 0;
  for (let c = 0; c < chunksL.length; c++) {
    const chL = chunksL[c];
    const chR = chunksR[c] || chL;
    flatL.set(chL, offset);
    flatR.set(chR, offset);
    offset += chL.length;
  }

  // MPEG-1 Layer III natively supports 32000, 44100, and 48000 Hz
  const supportedRate =
    sampleRate === 44100 || sampleRate === 48000 || sampleRate === 32000
      ? sampleRate
      : 44100;

  let pcmL: Int16Array;
  let pcmR: Int16Array;
  const gain = 1.65;

  if (supportedRate === sampleRate) {
    pcmL = new Int16Array(totalSamples);
    pcmR = new Int16Array(totalSamples);
    for (let i = 0; i < totalSamples; i++) {
      const sL = Math.max(-1, Math.min(1, flatL[i] * gain));
      const sR = Math.max(-1, Math.min(1, flatR[i] * gain));
      pcmL[i] = sL < 0 ? Math.round(sL * 0x8000) : Math.round(sL * 0x7fff);
      pcmR[i] = sR < 0 ? Math.round(sR * 0x8000) : Math.round(sR * 0x7fff);
    }
  } else {
    const ratio = sampleRate / supportedRate;
    const outLen = Math.max(1, Math.floor(totalSamples / ratio));
    pcmL = new Int16Array(outLen);
    pcmR = new Int16Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const srcIdx = i * ratio;
      const idx0 = Math.min(totalSamples - 1, srcIdx | 0);
      const idx1 = Math.min(totalSamples - 1, idx0 + 1);
      const frac = srcIdx - idx0;
      const vL = flatL[idx0] * (1 - frac) + flatL[idx1] * frac;
      const vR = flatR[idx0] * (1 - frac) + flatR[idx1] * frac;
      const sL = Math.max(-1, Math.min(1, vL * gain));
      const sR = Math.max(-1, Math.min(1, vR * gain));
      pcmL[i] = sL < 0 ? Math.round(sL * 0x8000) : Math.round(sL * 0x7fff);
      pcmR[i] = sR < 0 ? Math.round(sR * 0x8000) : Math.round(sR * 0x7fff);
    }
  }

  const encoder = new Mp3Encoder(2, supportedRate, 192);
  const blockSize = 1152;
  const parts: BlobPart[] = [];

  for (let i = 0; i < pcmL.length; i += blockSize) {
    const sliceL = pcmL.subarray(i, i + blockSize);
    const sliceR = pcmR.subarray(i, i + blockSize);
    const encoded = encoder.encodeBuffer(sliceL, sliceR);
    if (encoded.length > 0) {
      parts.push(new Uint8Array(encoded));
    }
  }

  const flushed = encoder.flush();
  if (flushed.length > 0) {
    parts.push(new Uint8Array(flushed));
  }

  if (parts.length === 0) return null;
  return new Blob(parts, { type: 'audio/mpeg' });
}


