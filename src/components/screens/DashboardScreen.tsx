import { Suspense, lazy, useRef, useState } from 'react';
import {
  GitBranch,
  FolderUp,
  FileArchive,
  Play,
  Layers,
  GitFork,
  ArrowLeftRight,
  Code2,
  Sparkles,
  Download,
  Cpu,
  CheckCircle2,
  Loader2,
  AlertCircle,
  ArrowDown,
} from 'lucide-react';
import { gsap } from '../../motion/gsap';
import { prefersReducedMotion } from '../../motion/lenis';
import { useGsap } from '../../motion/useGsap';
const Keycap3D = lazy(() => import('../motion/Keycap3D').then((m) => ({ default: m.Keycap3D })));
import { ParticleField } from '../effects/ParticleField';
import { ContourField } from '../effects/ContourField';
import { TangleToMap } from '../effects/TangleToMap';
import { MagneticButton, Marquee, SpotlightCard } from '../ui/premium';
import { mappedCounters } from '../../engine/insights';
import { PRESET_PROJECTS } from '../../data/presets';
import { LANGUAGE_ADAPTERS } from '../../engine/analyzer';
import {
  ingestGithubRepository,
  ingestLocalFileList,
  ingestZipArchive,
} from '../../engine/ingestion';
import type { CodeGraph } from '../../engine/types';
import type { ScreenId } from '../layout/NavigationShell';

interface DashboardScreenProps {
  graph: CodeGraph;
  activePresetId: string;
  onSelectPreset: (presetId: string) => void;
  onLoadedCustomGraph: (graph: CodeGraph) => void;
  onNavigate: (screen: ScreenId) => void;
}

const WORKFLOW_STAGES = [
  {
    step: '01',
    title: 'Load & Parse Any Codebase',
    subtitle: 'GitHub · ZIP · Local Folder · Language Adapters',
    description:
      'Ingest Java, Python, TypeScript, COBOL, or FORTRAN sources. Language adapters extract symbols, imports, calls, and line ranges into a normalized graph, each edge labelled confirmed, inferred, or unresolved.',
    badge: 'Adapter Pipeline',
    screen: 'architecture' as ScreenId,
  },
  {
    step: '02',
    title: 'Explore Layered Architecture & Call Graphs',
    subtitle: 'System → Module → Function Drill-Down',
    description:
      'Simplify complex enterprise systems into Presentation, Business, Data, and External layers. Inspect upstream callers, downstream callees, and flag dynamic/unresolved calls.',
    badge: 'Zoom · Pan · Simplify',
    screen: 'callgraph' as ScreenId,
  },
  {
    step: '03',
    title: 'Trace Data Flow & Bidirectional Source',
    subtitle: 'Click Node → Jump to Exact Line',
    description:
      'Follow customer transactions from API entry to database READ/WRITE operations. Click any diagram node to open its file, or click any code line to highlight the graph.',
    badge: 'File:Line Provenance',
    screen: 'source' as ScreenId,
  },
  {
    step: '04',
    title: 'Ask Grounded AI & Export Reviews',
    subtitle: 'Graph-Grounded Q&A · SVG / PNG / HTML / PDF',
    description:
      'Ask impact or workflow questions backed strictly by graph evidence, then export interactive HTML maps, vector SVGs, or architecture review reports.',
    badge: 'Shareable Artifacts',
    screen: 'ai' as ScreenId,
  },
];

export function DashboardScreen({
  graph,
  activePresetId,
  onSelectPreset,
  onLoadedCustomGraph,
  onNavigate,
}: DashboardScreenProps) {
  const scopeRef = useRef<HTMLDivElement | null>(null);
  const zipInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const [githubOpen, setGithubOpen] = useState(false);
  const [githubUrl, setGithubUrl] = useState('https://github.com/pallets/flask');
  const [loadingMsg, setLoadingMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeStage, setActiveStage] = useState(0);
  const [scan, setScan] = useState<{ done: number; total: number; label: string } | null>(null);
  const counters = mappedCounters(graph);
  const onScanProgress = (done: number, total: number, label: string) =>
    setScan({ done, total, label });

  // GSAP + ScrollTrigger scenes following AGENTS.md rules
  useGsap(
    () => {
      if (prefersReducedMotion()) {
        // Ensure final readable state immediately
        gsap.set('.hero-iris-overlay', { autoAlpha: 0 });
        gsap.set('.curtain-line', { yPercent: 0 });
        gsap.set('.wave-path', { strokeDashoffset: 0 });
        return;
      }

      // 1. Hero entrance stagger + iris glow
      gsap.from('.hero-stagger', {
        y: 26,
        opacity: 0,
        duration: 0.75,
        stagger: 0.08,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });

      const irisEl = document.querySelector<HTMLElement>('.hero-iris-overlay');
      if (irisEl) {
        const diag = Math.hypot(window.innerWidth, window.innerHeight);
        gsap.fromTo(
          irisEl,
          { '--reveal-radius': '0px' } as gsap.TweenVars,
          {
            '--reveal-radius': `${Math.round(diag * 0.75)}px`,
            duration: 1.15,
            ease: 'power3.inOut',
            onComplete: () => {
              gsap.set(irisEl, { autoAlpha: 0 });
            },
          } as gsap.TweenVars
        );
      }

      // 2. About / Capabilities curtain wipe (top 78%, power4.out)
      gsap.utils.toArray<HTMLElement>('.curtain-line').forEach((line) => {
        gsap.fromTo(
          line,
          { yPercent: 110 },
          {
            yPercent: 0,
            duration: 0.85,
            ease: 'power4.out',
            scrollTrigger: {
              trigger: line,
              start: 'top 78%',
              once: true,
            },
          }
        );
      });

      // 3. Pinned Workflow Story Gallery with snap [0, 0.33, 0.66, 1.0]
      const storySection = document.querySelector<HTMLElement>('#workflow-story-pin');
      const progressBar = document.querySelector<HTMLElement>('#workflow-progress-bar');
      if (storySection && progressBar) {
        gsap.to(progressBar, {
          scaleX: 1,
          ease: 'none',
          scrollTrigger: {
            trigger: storySection,
            start: 'top top',
            end: '+=160%',
            pin: true,
            scrub: 0.6,
            snap: {
              snapTo: [0, 0.33, 0.66, 1.0],
              duration: { min: 0.18, max: 0.45 },
              ease: 'power2.inOut',
            },
            onUpdate: (self) => {
              const idx = Math.min(3, Math.round(self.progress * 3));
              setActiveStage(idx);
            },
          },
        });
      }

      // 4. Self-drawing SVG Bezier waves scrubbed with ScrollTrigger
      gsap.utils.toArray<SVGPathElement>('.wave-path').forEach((path) => {
        const len = path.getTotalLength();
        gsap.set(path, { strokeDasharray: len, strokeDashoffset: len });
        gsap.to(path, {
          strokeDashoffset: 0,
          ease: 'none',
          scrollTrigger: {
            trigger: '#svg-waves-section',
            start: 'top 82%',
            end: 'bottom 45%',
            scrub: 0.5,
          },
        });
      });
    },
    scopeRef,
    []
  );

  const handleZipSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setLoadingMsg(`Parsing ZIP archive "${file.name}"...`);
    try {
      const parsed = await ingestZipArchive(file, onScanProgress);
      onLoadedCustomGraph(parsed);
      onNavigate('architecture');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse ZIP archive.');
    } finally {
      setLoadingMsg(null);
      e.target.value = '';
    }
  };

  const handleFolderSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || !files.length) return;
    setErrorMsg(null);
    setLoadingMsg(`Scanning ${files.length} local files...`);
    try {
      const parsed = await ingestLocalFileList(files, onScanProgress);
      onLoadedCustomGraph(parsed);
      onNavigate('architecture');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse local directory.');
    } finally {
      setLoadingMsg(null);
      e.target.value = '';
    }
  };

  const handleGithubSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoadingMsg(`Fetching repository tree from GitHub...`);
    try {
      const parsed = await ingestGithubRepository(githubUrl, onScanProgress);
      onLoadedCustomGraph(parsed);
      onNavigate('architecture');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load GitHub repository.');
    } finally {
      setLoadingMsg(null);
    }
  };

  return (
    <div ref={scopeRef} className="relative">
      {/* Iris Reveal Curtain Overlay */}
      <div className="hero-iris-overlay iris-reveal-layer pointer-events-none fixed inset-0 z-50 bg-[#050711]" />

      {/* HERO + IMPORT HUB */}
      <section className="cm-hero relative overflow-hidden border-b border-indigo-400/15 bg-gradient-to-b from-[#0b1024] via-[#080c19] to-[#070a15] px-4 py-10 lg:px-10 lg:py-14">
        <div className="pointer-events-none absolute -top-28 left-1/3 h-80 w-80 rounded-full bg-indigo-500/15 blur-3xl" />
        <div className="pointer-events-none absolute top-20 right-16 h-72 w-72 rounded-full bg-cyan-500/10 blur-3xl" />
        <ContourField className="-right-40 -top-40 h-[560px] w-[560px] opacity-70" />
        <div className="cm-halftone pointer-events-none absolute -left-10 bottom-0 h-56 w-72" aria-hidden="true" />
        <ParticleField />

        <div className="mx-auto max-w-7xl space-y-10">
          {/* Top Hero Row with Procedural 3D Keycap */}
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_240px] items-center gap-8">
            <div className="space-y-4">
              <div className="hero-stagger inline-flex items-center gap-2 rounded-full border border-indigo-400/30 bg-indigo-500/10 px-3.5 py-1 text-xs font-medium text-indigo-200">
                <span>CODERED&apos;26 · UNISYS PS-02</span>
                <span className="text-slate-500">·</span>
                <span className="text-cyan-300">Next-Generation Code Intelligence</span>
              </div>

              <h1
                className="cm-hero-title hero-stagger font-display font-bold tracking-tight text-white leading-[1.06]"
                style={{ fontSize: 'var(--cm-text-hero)' }}
              >
                Turn source code into an{' '}
                <span className="bg-gradient-to-r from-indigo-400 via-cyan-300 to-[#ff5a3d] bg-clip-text text-transparent">
                  interactive application map.
                </span>
              </h1>

              <p className="hero-stagger max-w-2xl text-sm sm:text-base text-slate-300 leading-relaxed">
                Explore architecture, call graphs, data flows, bidirectional source navigation,
                and graph-grounded AI answers—generated straight from parsed code with file
                and line citations.
              </p>

              <div className="hero-stagger flex flex-wrap items-center gap-3 pt-1">
                <MagneticButton
                  onClick={() => onNavigate('architecture')}
                  className="rounded-xl bg-indigo-500 hover:bg-indigo-400 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25"
                >
                  <Play className="h-4 w-4" />
                  Launch Interactive Map ({graph.projectName})
                </MagneticButton>
                <a
                  href="#workflow-story-pin"
                  className="inline-flex items-center gap-2 rounded-xl border border-indigo-400/30 bg-white/5 hover:bg-white/10 px-4 py-2.5 text-sm font-medium text-slate-200 transition"
                >
                  <ArrowDown className="h-4 w-4 text-cyan-300" />
                  Scroll Product Tour
                </a>
              </div>
            </div>

            {/* Procedural Three.js Keycap (on-demand rendering, BufferGeometry + RoomEnvironment) */}
            <div className="cm-card hero-stagger flex flex-col items-center justify-center rounded-2xl border border-indigo-400/20 bg-[#0d142a]/80 p-4">
              <Suspense fallback={<div className="h-40 w-40" aria-hidden="true" />}>
                <Keycap3D label="MAP" onActivate={() => onNavigate('architecture')} className="h-40 w-40" />
              </Suspense>
              <span className="mt-1 text-[11px] font-mono text-slate-400">
                Interactive 3D Keycap · Click to launch
              </span>
            </div>
          </div>

          <div className="hero-stagger flex flex-wrap items-center gap-2" aria-label="Mapped codebase counters">
            <span className="rounded-full border border-cyan-400/30 bg-cyan-500/10 px-3 py-1 font-mono text-[11px] text-cyan-200">
              {counters.files} files read · {counters.pieces} pieces · {counters.connections} connections
            </span>
            <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 font-mono text-[11px] text-emerald-200">
              Instant · private · zero model tokens — analysis runs in your browser
            </span>
            {scan && loadingMsg && (
              <span className="rounded-full border border-indigo-400/40 bg-indigo-500/15 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-indigo-100" role="status">
                Reading {scan.done}/{scan.total} files
              </span>
            )}
          </div>

          {/* Import Codebase Cards */}
          <div className="hero-stagger space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-white">Import Codebase</h2>
              <span className="text-xs text-slate-400">
                Java, Python, TypeScript/JS, COBOL, FORTRAN · ZIP/local up to 60 files, GitHub public repos up to 28 files
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <button
                onClick={() => setGithubOpen((v) => !v)}
                className="cm-card group flex items-center gap-4 rounded-2xl border border-indigo-400/20 bg-[#10172e]/90 p-4 text-left transition hover:border-cyan-400/50 hover:bg-[#141e3d] cursor-pointer"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300 group-hover:scale-105 transition">
                  <GitBranch className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-white">GitHub Repository</div>
                  <div className="text-xs text-slate-400">Connect &amp; parse any public repo</div>
                </div>
              </button>

              <button
                onClick={() => zipInputRef.current?.click()}
                className="cm-card group flex items-center gap-4 rounded-2xl border border-indigo-400/20 bg-[#10172e]/90 p-4 text-left transition hover:border-cyan-400/50 hover:bg-[#141e3d] cursor-pointer"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-300 group-hover:scale-105 transition">
                  <FileArchive className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-white">Upload ZIP Archive</div>
                  <div className="text-xs text-slate-400">Extract &amp; analyze local code</div>
                </div>
              </button>

              <button
                onClick={() => folderInputRef.current?.click()}
                className="cm-card group flex items-center gap-4 rounded-2xl border border-indigo-400/20 bg-[#10172e]/90 p-4 text-left transition hover:border-cyan-400/50 hover:bg-[#141e3d] cursor-pointer"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300 group-hover:scale-105 transition">
                  <FolderUp className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-white">Local Folder</div>
                  <div className="text-xs text-slate-400">Select a project directory</div>
                </div>
              </button>
            </div>

            <input
              ref={zipInputRef}
              type="file"
              accept=".zip"
              className="hidden"
              onChange={handleZipSelect}
            />
            <input
              ref={folderInputRef}
              type="file"
              webkitdirectory=""
              multiple
              className="hidden"
              onChange={handleFolderSelect}
            />

            {githubOpen && (
              <form
                onSubmit={handleGithubSubmit}
                className="flex flex-wrap items-center gap-2 rounded-xl border border-cyan-400/30 bg-[#0e152b] p-3"
              >
                <input
                  type="text"
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  placeholder="https://github.com/owner/repo or owner/repo"
                  className="flex-1 min-w-[240px] rounded-lg border border-indigo-400/25 bg-[#080c19] px-3 py-2 font-mono text-xs text-white focus:border-cyan-400 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-cyan-500 hover:bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 transition cursor-pointer"
                >
                  Fetch &amp; Analyze
                </button>
              </form>
            )}

            {loadingMsg && (
              <div className="flex items-center gap-2 rounded-xl border border-indigo-400/30 bg-indigo-500/15 px-4 py-2.5 text-xs text-indigo-200">
                <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
                <span>{loadingMsg}</span>
              </div>
            )}
            {errorMsg && (
              <div className="flex items-center gap-2 rounded-xl border border-[#ff5a3d]/40 bg-[#ff5a3d]/15 px-4 py-2.5 text-xs text-[#ffb0a1]">
                <AlertCircle className="h-4 w-4 shrink-0 text-[#ff5a3d]" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          {/* Recent Projects Table (PDF Screen 1) */}
          <div className="cm-card hero-stagger rounded-2xl border border-indigo-400/20 bg-[#10172e]/90 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-indigo-400/15 px-5 py-3.5">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Ready Demo Codebases (Live Parsed)
                </h2>
                <p className="text-xs text-slate-400">
                  Switch between Java, Python (sample-code/), COBOL, and FORTRAN demonstration repositories.
                </p>
              </div>
              <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-medium text-emerald-300">
                Active: {graph.projectName}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0b1022] text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-5 py-3">Project</th>
                    <th className="px-5 py-3">Language</th>
                    <th className="px-5 py-3">Files</th>
                    <th className="px-5 py-3">Scope</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-indigo-400/10">
                  {PRESET_PROJECTS.map((proj) => {
                    const isActive = activePresetId === proj.id && graph.sourceOrigin === 'preset';
                    return (
                      <tr
                        key={proj.id}
                        className={`transition ${
                          isActive ? 'bg-indigo-500/10' : 'hover:bg-white/[0.03]'
                        }`}
                      >
                        <td className="px-5 py-3.5">
                          <div className="font-semibold text-white">{proj.name}</div>
                          <div className="text-[11px] text-slate-400 max-w-md truncate">
                            {proj.description}
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="rounded-md border border-indigo-400/25 bg-indigo-500/15 px-2 py-0.5 font-mono text-[11px] text-indigo-200">
                            {proj.languageLabel}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 font-mono text-slate-300">
                          {proj.files.length} files
                        </td>
                        <td className="px-5 py-3.5 text-slate-400">{proj.lastAnalyzedLabel}</td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              onClick={() => onSelectPreset(proj.id)}
                              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                                isActive
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                                  : 'border border-indigo-400/25 bg-white/5 text-slate-200 hover:border-cyan-400/50'
                              }`}
                            >
                              {isActive ? 'Loaded' : 'Load'}
                            </button>
                            <button
                              onClick={() => {
                                onSelectPreset(proj.id);
                                onNavigate('architecture');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-500 hover:bg-indigo-400 px-3 py-1.5 text-xs font-semibold text-white transition cursor-pointer"
                            >
                              <Play className="h-3 w-3" /> Open Map
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <div className="border-b border-indigo-400/10 bg-[#080d1f] py-3.5">
        <Marquee
          label="Capabilities: architecture maps, call graphs, data flow, source navigation, guided tour, change impact, domain view, export"
          items={['Architecture maps', 'Call graphs', 'Data flow', 'Source navigation', 'Guided tour', 'Change impact', 'Domain view', 'Plain-English cards', 'Zero tokens']}
        />
      </div>

      {/* TANGLED -> MAPPED */}
      <section className="mx-auto max-w-7xl px-4 pt-14 lg:px-10" aria-label="From tangled code to a layered map">
        <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="relative h-72 overflow-hidden rounded-2xl border border-indigo-400/20 bg-[#0a0f20]">
            <TangleToMap className="h-full" />
          </div>
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-cyan-300">The idea in one picture</p>
            <h2 className="mt-2 font-display text-2xl font-bold text-white">Tangled code in. Layered map out.</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              Every file is parsed locally, untangled into presentation, business, data and
              external layers, and linked with edges labelled confirmed, inferred or unresolved —
              so you can see what connects to what before you change anything. Click the
              animation to replay it.
            </p>
          </div>
        </div>
      </section>

      {/* CURTAIN WIPE SECTION: Core Capabilities */}
      <section className="mx-auto max-w-7xl px-4 py-16 lg:px-10">
        <div className="space-y-2 mb-10">
          <div className="overflow-hidden">
            <p className="curtain-line font-mono text-xs uppercase tracking-widest text-cyan-300">
              Built for Large Enterprise Codebases
            </p>
          </div>
          <div className="overflow-hidden">
            <h2
              className="curtain-line font-display font-bold text-white"
              style={{ fontSize: 'var(--cm-text-h1)' }}
            >
              Every View Connected to Exact Source Lines
            </h2>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            {
              title: 'Architecture Map',
              desc: 'Presentation, Business, Data & External layers with intelligent noise reduction.',
              icon: Layers,
              screen: 'architecture' as ScreenId,
            },
            {
              title: 'Call Graph Explorer',
              desc: 'Caller/callee traversal depth 1–4, with explicit unresolved dynamic call flags.',
              icon: GitFork,
              screen: 'callgraph' as ScreenId,
            },
            {
              title: 'Data Flow Lineage',
              desc: 'Trace request inputs through transformations to database READ/WRITE stores.',
              icon: ArrowLeftRight,
              screen: 'dataflow' as ScreenId,
            },
            {
              title: 'Bidirectional Source',
              desc: 'Click nodes to open code; click code lines to highlight graph nodes.',
              icon: Code2,
              screen: 'source' as ScreenId,
            },
            {
              title: 'AI Exploration',
              desc: 'Ask workflow & impact questions with verifiable file:line evidence.',
              icon: Sparkles,
              screen: 'ai' as ScreenId,
            },
            {
              title: 'Documentation Export',
              desc: 'Generate vector SVG, 2x PNG, standalone interactive HTML, or PDF reports.',
              icon: Download,
              screen: 'export' as ScreenId,
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <SpotlightCard
                key={card.title}
                onClick={() => onNavigate(card.screen)}
                className={`rounded-2xl border border-indigo-400/15 bg-[#10172e]/75 p-5 hover:border-indigo-400/50 ${card.title === 'Architecture Map' ? 'sm:col-span-2 lg:col-span-2' : ''} ${card.title === 'AI Exploration' ? 'lg:col-span-2' : ''}`}
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300 group-hover:bg-indigo-500 group-hover:text-white transition">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 font-display text-base font-semibold text-white">
                  {card.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{card.desc}</p>
              </SpotlightCard>
            );
          })}
        </div>
      </section>

      {/* PINNED WORKFLOW STORY GALLERY (GSAP ScrollTrigger + Snap) */}
      <section
        id="workflow-story-pin"
        className="border-y border-indigo-400/15 bg-[#0a0f20] px-4 py-14 lg:px-10 min-h-[540px] flex items-center"
      >
        <div className="mx-auto w-full max-w-7xl space-y-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="font-mono text-xs uppercase tracking-widest text-[#ff8670]">
                End-to-End Hackathon Story
              </span>
              <h2
                className="font-display font-bold text-white mt-1"
                style={{ fontSize: 'var(--cm-text-h1)' }}
              >
                From Raw Code to Reviewable Architecture
              </h2>
            </div>
            <div className="w-56">
              <div className="flex justify-between font-mono text-[11px] text-slate-400 mb-1.5">
                <span>Pipeline Progress</span>
                <span>0{activeStage + 1} / 04</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  id="workflow-progress-bar"
                  className="h-full origin-left scale-x-0 bg-gradient-to-r from-indigo-500 via-cyan-400 to-[#ff5a3d]"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-6 items-stretch">
            <div className="space-y-2">
              {WORKFLOW_STAGES.map((st, idx) => (
                <button
                  key={st.step}
                  onClick={() => setActiveStage(idx)}
                  className={`w-full rounded-xl border p-3.5 text-left transition cursor-pointer ${
                    activeStage === idx
                      ? 'border-cyan-400/60 bg-[#141f42] shadow-lg shadow-cyan-500/10'
                      : 'border-indigo-400/15 bg-[#0e152b]/70 opacity-70 hover:opacity-100'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="text-cyan-300">STAGE {st.step}</span>
                    <span className="text-slate-400">{st.badge}</span>
                  </div>
                  <div className="mt-1 text-sm font-bold text-white">{st.title}</div>
                </button>
              ))}
            </div>

            <div className="relative overflow-hidden rounded-2xl border border-indigo-400/25 bg-gradient-to-br from-[#121b38] to-[#0b1022] p-8 flex flex-col justify-between">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-3 py-1 font-mono text-xs text-indigo-200">
                  <Cpu className="h-3.5 w-3.5 text-cyan-300" />
                  {WORKFLOW_STAGES[activeStage].subtitle}
                </span>
                <h3 className="mt-4 font-display text-2xl font-bold text-white">
                  {WORKFLOW_STAGES[activeStage].title}
                </h3>
                <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-300">
                  {WORKFLOW_STAGES[activeStage].description}
                </p>
              </div>

              <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-indigo-400/15 pt-5">
                <div className="flex flex-wrap gap-2">
                  {LANGUAGE_ADAPTERS.map((ad) => (
                    <span
                      key={ad.id}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-1 font-mono text-[11px] text-emerald-300"
                    >
                      <CheckCircle2 className="h-3 w-3" /> {ad.label}
                    </span>
                  ))}
                </div>
                <button
                  onClick={() => onNavigate(WORKFLOW_STAGES[activeStage].screen)}
                  className="rounded-xl bg-cyan-500 hover:bg-cyan-400 px-4 py-2 text-xs font-bold text-slate-950 transition cursor-pointer"
                >
                  Open This View →
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SELF-DRAWING SVG WAVES SECTION (Cubic Bezier scrubbed with ScrollTrigger) */}
      <section id="svg-waves-section" className="mx-auto max-w-7xl px-4 py-16 lg:px-10">
        <div className="rounded-2xl border border-indigo-400/20 bg-[#0d142a]/85 p-8">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
            <div>
              <h3 className="font-display text-xl font-bold text-white">
                Extensible Intermediate Graph Pipeline
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Language adapters emit normalized entities &amp; edges—separating parsing from visualization.
              </p>
            </div>
            <button
              onClick={() => onNavigate('export')}
              className="rounded-xl border border-[#ff5a3d]/45 bg-[#ff5a3d]/15 px-4 py-2 text-xs font-semibold text-[#ffb0a1] hover:bg-[#ff5a3d]/25 transition cursor-pointer"
            >
              Export Architecture Pack →
            </button>
          </div>

          <svg viewBox="0 0 1000 180" className="w-full h-36">
            <path
              className="wave-path"
              d="M 40 90 C 200 15, 320 165, 500 90 C 680 15, 800 165, 960 90"
              fill="none"
              stroke="#6366f1"
              strokeWidth="2.5"
            />
            <path
              className="wave-path"
              d="M 40 120 C 220 40, 340 160, 500 90 C 660 20, 780 140, 960 60"
              fill="none"
              stroke="#22d3ee"
              strokeWidth="2"
            />
            <path
              className="wave-path"
              d="M 40 60 C 240 150, 360 30, 500 90 C 640 150, 760 30, 960 120"
              fill="none"
              stroke="#ff5a3d"
              strokeWidth="1.75"
              strokeDasharray="6 4"
            />
            {[
              { x: 40, y: 90, label: 'Source Ingestion' },
              { x: 340, y: 90, label: 'Language Adapters' },
              { x: 660, y: 90, label: 'Shared Code Graph' },
              { x: 960, y: 90, label: 'Maps & AI' },
            ].map((pt, i) => (
              <g key={i} transform={`translate(${pt.x}, ${pt.y})`}>
                <circle r="7" fill="#0b1022" stroke="#22d3ee" strokeWidth="2.5" />
                <text
                  x={i === 3 ? -75 : i === 0 ? 0 : -45}
                  y="32"
                  fill="#cbd5e1"
                  fontSize="12"
                  fontFamily="monospace"
                >
                  {pt.label}
                </text>
              </g>
            ))}
          </svg>
        </div>
      </section>
    </div>
  );
}
