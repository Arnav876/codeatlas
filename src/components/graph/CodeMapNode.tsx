import {
  Database,
  Globe,
  Layers,
  AlertTriangle,
  Cpu,
  Code2,
  ArrowUpRight,
} from 'lucide-react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { ArchLayer, Certainty } from '../../engine/types';

export interface CodeNodeData extends Record<string, unknown> {
  label: string;
  sublabel: string;
  layer: ArchLayer;
  badge?: string;
  file?: string;
  line?: number;
  fnCount?: number;
  selected?: boolean;
  highlighted?: boolean;
  certainty?: Certainty;
  kind?: 'module' | 'function' | 'store' | 'external' | 'unresolved';
}

const LAYER_STYLES: Record<
  ArchLayer,
  { border: string; bg: string; badge: string; dot: string; iconBg: string }
> = {
  presentation: {
    border: 'border-cyan-400/45',
    bg: 'bg-[#1c1712]/95',
    badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/30',
    dot: 'bg-cyan-400',
    iconBg: 'bg-cyan-500/15 text-cyan-300',
  },
  business: {
    border: 'border-indigo-400/50',
    bg: 'bg-[#2b231c]/95',
    badge: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/30',
    dot: 'bg-indigo-400',
    iconBg: 'bg-indigo-500/20 text-indigo-300',
  },
  data: {
    border: 'border-emerald-400/45',
    bg: 'bg-[#1e1914]/95',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
    dot: 'bg-emerald-400',
    iconBg: 'bg-emerald-500/15 text-emerald-300',
  },
  external: {
    border: 'border-amber-400/45',
    bg: 'bg-[#231c17]/95',
    badge: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
    dot: 'bg-amber-400',
    iconBg: 'bg-amber-500/15 text-amber-300',
  },
};

export function CodeMapNode({ data }: NodeProps) {
  const d = data as CodeNodeData;
  const isUnresolved = d.kind === 'unresolved' || d.certainty === 'unresolved';
  const style = LAYER_STYLES[d.layer || 'business'];

  const Icon = isUnresolved
    ? AlertTriangle
    : d.kind === 'store'
      ? Database
      : d.layer === 'external'
        ? Globe
        : d.kind === 'function'
          ? Code2
          : d.layer === 'business'
            ? Cpu
            : Layers;

  return (
    <div
      className={`min-w-[205px] max-w-[260px] rounded-xl border px-3.5 py-2.5 shadow-xl backdrop-blur-md transition-all duration-150 ${
        isUnresolved
          ? 'border-dashed border-[#da7e62]/80 bg-[#271915]/95'
          : `${style.bg} ${style.border}`
      } ${
        d.selected
          ? 'ring-2 ring-[#63e6be] shadow-[0_0_25px_rgba(99,230,190,0.35)]'
          : d.highlighted
            ? 'ring-2 ring-cyan-400 shadow-[0_0_22px_rgba(99,230,190,0.28)]'
            : 'hover:border-indigo-300/70'
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!w-2.5 !h-2.5 !bg-indigo-400 !border-2 !border-[#12100e]"
      />
      <Handle
        type="target"
        position={Position.Top}
        id="top"
        className="!w-2 !h-2 !bg-indigo-400/80 !border !border-[#12100e]"
      />

      <div className="flex items-start gap-2.5">
        <div
          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
            isUnresolved ? 'bg-[#da7e62]/20 text-[#da7e62]' : style.iconBg
          }`}
        >
          <Icon className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1.5">
            <span className="truncate text-[13px] font-semibold tracking-tight text-white">
              {d.label}
            </span>
            {d.file && (
              <ArrowUpRight className="h-3 w-3 shrink-0 text-slate-400 opacity-70" />
            )}
          </div>
          <p className="truncate font-mono text-[11px] text-slate-400 mt-0.5">{d.sublabel}</p>
        </div>
      </div>

      <div className="mt-2 flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider ${
            isUnresolved
              ? 'border-[#da7e62]/40 bg-[#da7e62]/15 text-[#e0927b]'
              : style.badge
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isUnresolved ? 'bg-[#da7e62]' : style.dot
            }`}
          />
          {d.badge || d.layer}
        </span>

        {typeof d.fnCount === 'number' && (
          <span className="font-mono text-[10px] text-slate-400">
            {d.fnCount} fn{d.fnCount === 1 ? '' : 's'}
          </span>
        )}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!w-2.5 !h-2.5 !bg-cyan-400 !border-2 !border-[#12100e]"
      />
      <Handle
        type="source"
        position={Position.Bottom}
        id="bottom"
        className="!w-2 !h-2 !bg-cyan-400/80 !border !border-[#12100e]"
      />
    </div>
  );
}

export const graphNodeTypes = {
  codeMapNode: CodeMapNode,
};
