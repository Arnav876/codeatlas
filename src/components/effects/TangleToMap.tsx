import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from '../../motion/lenis';

/**
 * "Tangled code → mapped system" hero animation, written from scratch:
 * nodes start as a knotted ball with crossing edges, then ease into four
 * colour-coded layer columns. Click to replay. Reduced motion shows the
 * mapped state immediately. DPR capped, pauses off-screen.
 */
const LAYER_COLORS = ['#e8c39a', '#d99a5b', '#63e6be', '#c98a7a'];
const LAYER_LABELS = ['Presentation', 'Business', 'Data', 'External'];

export function TangleToMap({ className = '' }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const replayRef = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const reduced = prefersReducedMotion();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    let width = 0;
    let height = 0;
    let raf = 0;
    let start = performance.now();
    let visible = true;

    interface Node {
      layer: number;
      tx: number; ty: number; // tangled position (0..1)
      mx: number; my: number; // mapped position (0..1)
      delay: number;
    }
    const nodes: Node[] = [];
    const perLayer = [7, 10, 7, 5];
    perLayer.forEach((count, layer) => {
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const radius = Math.random() * 0.16;
        nodes.push({
          layer,
          tx: 0.5 + Math.cos(angle) * radius,
          ty: 0.52 + Math.sin(angle) * radius * 1.4,
          mx: 0.14 + layer * 0.24 + (Math.random() - 0.5) * 0.05,
          my: 0.18 + (i / Math.max(1, count - 1)) * 0.62,
          delay: layer * 0.12 + Math.random() * 0.15,
        });
      }
    });
    const edges: Array<[number, number]> = [];
    for (let i = 0; i < nodes.length; i++) {
      const targets = nodes
        .map((n, j) => ({ j, d: Math.abs(n.layer - nodes[i].layer) }))
        .filter((t) => t.j !== i && t.d <= 1)
        .sort(() => Math.random() - 0.5)
        .slice(0, 2);
      for (const t of targets) edges.push([i, t.j]);
    }

    const ease = (t: number) => 1 - Math.pow(1 - t, 3);
    const pos = (n: Node, progress: number) => {
      const local = Math.min(1, Math.max(0, (progress - n.delay) / 0.55));
      const e = ease(local);
      return {
        x: (n.tx + (n.mx - n.tx) * e) * width,
        y: (n.ty + (n.my - n.ty) * e) * height,
      };
    };

    const draw = (now: number) => {
      const progress = reduced ? 1 : Math.min(1, (now - start) / 2600);
      ctx.clearRect(0, 0, width, height);
      // Layer columns fade in as the map resolves.
      if (progress > 0.35) {
        ctx.globalAlpha = Math.min(1, (progress - 0.35) / 0.5);
        LAYER_LABELS.forEach((label, layer) => {
          const x = (0.14 + layer * 0.24) * width;
          ctx.fillStyle = LAYER_COLORS[layer];
          ctx.font = '600 10px ui-monospace, monospace';
          ctx.textAlign = 'center';
          ctx.fillText(label.toUpperCase(), x, height * 0.1);
          ctx.strokeStyle = 'rgba(234, 216, 195, 0.12)';
          ctx.beginPath();
          ctx.moveTo(x, height * 0.14);
          ctx.lineTo(x, height * 0.88);
          ctx.stroke();
        });
        ctx.globalAlpha = 1;
      }
      ctx.lineWidth = 0.7;
      for (const [a, b] of edges) {
        const pa = pos(nodes[a], progress);
        const pb = pos(nodes[b], progress);
        ctx.strokeStyle = `rgba(234, 216, 194, ${0.1 + progress * 0.16})`;
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        const midX = (pa.x + pb.x) / 2;
        ctx.quadraticCurveTo(midX, (pa.y + pb.y) / 2 - 14 * progress, pb.x, pb.y);
        ctx.stroke();
      }
      for (const n of nodes) {
        const p = pos(n, progress);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3.4, 0, Math.PI * 2);
        ctx.fillStyle = LAYER_COLORS[n.layer];
        ctx.shadowColor = LAYER_COLORS[n.layer];
        ctx.shadowBlur = 8 * progress;
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      if (progress < 1 && visible) raf = requestAnimationFrame(draw);
    };

    const resize = () => {
      const rect = parent.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(performance.now());
    };
    replayRef.current = () => {
      start = performance.now();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(draw);
    };

    const ro = new ResizeObserver(resize);
    ro.observe(parent);
    const io = new IntersectionObserver((entries) => {
      visible = entries[0]?.isIntersecting ?? true;
      if (visible && !reduced) replayRef.current();
    }, { threshold: 0.15 });
    io.observe(canvas);
    resize();
    if (!reduced) raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  return (
    <button
      type="button"
      onClick={() => replayRef.current()}
      aria-label="Animation: tangled code resolving into a layered map. Activate to replay."
      className={`relative block w-full cursor-pointer focus-visible:outline-2 focus-visible:outline-cyan-300 ${className}`}
    >
      <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0" />
    </button>
  );
}
