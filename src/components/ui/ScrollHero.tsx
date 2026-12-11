import { useEffect, useRef, useState } from 'react';
import { ChevronsDown } from 'lucide-react';
import { prefersReducedMotion } from '../../motion/lenis';

/**
 * Scroll hero v2 (11 Dec 2026): Arnav's 3 generated clips chained —
 * Clip 1 tangled wires + beige rings (10s) -> Clip 2 through the rings into
 * bright cream glass layers (10s) -> Clip 3 (reversed) layers fold into the
 * CodeAtlas logo + "Enter the website" (3.9s).
 * 285 WebP frames at 12fps, quality 90, native resolution (Clips 1/2
 * 1280x720 source, Clip 3 1920x1080), ~13.6MB in public/hero-frames-v2.
 * Gemini sparkle watermark removed per frame by diffusion inpainting
 * (verified on sample frames). Canvas + sticky pin, scroll progress lerped
 * for smoothness; never video currentTime scrubbing. The final hold
 * crossfades to the 2266x1275 ending image (public/hero-ending.webp,
 * watermark inpainted) so the logo page stays crisp full-screen.
 */
export const HERO_FRAME_COUNT = 285;
const frameSrc = (i: number) =>
  `/hero-frames-v2/frame-${String(i + 1).padStart(4, '0')}.webp`;

// Film finishes at 92% of the scroll runway; the final frame then holds.
// Scrolling to the end never auto-enters — the user stays on the logo page
// until they click the baked "Enter the website" pill (invisible hotspot)
// or the skip chevron.
const FILM_END = 0.92;
// Baked "Enter the website" pill, measured in 1280x720 frame coordinates
// (identical in the ending image): outline ~x524-756, y594-649, centre
// (640, 622). The invisible hotspot uses the same cover-fit transform as
// the canvas, slightly larger than the pill for a generous hit area.
const BAKED = { cx: 640, cy: 622, w: 264, h: 64 };

export function ScrollHero({ onEnter }: { onEnter: () => void }) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imagesRef = useRef<(HTMLImageElement | null)[]>([]);
  const targetRef = useRef(0);
  const currentRef = useRef(0);
  const drawnRef = useRef(-1);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const enteredRef = useRef(false);
  const onEnterRef = useRef(onEnter);
  onEnterRef.current = onEnter;
  const [reduced] = useState(() => prefersReducedMotion());

  const draw = (p: number, force = false) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Fractional frame index: slow scroll blends adjacent frames instead of
    // stepping still-to-still (12fps source, fluid slow scrub).
    const pos = Math.min(HERO_FRAME_COUNT - 1, Math.max(0, p * (HERO_FRAME_COUNT - 1)));
    const lo = Math.floor(pos);
    const hi = Math.min(HERO_FRAME_COUNT - 1, lo + 1);
    const frac = pos - lo;
    const nearestLoaded = (from: number, dir: 1 | -1) => {
      for (let i = from; i >= 0 && i < HERO_FRAME_COUNT; i += dir) {
        if (imagesRef.current[i]) return imagesRef.current[i];
      }
      return null;
    };
    const imgLo = nearestLoaded(lo, -1) ?? nearestLoaded(lo, 1);
    if (!imgLo) return;
    const imgHi = frac > 0.001 && hi !== lo ? nearestLoaded(hi, 1) ?? imgLo : imgLo;
    const blend = imgHi === imgLo ? 0 : frac;
    // Quantised draw key: skip redundant redraws, redraw on blend change.
    const key = pos * 1000;
    if (!force && Math.abs(key - drawnRef.current) < 1) return;
    drawnRef.current = key;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const paint = (img: HTMLImageElement, alpha: number) => {
      const scale = Math.max(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      ctx.globalAlpha = alpha;
      ctx.drawImage(img, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
    };
    // Background follows the film: dark tangle -> cream ending.
    ctx.globalAlpha = 1;
    ctx.fillStyle = p > 0.62 ? '#f7f1e6' : '#0c0a08';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    paint(imgLo, 1);
    if (blend > 0) paint(imgHi, blend);
    ctx.globalAlpha = 1;
  };

  // Progressive preload: first + last immediately, then in order.
  useEffect(() => {
    let cancelled = false;
    const images: (HTMLImageElement | null)[] = new Array(HERO_FRAME_COUNT).fill(null);
    imagesRef.current = images;
    const load = (i: number) =>
      new Promise<void>((resolve) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
          if (!cancelled) {
            images[i] = img;
            if (i === 0 || i === HERO_FRAME_COUNT - 1) draw(currentRef.current, true);
          }
          resolve();
        };
        img.onerror = () => resolve();
        img.src = frameSrc(i);
      });
    (async () => {
      await Promise.all([load(0), load(HERO_FRAME_COUNT - 1)]);
      for (let i = 1; i < HERO_FRAME_COUNT - 1 && !cancelled; i += 10) {
        await Promise.all(
          Array.from({ length: Math.min(10, HERO_FRAME_COUNT - 1 - i) }, (_, k) => load(i + k)),
        );
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Scroll progress with lerp smoothing (12fps frames, fluid feel).
  useEffect(() => {
    if (reduced) {
      targetRef.current = 1;
      currentRef.current = 1;
      setProgress(1);
      const t = setTimeout(() => draw(1, true), 60);
      return () => clearTimeout(t);
    }
    let raf = 0;
    let running = false;
    let lastTs = 0;
    let lastProgress = -1;
    const readTarget = () => {
      const section = sectionRef.current;
      if (!section) return;
      const rect = section.getBoundingClientRect();
      const total = rect.height - window.innerHeight;
      targetRef.current = total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 0;
    };
    const tick = (ts: number) => {
      readTarget();
      // Frame-rate-independent exponential damping (~90ms time constant):
      // same glide at 60Hz and 120Hz, no per-frame lerp stepping.
      const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 1 / 60;
      lastTs = ts;
      const diff = targetRef.current - currentRef.current;
      const settled = Math.abs(diff) < 0.00005;
      currentRef.current = settled
        ? targetRef.current
        : currentRef.current + diff * (1 - Math.exp(-dt / 0.09));
      const film = Math.min(1, currentRef.current / FILM_END);
      // Only re-render overlays when progress visibly changes.
      if (Math.abs(film - lastProgress) > 0.0005 || settled) {
        lastProgress = film;
        setProgress(film);
      }
      draw(film);
      // No scroll-through auto-enter: the logo page holds until clicked.
      // Pause rAF once settled; scroll/resize wakes it again.
      if (settled) {
        running = false;
        lastTs = 0;
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    const wake = () => {
      if (running) return;
      running = true;
      lastTs = 0;
      raf = requestAnimationFrame(tick);
    };
    wake();
    window.addEventListener('scroll', wake, { passive: true });
    window.addEventListener('resize', wake);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', wake);
      window.removeEventListener('resize', wake);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  const enter = () => {
    if (enteredRef.current) return;
    enteredRef.current = true;
    onEnterRef.current();
  };

  // Track stage size so the Enter pill can follow the canvas cover-fit.
  useEffect(() => {
    const measure = () => setStage({ w: window.innerWidth, h: window.innerHeight });
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const coverScale = stage.w && stage.h ? Math.max(stage.w / 1280, stage.h / 720) : 1;
  const enterTop = stage.h ? (stage.h - 720 * coverScale) / 2 + BAKED.cy * coverScale : 0;
  const enterWidth = stage.w ? Math.min(stage.w * 0.86, Math.max(240, BAKED.w * coverScale)) : 260;
  const enterHeight = Math.min(76, Math.max(52, BAKED.h * coverScale));
  const showEnter = reduced || progress > 0.93;
  const light = progress > 0.62;

  return (
    <section
      ref={sectionRef}
      aria-label="CodeAtlas introduction"
      className="cm-hero-scroll relative bg-black"
      style={{ height: reduced ? '100svh' : '520svh' }}
    >
      <div className="sticky top-0 h-svh overflow-hidden">
        <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 h-full w-full" />
        {/* Crisp final hold: 2266x1275 ending image crossfades in over the
            last film frames (same composition, pill/text aligned). */}
        <img
          src="/hero-ending.webp"
          alt=""
          aria-hidden="true"
          draggable={false}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
          style={{ opacity: Math.min(1, Math.max(0, (progress - 0.965) / 0.03)) }}
        />
        <h1 className="sr-only">CodeAtlas — turn your codebase into a map you can explore.</h1>

        {/* Invisible hotspot exactly over the baked "Enter the website"
            pill — the image already carries the visual. Focus ring only
            appears for keyboard users. */}
        <button
          type="button"
          onClick={enter}
          tabIndex={showEnter ? 0 : -1}
          aria-hidden={!showEnter}
          aria-label="Enter the website"
          className="absolute left-1/2 z-10 rounded-full bg-transparent outline-none cursor-pointer focus-visible:ring-2 focus-visible:ring-[rgba(166,124,82,0.9)] focus-visible:ring-offset-2 focus-visible:ring-offset-[#f7f1e6]"
          style={{
            top: enterTop,
            width: enterWidth,
            height: enterHeight,
            transform: 'translate(-50%, -50%)',
            pointerEvents: showEnter ? 'auto' : 'none',
          }}
        />

        {/* Black start: pure black, small blinking [ scroll ], no loading
            hold. Fades out over the first moments of scrolling and only
            returns if the user scrolls back to the very top. */}
        {!reduced && (
          <div
            aria-hidden={progress > 0.02}
            className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black"
            style={{ opacity: Math.max(0, 1 - progress / 0.03) }}
          >
            <span
              className="animate-pulse text-base font-medium lowercase tracking-[0.35em] text-[rgba(250,243,233,0.98)]"
              style={{ animationDuration: '1.6s' }}
            >
              [ scroll ]
            </span>
          </div>
        )}

        {/* Skip: icon only, no visible text */}
        {!reduced && progress < 0.93 && (
          <button
            type="button"
            onClick={enter}
            aria-label="Skip intro and enter the website"
            title="Skip intro"
            className="absolute bottom-6 right-6 z-30 inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border backdrop-blur-md transition active:scale-[0.97] cursor-pointer"
            style={{
              borderColor: light ? 'rgba(122,90,55,0.65)' : 'rgba(230,195,165,0.65)',
              background: light ? 'rgba(255,251,243,0.92)' : 'rgba(20,16,12,0.72)',
              color: light ? '#2b2118' : '#faf3e9',
              boxShadow: '0 4px 18px rgba(0,0,0,0.35)',
            }}
          >
            <ChevronsDown className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
