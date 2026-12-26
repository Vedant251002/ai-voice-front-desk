"use client";

// Browser voice: speech-to-text (Web Speech API), text-to-speech
// (speechSynthesis) and the microphone volume for the orb (Web Audio).

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

type RecognitionCtor = new () => Recognition;

export function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function synthesisAvailable() {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
}

/** The most natural English voice the browser has. */
export function pickVoice(): SpeechSynthesisVoice | null {
  if (!synthesisAvailable()) return null;
  const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith("en"));
  if (!voices.length) return null;
  const prefs = [/natural/i, /aria|jenny|guy|sonia|libby/i, /google us english/i, /samantha|ava|allison|serena|karen|moira/i, /google uk english female/i, /google/i, /en-us/i];
  for (const p of prefs) {
    const v = voices.find((x) => p.test(x.name) || p.test(x.lang));
    if (v) return v;
  }
  return voices[0];
}

export class Mic {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private data: Uint8Array | null = null;

  async start() {
    if (this.stream) return true;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.6;
      src.connect(this.analyser);
      this.data = new Uint8Array(this.analyser.fftSize);
      return true;
    } catch {
      return false;
    }
  }

  /** Volume from 0 to 1. */
  level() {
    if (!this.analyser || !this.data) return 0;
    this.analyser.getByteTimeDomainData(this.data as Uint8Array<ArrayBuffer>);
    let sum = 0;
    for (let i = 0; i < this.data.length; i++) {
      const v = (this.data[i] - 128) / 128;
      sum += v * v;
    }
    return Math.min(1, Math.sqrt(sum / this.data.length) * 4.5);
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => undefined);
    this.stream = null;
    this.ctx = null;
    this.analyser = null;
    this.data = null;
  }
}

export type Listener = { stop: () => void };

/** Listen for one thing the caller says. */
export function listenOnce(handlers: { onInterim: (text: string) => void; onFinal: (text: string) => void; onEnd: (heard: boolean) => void; onError: (error: string) => void }): Listener | null {
  const Ctor = recognitionCtor();
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = "en-US";
  rec.continuous = false;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  let heard = false;
  let stopped = false;
  rec.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) {
        const text = r[0].transcript.trim();
        if (text && !heard) {
          heard = true;
          handlers.onFinal(text);
        }
      } else interim += r[0].transcript;
    }
    if (interim && !heard) handlers.onInterim(interim.trim());
  };
  rec.onerror = (e) => {
    if (e.error !== "no-speech" && e.error !== "aborted") handlers.onError(e.error);
  };
  rec.onend = () => {
    if (!stopped) handlers.onEnd(heard);
  };
  try {
    rec.start();
  } catch {
    return null;
  }
  return {
    stop: () => {
      stopped = true;
      try {
        rec.abort();
      } catch {
        // already stopped
      }
    },
  };
}

/**
 * Speak a reply. Calls `onEnd` when done (or after a safety timeout, as some
 * browsers never report the end). `onWord` fires on each word, to pulse the orb.
 */
export function speak(text: string, opts: { muted: boolean; onWord: () => void; onEnd: () => void }): () => void {
  const words = text.split(/\s+/).length;
  const estimate = Math.max(1400, words * 380);
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(safety);
    clearInterval(ticker);
    opts.onEnd();
  };
  let ticker: ReturnType<typeof setInterval> | undefined;
  let safety: ReturnType<typeof setTimeout>;
  const voice = pickVoice();
  if (opts.muted || !synthesisAvailable() || !voice) {
    // No voice to use: animate for about as long as it would take to say.
    ticker = setInterval(opts.onWord, 260);
    safety = setTimeout(finish, Math.min(estimate, opts.muted ? 1200 : 2500));
    return () => finish();
  }
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = 1.03;
  u.pitch = 1;
  u.onboundary = () => opts.onWord();
  u.onend = finish;
  u.onerror = finish;
  // Some voices don't report word boundaries; keep the orb moving anyway.
  ticker = setInterval(opts.onWord, 300);
  safety = setTimeout(finish, estimate + 4000);
  synth.speak(u);
  return () => {
    synth.cancel();
    finish();
  };
}
