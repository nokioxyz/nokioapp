// The fixed WebGL stage behind the landing page. A particle human that follows the pointer,
// and whose state (reveal, camera distance, dispersal, morph into the abstract core) is driven
// by how far the reader has scrolled through sections marked with data-scene.
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { buildField, type Field } from './headField';

export type SceneState = { reveal: number; camZ: number; camY: number; disperse: number; morph: number; x: number; dim: number; spin: number };
export const SCENES: Record<string, Partial<SceneState>> = {
  hero:         { reveal: 1, camZ: 7.4, camY: 0.05, disperse: 0, morph: 0, x: 0, dim: 1, spin: 0 },
  intro:        { reveal: 1, camZ: 3.7, camY: 0.5, disperse: 0, morph: 0, x: 0.55, dim: 1.2, spin: 0 },
  capabilities: { reveal: 1, camZ: 6.2, camY: 0.1, disperse: 0.95, morph: 0.35, x: 0, dim: 0.5, spin: 0.4 },
  workflow:     { reveal: 1, camZ: 8, camY: -0.2, disperse: 0.08, morph: 1, x: 2.4, dim: 0.55, spin: 1 },
  agents:       { reveal: 1, camZ: 8, camY: -0.2, disperse: 0.05, morph: 1, x: -2.4, dim: 0.5, spin: 1.6 },
  compute:      { reveal: 1, camZ: 8.4, camY: -0.2, disperse: 0.2, morph: 1, x: 2.4, dim: 0.45, spin: 2.2 },
  token:        { reveal: 1, camZ: 9, camY: 0, disperse: 0.5, morph: 0.85, x: 0, dim: 0.32, spin: 2.8 },
  pricing:      { reveal: 1, camZ: 9, camY: 0, disperse: 0.7, morph: 0.7, x: 0, dim: 0.28, spin: 3.2 },
  identity:     { reveal: 1, camZ: 7.8, camY: -0.75, disperse: 0, morph: 0, x: 0, dim: 1.2, spin: 0 },
};
const KEYS: (keyof SceneState)[] = ['reveal', 'camZ', 'camY', 'disperse', 'morph', 'x', 'dim', 'spin'];

const vertex = /* glsl */ `
uniform float uTime, uReveal, uDisperse, uMorph, uSize, uPixelRatio, uDim, uMouseStrength, uHalo;
uniform vec3 uMouse;
attribute vec3 aTarget;
attribute vec3 aNormal;
attribute vec4 aRand;
varying vec3 vColor;
varying float vAlpha;

vec3 drift(vec3 p, float t, float ph) {
  return vec3(sin(t * 0.7 + ph * 6.283 + p.y * 2.1), cos(t * 0.6 + ph * 4.0 + p.z * 1.7), sin(t * 0.5 + ph * 5.0 + p.x * 1.9));
}

void main() {
  float m = smoothstep(0.0, 1.0, clamp(uMorph * 1.25 - aRand.y * 0.25, 0.0, 1.0));
  vec3 p = mix(position, aTarget, m);
  vec3 dir = normalize(position * vec3(1.0, 0.6, 1.0) + (aRand.xyz - 0.5) * 1.6);
  p += dir * uDisperse * (0.5 + aRand.y * 3.2);
  p += drift(p, uTime, aRand.y) * (0.005 + uDisperse * 0.09 + m * 0.035);

  // Pointer: particles near the cursor part and lift, then spring back (inertia is on the CPU side).
  vec3 toM = p - uMouse;
  float dist = length(toM.xy);
  float f = smoothstep(0.85, 0.0, dist) * uMouseStrength;
  p.xy += normalize(toM.xy + 1e-4) * f * 0.32;
  p.z += f * 0.22;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float size = uSize * (0.3 + aRand.x * aRand.x * 1.5);
  gl_PointSize = size * uPixelRatio * (1.0 + uHalo * 2.6) / -mv.z;

  vec3 n = normalize(normalMatrix * aNormal);
  float key = max(dot(n, normalize(vec3(0.35, 0.55, 1.0))), 0.0);
  float rim = pow(1.0 - abs(n.z), 2.2);
  float bodyFade = smoothstep(-2.75, -1.6, position.y);

  // Emerging from darkness: particles light up in a random order as uReveal rises.
  float reveal = smoothstep(aRand.y - 0.12, aRand.y + 0.02, uReveal * 1.14 - 0.02);

  vec3 purple = vec3(0.608, 0.361, 1.0);
  vec3 violet = vec3(0.71, 0.541, 1.0);
  vec3 lavender = vec3(0.839, 0.761, 1.0);
  vec3 white = vec3(0.96, 0.96, 0.97);
  vec3 col = mix(purple, violet, aRand.z);
  col = mix(col, lavender, key * 0.55);
  col = mix(col, white, pow(key, 7.0) * 0.75 + rim * 0.12);
  col = mix(col, vec3(0.914, 1.0, 0.333), aRand.w);
  vColor = col * (0.24 + key * 1.05 + rim * 0.6) * uDim;
  vAlpha = reveal * mix(bodyFade, 1.0, m) * (0.22 + 0.8 * key + rim * 0.35 + aRand.w) * (1.0 - uDisperse * 0.35);
}`;

const fragment = /* glsl */ `
uniform float uHalo;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = uHalo > 0.5 ? pow(smoothstep(0.5, 0.0, d), 2.6) * 0.1 : pow(smoothstep(0.5, 0.0, d), 1.7);
  gl_FragColor = vec4(vColor, a * vAlpha);
}`;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => t * t * (3 - 2 * t);

function webglOK() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}

/** Still fallback: the same figure, drawn once as dots on a 2D canvas. */
function drawStill(canvas: HTMLCanvasElement, field: Field) {
  const ctx = canvas.getContext('2d'); if (!ctx) return;
  const w = canvas.width = canvas.clientWidth * devicePixelRatio, h = canvas.height = canvas.clientHeight * devicePixelRatio;
  ctx.fillStyle = '#08080D'; ctx.fillRect(0, 0, w, h);
  const s = Math.min(w, h) / 4.6;
  for (let i = 0; i < field.count; i++) {
    const x = field.positions[i * 3], y = field.positions[i * 3 + 1], z = field.positions[i * 3 + 2];
    const nz = field.normals[i * 3 + 2];
    const a = Math.max(0.08, nz) * 0.8;
    ctx.fillStyle = `rgba(181,138,255,${a})`;
    ctx.fillRect(w / 2 + x * s * (1 + z * 0.05), h * 0.42 - (y - 0.1) * s, 1.4 * devicePixelRatio, 1.4 * devicePixelRatio);
  }
}

export default function ParticleHuman() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const mobile = matchMedia('(max-width: 760px)').matches;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const field = buildField(mobile ? 14000 : 30000);
    if (!webglOK()) { drawStill(canvas, field); return; }

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    const dpr = Math.min(devicePixelRatio, mobile ? 1.5 : 2);
    renderer.setPixelRatio(dpr);
    // Shader colours are written as display values, so the clear colour is set to match.
    renderer.setClearColor(0x08080d, 1);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    camera.position.set(0, 0, 7.4);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(field.positions, 3));
    geo.setAttribute('aNormal', new THREE.BufferAttribute(field.normals, 3));
    geo.setAttribute('aTarget', new THREE.BufferAttribute(field.targets, 3));
    geo.setAttribute('aRand', new THREE.BufferAttribute(field.rand, 4));
    const uniforms = {
      uTime: { value: 0 }, uReveal: { value: 0 }, uDisperse: { value: 0 }, uMorph: { value: 0 }, uDim: { value: 1 },
      uSize: { value: mobile ? 15 : 17 }, uPixelRatio: { value: dpr }, uHalo: { value: 0 }, uMouse: { value: new THREE.Vector3(9, 9, 0) }, uMouseStrength: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const points = new THREE.Points(geo, mat);
    const group = new THREE.Group();
    group.add(points);
    scene.add(group);

    // Ambient dust for depth.
    const dustN = mobile ? 500 : 1400;
    const dust = new Float32Array(dustN * 3);
    for (let i = 0; i < dustN; i++) { dust[i * 3] = (Math.random() - 0.5) * 22; dust[i * 3 + 1] = (Math.random() - 0.5) * 14; dust[i * 3 + 2] = -Math.random() * 12 + 2; }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dust, 3));
    const dustMat = new THREE.PointsMaterial({ color: 0x6f4fb8, size: 0.025, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
    const dustPts = new THREE.Points(dustGeo, dustMat);
    scene.add(dustPts);

    // Glow: the same points drawn again, larger and faint, instead of a bloom pass.
    const haloMat = new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms: { ...uniforms, uHalo: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    group.add(new THREE.Points(geo, haloMat));

    // Trails: each frame paints a translucent background-coloured quad over the previous one.
    const fadeMat = new THREE.ShaderMaterial({
      uniforms: { uFade: { value: reduced ? 1 : 0.42 } },
      vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform float uFade; void main(){ gl_FragColor = vec4(8.0/255.0, 8.0/255.0, 13.0/255.0, uFade); }',
      transparent: true, depthTest: false, depthWrite: false,
    });
    const fadeScene = new THREE.Scene();
    fadeScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), fadeMat));
    const fadeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    renderer.autoClear = false;

    const resize = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      renderer.setSize(w, h, false);
      renderer.clear();
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      measure();
    };

    // Scroll anchors: each [data-scene] section contributes one keyframe at its top.
    let anchors: { y: number; s: SceneState }[] = [];
    const base: SceneState = { reveal: 1, camZ: 7.4, camY: 0, disperse: 0, morph: 0, x: 0, dim: 1, spin: 0 };
    const measure = () => {
      const els = [...document.querySelectorAll<HTMLElement>('[data-scene]')];
      const vh = innerHeight;
      anchors = els.map(el => ({ y: Math.max(0, el.getBoundingClientRect().top + scrollY - vh * 0.35), s: { ...base, ...SCENES[el.dataset.scene!] } as SceneState }));
      if (anchors.length) anchors[0].y = 0;
      anchors.sort((a, b) => a.y - b.y);
    };
    const target = (y: number): SceneState => {
      if (!anchors.length) return base;
      if (y <= anchors[0].y) return anchors[0].s;
      for (let i = 0; i < anchors.length - 1; i++) {
        const a = anchors[i], b = anchors[i + 1];
        if (y <= b.y) {
          const t = ease((y - a.y) / Math.max(b.y - a.y, 1));
          const o = {} as SceneState;
          for (const k of KEYS) o[k] = lerp(a.s[k], b.s[k], t);
          return o;
        }
      }
      return anchors[anchors.length - 1].s;
    };

    const cur: SceneState = { ...base, reveal: 0 };
    const pointer = { x: 0, y: 0, tx: 0, ty: 0, active: 0, tactive: 0 };
    const onMove = (e: PointerEvent) => { pointer.tx = (e.clientX / innerWidth) * 2 - 1; pointer.ty = -(e.clientY / innerHeight) * 2 + 1; pointer.tactive = 1; };
    const onLeave = () => { pointer.tactive = 0; };
    if (!reduced) { addEventListener('pointermove', onMove, { passive: true }); document.addEventListener('pointerleave', onLeave); }

    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane();
    const hit = new THREE.Vector3();
    const inv = new THREE.Matrix4();
    const clock = new THREE.Clock();
    const intro = { t: 0 };
    let raf = 0, visible = true;

    const frame = () => {
      raf = requestAnimationFrame(frame);
      if (!visible) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const time = clock.elapsedTime;
      intro.t = Math.min(1, intro.t + dt / 2.6);
      const want = target(scrollY);
      const k = reduced ? 1 : 1 - Math.pow(0.0025, dt); // frame-rate independent smoothing
      for (const key of KEYS) cur[key] = lerp(cur[key], want[key], k);
      const revealIntro = reduced ? 1 : ease(intro.t);

      pointer.x = lerp(pointer.x, pointer.tx, 1 - Math.pow(0.02, dt));
      pointer.y = lerp(pointer.y, pointer.ty, 1 - Math.pow(0.02, dt));
      pointer.active = lerp(pointer.active, pointer.tactive, 1 - Math.pow(0.05, dt));

      camera.position.set(pointer.x * 0.25, cur.camY + pointer.y * 0.12, cur.camZ);
      camera.lookAt(0, cur.camY * 0.9, 0);
      const narrow = innerWidth < 900;
      group.position.x = narrow ? cur.x * 0.25 : cur.x;
      group.position.y = innerWidth < 700 ? 0.7 * (1 - cur.morph) : 0;
      group.rotation.y = pointer.x * 0.32 + cur.spin * 0.25 + (cur.morph > 0.5 ? time * 0.06 * cur.morph : 0);
      group.rotation.x = -pointer.y * 0.1 + cur.morph * 0.15;
      group.updateMatrixWorld();

      // Pointer in the figure's local space, on a plane facing the camera through the face.
      ray.setFromCamera(new THREE.Vector2(pointer.x, pointer.y), camera);
      plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()).negate(), group.localToWorld(new THREE.Vector3(0, 0, 0.6)));
      if (ray.ray.intersectPlane(plane, hit)) {
        inv.copy(group.matrixWorld).invert();
        uniforms.uMouse.value.copy(hit.applyMatrix4(inv));
      }
      uniforms.uMouseStrength.value = pointer.active * (1 - cur.morph * 0.6);
      uniforms.uTime.value = time;
      uniforms.uReveal.value = Math.min(cur.reveal, revealIntro);
      uniforms.uDisperse.value = cur.disperse;
      uniforms.uMorph.value = cur.morph;
      uniforms.uDim.value = cur.dim;
      dustPts.rotation.y = time * 0.01;
      renderer.render(fadeScene, fadeCam);
      renderer.render(scene, camera);
    };

    resize();
    const ro = new ResizeObserver(resize); ro.observe(canvas);
    const onVis = () => { visible = !document.hidden; clock.getDelta(); };
    document.addEventListener('visibilitychange', onVis);
    const mo = new MutationObserver(() => measure());
    mo.observe(document.body, { childList: true, subtree: true });
    document.fonts?.ready.then(measure);
    frame();

    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect();
      removeEventListener('pointermove', onMove); document.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('visibilitychange', onVis);
      geo.dispose(); mat.dispose(); haloMat.dispose(); fadeMat.dispose(); dustGeo.dispose(); dustMat.dispose(); renderer.dispose();
    };
  }, []);

  return <canvas ref={ref} className="stage" aria-hidden="true" />;
}
