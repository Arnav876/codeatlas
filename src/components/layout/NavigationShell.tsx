import { useEffect, useRef } from 'react';
import {
  LayoutDashboard,
  Layers,
  GitFork,
  ArrowLeftRight,
  Code2,
  Sparkles,
  Download,
  Settings,
  RotateCcw,
} from 'lucide-react';
import { LayoutGroup, motion } from 'motion/react';
import type { CodeGraph } from '../../engine/types';
import atlasAiLogo from '../../assets/atlas-ai-logo.png';

export type ScreenId =
  | 'dashboard'
  | 'architecture'
  | 'callgraph'
  | 'dataflow'
  | 'source'
  | 'ai'
  | 'export';

interface NavItem {
  id: ScreenId;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
  shortDesc: string;
}

// Primary nav: five essentials. Call Graphs / Data Flow stay reachable as a
// quiet secondary group after a divider — access preserved, noise removed.
export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Dashboard', icon: LayoutDashboard, shortDesc: 'Load & story' },
  { id: 'architecture', label: 'Architecture', shortLabel: 'Architecture', icon: Layers, shortDesc: 'System layers' },
  { id: 'source', label: 'Source Navigation', shortLabel: 'Source', icon: Code2, shortDesc: 'Bidirectional code' },
  { id: 'ai', label: 'AI Exploration', shortLabel: 'Atlas AI', icon: Sparkles, shortDesc: 'Grounded Q&A' },
  { id: 'export', label: 'Export', shortLabel: 'Export', icon: Download, shortDesc: 'SVG / PNG / HTML' },
];

export const NAV_SECONDARY: NavItem[] = [
  { id: 'callgraph', label: 'Call Graphs', shortLabel: 'Calls', icon: GitFork, shortDesc: 'Caller / callee' },
  { id: 'dataflow', label: 'Data Flow', shortLabel: 'Flow', icon: ArrowLeftRight, shortDesc: 'R/W & lineage' },
];

interface TopBarProps {
  activeScreen: ScreenId;
  onNavigate: (screen: ScreenId) => void;
  graph: CodeGraph;
  onOpenSettings: () => void;
  onReplayIntro?: () => void;
}

export function TopBar({ activeScreen, onNavigate, graph, onOpenSettings, onReplayIntro }: TopBarProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  // Publish exact floating dock height so scroll-hybrid screens never clip or under-fill.
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const syncOffset = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      document.documentElement.style.setProperty('--cm-dock-offset', `${h}px`);
    };
    syncOffset();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncOffset);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Top-right: back to the black [ scroll ] intro page.
  const replayButton = onReplayIntro ? (
    <button
      type="button"
      onClick={onReplayIntro}
      aria-label="Back to intro"
      title="Back to intro"
      className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-full border border-[var(--cm-rim-light)] bg-[var(--cm-glass-fill)] px-3.5 text-xs font-medium text-[var(--cm-ink-muted)] transition duration-150 hover:border-[var(--cm-rim-light-strong)] hover:bg-[var(--cm-glass-fill-strong)] hover:text-[var(--cm-ink)] active:scale-[0.97] cursor-pointer"
    >
      <RotateCcw className="h-4 w-4" />
      Intro
    </button>
  ) : null;

  const settingsButton = (
    <button
      type="button"
      onClick={onOpenSettings}
      aria-label="Settings and Language Adapters"
      title="Settings & Language Adapters"
      className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border border-[var(--cm-rim-light)] bg-[var(--cm-glass-fill)] text-[var(--cm-ink-muted)] transition duration-150 hover:border-[var(--cm-rim-light-strong)] hover:bg-[var(--cm-glass-fill-strong)] hover:text-[var(--cm-ink)] active:scale-[0.97] cursor-pointer"
    >
      <Settings className="h-4 w-4" />
    </button>
  );

  return (
    <div
      ref={wrapperRef}
      className="sticky top-0 z-40 px-2.5 pt-2.5 pb-1.5 sm:px-4 lg:px-6 pointer-events-none"
    >
      <header className="cm-dock pointer-events-auto mx-auto max-w-[1640px] rounded-2xl border px-2.5 py-1.5 sm:px-3.5">
        <div className="flex flex-col gap-1.5 xl:flex-row xl:items-center xl:justify-between xl:gap-3">
          {/* Brand + Active Project Telemetry (+ Mobile/Tablet Settings) */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={onReplayIntro ?? (() => onNavigate('dashboard'))}
                aria-label="Back to intro"
                title="Back to intro"
                className="cm-dock-brand inline-flex min-h-11 shrink-0 items-center gap-2.5 rounded-xl border px-2.5 py-1 text-left transition duration-150 active:scale-[0.97] cursor-pointer"
              >
                <img
                  src={atlasAiLogo}
                  alt="CodeAtlas logo"
                  className="h-7 w-7 shrink-0 rounded-lg object-cover ring-1 ring-[var(--cm-rim-light)]"
                />
                <div className="leading-tight">
                  <div className="font-display text-xs sm:text-sm font-semibold tracking-[0.09em] text-[var(--cm-ink)]">
                    CODEMAP
                  </div>
                </div>
              </button>

              <span className="truncate max-w-[140px] sm:max-w-[220px] font-mono text-[11px] text-[var(--cm-ink-muted)]" title={graph.projectName}>
                {graph.projectName}
              </span>
            </div>

            <div className="flex items-center gap-2 xl:hidden">{replayButton}{settingsButton}</div>
          </div>

          {/* Floating 7-Destination Pill Rail + Desktop Settings */}
          <div className="flex items-center gap-2 min-w-0">
            <LayoutGroup id="cm-dock-nav">
              <nav
                aria-label="Workspace navigation"
                className="flex flex-1 items-center gap-1 overflow-x-auto no-scrollbar rounded-full border border-[var(--cm-rim-light)] bg-[var(--cm-surface-obsidian)]/65 p-1 min-w-0"
              >
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeScreen === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onNavigate(item.id)}
                      aria-label={item.label}
                      aria-current={active ? 'page' : undefined}
                      className={`relative inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors duration-150 active:scale-[0.97] cursor-pointer ${
                        active
                          ? 'text-[var(--cm-paper-ink)] font-semibold'
                          : 'text-[var(--cm-ink-muted)] hover:text-[var(--cm-ink)] hover:bg-[rgba(122,90,55,0.1)]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="cm-dock-active-pill"
                          transition={{ type: 'spring', stiffness: 420, damping: 36, mass: 0.8 }}
                          className="cm-dock-active-pill absolute inset-0 rounded-full"
                          aria-hidden="true"
                        />
                      )}
                      <Icon
                        className={`relative z-10 h-3.5 w-3.5 shrink-0 ${
                          !active && item.id === 'ai' ? 'text-[var(--cm-accent-mint)]' : ''
                        }`}
                      />
                      <span className="relative z-10 hidden 2xl:inline">{item.label}</span>
                      <span className="relative z-10 2xl:hidden">{item.shortLabel}</span>
                    </button>
                  );
                })}
                <span className="mx-1 h-5 w-px shrink-0 bg-[var(--cm-rim-light)]" aria-hidden="true" />
                {NAV_SECONDARY.map((item) => {
                  const Icon = item.icon;
                  const active = activeScreen === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onNavigate(item.id)}
                      aria-label={item.label}
                      aria-current={active ? 'page' : undefined}
                      className={`relative inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[11px] font-normal transition-colors duration-150 active:scale-[0.97] cursor-pointer ${
                        active
                          ? 'text-[var(--cm-paper-ink)] font-semibold'
                          : 'text-[var(--cm-ink-subtle)] hover:text-[var(--cm-ink)] hover:bg-[rgba(122,90,55,0.1)]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="cm-dock-active-pill"
                          transition={{ type: 'spring', stiffness: 420, damping: 36, mass: 0.8 }}
                          className="cm-dock-active-pill absolute inset-0 rounded-full"
                          aria-hidden="true"
                        />
                      )}
                      <Icon className="relative z-10 h-3.5 w-3.5 shrink-0" />
                      <span className="relative z-10">{item.shortLabel}</span>
                    </button>
                  );
                })}
              </nav>
            </LayoutGroup>

            <div className="hidden items-center gap-2 xl:flex">{replayButton}{settingsButton}</div>
          </div>
        </div>
      </header>
    </div>
  );
}
