import {
  LayoutDashboard,
  Layers,
  GitFork,
  ArrowLeftRight,
  Code2,
  Sparkles,
  Download,
  Settings,
  ChevronRight,
} from 'lucide-react';
import type { CodeGraph } from '../../engine/types';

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
  icon: typeof LayoutDashboard;
  shortDesc: string;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, shortDesc: 'Load & story' },
  { id: 'architecture', label: 'Architecture', icon: Layers, shortDesc: 'System layers' },
  { id: 'callgraph', label: 'Call Graphs', icon: GitFork, shortDesc: 'Caller / callee' },
  { id: 'dataflow', label: 'Data Flow', icon: ArrowLeftRight, shortDesc: 'R/W & lineage' },
  { id: 'source', label: 'Source Navigation', icon: Code2, shortDesc: 'Bidirectional code' },
  { id: 'ai', label: 'AI Exploration', icon: Sparkles, shortDesc: 'Grounded Q&A' },
  { id: 'export', label: 'Export', icon: Download, shortDesc: 'SVG / PNG / HTML' },
];

interface TopBarProps {
  activeScreen: ScreenId;
  onNavigate: (screen: ScreenId) => void;
  graph: CodeGraph;
  onOpenSettings: () => void;
}

export function TopBar({ activeScreen, onNavigate, graph, onOpenSettings }: TopBarProps) {
  return (
    <header className="cm-topbar sticky top-0 z-40 border-b border-indigo-400/15 bg-[#080c19]/90 backdrop-blur-xl">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 lg:px-6">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => onNavigate('dashboard')}
            className="cm-brand flex items-center gap-2.5 rounded-xl border border-indigo-400/25 bg-[#111833] px-3 py-1.5 text-left transition hover:border-indigo-400/50 cursor-pointer"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-cyan-400 font-mono text-xs font-bold text-white shadow-md shadow-indigo-500/25">
              &lt;/&gt;
            </span>
            <div>
              <div className="font-display text-sm font-bold tracking-wider text-white">
                CODEMAP
              </div>
              <div className="hidden sm:block text-[10px] text-slate-400">
                UNISYS PS-02 · Interactive Code Atlas
              </div>
            </div>
          </button>

          <div className="hidden md:flex items-center gap-1.5 text-xs text-slate-400">
            <ChevronRight className="h-3.5 w-3.5 text-slate-600" />
            <span className="rounded-md bg-indigo-500/10 border border-indigo-400/20 px-2 py-0.5 font-mono text-indigo-200">
              {graph.projectName}
            </span>
            <span className="rounded-md bg-slate-800/70 px-2 py-0.5 text-[11px] uppercase tracking-wider text-cyan-300">
              {graph.primaryLanguage}
            </span>
            <span className="hidden xl:inline text-slate-500 ml-1">
              {graph.stats.moduleCount} modules · {graph.stats.functionCount} functions ·{' '}
              {graph.stats.confirmedEdges} confirmed edges
              {graph.stats.unresolvedEdges > 0 && (
                <span className="text-[#ff8670]">
                  {' '}
                  · {graph.stats.unresolvedEdges} unresolved
                </span>
              )}
            </span>
          </div>
        </div>

        <nav
          aria-label="Quick View Switcher"
          className="cm-quick-nav flex items-center gap-1 overflow-x-auto py-0.5"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeScreen === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onNavigate(item.id)}
                className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                  active
                    ? 'cm-nav-active bg-indigo-500 text-white shadow-md shadow-indigo-500/25'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
          <button
            onClick={onOpenSettings}
            title="Settings & Language Adapters"
            className="ml-1 flex items-center justify-center rounded-lg border border-indigo-400/20 bg-white/5 p-1.5 text-slate-300 transition hover:border-indigo-400/50 hover:text-white cursor-pointer"
          >
            <Settings className="h-4 w-4" />
          </button>
        </nav>
      </div>
    </header>
  );
}

interface SidebarProps {
  activeScreen: ScreenId;
  onNavigate: (screen: ScreenId) => void;
  onOpenSettings: () => void;
}

export function Sidebar({ activeScreen, onNavigate, onOpenSettings }: SidebarProps) {
  return (
    <aside className="hidden lg:flex w-56 shrink-0 flex-col justify-between border-r border-indigo-400/15 bg-[#0b1022]/90 p-3">
      <div className="space-y-1">
        <div className="px-2.5 pb-2 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
          Workspace Views
        </div>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeScreen === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-left transition cursor-pointer ${
                active
                  ? 'bg-gradient-to-r from-indigo-500/25 to-cyan-500/10 border border-indigo-400/40 text-white'
                  : 'border border-transparent text-slate-400 hover:bg-white/5 hover:text-slate-100'
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-cyan-300' : ''}`} />
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">{item.label}</div>
                <div className="text-[10px] text-slate-500 truncate">{item.shortDesc}</div>
              </div>
            </button>
          );
        })}
      </div>

      <div className="space-y-2 border-t border-indigo-400/10 pt-3">
        <button
          onClick={onOpenSettings}
          className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-slate-400 hover:bg-white/5 hover:text-slate-100 transition cursor-pointer"
        >
          <Settings className="h-4 w-4" />
          <span>Settings &amp; Adapters</span>
        </button>
        <div className="rounded-xl border border-indigo-400/15 bg-[#10172e] p-2.5 text-[11px] text-slate-400">
          <div className="font-semibold text-indigo-300">CODERED&apos;26 Demo</div>
          <p className="mt-0.5 leading-relaxed text-[10px] text-slate-500">
            Zero fabricated edges. All nodes &amp; lines link directly to parsed source.
          </p>
        </div>
      </div>
    </aside>
  );
}
