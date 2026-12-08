<div align="center">

# 🗺️ CodeAtlas

### Turn source code into an interactive application map.

**CodeAtlas** (platform name **CODEMAP**) reads a codebase and untangles it into
layered architecture maps, call graphs and data-flow traces — every node one
click from its exact `file:line`. Built by **Team ApexGT** for
**CodeRed '26 · Unisys PS-02** (Next-Gen Interactive Code Visualization Platform).

**Instant · private · zero model tokens** — parsing and analysis run entirely
in your browser. Your source never leaves your machine.

</div>

---

## ✨ What it does

- **🧭 Layered architecture map** — Presentation / Business / Data / External
  layers, colour-coded with a legend, at system, module and function
  abstraction levels, with zoom, pan, minimap and noise simplification.
- **🕸️ Call graph explorer** — caller/callee traversal (depth 1–4) with
  direction and call-type filters. Dynamic calls are flagged `UNRESOLVED`,
  never hidden.
- **🌊 Data-flow tracer** — follow a request from entry point through
  transformations to database `READ` / `WRITE` and external `API` boundaries.
- **🔎 Plain-English cards** — click any node for what it does, who calls it,
  what it calls, and its `file:line`.
- **💬 Ask in plain words** — search like *"where's the search handling?"* and
  matching pieces light up on the map.
- **🎓 Guided tour** — a step-by-step walkthrough of the loaded codebase in
  learning order: entry point → layers → main flow → data stores → risk spots.
- **💥 Change-impact analysis** — pick a module and see everything a change
  there can hit, by hop distance, with a low/medium/high risk read.
- **🏢 Domain view** — modules regrouped into plain-language business areas
  (accounts, orders, payments, …) for non-technical readers.
- **↔️ Bidirectional source navigation** — click a node to open its code;
  click code to light up the graph.
- **🤖 Graph-grounded AI exploration** — workflow and impact questions answered
  locally from the parsed graph, with clickable citations. No external model,
  no tokens burned.
- **📤 Export & share** — SVG, 2× PNG, standalone interactive HTML, printable
  PDF report, and shareable graph JSON.

## 🚀 Quick start

```bash
npm install
npm run dev        # http://localhost:5173
```

Production build and tests:

```bash
npm run build
npm test
```

Four demo codebases are preloaded (Java, Python, COBOL, FORTRAN), or load
your own from the dashboard:

| Source | Limit |
| --- | --- |
| ZIP archive | up to 60 supported files |
| Local folder | up to 60 supported files |
| Public GitHub repo (`owner/repo` or URL) | up to 28 supported files |

Supported languages: **Java · Python · TypeScript/JavaScript · COBOL · FORTRAN**.

## 🧠 How it works

```mermaid
flowchart LR
    A[GitHub / ZIP / Local folder / Presets] --> B[Language adapters]
    B --> C[Normalized code graph]
    C --> D[Architecture map]
    C --> E[Call graph & data flow]
    C --> F[Source navigation]
    C --> G[Tour · Impact · Domains · AI answers]
    C --> H[SVG / PNG / HTML / PDF / JSON export]
```

1. **Ingestion** (`src/engine/ingestion.ts`) collects source files in the
   browser — JSZip for archives, the File API for folders, the GitHub REST
   API for public repositories — with a live "reading N/M files" progress pill.
2. **Language adapters** (`src/engine/adapters/`) parse each file into
   symbols, imports, calls and data operations with line ranges.
3. **The analyzer** (`src/engine/analyzer.ts`) resolves those into one
   normalized graph. Every edge carries a certainty label (below).
4. **Insights** (`src/engine/insights.ts`) derive explanations, search,
   impact, tour and domain groupings deterministically from that graph.
5. **Views** render the same graph seven ways, so a click anywhere stays in
   sync with source.

## 🎯 Accuracy, honestly

CodeAtlas would rather label uncertainty than fake confidence:

- **Confirmed** — the call/import target resolved unambiguously.
- **Inferred** — several candidates shared a name; the edge points at the
  first candidate and is labelled `inferred`. Treat it as likely, not proven.
- **Unresolved** — dynamic dispatch, reflection, or COBOL variable `CALL`s
  whose target cannot be known statically. Shown dashed, never dropped
  silently — but unmatched static calls to unknown names are omitted.

Parsers are lightweight pattern-based adapters, not full compiler front-ends:
they are fast and dependency-free, and they can miss exotic syntax. Loading
caps (60 files ZIP/local, 28 GitHub, public repos only, per-file size limits)
keep the browser responsive; very large monorepos should be loaded a folder
at a time.

## 🎨 Design & motion

Lenis smooth scroll synced to GSAP ScrollTrigger scenes (iris reveal, curtain
headlines, pinned workflow, self-drawing waves), a cursor-reactive particle
field, a tangled-code-to-layered-map hero animation, grain/halftone texture,
contour motifs, spotlight bento cards, a marquee ticker, Motion screen
transitions, a procedural Three.js keycap, and a native CSS scroll-driven
progress bar — all original code, all respecting `prefers-reduced-motion`.
Details and tool credits: [`docs/DESIGN-TOOLS.md`](docs/DESIGN-TOOLS.md).

## 🗂️ Project structure

```
src/
  engine/        adapters, analyzer, ingestion, insights, AI answers
  data/          preloaded demo codebases
  components/
    screens/     dashboard, architecture, call graph, data flow, source, AI, export
    panels/      guided tour / change impact / domain view
    effects/     particle field, contour motif, tangle-to-map animation
    ui/          spotlight cards, magnetic buttons, marquee
    graph/       map node rendering
    motion/      Three.js keycap
  motion/        GSAP + Lenis scaffold
  styles/        design tokens
sample-code/     Python demo codebase (also a preset)
parse.py         standalone CLI parser for the sample code
tests/           Vitest engine suite
```

An earlier static single-page version of this project (plain HTML/JS) was
retired in favour of the React application above; `sample-code/` and
`parse.py` are kept as the reference sample.

## 📸 Screenshots

> _Screenshots coming with the first public deploy — run `npm run dev` to see
> the dashboard, architecture map and guided tour live._

## 👥 Team ApexGT

Built for CodeRed '26, Unisys PS-02:

- **Anjini Bose** — team leader
- **Tanmay Mahadik**
- **Muskan Singh**
- **Arnav Yadav**

## 🤝 Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md). Short version: typecheck, tests and
build must pass, certainty labels stay honest, and user source stays local.

## 📄 Licence

[MIT](LICENSE) © 2026 Arnav Yadav and Team ApexGT.
