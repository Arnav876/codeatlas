import { useMemo, useState } from 'react';
import { Download, FileImage, FileCode, Printer, CheckCircle2, Eye, Braces } from 'lucide-react';
import type { CodeGraph } from '../../engine/types';

interface ExportScreenProps {
  graph: CodeGraph;
}

type ExportViewKind = 'architecture' | 'workflow' | 'dataflow';

export function ExportScreen({ graph }: ExportScreenProps) {
  const [viewKind, setViewKind] = useState<ExportViewKind>('architecture');
  const [includeLegend, setIncludeLegend] = useState(true);
  const [includeSourceLinks, setIncludeSourceLinks] = useState(true);
  const [includeDepDetails, setIncludeDepDetails] = useState(true);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  const svgMarkup = useMemo(
    () => buildExportSvg(graph, viewKind, includeLegend, includeSourceLinks),
    [graph, viewKind, includeLegend, includeSourceLinks]
  );

  const downloadBlob = (content: BlobPart, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    setExportStatus(`Exported ${filename}`);
  };

  const handleExportSvg = () => {
    downloadBlob(svgMarkup, `${graph.projectName}-${viewKind}.svg`, 'image/svg+xml');
  };

  const handleExportPng = () => {
    const img = new Image();
    const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 2200;
      canvas.height = 1240;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          if (blob) {
            downloadBlob(blob, `${graph.projectName}-${viewKind}.png`, 'image/png');
          }
        }, 'image/png');
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handleExportInteractiveHtml = () => {
    const htmlDoc = buildStandaloneInteractiveHtml(graph, svgMarkup, includeDepDetails);
    downloadBlob(htmlDoc, `${graph.projectName}-interactive-map.html`, 'text/html');
  };

  const handleExportJson = () => {
    // Shareable graph JSON: structure + edges + stats, without raw source.
    const { files: _files, ...graphWithoutSource } = graph;
    downloadBlob(
      JSON.stringify({ exportedBy: 'CodeAtlas', ...graphWithoutSource }, null, 2),
      `${graph.projectName}-graph.json`,
      'application/json'
    );
  };

  const handlePrintPdf = () => {
    const htmlDoc = buildStandaloneInteractiveHtml(graph, svgMarkup, includeDepDetails);
    const win = window.open('', '_blank');
    if (win) {
      win.document.write(htmlDoc);
      win.document.close();
      setTimeout(() => win.print(), 300);
      setExportStatus('Opened print-ready PDF report window.');
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 lg:px-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            Export &amp; Architecture Documentation
          </h2>
          <p className="text-sm text-slate-400 mt-1">
            Generate shareable SVG, high-resolution PNG, interactive standalone HTML, graph JSON, or printable PDF architecture reports.
          </p>
        </div>
        {exportStatus && (
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-4 py-1.5 text-xs font-medium text-emerald-300">
            <CheckCircle2 className="h-4 w-4" />
            {exportStatus}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)] gap-6">
        {/* Left Controls */}
        <div className="space-y-5 rounded-2xl border border-indigo-400/20 bg-[#171410] p-5">
          <div>
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Visualization View
            </label>
            <div className="mt-2 grid grid-cols-3 gap-1.5 rounded-xl bg-[#120f0c] p-1 border border-indigo-400/15">
              {(['architecture', 'workflow', 'dataflow'] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => setViewKind(v)}
                  className={`rounded-lg py-1.5 text-xs font-medium capitalize transition cursor-pointer ${
                    viewKind === v
                      ? 'bg-indigo-500 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Export Options
            </label>
            <div className="mt-2 space-y-2 text-xs">
              <label className="flex items-center gap-2.5 rounded-xl border border-indigo-400/15 bg-[#12100e] px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeLegend}
                  onChange={(e) => setIncludeLegend(e.target.checked)}
                  className="accent-indigo-500"
                />
                <span>Include architectural layer legend</span>
              </label>
              <label className="flex items-center gap-2.5 rounded-xl border border-indigo-400/15 bg-[#12100e] px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSourceLinks}
                  onChange={(e) => setIncludeSourceLinks(e.target.checked)}
                  className="accent-indigo-500"
                />
                <span>Include file &amp; line provenance labels</span>
              </label>
              <label className="flex items-center gap-2.5 rounded-xl border border-indigo-400/15 bg-[#12100e] px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeDepDetails}
                  onChange={(e) => setIncludeDepDetails(e.target.checked)}
                  className="accent-indigo-500"
                />
                <span>Include dependency &amp; uncertainty table (HTML/PDF)</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-2">
            <button
              onClick={handleExportSvg}
              className="flex flex-col items-center gap-1.5 rounded-xl border border-indigo-400/30 bg-indigo-500/15 p-3 text-xs font-semibold text-indigo-100 hover:bg-indigo-500/25 transition cursor-pointer"
            >
              <Download className="h-4 w-4 text-cyan-300" />
              <span>Export SVG</span>
              <span className="text-[10px] font-normal text-slate-400">Scalable vector</span>
            </button>

            <button
              onClick={handleExportPng}
              className="flex flex-col items-center gap-1.5 rounded-xl border border-indigo-400/30 bg-indigo-500/15 p-3 text-xs font-semibold text-indigo-100 hover:bg-indigo-500/25 transition cursor-pointer"
            >
              <FileImage className="h-4 w-4 text-emerald-300" />
              <span>Export PNG</span>
              <span className="text-[10px] font-normal text-slate-400">High-res 2x</span>
            </button>

            <button
              onClick={handleExportInteractiveHtml}
              className="flex flex-col items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/15 p-3 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25 transition cursor-pointer"
            >
              <FileCode className="h-4 w-4 text-cyan-300" />
              <span>Interactive HTML</span>
              <span className="text-[10px] font-normal text-slate-400">Self-contained</span>
            </button>

            <button
              onClick={handleExportJson}
              className="flex flex-col items-center gap-1.5 rounded-xl border border-violet-400/30 bg-violet-500/15 p-3 text-xs font-semibold text-violet-100 hover:bg-violet-500/25 transition cursor-pointer"
            >
              <Braces className="h-4 w-4 text-violet-300" />
              <span>Export Graph JSON</span>
              <span className="text-[10px] font-normal text-slate-400">Share / re-import</span>
            </button>

            <button
              onClick={handlePrintPdf}
              className="flex flex-col items-center gap-1.5 rounded-xl border border-[#da7e62]/35 bg-[#da7e62]/15 p-3 text-xs font-semibold text-[#e0927b] hover:bg-[#da7e62]/25 transition cursor-pointer"
            >
              <Printer className="h-4 w-4 text-[#e0927b]" />
              <span>Report / PDF</span>
              <span className="text-[10px] font-normal text-slate-400">Print review</span>
            </button>
          </div>
        </div>

        {/* Right Live Preview */}
        <div className="rounded-2xl border border-indigo-400/20 bg-[#12100e] p-4 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-indigo-400/15">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-cyan-300">
              <Eye className="h-3.5 w-3.5" /> Live Export Preview
            </span>
            <span className="font-mono text-[11px] text-slate-400">
              1100 × 620 vector viewport
            </span>
          </div>
          <div
            className="mt-4 overflow-hidden rounded-xl border border-indigo-400/15 bg-[#0f0d0a]"
            dangerouslySetInnerHTML={{ __html: svgMarkup }}
          />
        </div>
      </div>
    </div>
  );
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildExportSvg(
  graph: CodeGraph,
  viewKind: ExportViewKind,
  includeLegend: boolean,
  includeSourceLinks: boolean
): string {
  const layerColors: Record<string, string> = {
    presentation: '#e8c39a',
    business: '#d99a5b',
    data: '#63e6be',
    external: '#c98a7a',
  };

  const layerX: Record<string, number> = {
    presentation: 50,
    business: 330,
    data: 620,
    external: 870,
  };

  const nodes: Array<{ id: string; label: string; sub: string; x: number; y: number; color: string }> = [];
  const edges: Array<{ from: string; to: string; color: string; dashed?: boolean }> = [];

  if (viewKind === 'architecture') {
    const counts: Record<string, number> = { presentation: 0, business: 0, data: 0, external: 0 };
    for (const m of graph.modules) {
      const row = counts[m.layer] || 0;
      counts[m.layer] = row + 1;
      nodes.push({
        id: m.id,
        label: m.name,
        sub: includeSourceLinks ? `${m.file} (${m.functions.length} fns)` : `${m.functions.length} functions`,
        x: layerX[m.layer] ?? 330,
        y: 80 + row * 95,
        color: layerColors[m.layer] || '#ead8c2',
      });
    }
    for (const e of graph.importEdges) {
      edges.push({ from: e.from, to: e.to, color: '#dec3a1', dashed: true });
    }
    for (const c of graph.callEdges) {
      if (c.fromModule && c.toModule && c.fromModule !== c.toModule) {
        edges.push({
          from: `mod:${c.fromModule}`,
          to: `mod:${c.toModule}`,
          color: c.certainty === 'unresolved' ? '#da7e62' : '#ead8c2',
          dashed: c.certainty !== 'confirmed',
        });
      }
    }
  } else if (viewKind === 'workflow') {
    graph.workflow.slice(0, 10).forEach((w, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      nodes.push({
        id: w.fnId,
        label: `${w.step}. ${w.functionName}()`,
        sub: includeSourceLinks ? `${w.file}:${w.line}` : w.layer,
        x: 60 + col * 340,
        y: 90 + row * 120,
        color: layerColors[w.layer] || '#5bd3a7',
      });
    });
    for (const c of graph.callEdges) {
      edges.push({
        from: c.from,
        to: c.to,
        color: c.certainty === 'confirmed' ? '#5bd3a7' : '#da7e62',
        dashed: c.certainty !== 'confirmed',
      });
    }
  } else {
    graph.dataStores.forEach((st, idx) => {
      nodes.push({
        id: st.id,
        label: st.name,
        sub: `${st.referencedBy.length} operation${st.referencedBy.length === 1 ? '' : 's'}`,
        x: 760,
        y: 90 + idx * 110,
        color: '#5bd3a7',
      });
    });
    const fnSeen = new Set<string>();
    let fnRow = 0;
    for (const de of graph.dataEdges) {
      const fnId = de.from.startsWith('store:') ? de.to : de.from;
      const fn = graph.functions.find((f) => f.id === fnId);
      if (fn && !fnSeen.has(fn.id)) {
        fnSeen.add(fn.id);
        nodes.push({
          id: fn.id,
          label: `${fn.name}()`,
          sub: includeSourceLinks ? `${fn.file}:${fn.line}` : fn.layer,
          x: 90,
          y: 90 + (fnRow++) * 95,
          color: '#ead8c2',
        });
      }
      edges.push({
        from: de.from,
        to: de.to,
        color: de.label === 'READ' ? '#5bd3a7' : '#da7e62',
      });
    }
  }

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edgeSvg = edges
    .map((e) => {
      const a = byId.get(e.from);
      const b = byId.get(e.to);
      if (!a || !b) return '';
      const x1 = a.x + 210;
      const y1 = a.y + 32;
      const x2 = b.x;
      const y2 = b.y + 32;
      const dx = Math.max(45, Math.abs(x2 - x1) * 0.45);
      return `<path d="M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}" fill="none" stroke="${e.color}" stroke-opacity="0.7" stroke-width="2" ${
        e.dashed ? 'stroke-dasharray="5 4"' : ''
      } marker-end="url(#arrow)" />`;
    })
    .join('\n');

  const nodeSvg = nodes
    .map(
      (n) => `<g transform="translate(${n.x}, ${n.y})">
        <rect width="210" height="64" rx="12" fill="#1c1712" stroke="${n.color}" stroke-width="1.8" />
        <text x="14" y="27" fill="#f8fafc" font-size="13" font-weight="700" font-family="system-ui, sans-serif">${escapeXml(
          n.label
        )}</text>
        <text x="14" y="47" fill="#dec3a1" font-size="10.5" font-family="monospace">${escapeXml(
          n.sub.slice(0, 31)
        )}</text>
      </g>`
    )
    .join('\n');

  const legendSvg = includeLegend
    ? `<g transform="translate(40, 566)">
        <rect width="1020" height="36" rx="8" fill="#14110e" stroke="#8a6231" />
        <circle cx="24" cy="18" r="5" fill="#5bd3a7" /><text x="36" y="22" fill="#ead8c3" font-size="11" font-family="sans-serif">Presentation</text>
        <circle cx="150" cy="18" r="5" fill="#ead8c2" /><text x="162" y="22" fill="#ead8c3" font-size="11" font-family="sans-serif">Business</text>
        <circle cx="260" cy="18" r="5" fill="#31b786" /><text x="272" y="22" fill="#ead8c3" font-size="11" font-family="sans-serif">Data / Read</text>
        <circle cx="380" cy="18" r="5" fill="#c99546" /><text x="392" y="22" fill="#ead8c3" font-size="11" font-family="sans-serif">External</text>
        <circle cx="485" cy="18" r="5" fill="#da7e62" /><text x="497" y="22" fill="#ead8c3" font-size="11" font-family="sans-serif">Write / Unresolved</text>
      </g>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1100 620" width="1100" height="620" style="width:100%;height:auto;display:block">
  <defs>
    <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 0 L 10 5 L 0 10 z" fill="#dec3a1" />
    </marker>
  </defs>
  <rect width="1100" height="620" fill="#0f0d0a" />
  <text x="40" y="38" fill="#f8fafc" font-size="18" font-weight="700" font-family="system-ui, sans-serif">CODEMAP · ${escapeXml(
    graph.projectName
  )} (${viewKind.toUpperCase()})</text>
  <text x="40" y="56" fill="#c6965c" font-size="11" font-family="monospace">${graph.stats.moduleCount} modules · ${
    graph.stats.functionCount
  } functions · ${graph.stats.confirmedEdges} confirmed · ${graph.stats.unresolvedEdges} unresolved</text>
  ${edgeSvg}
  ${nodeSvg}
  ${legendSvg}
</svg>`;
}

function buildStandaloneInteractiveHtml(
  graph: CodeGraph,
  svgMarkup: string,
  includeDetails: boolean
): string {
  const rows = [...graph.callEdges, ...graph.dataEdges]
    .slice(0, 60)
    .map(
      (e) => `<tr>
        <td>${escapeXml(e.kind)}</td>
        <td><code>${escapeXml(e.fromFunction || e.fromModule || e.from)}</code></td>
        <td><code>${escapeXml(e.toFunction || e.toModule || e.to)}</code></td>
        <td>${escapeXml(e.certainty)}</td>
        <td><code>${escapeXml(e.file)}:${e.line}</code></td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>CODEMAP Report — ${escapeXml(graph.projectName)}</title>
<style>
  body { background:#0f0d0a; color:#f1f5f9; font-family:system-ui,sans-serif; margin:0; padding:32px; }
  .card { background:#171410; border:1px solid rgba(234, 216, 194, .25); border-radius:14px; padding:20px; margin-bottom:24px; }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th, td { text-align:left; padding:10px; border-bottom:1px solid rgba(222, 195, 161, .15); }
  th { color:#5bd3a7; font-size:11px; text-transform:uppercase; }
  code { color:#ead8c3; }
  input { background:#120f0c; border:1px solid #8a6231; color:#ffffff; padding:8px 12px; border-radius:8px; width:280px; margin-bottom:12px; }
</style>
</head>
<body>
  <h1>CODEMAP Architecture Review — ${escapeXml(graph.projectName)}</h1>
  <p>${escapeXml(graph.description)}</p>
  <div class="card">${svgMarkup}</div>
  ${
    includeDetails
      ? `<div class="card">
          <h2>Extracted Dependencies &amp; Provenance</h2>
          <input id="filter" placeholder="Filter by symbol or file..." oninput="filterRows(this.value)" />
          <table><thead><tr><th>Kind</th><th>Source</th><th>Target</th><th>Certainty</th><th>Provenance</th></tr></thead>
          <tbody id="tbody">${rows}</tbody></table>
        </div>`
      : ''
  }
  <script>
    function filterRows(q) {
      q = q.toLowerCase();
      document.querySelectorAll('#tbody tr').forEach(function(tr) {
        tr.style.display = tr.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
    }
  </script>
</body>
</html>`;
}
