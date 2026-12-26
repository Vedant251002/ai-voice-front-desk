"use client";

// The call screen: talk to the front desk (or type), watch the booking card
// fill in, and see the confirmation text it sends.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Card } from "@/lib/desk/store";
import { Icon } from "@/components/Icons";
import { BookingCard, TextPreview } from "./BookingCard";
import { Orb, type OrbState } from "./Orb";
import { type Listener, listenOnce, Mic, recognitionCtor, speak, synthesisAvailable } from "./voice";

type Turn = { role: "caller" | "desk"; text: string; id: number };
type SayResponse = { reply: string; speech: string; ended: boolean; card: Card; messages: { to: string; body: string }[]; events: string[]; error?: string };

const STATUS: Record<OrbState, string> = {
  idle: "Tap the orb or press Start call",
  connecting: "Connecting…",
  listening: "Listening… just talk",
  thinking: "Thinking…",
  speaking: "Speaking · tap the orb to interrupt",
  ended: "Call ended",
};

export function CallScreen({ business, openLabel, demo }: { business: string; openLabel: { open: boolean; text: string }; demo: { ref: string; phone: string } | null }) {
  const [phase, setPhase] = useState<OrbState>("idle");
  const [forced, setForced] = useState<OrbState | null>(null);
  const [callId, setCallId] = useState<number | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [interim, setInterim] = useState("");
  const [card, setCard] = useState<Card>({ status: "empty" });
  const [sms, setSms] = useState<{ to: string; body: string } | null>(null);
  const [text, setText] = useState("");
  const [muted, setMuted] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [canListen, setCanListen] = useState(true);
  const [voiceCall, setVoiceCall] = useState(false);
  const [busy, setBusy] = useState(false);

  const level = useRef(0);
  const mic = useRef<Mic | null>(null);
  const listener = useRef<Listener | null>(null);
  const stopSpeech = useRef<(() => void) | null>(null);
  const active = useRef(false);
  const voiceRef = useRef(false);
  const mutedRef = useRef(false);
  const callRef = useRef<number | null>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const turnId = useRef(0);
  mutedRef.current = muted;

  // What this browser can do, and the screenshot-only orb state flag.
  useEffect(() => {
    const listen = !!recognitionCtor();
    setCanListen(listen);
    if (!listen) setNote("Voice input isn't available in this browser. Chrome, Edge or Safari can listen; here you can type instead and the desk will still talk back.");
    if (synthesisAvailable()) window.speechSynthesis.getVoices();
    const flag = new URLSearchParams(window.location.search).get("demoState");
    if (flag && ["idle", "listening", "thinking", "speaking"].includes(flag)) setForced(flag as OrbState);
    return () => {
      listener.current?.stop();
      stopSpeech.current?.();
      mic.current?.stop();
    };
  }, []);

  // Feed the orb: microphone volume while listening, a voice-like pulse while speaking.
  useEffect(() => {
    let raf = 0;
    let pulse = 0;
    const shown = forced ?? phase;
    const loop = () => {
      if (shown === "listening") {
        const real = mic.current?.level() ?? 0;
        level.current = forced ? 0.35 + 0.3 * Math.abs(Math.sin(performance.now() / 180)) : real;
      } else if (shown === "speaking") {
        pulse *= 0.9;
        if (forced && Math.random() < 0.12) pulse = 0.5 + Math.random() * 0.4;
        level.current = Math.max(0.18, pulse + 0.12 * Math.abs(Math.sin(performance.now() / 95)));
      } else level.current = 0;
      raf = requestAnimationFrame(loop);
    };
    const onWord = () => {
      pulse = 0.45 + Math.random() * 0.5;
    };
    window.addEventListener("desk-word", onWord);
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("desk-word", onWord);
    };
  }, [phase, forced]);

  useEffect(() => {
    transcript.current?.scrollTo({ top: transcript.current.scrollHeight, behavior: "smooth" });
  }, [turns, interim]);

  const addTurn = (role: Turn["role"], t: string) => setTurns((xs) => [...xs, { role, text: t, id: ++turnId.current }]);

  const finishCall = useCallback(() => {
    active.current = false;
    listener.current?.stop();
    listener.current = null;
    mic.current?.stop();
    setPhase("ended");
    setInterim("");
  }, []);

  const listen = useCallback(() => {
    if (!active.current || !voiceRef.current) {
      if (active.current) setPhase("idle");
      return;
    }
    setPhase("listening");
    setInterim("");
    listener.current?.stop();
    listener.current = listenOnce({
      onInterim: (t) => setInterim(t),
      onFinal: (t) => {
        setInterim("");
        void sendRef.current(t);
      },
      onEnd: (heard) => {
        // Nothing heard: keep listening while the call is on.
        if (!heard && active.current && voiceRef.current) setTimeout(() => active.current && listenRef.current(), 150);
      },
      onError: (error) => {
        voiceRef.current = false;
        setVoiceCall(false);
        setNote(
          error === "not-allowed" || error === "service-not-allowed"
            ? "The microphone is blocked for this page. You can type instead, or allow the microphone and start a new call."
            : "Voice input stopped working in this browser. You can carry on by typing.",
        );
        setPhase("idle");
      },
    });
    if (!listener.current) {
      voiceRef.current = false;
      setVoiceCall(false);
      setPhase("idle");
    }
  }, []);
  const listenRef = useRef(listen);
  listenRef.current = listen;

  const sayAloud = useCallback(
    (reply: string, speech: string, then: () => void) => {
      setPhase("speaking");
      stopSpeech.current?.();
      stopSpeech.current = speak(speech, {
        muted: mutedRef.current,
        onWord: () => window.dispatchEvent(new Event("desk-word")),
        onEnd: () => {
          stopSpeech.current = null;
          then();
        },
      });
      void reply;
    },
    [],
  );

  const start = useCallback(
    async (withVoice: boolean) => {
      if (active.current) return callRef.current;
      setTurns([]);
      setCard({ status: "empty" });
      setSms(null);
      setPhase("connecting");
      active.current = true;
      let voice = withVoice && canListen;
      if (voice) {
        mic.current = mic.current ?? new Mic();
        const ok = await mic.current.start();
        if (!ok) {
          voice = false;
          setNote("The microphone isn't available, so voice input is off. You can type instead.");
        }
      }
      voiceRef.current = voice;
      setVoiceCall(voice);
      const res = await fetch("/api/call", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start" }) });
      const data = (await res.json()) as { callId: number; reply: string; speech: string; error?: string };
      if (!res.ok) {
        active.current = false;
        setPhase("idle");
        setNote(data.error ?? "The desk couldn't take the call. Please try again.");
        return null;
      }
      callRef.current = data.callId;
      setCallId(data.callId);
      addTurn("desk", data.reply);
      return { id: data.callId, greeting: data };
    },
    [canListen],
  );

  const startCall = useCallback(async () => {
    const r = await start(true);
    if (r && typeof r === "object") sayAloud(r.greeting.reply, r.greeting.speech, () => listenRef.current());
  }, [start, sayAloud]);

  const send = useCallback(
    async (said: string) => {
      const t = said.trim();
      if (!t || busy) return;
      setBusy(true);
      listener.current?.stop();
      listener.current = null;
      stopSpeech.current?.();
      let id = callRef.current;
      if (!active.current || id === null) {
        const r = await start(false);
        if (!r || typeof r !== "object") return setBusy(false);
        id = r.id;
      }
      addTurn("caller", t);
      setPhase("thinking");
      try {
        const res = await fetch("/api/call", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "say", callId: id, text: t }) });
        const data = (await res.json()) as SayResponse;
        if (!res.ok) throw new Error(data.error ?? "error");
        addTurn("desk", data.reply);
        setCard((prev) => (data.card.status === "empty" && prev.status !== "collecting" ? prev : data.card));
        if (data.messages.length) setSms(data.messages[data.messages.length - 1]);
        setBusy(false);
        sayAloud(data.reply, data.speech, () => (data.ended ? finishCall() : listenRef.current()));
      } catch (err) {
        setBusy(false);
        setNote(err instanceof Error && err.message !== "error" ? err.message : "Sorry, the desk didn't answer. Please try again.");
        setPhase(voiceRef.current ? "listening" : "idle");
        if (voiceRef.current) listenRef.current();
      }
    },
    [busy, start, sayAloud, finishCall],
  );
  const sendRef = useRef(send);
  sendRef.current = send;

  const endCall = useCallback(async () => {
    stopSpeech.current?.();
    const id = callRef.current;
    finishCall();
    if (id !== null) await fetch("/api/call", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "end", callId: id }) }).catch(() => undefined);
  }, [finishCall]);

  const newCall = () => {
    callRef.current = null;
    setCallId(null);
    setPhase("idle");
    void startCall();
  };

  const tapOrb = () => {
    if (phase === "speaking") {
      stopSpeech.current?.();
      return;
    }
    if (phase === "idle" && !active.current) void startCall();
    if (phase === "ended") newCall();
  };

  const inCall = active.current && phase !== "ended";
  const shown = forced ?? phase;
  const lastDesk = [...turns].reverse().find((x) => x.role === "desk");
  const lastCaller = [...turns].reverse().find((x) => x.role === "caller");
  const chips = [
    "Book a sports massage tomorrow at 5",
    "Do you take insurance?",
    "Move my appointment",
    demo ? `Cancel booking ${demo.ref}` : "Cancel my booking",
    "Is there parking?",
    "Can someone call me back?",
  ];

  return (
    <div className="mx-auto flex min-h-screen max-w-[1440px] flex-col px-4 pb-8 md:px-8">
      <header className="flex items-center justify-between gap-4 py-5">
        <div className="flex items-center gap-3">
          <div className="logo-glow flex h-10 w-10 items-center justify-center rounded-xl">
            <Icon name="mic" className="h-5 w-5" />
          </div>
          <div>
            <p className="font-semibold leading-tight">{business}</p>
            <p className="text-xs text-slate-400">AI Voice Front Desk · answers day and night</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={`pill hidden sm:inline-flex ${openLabel.open ? "bg-emerald-500/10 text-emerald-300" : "bg-amber-500/10 text-amber-300"}`}>
            <span className={`mr-1.5 h-1.5 w-1.5 rounded-full ${openLabel.open ? "bg-emerald-400" : "bg-amber-400"}`} />
            {openLabel.text}
          </span>
          <Link href="/desk" className="btn-outline">
            Owner dashboard →
          </Link>
        </div>
      </header>

      <main className="grid flex-1 gap-6 lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)_minmax(0,340px)]">
        {/* Centre: the orb and controls (first on phones). */}
        <section className="order-1 flex flex-col items-center lg:order-2">
          <p className="mt-1 text-center text-sm text-slate-400">Call the clinic, right here in your browser</p>
          <h1 className="glow-text mt-1 text-center text-3xl font-semibold tracking-tight md:text-4xl">Talk to the front desk</h1>

          <div className="relative -mt-2 flex w-full max-w-[400px] items-center justify-center">
            <Orb state={shown} level={level} onTap={tapOrb} label={phase === "speaking" ? "Interrupt the desk" : inCall ? "The front desk" : "Start call"} />
            <div className="pointer-events-none absolute bottom-3 left-0 right-0 text-center">
              <span className={`pill bg-black/40 text-slate-200 backdrop-blur ${shown === "listening" ? "ring-cyan-400/40" : shown === "speaking" ? "ring-fuchsia-400/40" : ""}`}>
                {shown === "listening" && <span className="blink mr-1.5 h-1.5 w-1.5 rounded-full bg-cyan-300" />}
                {shown === "speaking" && <span className="blink mr-1.5 h-1.5 w-1.5 rounded-full bg-fuchsia-300" />}
                {inCall && !voiceCall && (shown === "idle" || phase === "idle") && !forced ? "Your turn · type below" : STATUS[shown]}
              </span>
            </div>
          </div>

          {/* Live captions. */}
          <div className="min-h-[88px] w-full max-w-2xl text-center" aria-live="polite">
            {interim ? (
              <p className="text-lg italic text-cyan-200/90">“{interim}”</p>
            ) : lastCaller && (shown === "thinking" || busy) ? (
              <p className="text-lg text-cyan-200/90">“{lastCaller.text}”</p>
            ) : lastDesk ? (
              <p key={lastDesk.id} className={`rise leading-relaxed text-slate-100 ${lastDesk.text.length > 150 ? "text-base md:text-lg" : "text-lg md:text-xl"}`}>{lastDesk.text}</p>
            ) : (
              <p className="text-base text-slate-400">Book, move or cancel an appointment, or ask about prices, insurance, parking and more.</p>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
            {!inCall ? (
              <button type="button" onClick={phase === "ended" ? newCall : () => void startCall()} className="btn-primary px-6 py-3 text-base" disabled={phase === "connecting"}>
                <Icon name="phone" /> {phase === "ended" ? "Call again" : "Start call"}
              </button>
            ) : (
              <button type="button" onClick={() => void endCall()} className="btn-danger px-6 py-3 text-base">
                <Icon name="x" /> End call
              </button>
            )}
            <button type="button" onClick={() => setMuted((m) => !m)} className="btn-outline py-3" aria-pressed={muted}>
              {muted ? "🔇 Voice off" : "🔊 Voice on"}
            </button>
          </div>

          <form
            className="mt-4 flex w-full max-w-xl gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const t = text;
              setText("");
              void send(t);
            }}
          >
            <input className="input py-3" value={text} onChange={(e) => setText(e.target.value)} placeholder="Type instead… e.g. “Book a massage on Monday at 10”" aria-label="Type what you want to say" maxLength={500} />
            <button className="btn-primary px-5" disabled={!text.trim() || busy}>
              Send
            </button>
          </form>
          {note && <p className="mt-3 max-w-xl rounded-xl border border-amber-400/20 bg-amber-400/[0.06] px-4 py-2.5 text-center text-sm text-amber-200">{note}</p>}

          <div className="mt-4 flex max-w-2xl flex-wrap justify-center gap-2">
            {chips.map((c) => (
              <button key={c} type="button" onClick={() => void send(c)} disabled={busy} className="rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-xs text-slate-300 transition hover:border-fuchsia-400/50 hover:bg-fuchsia-500/10 hover:text-white disabled:opacity-50">
                {c}
              </button>
            ))}
          </div>
          {demo && (
            <p className="mt-3 text-center text-xs text-slate-500">
              Demo booking to move or cancel: <span className="font-mono text-slate-300">{demo.ref}</span>, phone <span className="font-mono text-slate-300">{demo.phone}</span>
            </p>
          )}
        </section>

        {/* Left: transcript. */}
        <aside className="order-3 lg:order-1">
          <div className="card flex h-full max-h-[720px] min-h-[320px] flex-col p-5">
            <div className="flex items-center justify-between">
              <p className="label">Transcript</p>
              {callId && <span className="text-xs text-slate-500">Call #{callId}</span>}
            </div>
            <div ref={transcript} className="mt-3 flex-1 space-y-3 overflow-y-auto pr-1">
              {turns.length === 0 && <p className="text-sm text-slate-500">The conversation appears here as you talk.</p>}
              {turns.map((t) => (
                <div key={t.id} className={`rise flex ${t.role === "caller" ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[88%] rounded-2xl px-3.5 py-2 text-sm leading-snug ${t.role === "caller" ? "rounded-br-md bg-gradient-to-br from-cyan-500/25 to-sky-600/20 text-cyan-50" : "rounded-bl-md bg-white/[0.06] text-slate-200"}`}>
                    {t.text || <span className="italic text-slate-500">(silence)</span>}
                  </div>
                </div>
              ))}
              {interim && (
                <div className="flex justify-end">
                  <div className="max-w-[88%] rounded-2xl rounded-br-md border border-dashed border-cyan-400/30 px-3.5 py-2 text-sm italic text-cyan-200/80">{interim}…</div>
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* Right: the live booking card and the text it sends. */}
        <aside className="order-2 space-y-4 lg:order-3">
          <BookingCard card={card} />
          {sms && <TextPreview message={sms} business={business} />}
          {!sms && (
            <div className="card hidden p-5 text-sm text-slate-300 lg:block">
              <p className="label">What the desk can do</p>
              <ul className="mt-3 space-y-2">
                {["Books, moves and cancels appointments", "Checks the calendar and offers free times", "Answers questions about the clinic", "Takes messages for a call-back", "Texts a confirmation to the caller"].map((x) => (
                  <li key={x} className="flex gap-2">
                    <span className="mt-0.5 text-fuchsia-300">
                      <Icon name="sparkle" className="h-3.5 w-3.5" />
                    </span>
                    {x}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}
