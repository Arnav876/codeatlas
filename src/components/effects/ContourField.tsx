/**
 * Contour / wireframe background motif, generated procedurally for
 * CodeAtlas (mechanism inspired by geometric contour art tools — see
 * docs/DESIGN-TOOLS.md; no third-party code or assets). Pure SVG, static,
 * decorative only.
 */
export function ContourField({ className = '' }: { className?: string }) {
  const rings = Array.from({ length: 9 }, (_, i) => i);
  return (
    <svg
      aria-hidden="true"
      className={`pointer-events-none absolute ${className}`}
      viewBox="0 0 600 600"
      fill="none"
      preserveAspectRatio="xMidYMid slice"
    >
      {rings.map((i) => {
        const r = 46 + i * 34;
        const wobble = 10 + i * 3.2;
        // Closed blobby ring from 8 control points — topographic feel.
        const pts = Array.from({ length: 8 }, (_, k) => {
          const angle = (k / 8) * Math.PI * 2;
          const rr = r + Math.sin(angle * 3 + i * 0.9) * wobble;
          return [300 + Math.cos(angle) * rr * 1.18, 300 + Math.sin(angle) * rr * 0.82] as const;
        });
        const d =
          pts
            .map(([x, y], k) => {
              const [nx, ny] = pts[(k + 1) % pts.length];
              const mx = (x + nx) / 2;
              const my = (y + ny) / 2;
              return k === 0 ? `M ${mx} ${my}` : `Q ${x} ${y} ${mx} ${my}`;
            })
            .join(' ') + ' Z';
        return (
          <path
            key={i}
            d={d}
            stroke={i % 3 === 2 ? 'rgba(154, 228, 201, 0.16)' : 'rgba(234, 216, 195, 0.13)'}
            strokeWidth="1"
          />
        );
      })}
      <circle cx="300" cy="300" r="3.5" fill="rgba(99, 230, 190, 0.75)" />
    </svg>
  );
}
