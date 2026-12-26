"use client";

// Browser voice: speech-to-text (Web Speech API), text-to-speech
// (speechSynthesis) and the microphone volume for the orb (Web Audio).
//
// iPhone and iPad (Safari, and every iOS browser, which all use Safari's
// engine) need extra care, all handled here:
// - Speech only plays if speechSynthesis.speak() was first called inside a
//   tap, so `unlockSpeech()` speaks a silent word in the Start call tap.
// - An AudioContext must be created and resumed inside a tap too, so
//   `Mic.prepare()` does that before anything is awaited.
// - Speech recognition can fail while getUserMedia holds the microphone, so
//   on iOS the orb follows the recognition's own events instead of a second
//   microphone stream.
// - Recognition sometimes ends without marking a result final, so the last
//   words heard are used then.

type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onaudiostart?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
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

/** iPhone, iPad (including iPads that report themselves as a Mac) and iPod. */
export function isIOS() {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** The most natural English voice the browser has (null while the list is still loading). */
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

/**
 * Call inside the user's tap (before any `await`): iOS Safari only lets a
 * page speak after speak() has run inside a tap, so this speaks a silent word.
 */
export function unlockSpeech() {
  if (!synthesisAvailable()) return;
  try {
    const u = new SpeechSynthesisUtterance(" ");
    u.volume = 0;
    window.speechSynthesis.speak(u);
  } catch {
    // nothing to unlock
  }
}

type AC = typeof AudioContext;

export class Mic {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private data: Uint8Array | null = null;

  /** Create and resume the audio context; call inside the user's tap. */
  prepare() {
    if (this.ctx) {
      void this.ctx.resume().catch(() => undefined);
      return;
    }
    try {
      const Ctor: AC | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: AC }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      void this.ctx.resume().catch(() => undefined);
    } catch {
      this.ctx = null;
    }
  }

  /** Ask for the microphone and connect it to the volume meter. */
  async start(): Promise<true | string> {
    if (this.stream) return true;
    if (!navigator.mediaDevices?.getUserMedia) return "unsupported";
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      return name === "NotAllowedError" || name === "SecurityError" ? "not-allowed" : name === "NotFoundError" ? "audio-capture" : "unavailable";
    }
    if (!this.ctx) this.prepare();
    if (this.ctx) {
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.6;
      src.connect(this.analyser);
      this.data = new Uint8Array(this.analyser.fftSize);
    }
    return true;
  }

  get active() {
    return !!this.stream;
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

/** What a speech recognition error means for the caller, in plain words. */
export function recognitionErrorText(error: string, ios = isIOS()) {
  switch (error) {
    case "not-allowed":
      return "The microphone is blocked for this page. You can type instead, or allow the microphone and start a new call.";
    case "service-not-allowed":
      return ios
        ? "Speech recognition is turned off on this device. Turn on Dictation in Settings, General, Keyboard, or tap the text box and use the keyboard's microphone key."
        : "This browser's speech service isn't allowed here. You can carry on by typing.";
    case "network":
      return "The browser's speech service couldn't be reached, so voice input stopped. You can carry on by typing.";
    case "audio-capture":
      return "No microphone was found. You can type instead.";
    case "language-not-supported":
      return "This browser can't recognise English speech. You can type instead.";
    default:
      return "Voice input stopped working in this browser. You can carry on by typing.";
  }
}

/**
 * Listen for one thing the caller says. `onActivity` reports when speech is
 * heard (used to move the orb when there's no microphone meter, as on iOS).
 */
export function listenOnce(handlers: {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onEnd: (heard: boolean) => void;
  onError: (error: string) => void;
  onActivity?: (kind: "audio" | "speech" | "words" | "quiet") => void;
}): Listener | null {
  const Ctor = recognitionCtor();
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = "en-US";
  // One phrase at a time: continuous mode behaves differently between
  // browsers (iOS may never mark a result final), so the call restarts
  // listening after each reply instead.
  rec.continuous = false;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  let heard = false;
  let stopped = false;
  let lastInterim = "";
  rec.onaudiostart = () => handlers.onActivity?.("audio");
  rec.onspeechstart = () => handlers.onActivity?.("speech");
  rec.onspeechend = () => handlers.onActivity?.("quiet");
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
    if (interim && !heard) {
      lastInterim = interim.trim();
      handlers.onInterim(lastInterim);
      handlers.onActivity?.("words");
    }
  };
  rec.onerror = (e) => {
    if (e.error !== "no-speech" && e.error !== "aborted") handlers.onError(e.error);
  };
  rec.onend = () => {
    if (stopped) return;
    // Some browsers (iOS Safari) end without a final result: use what was heard.
    if (!heard && lastInterim) {
      heard = true;
      handlers.onFinal(lastInterim);
    }
    handlers.onEnd(heard);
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
 * Returns a function that stops speaking (and calls `onEnd`).
 */
export function speak(text: string, opts: { muted: boolean; onWord: () => void; onEnd: () => void }): () => void {
  const words = text.split(/\s+/).length;
  const estimate = Math.max(1400, words * 380);
  let done = false;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let safety: ReturnType<typeof setTimeout> | undefined;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(safety);
    clearInterval(ticker);
    opts.onEnd();
  };
  if (opts.muted || !synthesisAvailable()) {
    // Voice off: animate for about as long as it would take to say.
    ticker = setInterval(opts.onWord, 260);
    safety = setTimeout(finish, Math.min(estimate, opts.muted ? 1200 : 2500));
    return () => finish();
  }
  const synth = window.speechSynthesis;
  if (synth.speaking || synth.pending) synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  // The voice list can still be loading on the first reply; the browser's default voice is used then.
  const voice = pickVoice();
  if (voice) {
    u.voice = voice;
    u.lang = voice.lang;
  } else u.lang = "en-US";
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
