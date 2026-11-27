'use client';

import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { useLenis } from 'lenis/react';
import { HERO_FABRICS, fabricCenter, fabricFloat, smoothstep } from './fabrics-data';
import type { FabricScene } from './fabric-scene';

interface FabricHeroProps {
  children?: ReactNode;
}

const SECTION_VH = 520; // scroll length of the pinned 3D story

const GRAIN =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)' opacity='0.55'/></svg>\")";

export default function FabricHero({ children }: FabricHeroProps) {
  const sectionRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const heroCopyRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const railFillRef = useRef<HTMLDivElement>(null);
  const macroRef = useRef<HTMLDivElement>(null);
  const cueRef = useRef<HTMLDivElement>(null);
  const fadeRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef(0);

  const [active, setActive] = useState(0);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const lenis = useLenis();

  const getProgress = useCallback(() => {
    const el = sectionRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const total = rect.height - window.innerHeight;
    return total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 0;
  }, []);

  // HUD is driven imperatively every frame (no React re-render per scroll tick).
  const applyHud = useCallback((p: number) => {
    const set = (el: HTMLElement | null, opacity: number, y = 0) => {
      if (!el) return;
      el.style.opacity = opacity.toFixed(3);
      el.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`;
      el.style.pointerEvents = opacity > 0.5 ? 'auto' : 'none';
      el.style.visibility = opacity < 0.01 ? 'hidden' : 'visible';
    };
    const heroOut = smoothstep(0.015, 0.1, p);
    set(heroCopyRef.current, 1 - heroOut, -60 * heroOut);
    set(cueRef.current, 1 - smoothstep(0, 0.04, p));
    const panel = smoothstep(0.13, 0.19, p) * (1 - smoothstep(0.77, 0.82, p));
    set(panelRef.current, panel, 30 * (1 - panel));
    set(railRef.current, panel);
    const macro = smoothstep(0.85, 0.89, p) * (1 - smoothstep(0.95, 0.985, p));
    set(macroRef.current, macro, 20 * (1 - macro));
    if (fadeRef.current) fadeRef.current.style.opacity = smoothstep(0.965, 1, p).toFixed(3);

    const f = fabricFloat(p);
    if (railFillRef.current) railFillRef.current.style.transform = `scaleY(${(f / (HERO_FABRICS.length - 1)).toFixed(4)})`;
    const idx = Math.min(HERO_FABRICS.length - 1, Math.round(f));
    if (idx !== activeRef.current) {
      activeRef.current = idx;
      setActive(idx);
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    const section = sectionRef.current;
    if (!canvas || !stage || !section) return;

    const mobile = window.matchMedia('(max-width: 767px)').matches || window.matchMedia('(pointer: coarse)').matches;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let scene: FabricScene | null = null;
    let raf = 0;
    let disposed = false;
    let visible = true;
    let last = performance.now();
    let smoothP = getProgress();

    const resize = () => {
      if (!scene) return;
      const { width, height } = stage.getBoundingClientRect();
      scene.setSize(width, height);
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = (now - last) / 1000;
      last = now;
      const target = getProgress();
      smoothP += (target - smoothP) * (1 - Math.exp(-dt * 7));
      if (Math.abs(target - smoothP) < 0.0002) smoothP = target;
      applyHud(smoothP);
      if (scene && visible) scene.render(dt, smoothP);
    };

    const onMove = (e: PointerEvent) => {
      if (!scene || e.pointerType === 'touch') return;
      const r = stage.getBoundingClientRect();
      scene.setPointer(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    };
    const onLeave = () => scene?.pointerLeave();
    const onDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('a,button')) return;
      onMove(e);
      scene?.pulse();
    };

    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    io.observe(section);
    const ro = new ResizeObserver(resize);
    ro.observe(stage);

    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerleave', onLeave);
    stage.addEventListener('pointerdown', onDown);

    raf = requestAnimationFrame(loop);

    import('./fabric-scene')
      .then(({ FabricScene }) => {
        if (disposed) return;
        try {
          scene = new FabricScene(canvas, { mobile, reducedMotion });
          resize();
          scene.render(0.016, smoothP);
          requestAnimationFrame(() => !disposed && setReady(true));
        } catch (err) {
          console.warn('3D hero unavailable, using fallback', err);
          setFailed(true);
        }
      })
      .catch(() => setFailed(true));

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerleave', onLeave);
      stage.removeEventListener('pointerdown', onDown);
      scene?.dispose();
    };
  }, [applyHud, getProgress]);

  const goToFabric = (i: number) => {
    const el = sectionRef.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const y = top + fabricCenter(i) * (el.offsetHeight - window.innerHeight);
    if (lenis) lenis.scrollTo(y, { duration: 1.6 });
    else window.scrollTo({ top: y, behavior: 'smooth' });
  };

  const fabric = HERO_FABRICS[active];

  return (
    <>
      <div ref={sectionRef} className="relative w-full" style={{ height: `${SECTION_VH}vh` }}>
        <div
          ref={stageRef}
          className="fabric-hero sticky top-0 h-[100svh] w-full overflow-hidden select-none text-white"
          style={{
            background:
              'radial-gradient(120% 90% at 62% 42%, #1c211b 0%, #0d0f0d 55%, #050605 100%)',
          }}
        >
          {/* Fallback / pre-load: soft fabric photo so the first paint is never empty */}
          <div
            className="absolute inset-0 transition-opacity duration-[1400ms] ease-out"
            style={{ opacity: ready && !failed ? 0 : failed ? 1 : 0.35 }}
            aria-hidden
          >
            <Image src="/category/fabric-single-jersey.png" alt="" fill priority className="object-cover scale-110 blur-[2px]" sizes="100vw" />
            <div className="absolute inset-0 bg-black/55" />
          </div>

          <canvas
            ref={canvasRef}
            className="absolute inset-0 h-full w-full transition-opacity duration-[1400ms] ease-out"
            style={{ opacity: ready && !failed ? 1 : 0, cursor: 'crosshair' }}
            aria-label="Interactive 3D knitted fabric"
            role="img"
          />

          {/* Cinematic vignette + film grain */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{ background: 'radial-gradient(130% 100% at 55% 45%, transparent 45%, rgba(0,0,0,0.55) 100%)' }}
          />
          <div className="pointer-events-none absolute inset-0 opacity-[0.07] mix-blend-overlay" style={{ backgroundImage: GRAIN }} />
          {/* Left scrim keeps copy legible over bright fabric */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent md:bg-gradient-to-r md:from-black/65 md:via-black/15 md:to-transparent" />

          {/* ── HERO COPY ─────────────────────────────── */}
          <div
            ref={heroCopyRef}
            className="absolute inset-x-0 bottom-0 z-10 px-6 pb-24 md:px-16 md:pb-20 will-change-transform"
          >
            <div className="max-w-[720px]">
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.9, delay: 0.2 }}
                className="mb-4 flex items-center gap-3 text-[10px] md:text-[11px] font-semibold uppercase tracking-[0.32em] text-[#7fd36a]"
              >
                <span className="h-px w-8 bg-[#57AD43]" /> Collection 2026 · Live 3D Fabric
              </motion.div>
              <h1 className="text-white font-bold tracking-[-0.03em] leading-[0.95] text-[44px] sm:text-[60px] md:text-[84px]">
                <motion.span
                  className="block normal-case"
                  initial={{ opacity: 0, y: 40, filter: 'blur(8px)' }}
                  animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                  transition={{ duration: 1.1, delay: 0.3, ease: [0.22, 1, 0.36, 1] }}
                >
                  Premium Knits,
                </motion.span>
                <motion.span
                  className="block font-light normal-case text-white/65"
                  initial={{ opacity: 0, y: 40, filter: 'blur(8px)' }}
                  animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                  transition={{ duration: 1.1, delay: 0.45, ease: [0.22, 1, 0.36, 1] }}
                >
                  engineered in 3D.
                </motion.span>
              </h1>
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 1, delay: 0.7 }}
                className="mt-6 max-w-[480px] text-[14px] md:text-[16px] leading-relaxed text-white/65"
              >
                Every fold, stitch and sheen on this cloth is rendered live. Move across it, click to ripple it,
                and scroll to explore five signature knits down to the last loop.
              </motion.div>
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 1, delay: 0.85 }}
                className="mt-8 flex flex-wrap gap-3"
              >
                <Link
                  href="/fabrics"
                  className="rounded-full bg-[#57AD43] px-7 py-3.5 text-[12px] font-bold uppercase tracking-[0.18em] text-white transition hover:bg-[#4a9a38] hover:shadow-[0_0_40px_rgba(87,173,67,0.45)]"
                >
                  Explore Fabrics
                </Link>
                <Link
                  href="/3d-studio/digital-drape"
                  className="rounded-full border border-white/25 bg-white/5 px-7 py-3.5 text-[12px] font-bold uppercase tracking-[0.18em] text-white backdrop-blur-md transition hover:border-white/60 hover:bg-white/10"
                >
                  Open 3D Studio
                </Link>
              </motion.div>
            </div>
          </div>

          {/* Interaction hint + scroll cue */}
          <div ref={cueRef} className="pointer-events-none absolute inset-x-0 bottom-6 z-10 flex flex-col items-center gap-2">
            <span className="hidden md:block text-[10px] uppercase tracking-[0.3em] text-white/45">Move · Click · Scroll to unravel</span>
            <span className="relative block h-10 w-px overflow-hidden bg-white/15">
              <span className="absolute inset-x-0 top-0 h-1/2 animate-[heroCue_1.8s_ease-in-out_infinite] bg-[#7fd36a]" />
            </span>
          </div>

          {/* ── FABRIC PANEL ──────────────────────────── */}
          <div
            ref={panelRef}
            className="absolute z-10 left-0 right-0 bottom-0 px-6 pb-8 md:bottom-auto md:right-auto md:top-1/2 md:-mt-[190px] md:pl-16 md:pb-0 md:w-[440px]"
            style={{ opacity: 0, visibility: 'hidden' }}
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={fabric.id}
                initial={{ opacity: 0, y: 18, filter: 'blur(6px)' }}
                animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                exit={{ opacity: 0, y: -14, filter: 'blur(6px)' }}
                transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                className="rounded-3xl max-md:bg-black/40 max-md:p-5 max-md:backdrop-blur-md"
              >
                <div className="mb-3 flex items-center gap-3 text-[11px] font-semibold tracking-[0.3em] text-white/50">
                  <span className="text-[#7fd36a]">{String(active + 1).padStart(2, '0')}</span>
                  <span className="h-px w-10 bg-white/25" />
                  <span>{String(HERO_FABRICS.length).padStart(2, '0')}</span>
                </div>
                <h2 className="text-white font-bold tracking-[-0.03em] leading-none text-[38px] md:text-[64px]">{fabric.name}</h2>
                <div className="mt-3 md:mt-4 max-w-[380px] text-[14px] md:text-[16px] leading-relaxed text-white/65">{fabric.tagline}</div>

                <dl className="mt-5 md:mt-8 grid grid-cols-2 gap-x-6 gap-y-3 md:gap-y-5 border-t border-white/10 pt-4 md:pt-6">
                  {fabric.specs.map((s) => (
                    <div key={s.label}>
                      <dt className="text-[9px] md:text-[10px] font-semibold uppercase tracking-[0.22em] text-white/40">{s.label}</dt>
                      <dd className="mt-1 text-[13px] md:text-[15px] font-medium text-white">{s.value}</dd>
                    </div>
                  ))}
                </dl>

                <div className="mt-5 md:mt-8 flex items-center gap-4">
                  <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl ring-1 ring-white/15">
                    <Image src={fabric.swatch} alt={`${fabric.name} swatch`} fill sizes="56px" className="object-cover" />
                  </div>
                  <div className="text-[11px] leading-snug text-white/50">
                    <span className="block uppercase tracking-[0.2em] text-white/40">Real swatch</span>
                    <Link href={fabric.href} className="group mt-1 inline-block font-semibold">
                      <span className="text-white underline-offset-4 transition-colors group-hover:text-[#7fd36a] group-hover:underline">Shop {fabric.name} →</span>
                    </Link>
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* ── FABRIC RAIL (desktop) ─────────────────── */}
          <div
            ref={railRef}
            className="absolute right-10 top-1/2 z-10 hidden -translate-y-1/2 lg:flex"
            style={{ opacity: 0, visibility: 'hidden' }}
          >
            <div className="relative mr-5 w-px bg-white/15">
              <div ref={railFillRef} className="absolute inset-0 origin-top bg-[#57AD43]" style={{ transform: 'scaleY(0)' }} />
            </div>
            <ul className="flex flex-col gap-5 [text-shadow:0_1px_10px_rgba(0,0,0,0.85)]">
              {HERO_FABRICS.map((f, i) => (
                <li key={f.id}>
                  <button
                    type="button"
                    onClick={() => goToFabric(i)}
                    className={`group flex items-center gap-3 text-left text-[11px] font-semibold uppercase tracking-[0.22em] transition-colors ${
                      i === active ? 'text-white' : 'text-white/35 hover:text-white/70'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full ring-1 ring-white/30 transition-transform group-hover:scale-125"
                      style={{ background: f.color, transform: i === active ? 'scale(1.35)' : undefined }}
                    />
                    {f.name}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* ── MACRO CAPTION ─────────────────────────── */}
          <div
            ref={macroRef}
            className="pointer-events-none absolute inset-x-0 bottom-16 z-10 px-6 text-center"
            style={{ opacity: 0, visibility: 'hidden' }}
          >
            <div className="mb-3 text-[10px] md:text-[11px] font-semibold uppercase tracking-[0.32em] text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.8)]">Yarn-level detail</div>
            <div className="text-white font-bold tracking-[-0.03em] text-[34px] md:text-[64px] leading-none drop-shadow-[0_4px_30px_rgba(0,0,0,0.6)]">
              Down to the last stitch.
            </div>
          </div>

          {/* Fade into the page below */}
          <div ref={fadeRef} className="pointer-events-none absolute inset-0 z-20 bg-[#F9FAFB]" style={{ opacity: 0 }} />
        </div>
      </div>

      {children && <div className="relative z-10 w-full bg-[#F9FAFB] px-8 pb-8 pt-3 md:px-16">{children}</div>}
    </>
  );
}
