import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { prefersReducedMotion } from '../../motion/lenis';

interface Keycap3DProps {
  label?: string;
  onActivate?: () => void;
  className?: string;
}

/**
 * Procedural Three.js 3D keycap built strictly from BufferGeometry with
 * RoomEnvironment lighting and on-demand rendering (no continuous RAF loop).
 */
export function Keycap3D({
  label = '</>',
  onActivate,
  className = '',
}: Keycap3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);

  const stateRef = useRef({
    targetY: 0,
    currentY: 0,
    targetRotX: 0.48,
    currentRotX: 0.48,
    targetRotY: -0.35,
    currentRotY: -0.35,
    renderPending: false,
  });

  const triggerRenderRef = useRef<() => void>(() => {});

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const width = el.clientWidth || 160;
    const height = el.clientHeight || 160;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 100);
    camera.position.set(0, 1.4, 4.1);
    camera.lookAt(0, 0, 0);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();

    const dirLight = new THREE.DirectionalLight(0xa5b4fc, 1.4);
    dirLight.position.set(3, 5, 4);
    scene.add(dirLight);

    const rimLight = new THREE.DirectionalLight(0xff5a3d, 0.9);
    rimLight.position.set(-4, 2, -2);
    scene.add(rimLight);

    // Build procedural tapered keycap BufferGeometry (no external .glb)
    const capGroup = new THREE.Group();
    scene.add(capGroup);

    const baseGeom = buildTaperedKeycapGeometry(1.55, 1.15, 0.72, 1.55, 1.15);
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x161f3b,
      roughness: 0.28,
      metalness: 0.35,
    });
    const capMesh = new THREE.Mesh(baseGeom, baseMat);
    capGroup.add(capMesh);

    // Top dish accent plate via procedural BufferGeometry
    const topGeom = buildTaperedKeycapGeometry(1.12, 1.06, 0.08, 1.12, 1.06);
    const topMat = new THREE.MeshStandardMaterial({
      color: 0x6366f1,
      roughness: 0.22,
      metalness: 0.45,
      emissive: 0x1e1b4b,
      emissiveIntensity: 0.45,
    });
    const topMesh = new THREE.Mesh(topGeom, topMat);
    topMesh.position.y = 0.38;
    capGroup.add(topMesh);

    // Housing bezel under keycap
    const bezelGeom = new THREE.BoxGeometry(1.9, 0.24, 1.9);
    const bezelMat = new THREE.MeshStandardMaterial({
      color: 0x0b0f1e,
      roughness: 0.55,
      metalness: 0.2,
    });
    const bezelMesh = new THREE.Mesh(bezelGeom, bezelMat);
    bezelMesh.position.y = -0.44;
    scene.add(bezelMesh);

    const renderFrame = () => {
      stateRef.current.renderPending = false;
      const st = stateRef.current;

      if (prefersReducedMotion()) {
        st.currentY = st.targetY;
        st.currentRotX = st.targetRotX;
        st.currentRotY = st.targetRotY;
      } else {
        st.currentY += (st.targetY - st.currentY) * 0.22;
        st.currentRotX += (st.targetRotX - st.currentRotX) * 0.16;
        st.currentRotY += (st.targetRotY - st.currentRotY) * 0.16;
      }

      capGroup.position.y = st.currentY;
      scene.rotation.x = st.currentRotX;
      scene.rotation.y = st.currentRotY;
      renderer.render(scene, camera);

      const settled =
        Math.abs(st.targetY - st.currentY) < 0.002 &&
        Math.abs(st.targetRotX - st.currentRotX) < 0.002 &&
        Math.abs(st.targetRotY - st.currentRotY) < 0.002;

      if (!settled) {
        st.renderPending = true;
        requestAnimationFrame(renderFrame);
      }
    };

    const requestRender = () => {
      if (!stateRef.current.renderPending) {
        stateRef.current.renderPending = true;
        requestAnimationFrame(renderFrame);
      }
    };

    triggerRenderRef.current = requestRender;
    requestRender();

    const onResize = () => {
      if (!el) return;
      const w = el.clientWidth || 160;
      const h = el.clientHeight || 160;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };

    const observer = new ResizeObserver(onResize);
    observer.observe(el);

    return () => {
      observer.disconnect();
      baseGeom.dispose();
      baseMat.dispose();
      topGeom.dispose();
      topMat.dispose();
      bezelGeom.dispose();
      bezelMat.dispose();
      envTarget.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, []);

  useEffect(() => {
    const st = stateRef.current;
    if (pressed) {
      st.targetY = -0.18;
    } else if (hovered) {
      st.targetY = -0.06;
    } else {
      st.targetY = 0;
    }
    triggerRenderRef.current();
  }, [hovered, pressed]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    stateRef.current.targetRotY = -0.35 + nx * 0.25;
    stateRef.current.targetRotX = 0.48 + ny * 0.16;
    triggerRenderRef.current();
  };

  return (
    <div
      className={`relative select-none cursor-pointer group ${className}`}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => {
        setHovered(false);
        setPressed(false);
        stateRef.current.targetRotX = 0.48;
        stateRef.current.targetRotY = -0.35;
        triggerRenderRef.current();
      }}
      onPointerMove={handlePointerMove}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => {
        setPressed(false);
        onActivate?.();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setPressed(true);
          onActivate?.();
        }
      }}
      onKeyUp={() => setPressed(false)}
      role="button"
      tabIndex={0}
      aria-label={`Interactive 3D keycap ${label}`}
      title="Click to jump into the live workspace"
    >
      <div ref={containerRef} className="w-full h-full" />
      <span
        className={`pointer-events-none absolute inset-0 flex items-center justify-center font-mono text-xs font-semibold tracking-wider text-white/90 transition-transform duration-150 ${
          pressed ? 'translate-y-1.5 scale-95' : hovered ? 'translate-y-0.5' : '-translate-y-1'
        }`}
      >
        {label}
      </span>
    </div>
  );
}

/**
 * Procedural frustum-shaped keycap BufferGeometry with flat normals.
 */
function buildTaperedKeycapGeometry(
  bottomW: number,
  topW: number,
  height: number,
  bottomD: number,
  topD: number
): THREE.BufferGeometry {
  const bw = bottomW / 2;
  const tw = topW / 2;
  const bd = bottomD / 2;
  const td = topD / 2;
  const h = height / 2;

  // 8 corners of tapered keycap frustum
  const v = [
    [-bw, -h, bd],  // 0 front-left-bottom
    [bw, -h, bd],   // 1 front-right-bottom
    [bw, -h, -bd],  // 2 back-right-bottom
    [-bw, -h, -bd], // 3 back-left-bottom
    [-tw, h, td],   // 4 front-left-top
    [tw, h, td],    // 5 front-right-top
    [tw, h, -td],   // 6 back-right-top
    [-tw, h, -td],  // 7 back-left-top
  ];

  const quads = [
    [4, 5, 6, 7], // top
    [0, 1, 5, 4], // front
    [1, 2, 6, 5], // right
    [2, 3, 7, 6], // back
    [3, 0, 4, 7], // left
    [3, 2, 1, 0], // bottom
  ];

  const positions: number[] = [];
  for (const [a, b, c, d] of quads) {
    positions.push(...v[a], ...v[b], ...v[c], ...v[a], ...v[c], ...v[d]);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}
