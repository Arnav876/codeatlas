import { useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { prefersReducedMotion } from '../../motion/lenis';

/**
 * Premium UI primitives written from scratch for CodeAtlas. The mechanisms
 * (cursor spotlight, marquee ticker, magnetic press feedback) follow
 * patterns popularised by component galleries — see docs/DESIGN-TOOLS.md —
 * but every line here is original. Apple-design rules applied: feedback on
 * press, 44px minimum targets, visible focus, reduced-motion respected.
 */

export function SpotlightCard({
  children,
  className = '',
  onClick,
}: {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
}) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const onMove = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--spot-x', `${e.clientX - rect.left}px`);
    el.style.setProperty('--spot-y', `${e.clientY - rect.top}px`);
  };
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      onPointerMove={onMove}
      className={`cm-spotlight group relative min-h-11 overflow-hidden text-left transition duration-200 hover:-translate-y-0.5 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 cursor-pointer ${className}`}
    >
      {children}
    </button>
  );
}

export function MagneticButton({
  children,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const onMove = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;
    const rect = el.getBoundingClientRect();
    const dx = (e.clientX - rect.left - rect.width / 2) / rect.width;
    const dy = (e.clientY - rect.top - rect.height / 2) / rect.height;
    // Restrained: at most ~4px of pull, never cartoony.
    el.style.transform = `translate(${dx * 7}px, ${dy * 5}px)`;
  };
  const onLeave = () => {
    if (ref.current) ref.current.style.transform = '';
  };
  return (
    <button
      ref={ref}
      type="button"
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      className={`inline-flex min-h-11 items-center gap-2 transition-[transform,background-color] duration-150 ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 cursor-pointer ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Marquee({ items, label }: { items: string[]; label: string }) {
  const row = [...items, ...items];
  return (
    <div className="cm-marquee overflow-hidden" role="img" aria-label={label}>
      <div className="cm-marquee-track flex w-max items-center gap-10 pr-10" aria-hidden="true">
        {row.map((item, i) => (
          <span
            key={i}
            className="flex items-center gap-10 font-mono text-[11px] uppercase tracking-[0.22em] text-slate-400"
          >
            {item}
            <span className="h-1 w-1 rounded-full bg-cyan-300/60" />
          </span>
        ))}
      </div>
    </div>
  );
}
