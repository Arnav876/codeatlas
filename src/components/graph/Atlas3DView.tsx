import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Dices, Moon, Sun, Zap } from 'lucide-react';
import type { ArchLayer, CodeGraph } from '../../engine/types';
import { normalizeQuery } from '../../engine/insights';
import { buildAtlasLayout, ATLAS_LAYER_ORDER } from './atlas3dLayout';
import { STACK_LAYER_COLORS } from './LayerStackView';

/**
 * Atlas3DView — architecture as a 3D terrain map (original implementation,
 * mechanism inspired by isometric product scenes): one ground strip per
 * architecture layer, modules/stores as glass blocks standing on their
 * strip, curved light-lines for real import/call/data edges with pulses
 * travelling along them. Fixed isometric camera with gentle intro settle,
 * drag to orbit a little, scroll to zoom. Hover traces connections,
 * click inspects. Dark / neon / light rendering modes.
 */

type Mode = 'dark' | 'neon' | 'light';
const LAYER_TITLES: Record<ArchLayer, string> = {
  presentation: 'Presentation', business: 'Business Logic', data: 'Data', external: 'External',
};
const MODE_BG: Record<Mode, string> = { dark: '#0d0b09', neon: '#050505', light: '#f3eadd' };

interface Props {
  graph: CodeGraph;
  visibleLayers: Record<ArchLayer, boolean>;
  hideUtilityNoise: boolean;
  searchQuery: string;
  selectedNodeId: string | null;
  onSelect: (id: string) => void;
}

export function Atlas3DView({ graph, visibleLayers, hideUtilityNoise, searchQuery, selectedNodeId, onSelect }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const labelLayerRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode>('dark');
  const [hoverId, setHoverId] = useState<string | null>(null);
  const stateRef = useRef({ hoverId, selectedNodeId, searchQuery, mode, focusId: null as string | null });
  stateRef.current = { hoverId, selectedNodeId, searchQuery, mode, focusId: stateRef.current.focusId };
  const layout = useMemo(
    () => buildAtlasLayout(graph, visibleLayers, hideUtilityNoise),
    [graph, visibleLayers, hideUtilityNoise],
  );
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const neighbours = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const e of layout.edges) {
      if (!map.has(e.from)) map.set(e.from, new Set());
      if (!map.has(e.to)) map.set(e.to, new Set());
      map.get(e.from)!.add(e.to);
      map.get(e.to)!.add(e.from);
    }
    return map;
  }, [layout]);

  useEffect(() => {
    const mount = mountRef.current;
    const labelLayer = labelLayerRef.current;
    if (!mount || !labelLayer) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const { nodes, edges } = layoutRef.current;
    const layers = ATLAS_LAYER_ORDER.filter((l) => visibleLayers[l]);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mount.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.cursor = 'grab';

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x0d0b09, 34, 62);
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 120);

    const ambient = new THREE.AmbientLight(0xfff2e0, 0.75);
    scene.add(ambient);
    const sun = new THREE.DirectionalLight(0xffe3c0, 2.1);
    sun.position.set(10, 18, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -16; sun.shadow.camera.right = 16;
    sun.shadow.camera.top = 16; sun.shadow.camera.bottom = -16;
    scene.add(sun);
    const rim = new THREE.PointLight(0x63e6be, 18, 40);
    rim.position.set(-12, 7, -8);
    scene.add(rim);

    const disposables: { dispose: () => void }[] = [];
    const track = <T extends { dispose: () => void }>(x: T): T => { disposables.push(x); return x; };

    // terrain strips
    const stripMats: THREE.MeshStandardMaterial[] = [];
    layers.forEach((layer, li) => {
      const z = (li - (layers.length - 1) / 2) * 5.2;
      const geo = track(new THREE.BoxGeometry(21, 0.32, 4.5));
      const mat = track(new THREE.MeshStandardMaterial({
        color: new THREE.Color(STACK_LAYER_COLORS[layer]).multiplyScalar(0.32),
        roughness: 0.55, metalness: 0.12, transparent: true, opacity: 0.92,
      }));
      stripMats.push(mat);
      const strip = new THREE.Mesh(geo, mat);
      strip.position.set(0, -0.16, z);
      strip.receiveShadow = true;
      scene.add(strip);
      const edgeGeo = track(new THREE.EdgesGeometry(geo));
      const edgeMat = track(new THREE.LineBasicMaterial({ color: STACK_LAYER_COLORS[layer], transparent: true, opacity: 0.55 }));
      const outline = new THREE.LineSegments(edgeGeo, edgeMat);
      outline.position.copy(strip.position);
      scene.add(outline);
      // grid ticks on strip
      const grid = new THREE.GridHelper(20.6, 22, new THREE.Color(STACK_LAYER_COLORS[layer]), new THREE.Color(STACK_LAYER_COLORS[layer]));
      (grid.material as THREE.Material).transparent = true;
      (grid.material as THREE.Material).opacity = 0.1;
      grid.scale.z = 4.4 / 20.6;
      grid.position.set(0, 0.02, z);
      scene.add(grid);
      disposables.push(grid.geometry, grid.material as THREE.Material);
    });

    // nodes as glass blocks
    interface NodeObj { id: string; mesh: THREE.Mesh; mat: THREE.MeshPhysicalMaterial; baseY: number; label: HTMLDivElement; ring: THREE.Mesh }
    const nodeObjs: NodeObj[] = [];
    const nodeById = new Map<string, NodeObj>();
    labelLayer.innerHTML = '';
    for (const n of nodes) {
      const h = 0.7 + Math.min(1.5, n.weight * 0.14);
      const geo = track(new THREE.BoxGeometry(n.kind === 'store' ? 1.25 : 1.05, h, 1.05));
      const mat = track(new THREE.MeshPhysicalMaterial({
        color: STACK_LAYER_COLORS[n.layer], roughness: 0.22, metalness: 0.05,
        transparent: true, opacity: 0.88, emissive: STACK_LAYER_COLORS[n.layer], emissiveIntensity: 0.14,
      }));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(n.position[0], h / 2, n.position[2]);
      mesh.castShadow = true;
      mesh.userData.id = n.id;
      scene.add(mesh);
      const capGeo = track(new THREE.BoxGeometry(1.12, 0.07, 1.12));
      const capMat = track(new THREE.MeshStandardMaterial({ color: 0xf5e9dc, roughness: 0.35, transparent: true, opacity: 0.9 }));
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.set(n.position[0], h + 0.04, n.position[2]);
      scene.add(cap);
      const ringGeo = track(new THREE.RingGeometry(0.85, 0.98, 40));
      const ringMat = track(new THREE.MeshBasicMaterial({ color: 0x63e6be, transparent: true, opacity: 0, side: THREE.DoubleSide }));
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(n.position[0], 0.04, n.position[2]);
      scene.add(ring);
      const label = document.createElement('div');
      label.textContent = n.label;
      label.style.cssText = 'position:absolute;left:0;top:0;transform:translate(-50%,-100%);pointer-events:none;white-space:nowrap;font:500 10px ui-monospace,monospace;color:#f5e9dc;background:rgba(16,13,10,.72);border:1px solid rgba(230,195,165,.35);border-radius:6px;padding:1px 6px;will-change:transform,opacity';
      labelLayer.appendChild(label);
      const obj = { id: n.id, mesh, mat, baseY: h / 2, label, ring };
      nodeObjs.push(obj);
      nodeById.set(n.id, obj);
    }

    // edges as curved lines + travelling pulses
    interface EdgeObj { from: string; to: string; line: THREE.Line; mat: THREE.LineBasicMaterial; curve: THREE.QuadraticBezierCurve3; pulse: THREE.Mesh; speed: number; offset: number }
    const edgeObjs: EdgeObj[] = [];
    const pulseGeo = track(new THREE.SphereGeometry(0.09, 10, 10));
    for (const e of edges) {
      const a = nodeById.get(e.from); const b = nodeById.get(e.to);
      if (!a || !b) continue;
      const p0 = a.mesh.position.clone(); p0.y += 0.5;
      const p2 = b.mesh.position.clone(); p2.y += 0.5;
      const mid = p0.clone().add(p2).multiplyScalar(0.5);
      mid.y += 1.6 + p0.distanceTo(p2) * 0.16;
      const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2);
      const geo = track(new THREE.BufferGeometry().setFromPoints(curve.getPoints(36)));
      const color = e.certainty === 'unresolved' ? '#e0654f' : e.certainty === 'inferred' ? '#e8c39a' : '#9fd8c2';
      const mat = track(new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.42 }));
      const line = new THREE.Line(geo, mat);
      scene.add(line);
      const pulseMat = track(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 }));
      const pulse = new THREE.Mesh(pulseGeo, pulseMat);
      scene.add(pulse);
      edgeObjs.push({ from: e.from, to: e.to, line, mat, curve, pulse, speed: 0.12 + (e.id.length % 5) * 0.025, offset: (e.id.charCodeAt(0) % 10) / 10 });
    }

    // particles
    const pCount = 260;
    const pGeo = track(new THREE.BufferGeometry());
    const pPos = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      pPos[i * 3] = (Math.random() - 0.5) * 26;
      pPos[i * 3 + 1] = Math.random() * 7 + 0.4;
      pPos[i * 3 + 2] = (Math.random() - 0.5) * 22;
    }
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    const pMat = track(new THREE.PointsMaterial({ color: 0xe6c3a5, size: 0.055, transparent: true, opacity: 0.55 }));
    scene.add(new THREE.Points(pGeo, pMat));

    // camera control: gentle orbit + zoom, eased
    let yaw = 0.62, pitch = 0.72, dist = reduced ? 27 : 38;
    let tYaw = yaw, tPitch = pitch, tDist = 27;
    const target = new THREE.Vector3(0, 0.4, 0);
    const tTarget = target.clone();
    let dragging = false, moved = 0, lastX = 0, lastY = 0;
    const ray = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const pick = (ev: PointerEvent): string | null => {
      const r = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
      pointer.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
      ray.setFromCamera(pointer, camera);
      const hit = ray.intersectObjects(nodeObjs.map((o) => o.mesh), false)[0];
      return hit ? (hit.object.userData.id as string) : null;
    };
    const onDown = (ev: PointerEvent) => { dragging = true; moved = 0; lastX = ev.clientX; lastY = ev.clientY; renderer.domElement.style.cursor = 'grabbing'; };
    const onMove = (ev: PointerEvent) => {
      if (dragging) {
        const dx = ev.clientX - lastX, dy = ev.clientY - lastY;
        moved += Math.abs(dx) + Math.abs(dy);
        tYaw = THREE.MathUtils.clamp(tYaw - dx * 0.004, 0.05, 1.2);
        tPitch = THREE.MathUtils.clamp(tPitch + dy * 0.003, 0.38, 1.15);
        lastX = ev.clientX; lastY = ev.clientY;
      } else {
        const id = pick(ev);
        setHoverId((prev) => (prev === id ? prev : id));
        renderer.domElement.style.cursor = id ? 'pointer' : 'grab';
      }
    };
    const onUp = (ev: PointerEvent) => {
      dragging = false;
      renderer.domElement.style.cursor = 'grab';
      if (moved < 6) { const id = pick(ev); if (id) onSelectRef.current(id); }
    };
    const onWheel = (ev: WheelEvent) => { ev.preventDefault(); tDist = THREE.MathUtils.clamp(tDist + ev.deltaY * 0.02, 15, 42); };
    const onLeave = () => setHoverId(null);
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('pointerleave', onLeave);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    const resize = () => {
      const w = mount.clientWidth || 800, h = mount.clientHeight || 560;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(mount);

    let visible = true;
    const io = new IntersectionObserver((es) => { visible = es.some((e) => e.isIntersecting); }, { threshold: 0.05 });
    io.observe(mount);

    const clock = new THREE.Clock();
    let raf = 0;
    const v = new THREE.Vector3();
    const animate = () => {
      raf = requestAnimationFrame(animate);
      if (!visible) return;
      const t = clock.getElapsedTime();
      const st = stateRef.current;
      const focus = st.focusId ? nodeById.get(st.focusId) : undefined;
      if (focus) { tTarget.set(focus.mesh.position.x * 0.55, 0.6, focus.mesh.position.z * 0.55); tDist = Math.min(tDist, 21); }
      const ease = reduced ? 1 : 0.055;
      if (!reduced && !dragging && !st.hoverId) tYaw = 0.62 + Math.sin(t * 0.07) * 0.14;
      yaw += (tYaw - yaw) * ease; pitch += (tPitch - pitch) * ease; dist += (tDist - dist) * (reduced ? 1 : 0.04);
      target.lerp(tTarget, ease);
      camera.position.set(
        target.x + dist * Math.sin(yaw) * Math.cos(pitch - 0.35),
        target.y + dist * Math.sin(pitch),
        target.z + dist * Math.cos(yaw) * Math.cos(pitch - 0.35),
      );
      camera.lookAt(target);

      const active = st.hoverId ?? st.selectedNodeId;
      const q = normalizeQuery(st.searchQuery);
      const modeNow = st.mode;
      scene.background = new THREE.Color(MODE_BG[modeNow]);
      (scene.fog as THREE.Fog).color.set(MODE_BG[modeNow]);
      ambient.intensity = modeNow === 'light' ? 1.15 : modeNow === 'neon' ? 0.25 : 0.75;
      sun.intensity = modeNow === 'neon' ? 0.4 : 2.1;
      stripMats.forEach((m, i) => {
        const base = new THREE.Color(STACK_LAYER_COLORS[layers[i]]);
        m.color.copy(modeNow === 'light' ? base.clone().lerp(new THREE.Color('#ffffff'), 0.45) : base.clone().multiplyScalar(modeNow === 'neon' ? 0.12 : 0.32));
        m.wireframe = modeNow === 'neon';
      });

      for (const o of nodeObjs) {
        const node = nodes.find((n) => n.id === o.id)!;
        const isActive = o.id === active;
        const isNeighbour = active ? neighbours.get(active)?.has(o.id) : false;
        const dim = active && !isActive && !isNeighbour;
        const hit = q ? node.label.toLowerCase().includes(q) : false;
        const targetOpacity = dim ? 0.22 : 0.88;
        o.mat.opacity += (targetOpacity - o.mat.opacity) * 0.14;
        o.mat.emissiveIntensity = isActive || hit ? 0.85 : isNeighbour ? 0.45 : 0.14;
        o.mat.wireframe = modeNow === 'neon';
        const bob = reduced ? 0 : Math.sin(t * 1.3 + o.mesh.position.x) * 0.045;
        o.mesh.position.y += ((o.baseY + bob + (isActive ? 0.22 : 0)) - o.mesh.position.y) * 0.12;
        (o.ring.material as THREE.MeshBasicMaterial).opacity = isActive || hit ? 0.9 : 0;
        const s = 1 + (reduced ? 0 : Math.sin(t * 2.4) * 0.08);
        o.ring.scale.set(s, s, 1);
        // label projection
        v.copy(o.mesh.position); v.y += 1.15; v.project(camera);
        const w = mount.clientWidth, hgt = mount.clientHeight;
        const behind = v.z > 1;
        const crowded = nodes.length > 28 && !isActive && !isNeighbour && !hit;
        o.label.style.opacity = behind ? '0' : crowded ? '0.35' : dim ? '0.18' : '1';
        o.label.style.transform = `translate(${(v.x * 0.5 + 0.5) * w}px, ${(-v.y * 0.5 + 0.5) * hgt}px) translate(-50%,-100%)`;
        o.label.style.borderColor = isActive || hit ? 'rgba(99,230,190,.9)' : 'rgba(230,195,165,.35)';
        o.label.style.color = modeNow === 'light' ? '#2a1e12' : '#f5e9dc';
      }
      for (const e of edgeObjs) {
        const lit = active ? e.from === active || e.to === active : false;
        const targetO = active ? (lit ? 0.95 : 0.07) : 0.42;
        e.mat.opacity += (targetO - e.mat.opacity) * 0.14;
        const u = reduced ? 0.5 : (t * e.speed + e.offset) % 1;
        e.pulse.position.copy(e.curve.getPoint(u));
        (e.pulse.material as THREE.MeshBasicMaterial).opacity = active && !lit ? 0.08 : 0.95;
        e.pulse.visible = modeNow !== 'light' || lit;
      }
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect(); io.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('pointerleave', onLeave);
      renderer.domElement.removeEventListener('wheel', onWheel);
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      mount.removeChild(renderer.domElement);
      labelLayer.innerHTML = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, visibleLayers]);

  const activeNode = layout.nodes.find((n) => n.id === (hoverId ?? selectedNodeId));
  const randomFocus = () => {
    if (!layout.nodes.length) return;
    const n = layout.nodes[Math.floor(Math.random() * layout.nodes.length)];
    stateRef.current.focusId = n.id;
    onSelect(n.id);
  };

  return (
    <div className="relative h-full min-h-[560px] w-full overflow-hidden" style={{ background: MODE_BG[mode] }}>
      <div ref={mountRef} className="absolute inset-0" aria-label="3D architecture terrain. Drag to orbit, scroll to zoom, click a module to inspect." />
      <div ref={labelLayerRef} className="pointer-events-none absolute inset-0 overflow-hidden" />
      {/* HUD */}
      <div className="pointer-events-none absolute left-4 top-12 z-10 font-mono text-[10px] uppercase tracking-[0.22em] text-[#e6c3a5]/80">
        3D Atlas · {graph.projectName}
        <div className="mt-1 normal-case tracking-normal text-slate-400">
          {layout.nodes.length} modules · {layout.edges.length} connections
          {layout.hiddenCount > 0 ? ` · +${layout.hiddenCount} hidden (cap)` : ''}
          {layout.truncatedEdges > 0 ? ` · +${layout.truncatedEdges} edges capped` : ''}
        </div>
      </div>
      <div className="absolute right-4 top-12 z-10 flex gap-1.5">
        {([['dark', Moon], ['neon', Zap], ['light', Sun]] as const).map(([m, Icon]) => (
          <button key={m} onClick={() => setMode(m)} aria-label={`${m} mode`} title={`${m} mode`}
            className={`rounded-full border p-2 backdrop-blur transition cursor-pointer ${mode === m ? 'border-emerald-300/60 bg-emerald-400/15 text-[#a7ecc9]' : 'border-[#e6c3a5]/30 bg-black/40 text-[#e6c3a5] hover:bg-black/60'}`}>
            <Icon className="h-3.5 w-3.5" />
          </button>
        ))}
        <button onClick={randomFocus} aria-label="Random module" title="Surprise me — random module"
          className="rounded-full border border-[#e6c3a5]/30 bg-black/40 p-2 text-[#e6c3a5] backdrop-blur transition hover:bg-black/60 cursor-pointer">
          <Dices className="h-3.5 w-3.5" />
        </button>
      </div>
      {/* legend */}
      <div className="pointer-events-none absolute bottom-14 left-4 z-10 flex flex-wrap gap-2">
        {ATLAS_LAYER_ORDER.filter((l) => visibleLayers[l]).map((l) => (
          <span key={l} className="flex items-center gap-1.5 rounded-full border border-white/10 bg-black/45 px-2.5 py-1 font-mono text-[10px] text-[#f3ead9] backdrop-blur">
            <span className="h-2 w-2 rounded-sm" style={{ background: STACK_LAYER_COLORS[l] }} />{LAYER_TITLES[l]}
          </span>
        ))}
        <span className="rounded-full border border-white/10 bg-black/45 px-2.5 py-1 font-mono text-[10px] text-[#d8c6ab] backdrop-blur">
          drag orbit · scroll zoom · click inspect
        </span>
      </div>
      {/* bounding-box style tag */}
      {activeNode && (
        <div className="pointer-events-none absolute bottom-14 right-4 z-10 rounded-lg border border-emerald-300/50 bg-black/60 px-3 py-2 font-mono text-[11px] text-[#a7ecc9] backdrop-blur">
          {activeNode.label.toUpperCase()} · {LAYER_TITLES[activeNode.layer]}
          <div className="text-[10px] text-slate-400">{activeNode.sub} · {activeNode.weight} {activeNode.kind === 'store' ? (activeNode.weight === 1 ? 'operation' : 'operations') : activeNode.weight === 1 ? 'function' : 'functions'}</div>
        </div>
      )}
      {/* keyboard-accessible module list */}
      <div className="absolute inset-x-0 bottom-0 z-10 flex gap-1.5 overflow-x-auto bg-gradient-to-t from-black/70 to-transparent px-4 pb-2.5 pt-6">
        {layout.nodes.map((n) => (
          <button key={n.id} onClick={() => { stateRef.current.focusId = n.id; onSelect(n.id); }}
            onMouseEnter={() => setHoverId(n.id)} onMouseLeave={() => setHoverId(null)}
            onFocus={() => setHoverId(n.id)} onBlur={() => setHoverId(null)}
            className={`shrink-0 rounded-full border px-2.5 py-1 font-mono text-[10px] transition cursor-pointer ${selectedNodeId === n.id ? 'border-emerald-300/70 bg-emerald-400/15 text-[#a7ecc9]' : 'border-[#e6c3a5]/25 bg-black/40 text-[#ede7dc] hover:border-[#e6c3a5]/60'}`}>
            {n.label}
          </button>
        ))}
      </div>
    </div>
  );
}
