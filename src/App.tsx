import { Suspense, lazy, useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { initLenis } from './motion/lenis';
import { buildPresetGraph } from './data/presets';
import type { CodeGraph } from './engine/types';
import { Sidebar, TopBar, type ScreenId } from './components/layout/NavigationShell';
// Screens are code-split: graph/3D-heavy views load on demand.
const DashboardScreen = lazy(() => import('./components/screens/DashboardScreen').then((m) => ({ default: m.DashboardScreen })));
const ArchitectureScreen = lazy(() => import('./components/screens/ArchitectureScreen').then((m) => ({ default: m.ArchitectureScreen })));
const CallGraphScreen = lazy(() => import('./components/screens/CallGraphScreen').then((m) => ({ default: m.CallGraphScreen })));
const DataFlowScreen = lazy(() => import('./components/screens/DataFlowScreen').then((m) => ({ default: m.DataFlowScreen })));
const SourceNavScreen = lazy(() => import('./components/screens/SourceNavScreen').then((m) => ({ default: m.SourceNavScreen })));
const AiExplorationScreen = lazy(() => import('./components/screens/AiExplorationScreen').then((m) => ({ default: m.AiExplorationScreen })));
const ExportScreen = lazy(() => import('./components/screens/ExportScreen').then((m) => ({ default: m.ExportScreen })));
const SettingsModal = lazy(() => import('./components/screens/SettingsModal').then((m) => ({ default: m.SettingsModal })));

function ScreenFallback() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center" role="status">
      <span className="font-mono text-xs uppercase tracking-[0.22em] text-slate-400">Loading view…</span>
    </div>
  );
}

export function App() {
  const [activePresetId, setActivePresetId] = useState('customer-transaction-java');
  const [graph, setGraph] = useState<CodeGraph>(() =>
    buildPresetGraph('customer-transaction-java')
  );
  const [activeScreen, setActiveScreen] = useState<ScreenId>('dashboard');
  const [focusedFnId, setFocusedFnId] = useState<string | null>(null);
  const [sourceFile, setSourceFile] = useState<string>(() => graph.modules[0]?.file || '');
  const [sourceLine, setSourceLine] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Wire Lenis + GSAP ticker once at root (AGENTS.md core rule)
  useEffect(() => {
    const cleanup = initLenis();
    return cleanup;
  }, []);

  const handleSelectPreset = (presetId: string) => {
    const nextGraph = buildPresetGraph(presetId);
    setActivePresetId(presetId);
    setGraph(nextGraph);
    setFocusedFnId(null);
    setSourceFile(nextGraph.modules[0]?.file || '');
    setSourceLine(1);
  };

  const handleLoadedCustomGraph = (customGraph: CodeGraph) => {
    setGraph(customGraph);
    setFocusedFnId(null);
    setSourceFile(customGraph.modules[0]?.file || '');
    setSourceLine(1);
  };

  const handleJumpToSource = (file: string, line?: number) => {
    setSourceFile(file);
    setSourceLine(line ?? 1);
    setActiveScreen('source');
  };

  const handleInspectCallGraph = (fnId: string) => {
    setFocusedFnId(fnId);
    setActiveScreen('callgraph');
  };

  return (
    <MotionConfig reducedMotion="user">
    <div className="cm-app min-h-screen flex flex-col bg-[#070a15] text-slate-100">
      <div className="cm-scroll-progress" aria-hidden="true" />
      <div className="cm-grain" aria-hidden="true" />
      <TopBar
        activeScreen={activeScreen}
        onNavigate={setActiveScreen}
        graph={graph}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <div className="flex flex-1 min-h-0">
        {activeScreen !== 'dashboard' && (
          <Sidebar
            activeScreen={activeScreen}
            onNavigate={setActiveScreen}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}

        <main className="flex-1 min-w-0">
          <Suspense fallback={<ScreenFallback />}>
          <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeScreen}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          >
          {activeScreen === 'dashboard' && (
            <DashboardScreen
              graph={graph}
              activePresetId={activePresetId}
              onSelectPreset={handleSelectPreset}
              onLoadedCustomGraph={handleLoadedCustomGraph}
              onNavigate={setActiveScreen}
            />
          )}

          {activeScreen === 'architecture' && (
            <ArchitectureScreen
              graph={graph}
              onJumpToSource={handleJumpToSource}
              onInspectFunction={handleInspectCallGraph}
              onNavigate={setActiveScreen}
            />
          )}

          {activeScreen === 'callgraph' && (
            <CallGraphScreen
              graph={graph}
              focusedFnId={focusedFnId}
              onSelectFocusFn={setFocusedFnId}
              onJumpToSource={handleJumpToSource}
            />
          )}

          {activeScreen === 'dataflow' && (
            <DataFlowScreen graph={graph} onJumpToSource={handleJumpToSource} />
          )}

          {activeScreen === 'source' && (
            <SourceNavScreen
              graph={graph}
              activeFile={sourceFile}
              activeLine={sourceLine}
              onSelectLocation={(f, l) => {
                setSourceFile(f);
                setSourceLine(l ?? null);
              }}
              onInspectCallGraph={handleInspectCallGraph}
            />
          )}

          {activeScreen === 'ai' && (
            <AiExplorationScreen graph={graph} onJumpToSource={handleJumpToSource} />
          )}

          {activeScreen === 'export' && <ExportScreen graph={graph} />}
          </motion.div>
          </AnimatePresence>
          </Suspense>
        </main>
      </div>

      <Suspense fallback={null}>
        <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} graph={graph} />
      </Suspense>
    </div>
    </MotionConfig>
  );
}

export default App;
