import type { CSSProperties, ReactNode } from 'react';

/**
 * GlassIcons — original CodeAtlas implementation of the "liquid glass icon"
 * mechanism popularised by React Bits' Glass Icons
 * (https://reactbits.dev/components/glass-icons, MIT + Commons Clause:
 * free to use in your own app; the component itself may not be
 * redistributed — hence this clean-room version, no React Bits code copied).
 *
 * Mechanism: a coloured plate sits tilted behind a frosted glass tile;
 * the glass bends/blurs the plate colour showing through its edge.
 * CodeAtlas palette only: beige/amber plates, mint reserved for AI/active.
 */

export interface GlassIconItem {
  icon: ReactNode;
  label: string;
  /** CSS background for the plate behind the glass (palette tones only). */
  plate?: string;
  active?: boolean;
  onClick?: () => void;
}

const DEFAULT_PLATE = 'linear-gradient(135deg, #e6c3a5, #a67c52)';

interface TileProps {
  icon: ReactNode;
  plate?: string;
  active?: boolean;
  size?: number;
}

/** Non-interactive glass tile — use inside an existing button/card. */
export function GlassIconTile({ icon, plate = DEFAULT_PLATE, active = false, size = 44 }: TileProps) {
  return (
    <span
      aria-hidden="true"
      className={`cm-glass-icon${active ? ' cm-glass-icon--active' : ''}`}
      style={{ '--cm-gi-size': `${size}px`, '--cm-gi-plate': plate } as CSSProperties}
    >
      <span className="cm-glass-icon__plate" />
      <span className="cm-glass-icon__glass">
        <span className="cm-glass-icon__shine" />
        <span className="cm-glass-icon__glyph">{icon}</span>
      </span>
    </span>
  );
}

interface GlassIconsProps {
  items: GlassIconItem[];
  size?: number;
  gap?: number;
  labels?: 'hover' | 'always';
  ariaLabel?: string;
  className?: string;
}

/** Interactive app-grid / dock of glass icons with hover/focus labels. */
export function GlassIcons({
  items,
  size = 64,
  gap = 20,
  labels = 'hover',
  ariaLabel = 'Glass icon launcher',
  className = '',
}: GlassIconsProps) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`cm-glass-icons ${className}`}
      style={{ gap: `${gap}px` }}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          onClick={item.onClick}
          aria-label={item.label}
          aria-current={item.active ? 'page' : undefined}
          className="cm-glass-icons__btn"
          style={{ minWidth: 44, minHeight: 44 }}
        >
          <GlassIconTile icon={item.icon} plate={item.plate} active={item.active} size={size} />
          <span
            className={`cm-glass-icons__label${labels === 'always' ? ' cm-glass-icons__label--always' : ''}`}
            aria-hidden="true"
          >
            {item.label}
          </span>
        </button>
      ))}
    </div>
  );
}
