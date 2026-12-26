"use client";

// The glowing voice orb. Drawn on a canvas every frame: it breathes when idle,
// follows the microphone's volume while listening, spins while thinking and
// pulses with the voice while the desk speaks.
import { useEffect, useRef } from "react";

export type OrbState = "idle" | "connecting" | "listening" | "thinking" | "speaking" | "ended";

type RGB = [number, number, number];
const PALETTE: Record<OrbState, { a: RGB; b: RGB; c: RGB }> = {
  idle: { a: [139, 92, 246], b: [34, 211, 238], c: [217, 70, 239] },
  connecting: { a: [139, 92, 246], b: [99, 102, 241], c: [34, 211, 238] },
  listening: { a: [34, 211, 238], b: [56, 189, 248], c: [139, 92, 246] },
  thinking: { a: [167, 139, 250], b: [99, 102, 241], c: [34, 211, 238] },
  speaking: { a: [217, 70, 239], b: [139, 92, 246], c: [34, 211, 238] },
  ended: { a: [100, 116, 139], b: [71, 85, 105], c: [148, 163, 184] },
};

const mix = (x: RGB, y: RGB, k: number): RGB => [x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k];
const rgba = (c: RGB, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

/** "217 70 239" → [217, 70, 239]. */
function rgbOf(s?: string): RGB | null {
  const n = (s ?? "").split(/\s+/).map(Number);
  return n.length === 3 && n.every((x) => Number.isFinite(x)) ? [n[0], n[1], n[2]] : null;
}

export function Orb({ state, level, onTap, label, tint }: { state: OrbState; level: React.MutableRefObject<number>; onTap?: () => void; label: string; tint?: [string, string] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const tintRef = useRef(tint);
  tintRef.current = tint;

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let w = 0;
    let h = 0;
    const colors = { ...PALETTE.idle };
    let smooth = 0;
    let spin = 0;
    const start = performance.now();
    const particles = Array.from({ length: 110 }, (_, i) => ({ a: (i / 110) * Math.PI * 2, r: 1.28 + Math.random() * 0.32, s: 0.4 + Math.random() * 1.2, z: Math.random() }));

    const resize = () => {
      const rect = el.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = rect.width;
      h = rect.height;
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    let tagged = 0;
    const frame = (now: number) => {
      const t = (now - start) / 1000;
      const s = stateRef.current;
      // The business's own colours tint the orb while idle and speaking.
      const ta = rgbOf(tintRef.current?.[0]);
      const tb = rgbOf(tintRef.current?.[1]);
      const base = PALETTE[s];
      const target = ta && tb && (s === "idle" || s === "speaking") ? { a: mix(base.a, ta, 0.9), b: mix(base.b, tb, 0.9), c: mix(ta, tb, 0.5) } : base;
      colors.a = mix(colors.a, target.a, 0.06);
      colors.b = mix(colors.b, target.b, 0.06);
      colors.c = mix(colors.c, target.c, 0.06);
      const want =
        s === "idle" || s === "ended"
          ? 0.05 + 0.035 * Math.sin(t * 1.3)
          : s === "thinking" || s === "connecting"
            ? 0.12 + 0.05 * Math.sin(t * 5)
            : Math.min(1, level.current);
      smooth += (want - smooth) * (want > smooth ? 0.35 : 0.12);
      // For automated checks: the state and level the orb is drawing, ten times a second.
      if (button.current && now - tagged > 100) {
        tagged = now;
        button.current.dataset.state = s;
        button.current.dataset.level = smooth.toFixed(3);
      }
      spin += s === "thinking" || s === "connecting" ? 0.045 : s === "speaking" ? 0.012 : 0.004;

      const cx = w / 2;
      const cy = h / 2;
      const R = Math.min(w, h) * 0.26 * (1 + smooth * 0.08);
      ctx.clearRect(0, 0, w, h);

      // Outer glow.
      const glow = ctx.createRadialGradient(cx, cy, R * 0.4, cx, cy, Math.min(w, h) * 0.5);
      glow.addColorStop(0, rgba(colors.a, 0.38 + smooth * 0.3));
      glow.addColorStop(0.45, rgba(colors.b, 0.12 + smooth * 0.12));
      glow.addColorStop(1, rgba(colors.b, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      // Particle ring.
      for (const p of particles) {
        const a = p.a + spin * p.s;
        const wobble = 1 + Math.sin(t * p.s * 2 + p.a * 3) * 0.03 + smooth * 0.25 * p.z;
        const x = cx + Math.cos(a) * R * p.r * wobble;
        const y = cy + Math.sin(a) * R * p.r * wobble;
        ctx.fillStyle = rgba(p.z > 0.5 ? colors.b : colors.c, 0.25 + 0.5 * p.z * (0.6 + smooth));
        ctx.beginPath();
        ctx.arc(x, y, 0.6 + p.z * 1.6, 0, Math.PI * 2);
        ctx.fill();
      }

      // Thinking: a bright comet sweeping round.
      if (s === "thinking" || s === "connecting") {
        for (let i = 0; i < 26; i++) {
          const a = spin * 2.2 - i * 0.06;
          ctx.fillStyle = rgba(colors.c, (1 - i / 26) * 0.9);
          ctx.beginPath();
          ctx.arc(cx + Math.cos(a) * R * 1.18, cy + Math.sin(a) * R * 1.18, 3.2 * (1 - i / 30), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Waveform rings around the orb.
      for (let ring = 0; ring < 3; ring++) {
        ctx.beginPath();
        const amp = R * (0.025 + smooth * (0.16 - ring * 0.04));
        for (let i = 0; i <= 180; i++) {
          const th = (i / 180) * Math.PI * 2;
          const r =
            R * (1.1 + ring * 0.07) +
            amp * Math.sin(th * (5 + ring * 2) + t * (2.2 + ring) + ring) +
            amp * 0.6 * Math.sin(th * (9 - ring) - t * (3.1 - ring * 0.5));
          const x = cx + Math.cos(th) * r;
          const y = cy + Math.sin(th) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        const g = ctx.createLinearGradient(cx - R * 1.4, cy - R * 1.4, cx + R * 1.4, cy + R * 1.4);
        g.addColorStop(0, rgba(colors.c, 0.7 - ring * 0.18));
        g.addColorStop(0.5, rgba(colors.a, 0.35 - ring * 0.08));
        g.addColorStop(1, rgba(colors.b, 0.7 - ring * 0.18));
        ctx.strokeStyle = g;
        ctx.lineWidth = 1.6 - ring * 0.35;
        ctx.shadowColor = rgba(colors.a, 0.9);
        ctx.shadowBlur = 14;
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      // The orb itself: a soft blob that ripples with the voice.
      ctx.beginPath();
      for (let i = 0; i <= 160; i++) {
        const th = (i / 160) * Math.PI * 2;
        const r = R * (1 + 0.025 * Math.sin(th * 3 + t * 1.1) + 0.02 * Math.sin(th * 2 - t * 0.7) + smooth * (0.07 * Math.sin(th * 6 + t * 4) + 0.05 * Math.sin(th * 4 - t * 5.3)));
        const x = cx + Math.cos(th) * r;
        const y = cy + Math.sin(th) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      const body = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.05, cx, cy, R * 1.05);
      body.addColorStop(0, "rgba(255,255,255,0.95)");
      body.addColorStop(0.18, rgba(mix(colors.c, [255, 255, 255], 0.35), 0.95));
      body.addColorStop(0.55, rgba(colors.a, 0.95));
      body.addColorStop(1, rgba(mix(colors.b, [10, 10, 30], 0.35), 0.98));
      ctx.save();
      ctx.shadowColor = rgba(colors.a, 0.9);
      ctx.shadowBlur = 40 + smooth * 40;
      ctx.fillStyle = body;
      ctx.fill();
      ctx.restore();

      // Moving light inside the orb.
      ctx.save();
      ctx.clip();
      ctx.globalCompositeOperation = "screen";
      for (let i = 0; i < 4; i++) {
        const a = t * (0.4 + i * 0.17) + i * 1.7;
        const x = cx + Math.cos(a) * R * 0.45;
        const y = cy + Math.sin(a * 1.3) * R * 0.4;
        const g = ctx.createRadialGradient(x, y, 0, x, y, R * (0.55 + smooth * 0.25));
        const col = i % 2 ? colors.b : colors.c;
        g.addColorStop(0, rgba(col, 0.45 + smooth * 0.3));
        g.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = g;
        ctx.fillRect(cx - R * 1.2, cy - R * 1.2, R * 2.4, R * 2.4);
      }
      ctx.restore();

      // Glassy highlight.
      const hi = ctx.createRadialGradient(cx - R * 0.38, cy - R * 0.48, 0, cx - R * 0.38, cy - R * 0.48, R * 0.5);
      hi.addColorStop(0, "rgba(255,255,255,0.55)");
      hi.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = hi;
      ctx.beginPath();
      ctx.arc(cx - R * 0.38, cy - R * 0.48, R * 0.5, 0, Math.PI * 2);
      ctx.fill();

      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [level]);

  return (
    <button ref={button} type="button" data-testid="orb" onClick={onTap} aria-label={label} title={label} className="group relative block aspect-square w-full max-w-[420px] cursor-pointer touch-manipulation rounded-full outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400/60">
      <canvas ref={canvas} className="h-full w-full" />
    </button>
  );
}
