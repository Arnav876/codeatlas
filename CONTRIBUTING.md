# Contributing to CodeAtlas

Thanks for helping make codebases easier to understand.

## Setup

```bash
npm install
npm run dev
```

## Before you open a pull request

```bash
npm run typecheck
npm test
npm run build
```

All three must pass. CI runs the same checks.

## Ground rules

- **Honest labels.** Edges are `confirmed`, `inferred`, or `unresolved`.
  Never present an inferred or dynamic relationship as certain, in code or
  in UI copy.
- **Local-first.** Analysis runs in the browser. Do not add anything that
  sends user source code to a server without a clear, opt-in design.
- **Original work.** Design mechanisms may inspire us; copied code, copy, or
  branding from other projects may not be merged.
- **Motion with restraint.** Respect `prefers-reduced-motion`, cap canvas
  DPR, pause off-screen animation, and keep press/hover feedback subtle.
- New language support goes in `src/engine/adapters/` behind the
  `LanguageAdapter` interface, with a test in `tests/`.
