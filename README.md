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
- **🏔️ 3D Atlas terrain** — Architecture as an isometric 3D map: layer ground strips, glass module blocks, glowing connection lines with travelling pulses, hover-to-trace, click-to-inspect, dark/neon/light modes (Layout Engine → 3D Atlas; capped 48 nodes/90 edges, overflow counted honestly).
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
- **🧠 Codebase RAG** — ask the loaded code a question and get an answer built
  from retrieved source chunks with `file:line` citations, highlighted on the
  evidence map. Default pipeline is fully local and extractive (see below).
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

## 🧠 Codebase RAG, honestly

The AI Exploration screen includes a **Codebase RAG** panel
(`src/engine/rag/`). Pipeline:

```
CodeGraph ──chunk──▶ function/section chunks (file, lines, layer, module)
          ──embed──▶ local TF-IDF hashing vectors (512-dim, in-browser)
question  ──retrieve──▶ hybrid vector cosine + BM25 keyword score,
                        reranked (exact-symbol boost, per-file diversity)
          ──generate──▶ extractive answer quoting retrieved lines,
                        every claim cited as [n] file:start-end
```

**What is local (default, no key):** everything. Chunking is by
function/class where the adapters found symbols, falling back to
file-header/section windows. Embeddings are a TF-IDF hashing vectoriser
implemented in TypeScript — lexical, not neural: identifier splitting
(`checkBalance` → `check`, `balance`) and a small synonym map help plain
questions match code vocabulary, but a paraphrase sharing no words with
the code can miss. Generation is **extractive**: the answer is composed
only from lines that exist in the retrieved chunks and is labelled as
such in the UI. No LLM is involved and no source leaves the browser.
If nothing matches well enough, RAG says so instead of guessing.

**Optional API mode:** pass an OpenAI-compatible key to use real
embeddings and/or LLM generation over the same retrieved chunks
(citations are still required by the prompt, and any API failure falls
back to the local extractive answer):

```bash
# .env.local — generation only; retrieval stays local in the UI
VITE_RAG_API_KEY=...            # restricted/demo key only: browser keys are visible
VITE_RAG_BASE_URL=https://api.openai.com/v1
VITE_RAG_CHAT_MODEL=gpt-4o-mini
```

Programmatically, `indexCodebase(graph, { config })` and
`queryRag(index, question, { config })` accept `apiKey`, `baseUrl`,
`embeddingModel` and `chatModel`; custom providers can implement the
`EmbeddingProvider` / `GenerationProvider` interfaces in
`src/engine/rag/types.ts`. The UI consumes only `indexCodebaseLocal`,
`queryRag` and the `RagAnswer` type — that is the contract for further
UI work.

**Try it:** load the Java demo, open AI Exploration, ask
*"Where is the balance checked before a transfer?"* — the answer cites
`AccountService`/`TransactionService` chunks and highlights them on the
evidence map.


## 🤖 BYOK AI agent, honestly

The AI Exploration screen also has a **BYOK (bring-your-own-key) agent**
panel (`src/engine/agent/`, `src/components/panels/ByokAgentPanel.tsx`).
Pick a provider — **Google Gemini, OpenAI, Anthropic Claude, Groq,
OpenRouter, Ollama (local, no key), or any custom OpenAI-compatible
endpoint** — paste your own API key, and the agent explores the loaded
codebase with tools before answering: RAG `search_code`, `find_symbol`,
`get_dependencies` (callers/callees/imports/impact), `get_code`,
`architecture_summary`, and `static_checks` (the parser's unresolved /
inferred edges). Modes: **Ask, Find Bugs, Security Audit, Explain Flow,
Impact Analysis**. It is **read-only** — suggested fixes are diffs for
you to apply, never edits it makes itself. The loop is capped at 8 tool
steps, with a live step trace, and every `[path:line]` citation in the
answer is verified against refs the tools actually returned; unverified
citations are flagged in the UI, not presented as fact.

**Key handling:** your key is stored in `sessionStorage` only — cleared
when the tab closes, never written to files or Git, and sent only to the
provider you selected. Use **Clear key** to remove it immediately. Only
the code chunks the agent retrieves are sent to the provider, never the
whole repo; credential-looking values are redacted first and
`.env`/credential files are excluded entirely.

**Limits, plainly:** calls go direct from your browser (there is no
CodeAtlas backend), so a provider must allow browser CORS for BYOK to
work — Anthropic is called with its direct-browser-access opt-in header,
and some custom endpoints may block browser calls entirely. Ollama needs
a local server running (`ollama serve`, model pulled with
`ollama pull <model>`); if the browser blocks the request, allow the
CodeAtlas origin via `OLLAMA_ORIGINS`. The agent uses a strict
JSON-action protocol instead of each provider's native tool-calling, so
it behaves the same everywhere — but very small local models may fail
that protocol, in which case it says so instead of guessing. Answers are
only as good as the loaded graph plus the model you bring.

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

**Atlas AI glass redesign (10 Dec 2026):** the whole UI now follows the
Atlas AI logo — two main colours only, premium obsidian black
(`#070708`–`#12100e`) and warm beige/amber frosted glass (`#e6c3a5`,
`#d99a5b`), with hairline glass borders, backdrop blur on chrome/cards/
modal, inner top highlights and soft amber glow. Emerald/mint
(`#63e6be`) is reserved for the AI/RAG traced path, selected/highlighted
nodes, focus rings and success/data semantics; muted terracotta
(write/unresolved/error) and clay (external layer) remain only where
colour carries meaning. Layer colours: presentation beige, business
amber, data mint, external clay. Tokens live in `src/styles/tokens.css`;
the Tailwind palette remap + glass system live in `src/index.css`, so new
screens should use the existing utility classes and inherit the palette.
Logo: `src/assets/atlas-ai-logo.png` (also `public/` for the favicon).

**Glass Icons (10 Dec 2026):** the Dashboard dock, sidebar nav and
capability/import cards use liquid-glass icons — a tilted plate behind a
frosted tile, label on hover/focus, lift on hover. Mechanism inspired by
[React Bits — Glass Icons](https://reactbits.dev/components/glass-icons)
(official install: `npx shadcn@latest add @react-bits/GlassIcons-TS-TW`;
licence MIT + Commons Clause — free to use in your own app, component
itself may not be redistributed). CodeAtlas ships a clean-room original
implementation (`src/components/ui/GlassIcons.tsx`, styles in
`src/index.css`) with no React Bits code copied and no new dependency;
plates are beige/amber tones only, mint reserved for Atlas AI/active.

## 🗂️ Project structure

```
src/
  engine/        adapters, analyzer, ingestion, insights, AI answers
    rag/         chunking, local TF-IDF embeddings, hybrid retrieval, cited answers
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
