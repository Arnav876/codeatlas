# CodeAtlas design system

Dark, ink-blue, restrained. Motion should feel expensive, never cartoony:
reveals ease out, hover lifts are a few pixels, tilt stays under ~7°.

## Tokens

Defined in `src/styles/tokens.css` (`--cm-*` custom properties): deep blue
surfaces, soft white borders, indigo/cyan/emerald/amber/coral semantic
accents. Layer colours are consistent everywhere (map, legend, exports,
hero animation):

- Presentation — cyan `#22d3ee`
- Business — indigo `#818cf8`
- Data — emerald `#10b981`
- External — amber `#f59e0b`
- Unresolved/dynamic — coral `#ff5a3d`, dashed

## Typography

Display/body: Satoshi / Clash Display (Fontshare) with system fallbacks.
Code and counters: JetBrains Mono. Fluid hero scale via `--cm-text-hero`.

## Motion rules

- Lenis (lerp 0.08) driven by the GSAP ticker; ScrollTrigger updated on
  scroll; `lagSmoothing(0)`.
- GSAP owns scroll scenes; Motion owns screen enter/exit; never both on the
  same element.
- `prefers-reduced-motion` disables Lenis, marquee, particle motion and
  screen transitions; final states render immediately.
- Canvas effects cap DPR at 1.75 and pause off-screen / on hidden tabs.
- Interactive targets are at least 44px; focus is always visible; press
  feedback lands on pointer-down (`active:scale-[0.97]`).

See `docs/DESIGN-TOOLS.md` for the tools and references behind each effect.
