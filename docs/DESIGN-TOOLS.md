# Design tools used in CodeAtlas

CodeAtlas's interface layer was built with a set of design/animation tools
and references. In every case the **mechanism** was studied and then
re-implemented in original code for this project — no template code, copy,
or assets from these sites are included in this repository.

| Tool / reference | Mechanism | Where it lives here |
| --- | --- | --- |
| Casberry Particles | Cursor-reactive particle swarm | `src/components/effects/ParticleField.tsx` (original canvas implementation: damped repulsion, neighbour links, DPR cap 1.75, pauses off-screen, static frame for reduced motion) |
| Grainrad | Grain / halftone texture | `.cm-grain` SVG-turbulence overlay and `.cm-halftone` dot wash in `src/index.css` |
| Geometric-Art | Contour / wireframe motif | `src/components/effects/ContourField.tsx` (procedural SVG rings) |
| OriginKit / 21st.dev / Aceternity / Magic UI / React Bits (pattern galleries) | Spotlight cards, bento grid, marquee ticker, magnetic buttons | `src/components/ui/premium.tsx` (original implementations) |
| GSAP + ScrollTrigger | Iris reveal, curtain headline wipes, pinned snap workflow, self-drawing SVG waves, split-style reveals | `src/motion/gsap.ts`, dashboard scenes |
| Lenis | Momentum smooth scroll synced to GSAP ticker | `src/motion/lenis.ts` (lerp 0.08, off for reduced motion) |
| Motion for React | Screen enter/exit transitions | `src/App.tsx` (`AnimatePresence`, `MotionConfig reducedMotion="user"`) |
| Three.js | Procedural 3D keycap | `src/components/motion/Keycap3D.tsx` (lazy-loaded) |
| CSS scroll-driven animations | Reading progress bar | `.cm-scroll-progress` in `src/index.css` (`@supports` gated) |
| Apple design principles | Press feedback, 44px targets, visible focus, interruptible motion | Global rules in `src/index.css`, primitives in `premium.tsx` |

Deliberately **not** used: Barba (page transitions for multi-page sites —
wrong fit for a React SPA) and Lottie/Rive (no original animation assets to
ship). React Three Fiber was not added either: the single procedural 3D
object is lighter in plain Three.js.
