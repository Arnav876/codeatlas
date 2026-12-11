# CodeAtlas Design System — Obsidian Studio & Spatial Glass

Deep obsidian and smoked-carbon surfaces with subtle metallic champagne rim lighting and restrained spatial glass. Motion feels deliberate and physical: reveals ease out, press feedback lands immediately, and `prefers-reduced-motion` is respected everywhere.

## Tokens (`src/styles/tokens.css`)

Single source of truth for `--cm-*` custom properties (and mirrored `cm-*` utilities in `src/index.css`):

### Canonical Surfaces
- **Void**: `#050507` (`--cm-surface-void`) — deep stage & hero backdrop
- **Obsidian**: `#0A0A0D` (`--cm-surface-obsidian`) — canvas & code surface
- **Carbon**: `#111115` (`--cm-surface-carbon`) — sidebars & workbench rails
- **Titanium**: `#18181D` (`--cm-surface-titanium`) — elevated nodes & cards
- **Glass fill**: `rgba(255, 250, 244, 0.045)` (`--cm-glass-fill`, strong `0.085`)
- **Rim light**: `rgba(255, 248, 238, 0.14)` (`--cm-rim-light`, strong `0.26`)

### Accents & Layer Semantics
- **Champagne**: `#E6C3A5` (`--cm-accent-champagne`) — primary action & highlight
- **Amber**: `#D4A373` (`--cm-accent-amber`) — metallic warmth & glow
- **Mint**: `#63E6BE` (`--cm-accent-mint`) — reserved for AI/RAG, selected nodes, and focus rings
- **Terracotta**: `#E07A5F` (`--cm-accent-terracotta`) — write operations, errors, and `unresolved` dashed edges

Architectural layer tokens:
- **Presentation**: `#EDE4D8` (`--cm-layer-presentation`)
- **Business**: `#D9A066` (`--cm-layer-business`)
- **Data**: `#4FD1A5` (`--cm-layer-data`)
- **External**: `#C48474` (`--cm-layer-external`)

## Typography

- **Display**: `Clash Display` (`--cm-font-display`, weights 400–700) with fluid hero scale via `--cm-text-hero`
- **Body**: `Satoshi` (`--cm-font-body`, weights 400–700)
- **Monospace**: `JetBrains Mono` (`--cm-font-mono`) for code, line numbers, and graph telemetry

## Navigation & Layout

- **Floating Obsidian Glass Top Dock** (`src/components/layout/NavigationShell.tsx`): Single unified navigation bar with brand trigger, active project/language/stats badge, all 7 screen pills with Motion `layoutId` active indicator, and Settings trigger. Publishes `--cm-dock-offset` dynamically via `ResizeObserver`.
- **Flex Viewport Shell** (`src/App.tsx`): Document scroll is preserved on Dashboard, Architecture (+ Insights), and Export; dedicated workbench screens (`Call Graphs`, `Data Flow`, `Source Navigation`, `AI Exploration`) use `min-h-0` flex sizing at `lg+` and stack cleanly on tablet/mobile without clipping.
- **Glass Blur Budget**: `backdrop-filter` is capped to floating chrome (top dock), cards, React Flow controls, and modal dialogs — never full-height scrolling panes.

## Motion Rules

- Lenis (`lerp: 0.08`, `wheelMultiplier: 0.9`) driven by the GSAP ticker; `ScrollTrigger.update` on scroll; `lagSmoothing(0)`.
- GSAP owns scroll-driven scenes; Motion owns screen enter/exit (`AnimatePresence`) and shared-element navigation (`layoutId`); never animate the same element with both.
- `prefers-reduced-motion` disables Lenis, marquee, particle motion, and spring/screen transitions; final states render immediately.
- Canvas effects cap DPR at `1.75` and pause off-screen or on hidden tabs.
- Interactive targets are at least `44px` (`min-h-11`); focus rings are always visible (`--cm-accent-mint`); press feedback lands on pointer-down (`active:scale-[0.97]`).

See `docs/DESIGN-TOOLS.md` for the tools and references behind each effect.

## Stitch / taste-design format (added 10 Dec 2026)

This file doubles as the Stitch `DESIGN.md` (google-labs-code/stitch-skills,
Apache-2.0, taste-design + design-md skills): upload it via the
manage-design-system skill once Stitch MCP is configured with Arnav's own
API key (env var `STITCH_API_KEY`, never committed, never pasted in chat).

- **Atmosphere:** cockpit-dense developer tool (density 7), offset-asymmetric
  layouts (variance 6), cinematic-but-restrained motion (motion 6). A dark
  architecture studio: obsidian stage, champagne rim light, one mint signal.
- **Colour roles:** Void `#050507` backdrop, Obsidian `#0A0A0D` canvas,
  Carbon `#111115` rails, Titanium `#18181D` cards, Champagne `#E6C3A5`
  primary action, Amber `#D4A373` glow, Mint `#63E6BE` AI/RAG + selection +
  focus only, Terracotta `#E07A5F` errors/unresolved only. Layer colours as
  above; semantic colour only where it carries meaning.
- **Typography:** Clash Display display, Satoshi body, JetBrains Mono code/
  numbers. Track-tight headlines, hierarchy by weight and colour.
- **Components:** frosted glass cards/pills (blur + saturate, hairline rim,
  inner top highlight), champagne primary buttons with obsidian text, mint
  only for the AI action, glass inputs with mint focus ring, skeleton
  loaders, composed empty states, 44px targets, press scale 0.97.
- **Layout:** grid-first, asymmetric hero, single-column collapse below
  768px, no horizontal scroll, `100dvh` not `100vh`, blur budget capped.
- **Motion:** spring/ease-out arrivals, staggered reveals, transform/opacity
  only, reduced-motion renders final states.
- **Anti-patterns (banned):** purple/blue neon gradients, rainbow template
  colours, pure black `#000000` surfaces, beige-on-beige body text, generic
  3-equal-card rows, invented metrics/statistics, AI copy cliches, filler
  scroll prompts, emoji UI icons, overlapping text.


## 3D Atlas (Architecture)
- Layout Engine option **3D Atlas (terrain)**: isometric Three.js scene, one ground strip per layer (Presentation/Business Logic/Data/External), modules/stores as glass blocks, curved light-lines + travelling pulses for real import/call/data edges (colour = certainty: mint confirmed, beige inferred, coral unresolved).
- Hover traces connections and dims the rest; click selects into the Component Inspector; search highlights; layer toggles and hide-utility apply; dice button focuses a random module; dark/neon (wireframe)/light modes.
- Honest limits: capped at 48 nodes / 90 edges (overflow counted in HUD), labels declutter above 28 nodes, drag-orbit is clamped (not free orbit), DPR capped at 1.75, pauses off-screen, reduced-motion disables intro/pulses/drift. Lazy-loaded chunk; Three.js loads only when the view is chosen.
