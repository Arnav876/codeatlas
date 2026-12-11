import { useRef, useState } from 'react';
import {
  GitBranch,
  FolderUp,
  FileArchive,
  Play,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { prefersReducedMotion } from '../../motion/lenis';
import { mappedCounters } from '../../engine/insights';
import { PRESET_PROJECTS } from '../../data/presets';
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
  onOpenPresetFile?: (presetId: string, file: string) => void;
  onJumpToSource?: (file: string, line?: number) => void;
  onLoadedCustomGraph: (graph: CodeGraph) => void;
  onNavigate: (screen: ScreenId) => void;
}

/**
 * Minimalist dashboard (10 Dec 2026): one idea per section.
 * Separate section after the scroll-film hero: headline + single CTA -> Import -> Samples.
 * Navigation lives in the top bar only; nothing here duplicates it.
 */
export function DashboardScreen({
  graph,
  activePresetId,
  onSelectPreset,
  onLoadedCustomGraph,
  onNavigate,
}: DashboardScreenProps) {
  const zipInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const importRef = useRef<HTMLDivElement | null>(null);
  const importHeadingRef = useRef<HTMLHeadingElement | null>(null);

  const [githubOpen, setGithubOpen] = useState(false);
  const [githubUrl, setGithubUrl] = useState('https://github.com/pallets/flask');
  const [loadingMsg, setLoadingMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scan, setScan] = useState<{ done: number; total: number; label: string } | null>(null);
  const counters = mappedCounters(graph);
  const onScanProgress = (done: number, total: number, label: string) =>
    setScan({ done, total, label });

  const scrollToImport = () => {
    importRef.current?.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'start',
    });
    importHeadingRef.current?.focus({ preventScroll: true });
  };

  const exploreSample = () => {
    onSelectPreset('customer-transaction-java');
    onNavigate('architecture');
  };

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
    setLoadingMsg('Fetching repository tree from GitHub...');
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

  const importOptions = [
    { label: 'GitHub repository', icon: GitBranch, onClick: () => setGithubOpen((v) => !v) },
    { label: 'ZIP archive', icon: FileArchive, onClick: () => zipInputRef.current?.click() },
    { label: 'Local folder', icon: FolderUp, onClick: () => folderInputRef.current?.click() },
  ];

  return (
    <div className="relative bg-[#f7f1e6]">
      {/* Hero: one headline, one action */}
      <section className="px-4 lg:px-10">
        <div className="mx-auto max-w-3xl py-20 text-center sm:py-28">
          <h1
            className="font-display font-bold leading-[1.05] tracking-tight text-[#2b2118]"
            style={{ fontSize: 'clamp(2.4rem, 5vw, 4rem)' }}
          >
            Turn your codebase into a <span className="text-[#a67c52]">map</span> you can explore.
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-[rgba(70,54,38,0.78)]">
            See how modules connect, trace data flow, and jump from architecture to the exact source lines.
          </p>
          <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row">
            <button
              type="button"
              onClick={scrollToImport}
              className="inline-flex min-h-12 items-center rounded-full bg-[#2b2118] px-8 py-3 text-sm font-semibold text-[#f7f1e6] transition hover:bg-[#463a2c] active:scale-[0.97] cursor-pointer"
            >
              Analyze a codebase
            </button>
            <button
              type="button"
              onClick={exploreSample}
              className="inline-flex min-h-12 items-center px-4 py-3 text-sm font-medium text-[rgba(70,54,38,0.9)] underline decoration-[rgba(166,124,82,0.55)] underline-offset-4 transition hover:text-[#2b2118] active:scale-[0.97] cursor-pointer"
            >
              Explore a sample
            </button>
          </div>
          <p className="mt-8 font-mono text-[11px] text-[rgba(70,54,38,0.58)]">
            {graph.projectName} · {counters.files} files · {counters.connections} connections
          </p>
        </div>
      </section>

      {/* Import: three quiet options */}
      <section className="px-4 lg:px-10">
        <div id="import-codebase" ref={importRef} className="mx-auto max-w-3xl scroll-mt-28 py-16 sm:py-20">
          <h2
            ref={importHeadingRef}
            tabIndex={-1}
            className="font-display text-2xl font-semibold text-[#2b2118] outline-none"
          >
            Import
          </h2>
          <p className="mt-2 text-sm text-[rgba(70,54,38,0.72)]">
            Public GitHub repos, a ZIP, or a folder from this device. Code stays in your browser.
          </p>

          <div className="mt-8 divide-y divide-[rgba(122,90,55,0.16)] border-y border-[rgba(122,90,55,0.16)]">
            {importOptions.map(({ label, icon: Icon, onClick }) => (
              <button
                key={label}
                type="button"
                onClick={onClick}
                className="flex min-h-14 w-full items-center gap-4 rounded-lg px-3 py-4 text-left text-sm font-medium text-[#2b2118] transition hover:bg-[rgba(212,163,115,0.14)] hover:text-[#8a6231] active:scale-[0.99] active:bg-[rgba(212,163,115,0.28)] cursor-pointer"
              >
                <Icon className="h-5 w-5 shrink-0 text-[#a67c52]" aria-hidden="true" />
                {label}
                <span className="ml-auto text-[rgba(70,54,38,0.5)]" aria-hidden="true">→</span>
              </button>
            ))}
          </div>

          <input ref={zipInputRef} type="file" accept=".zip" className="hidden" onChange={handleZipSelect} />
          <input
            ref={folderInputRef}
            type="file"
            webkitdirectory=""
            multiple
            className="hidden"
            onChange={handleFolderSelect}
          />

          {githubOpen && (
            <form onSubmit={handleGithubSubmit} className="mt-6 flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={githubUrl}
                onChange={(e) => { setGithubUrl(e.target.value); setErrorMsg(null); }}
                placeholder="https://github.com/owner/repo or owner/repo"
                aria-label="GitHub repository URL"
                className="min-h-11 min-w-[240px] flex-1 rounded-full border border-[rgba(122,90,55,0.32)] bg-white/85 px-5 py-2.5 font-mono text-xs text-[#2b2118] focus:border-[#a67c52] focus:outline-none"
              />
              <button
                type="submit"
                className="min-h-11 rounded-full bg-[#2b2118] px-6 py-2.5 text-xs font-semibold text-[#f7f1e6] transition hover:bg-[#463a2c] active:scale-[0.97] cursor-pointer"
              >
                Analyze
              </button>
            </form>
          )}

          {loadingMsg && (
            <div className="mt-6 flex items-center gap-2 text-xs text-[rgba(70,54,38,0.85)]" role="status">
              <Loader2 className="h-4 w-4 animate-spin text-[#a67c52]" aria-hidden="true" />
              <span>
                {loadingMsg}
                {scan ? ` Reading ${scan.done}/${scan.total} files.` : ''}
              </span>
            </div>
          )}
          {errorMsg && (
            <div className="mt-6 flex items-center gap-2 text-xs text-[#b3402a]" role="alert">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      </section>

      {/* Samples: one simple list */}
      <section className="px-4 pb-24 lg:px-10">
        <div className="mx-auto max-w-3xl py-16 sm:py-20">
          <h2 className="font-display text-2xl font-semibold text-[#2b2118]">Samples</h2>
          <p className="mt-2 text-sm text-[rgba(70,54,38,0.72)]">
            Four demo codebases. Open one to see the map.
          </p>

          <ul className="mt-8 divide-y divide-[rgba(122,90,55,0.16)] border-y border-[rgba(122,90,55,0.16)]">
            {PRESET_PROJECTS.map((proj) => {
              const isActive = activePresetId === proj.id && graph.sourceOrigin === 'preset';
              return (
                <li key={proj.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-[#2b2118]">
                      {proj.name}
                      {isActive && <span className="ml-2 font-mono text-[10px] uppercase tracking-wider text-[#0e7a5c]">Active</span>}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-[rgba(70,54,38,0.62)]">
                      {proj.languageLabel} · {proj.files.length} files
                    </div>
                  </div>
                  {!isActive && (
                    <button
                      type="button"
                      onClick={() => onSelectPreset(proj.id)}
                      className="min-h-11 px-3 py-2 text-xs font-medium text-[rgba(70,54,38,0.78)] transition hover:text-[#2b2118] active:scale-[0.97] cursor-pointer"
                    >
                      Load
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onSelectPreset(proj.id);
                      onNavigate('architecture');
                    }}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[rgba(122,90,55,0.4)] px-5 py-2 text-xs font-semibold text-[#2b2118] transition hover:border-[rgba(122,90,55,0.65)] hover:bg-[rgba(212,163,115,0.14)] active:scale-[0.97] cursor-pointer"
                  >
                    <Play className="h-3 w-3" aria-hidden="true" /> Open map
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    </div>
  );
}
