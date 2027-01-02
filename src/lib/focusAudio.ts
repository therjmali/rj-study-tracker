/**
 * Zero-network procedural WebAudio ambient soundscapes for deep study sessions.
 * Generates gentle, loop-free noise & subtle harmonic drones entirely on-device.
 */
import type { PomodoroAmbient } from '../types';

const PREF_KEY = 'rj-focus-ambient-v1';

export interface AmbientOption {
  id: PomodoroAmbient;
  emoji: string;
  label: string;
  desc: string;
}

export const AMBIENT_OPTIONS: AmbientOption[] = [
  { id: 'silent', emoji: '🔇', label: 'Silent', desc: 'No ambient audio' },
  { id: 'brown', emoji: '🌊', label: 'Deep Focus', desc: 'Warm brown noise' },
  { id: 'rain', emoji: '🌧️', label: 'Soft Rain', desc: 'Filtered rainfall' },
  { id: 'library', emoji: '📚', label: 'Library', desc: 'Low acoustic hum' },
  { id: 'nature', emoji: '🍃', label: 'Night Breeze', desc: 'Gentle air flow' },
];

export interface AmbientPrefs {
  mode: PomodoroAmbient;
  volume: number; // 0..1
}

const DEFAULT_PREFS: AmbientPrefs = { mode: 'silent', volume: 0.35 };

export function loadAmbientPrefs(): AmbientPrefs {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<AmbientPrefs>;
    const valid = AMBIENT_OPTIONS.some(o => o.id === parsed.mode);
    const vol = typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
      ? Math.min(1, Math.max(0.05, parsed.volume))
      : DEFAULT_PREFS.volume;
    return { mode: valid ? (parsed.mode as PomodoroAmbient) : 'silent', volume: vol };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveAmbientPrefs(prefs: AmbientPrefs): void {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify({
      mode: AMBIENT_OPTIONS.some(o => o.id === prefs.mode) ? prefs.mode : 'silent',
      volume: Math.min(1, Math.max(0.05, prefs.volume)),
    }));
  } catch { /* ignore quota */ }
}

class FocusAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private cleanupNodes: (() => void) | null = null;
  private activeMode: PomodoroAmbient = 'silent';
  private volume = 0.35;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new Ctor();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tearDown() {
    if (this.cleanupNodes) {
      try { this.cleanupNodes(); } catch { /* ignore */ }
      this.cleanupNodes = null;
    }
    this.masterGain = null;
  }

  start(mode: PomodoroAmbient, volume = this.volume): void {
    this.volume = Math.min(1, Math.max(0.05, volume));
    if (mode === 'silent') {
      this.stop();
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (this.activeMode === mode && this.masterGain) {
      this.setVolume(this.volume);
      return;
    }
    this.tearDown();
    this.activeMode = mode;

    // 4-second seamless noise buffer (Gaussian-like pink/brown energy)
    const sampleRate = ctx.sampleRate || 44100;
    const length = sampleRate * 4;
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      if (mode === 'brown') {
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = lastOut * 3.2;
      } else if (mode === 'library') {
        lastOut = (lastOut + 0.03 * white) / 1.03;
        data[i] = lastOut * 2.1;
      } else {
        // Pink-ish noise base for rain / nature
        lastOut = (lastOut + 0.08 * white) / 1.08;
        data[i] = lastOut * 2.2;
      }
    }
    // Cross-fade loop boundary (first/last 2048 samples) for zero click
    const fade = Math.min(2048, Math.floor(length / 8));
    for (let i = 0; i < fade; i++) {
      const w = i / fade;
      data[i] = data[i] * w + data[length - fade + i] * (1 - w);
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    const targetGain = this.volume * (mode === 'brown' ? 0.55 : mode === 'library' ? 0.4 : 0.45);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.01, targetGain), ctx.currentTime + 0.45);

    let lfo: OscillatorNode | null = null;
    let lfoGain: GainNode | null = null;

    if (mode === 'rain') {
      filter.type = 'bandpass';
      filter.frequency.value = 1150;
      filter.Q.value = 0.65;
    } else if (mode === 'library') {
      filter.type = 'lowpass';
      filter.frequency.value = 280;
      filter.Q.value = 0.7;
    } else if (mode === 'nature') {
      filter.type = 'bandpass';
      filter.frequency.value = 520;
      filter.Q.value = 1.1;
      lfo = ctx.createOscillator();
      lfoGain = ctx.createGain();
      lfo.frequency.value = 0.12;
      lfoGain.gain.value = 180;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
    } else {
      // brown
      filter.type = 'lowpass';
      filter.frequency.value = 340;
      filter.Q.value = 0.5;
    }

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();

    this.masterGain = gain;
    this.cleanupNodes = () => {
      try { gain.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.15); } catch { /* ignore */ }
      window.setTimeout(() => {
        try { src.stop(); } catch { /* ignore */ }
        try { lfo?.stop(); } catch { /* ignore */ }
        try { src.disconnect(); filter.disconnect(); gain.disconnect(); lfo?.disconnect(); lfoGain?.disconnect(); } catch { /* ignore */ }
      }, 180);
    };
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0.05, volume));
    if (this.masterGain && this.ctx && this.ctx.state !== 'closed') {
      const mult = this.activeMode === 'brown' ? 0.55 : this.activeMode === 'library' ? 0.4 : 0.45;
      try {
        this.masterGain.gain.setTargetAtTime(Math.max(0.01, this.volume * mult), this.ctx.currentTime, 0.08);
      } catch { /* ignore */ }
    }
  }

  stop(): void {
    this.activeMode = 'silent';
    this.tearDown();
  }
}

export const focusAudio = new FocusAudioEngine();
