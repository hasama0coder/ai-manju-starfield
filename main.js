import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// ---------- config ----------
const ARMS = [
  { k: '逆袭', c: '#ffb35c' },
  { k: '甜宠', c: '#ff86b4' },
  { k: '重生穿越', c: '#7cc4ff' },
  { k: '年代种田', c: '#93e2a6' },
  { k: '玄幻系统', c: '#b994ff' },
  { k: '其他题材', c: '#cfc6b6' },
];
const PERIODS = [58, 17, 7];
const R_MAX = 260, R0 = 14, PITCH_K = 0.27;          // log spiral r = R0 * e^(k*θ)
const ARM_OFF = i => i * Math.PI * 2 / 5;
const armTheta = (i, r) => ARM_OFF(i) + Math.log(r / R0) / PITCH_K;
const HALO_PLAYS = 2e9;

const isMobile = matchMedia('(max-width:760px)').matches || matchMedia('(pointer:coarse)').matches;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const Q = isMobile ? { gas: 26000, dust: 6000, bg: 2500, pr: 1.6 } : { gas: 72000, dust: 15000, bg: 5000, pr: 2 };

// seeded rng so the galaxy is the same on every visit
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const rnd = mulberry32(20261205);
const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const fmtPlays = p => p >= 1e8 ? (p / 1e8).toFixed(p >= 1e9 ? 0 : 1).replace(/\.0$/, '') + '亿' : Math.round(p / 1e4) + '万';

// ---------- renderer ----------
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
let pixelRatio = Math.min(devicePixelRatio || 1, Q.pr);
renderer.setPixelRatio(pixelRatio);
renderer.setClearColor(0x03040a, 1);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.3, 8000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.07;
controls.minDistance = 4; controls.maxDistance = 1500;
controls.rotateSpeed = 0.55; controls.zoomSpeed = 0.9; controls.enablePan = !isMobile;
controls.maxPolarAngle = Math.PI * 0.92;
const galaxy = new THREE.Group(); scene.add(galaxy);

const uniforms = {
  uTime: { value: 0 }, uPR: { value: pixelRatio }, uScale: { value: 1 },
  uMask: { value: new Array(6).fill(1) }, uSel: { value: -1 }, uHover: { value: -1 },
};

// ---------- data ----------
const res = await fetch('./works.json');
const DATA = await res.json();
const W = DATA.works;
const N = W.length;
document.getElementById('hook').textContent = DATA.hook || `我把抖音上${N}部AI漫剧做进了一个星空`;
document.getElementById('loading').textContent = `正在点亮 ${N} 颗星`;
W.forEach((w, i) => { w.i = i; w.arm = Math.max(0, ARMS.findIndex(a => a.k === w.g)); if (ARMS.findIndex(a => a.k === w.g) < 0) w.arm = 5; });
const byPlays = [...W].sort((a, b) => b.p - a.p); byPlays.forEach((w, r) => w.rank = r + 1);
const lmin = Math.log10(byPlays[N - 1].p), lmax = Math.log10(byPlays[0].p);
const armCount = ARMS.map((_, i) => W.filter(w => w.arm === i).length);
const byAuthor = new Map(); W.forEach(w => { if (!byAuthor.has(w.a)) byAuthor.set(w.a, []); byAuthor.get(w.a).push(w); });
byAuthor.forEach(l => l.sort((a, b) => b.p - a.p));

// ---------- layout: works ----------
const local = new Float32Array(N * 3);
for (let ai = 0; ai < 6; ai++) {
  const list = byPlays.filter(w => w.arm === ai); const n = list.length;
  list.forEach((w, k) => {
    const pct = n > 1 ? k / (n - 1) : 0;
    let x, y, z;
    if (ai < 5) {
      const r = 34 + (R_MAX - 46) * Math.pow(pct, 0.82) + gauss() * 3;
      const th = armTheta(ai, Math.max(r, 16)) + gauss() * (0.07 + 0.11 * pct);
      const rr = r + gauss() * (2 + 6 * pct);
      x = Math.cos(th) * rr; z = Math.sin(th) * rr;
      y = gauss() * (1.2 + 7 * Math.exp(-rr / 45));
    } else {
      const r = 34 + (R_MAX - 20) * Math.pow(pct, 0.75) + gauss() * 6;
      const th = rnd() * Math.PI * 2;
      x = Math.cos(th) * r; z = Math.sin(th) * r; y = gauss() * (2.5 + 9 * Math.exp(-r / 60));
    }
    local.set([x, y, z], w.i * 3);
    w.l = (Math.log10(w.p) - lmin) / (lmax - lmin);
  });
}

// ---------- shared shader bits ----------
const armColors = ARMS.map(a => new THREE.Color(a.c));
const maskGLSL = `uniform float uMask[6]; float maskOf(float a){ int i=int(a+.5); float m=1.; for(int k=0;k<6;k++){ if(k==i) m=uMask[k]; } return m; }`;

function pointsMat({ vs, fs, blending = THREE.AdditiveBlending }) {
  return new THREE.ShaderMaterial({ uniforms, vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: false, blending });
}

// background sky
{
  const g = new THREE.BufferGeometry(); const n = Q.bg;
  const p = new Float32Array(n * 3), s = new Float32Array(n), c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, r = 1800 + rnd() * 2000, q = Math.sqrt(1 - u * u);
    p.set([q * Math.cos(t) * r, u * r, q * Math.sin(t) * r], i * 3);
    s[i] = 0.6 + Math.pow(rnd(), 6) * 2.4;
    const warm = rnd(); c.set([0.75 + warm * .25, 0.8 + rnd() * .1, 1 - warm * .2], i * 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aSize', new THREE.BufferAttribute(s, 1)); g.setAttribute('aColor', new THREE.BufferAttribute(c, 3));
  const m = pointsMat({
    vs: `attribute float aSize; attribute vec3 aColor; varying vec3 vC; uniform float uPR;
      void main(){ vC=aColor; vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; gl_PointSize=aSize*uPR*1.4; }`,
    fs: `varying vec3 vC; void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,.0,d); gl_FragColor=vec4(vC*a*.55,1.); }`,
  });
  const pts = new THREE.Points(g, m); pts.renderOrder = 0; scene.add(pts);
}

// gas: the milky body of the arms + bulge
function sampleDiskR(h) { const u = rnd(); return -h * Math.log(1 - u * (1 - Math.exp(-R_MAX * 1.05 / h))); }
{
  const n = Q.gas; const g = new THREE.BufferGeometry();
  const p = new Float32Array(n * 3), c = new Float32Array(n * 3), s = new Float32Array(n), a = new Float32Array(n), al = new Float32Array(n);
  const wArm = armCount.slice(0, 5).map(v => Math.sqrt(v)); const wSum = wArm.reduce((x, y) => x + y, 0);
  const core = new THREE.Color('#ffe2b0'), tmp = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const kind = rnd(); let x, y, z, arm = 5, col, size, alpha;
    if (kind < 0.16) { // bulge
      const r = Math.abs(gauss()) * 26 + rnd() * 6; const t = rnd() * Math.PI * 2, u = rnd() * 2 - 1, q = Math.sqrt(1 - u * u);
      x = q * Math.cos(t) * r * 1.15; z = q * Math.sin(t) * r * 1.15; y = u * r * 0.55;
      col = tmp.copy(core).lerp(new THREE.Color('#fff6e6'), rnd() * .6); size = 1.2 + rnd() * 2; alpha = 0.07 + rnd() * 0.11;
    } else if (kind < 0.84) { // arms
      let pick = rnd() * wSum; arm = 0; while (pick > wArm[arm]) { pick -= wArm[arm]; arm++; }
      const r = 16 + sampleDiskR(95);
      const th = armTheta(arm, r) + gauss() * (0.12 + r / 1400);
      const rr = r + gauss() * 4;
      x = Math.cos(th) * rr; z = Math.sin(th) * rr; y = gauss() * (1.5 + 6 * Math.exp(-rr / 50));
      col = tmp.copy(armColors[arm]).lerp(core, Math.exp(-rr / 55) * .9).lerp(new THREE.Color('#ffffff'), rnd() * .25);
      size = 1 + rnd() * 2.4; alpha = 0.07 + rnd() * 0.14;
    } else { // inter-arm disk haze
      const r = 18 + sampleDiskR(120); const th = rnd() * Math.PI * 2;
      x = Math.cos(th) * r; z = Math.sin(th) * r; y = gauss() * (2 + 6 * Math.exp(-r / 60));
      col = tmp.copy(new THREE.Color('#bdb3c9')).lerp(core, Math.exp(-r / 60)); size = 1 + rnd() * 1.6; alpha = 0.05 + rnd() * 0.08;
    }
    p.set([x, y, z], i * 3); c.set([col.r, col.g, col.b], i * 3); s[i] = size; a[i] = arm; al[i] = alpha;
  }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aColor', new THREE.BufferAttribute(c, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(s, 1)); g.setAttribute('aArm', new THREE.BufferAttribute(a, 1)); g.setAttribute('aAlpha', new THREE.BufferAttribute(al, 1));
  const m = pointsMat({
    vs: `${maskGLSL} attribute vec3 aColor; attribute float aSize; attribute float aArm; attribute float aAlpha; uniform float uPR; uniform float uScale;
      varying vec3 vC; varying float vA;
      void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv;
        float ps=aSize*uScale/-mv.z; float fade=smoothstep(0.,6.,-mv.z);
        vA=aAlpha*mix(.12,1.,maskOf(aArm))*fade*clamp(ps/1.2,.35,1.)*clamp(9./ps,0.,1.);
        gl_PointSize=clamp(ps,1.,40.)*uPR; vC=aColor; }`,
    fs: `varying vec3 vC; varying float vA; void main(){ vec2 q=gl_PointCoord-.5; float d=dot(q,q)*4.; float a=exp(-d*3.5)*vA; gl_FragColor=vec4(vC*a,1.); }`,
  });
  const pts = new THREE.Points(g, m); pts.renderOrder = 1; galaxy.add(pts);
}

// nebula glow blobs + core glow
{
  const blobs = [];
  for (let ai = 0; ai < 5; ai++) {
    const nb = 14 + Math.round(Math.sqrt(armCount[ai]) * 1.2);
    for (let k = 0; k < nb; k++) {
      const r = 30 + Math.pow(rnd(), 0.8) * (R_MAX - 40); const th = armTheta(ai, r) + gauss() * 0.08;
      blobs.push({ x: Math.cos(th) * r, y: gauss() * 2, z: Math.sin(th) * r, c: armColors[ai].clone().lerp(new THREE.Color('#ffffff'), .1), s: 34 + rnd() * 50, a: 0.05 + rnd() * 0.05, arm: ai });
    }
  }
  const coreC = new THREE.Color('#ffd9a0');
  blobs.push({ x: 0, y: 0, z: 0, c: coreC, s: 210, a: 0.13, arm: 5 });
  blobs.push({ x: 0, y: 0, z: 0, c: new THREE.Color('#fff3df'), s: 70, a: 0.26, arm: 5 });
  blobs.push({ x: 0, y: 0, z: 0, c: new THREE.Color('#ffffff'), s: 22, a: 0.5, arm: 5 });
  blobs.push({ x: 0, y: 0, z: 0, c: new THREE.Color('#ffb36b'), s: 420, a: 0.07, arm: 5 });
  const n = blobs.length, g = new THREE.BufferGeometry();
  const p = new Float32Array(n * 3), c = new Float32Array(n * 3), s = new Float32Array(n), a = new Float32Array(n), ar = new Float32Array(n);
  blobs.forEach((b, i) => { p.set([b.x, b.y, b.z], i * 3); c.set([b.c.r, b.c.g, b.c.b], i * 3); s[i] = b.s; a[i] = b.a; ar[i] = b.arm; });
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aColor', new THREE.BufferAttribute(c, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(s, 1)); g.setAttribute('aAlpha', new THREE.BufferAttribute(a, 1)); g.setAttribute('aArm', new THREE.BufferAttribute(ar, 1));
  const m = pointsMat({
    vs: `${maskGLSL} attribute vec3 aColor; attribute float aSize; attribute float aAlpha; attribute float aArm; uniform float uPR; uniform float uScale; varying vec3 vC; varying float vA;
      void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; float ps=aSize*uScale/-mv.z;
        vA=aAlpha*mix(.15,1.,maskOf(aArm))*smoothstep(aSize*.25,aSize*1.2,-mv.z); gl_PointSize=min(ps,2048.)*uPR; vC=aColor; }`,
    fs: `varying vec3 vC; varying float vA; void main(){ vec2 q=gl_PointCoord-.5; float d=dot(q,q)*4.; float a=(exp(-d*4.)-.018)*vA; if(a<=0.) discard; gl_FragColor=vec4(vC*a,1.); }`,
  });
  const pts = new THREE.Points(g, m); pts.renderOrder = 2; galaxy.add(pts);
}

// dust lanes on the inner edge of each arm
{
  const n = Q.dust, g = new THREE.BufferGeometry();
  const p = new Float32Array(n * 3), s = new Float32Array(n), al = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const arm = Math.floor(rnd() * 5); const r = 24 + sampleDiskR(110);
    const th = armTheta(arm, r) - 0.16 - 3 / Math.max(r, 20) + gauss() * 0.045;
    const rr = r + gauss() * 2.5;
    p.set([Math.cos(th) * rr, gauss() * 0.9, Math.sin(th) * rr], i * 3);
    s[i] = 4 + rnd() * 8; al[i] = (0.10 + rnd() * 0.16) * Math.min(1, r / 60);
  }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aSize', new THREE.BufferAttribute(s, 1)); g.setAttribute('aAlpha', new THREE.BufferAttribute(al, 1));
  const m = pointsMat({
    blending: THREE.NormalBlending,
    vs: `attribute float aSize; attribute float aAlpha; uniform float uPR; uniform float uScale; varying float vA;
      void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; float ps=aSize*uScale/-mv.z;
        vA=aAlpha*smoothstep(2.,14.,-mv.z); gl_PointSize=clamp(ps,1.,90.)*uPR; }`,
    fs: `varying float vA; void main(){ vec2 q=gl_PointCoord-.5; float d=dot(q,q)*4.; float a=exp(-d*2.6)*vA; gl_FragColor=vec4(.05,.03,.025,a); }`,
  });
  const pts = new THREE.Points(g, m); pts.renderOrder = 3; galaxy.add(pts);
}

// the works themselves
const starGeo = new THREE.BufferGeometry();
{
  const c = new Float32Array(N * 3), s = new Float32Array(N), ar = new Float32Array(N), id = new Float32Array(N), ph = new Float32Array(N), lv = new Float32Array(N);
  W.forEach(w => {
    const col = armColors[w.arm].clone().lerp(new THREE.Color('#ffffff'), 0.18 + w.l * 0.25);
    c.set([col.r, col.g, col.b], w.i * 3);
    s[w.i] = 0.9 + 6.2 * Math.pow(w.l, 2.3) + (w.arm === 5 ? -0.15 : 0);
    ar[w.i] = w.arm; id[w.i] = w.i; ph[w.i] = rnd() * 6.28; lv[w.i] = w.l;
  });
  starGeo.setAttribute('position', new THREE.BufferAttribute(local, 3));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(c, 3)); starGeo.setAttribute('aSize', new THREE.BufferAttribute(s, 1));
  starGeo.setAttribute('aArm', new THREE.BufferAttribute(ar, 1)); starGeo.setAttribute('aId', new THREE.BufferAttribute(id, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1)); starGeo.setAttribute('aL', new THREE.BufferAttribute(lv, 1));
  const m = pointsMat({
    vs: `${maskGLSL} attribute vec3 aColor; attribute float aSize; attribute float aArm; attribute float aId; attribute float aPhase; attribute float aL;
      uniform float uPR; uniform float uScale; uniform float uTime; uniform float uSel; uniform float uHover; varying vec3 vC; varying float vA; varying float vS;
      void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv;
        float m=maskOf(aArm); float sel=step(abs(aId-uSel),.5); float hov=step(abs(aId-uHover),.5);
        float tw=.85+.15*sin(uTime*(1.2+aL)+aPhase);
        float ps=aSize*uScale/-mv.z*(1.+sel*(.9+.25*sin(uTime*3.))+hov*.6);
        gl_PointSize=clamp(ps,1.6,140.)*uPR;
        vA=mix(.05,1.,m)*tw*(.55+.45*aL+sel*.6)*clamp(ps/2.,.45,1.); vC=mix(aColor,vec3(1.),sel*.35+hov*.2); vS=sel; }`,
    fs: `varying vec3 vC; varying float vA; varying float vS; void main(){ vec2 q=gl_PointCoord-.5; float d=length(q)*2.;
        float core=exp(-d*d*22.); float glow=exp(-d*d*4.5)*.45; float ring=vS*smoothstep(.08,.0,abs(d-.78))*.7;
        float a=(core*1.25+glow+ring)*vA; if(a<.003) discard; gl_FragColor=vec4(mix(vC,vec3(1.),core*.6)*a,1.); }`,
  });
  const pts = new THREE.Points(starGeo, m); pts.renderOrder = 5; galaxy.add(pts);
}

// special halo for works over 2 billion plays
const halos = W.filter(w => w.p >= HALO_PLAYS);
{
  const n = halos.length, g = new THREE.BufferGeometry();
  const p = new Float32Array(n * 3), c = new Float32Array(n * 3), ar = new Float32Array(n), s = new Float32Array(n);
  halos.forEach((w, k) => { p.set(local.subarray(w.i * 3, w.i * 3 + 3), k * 3); const col = armColors[w.arm].clone().lerp(new THREE.Color('#fff2d8'), .45); c.set([col.r, col.g, col.b], k * 3); ar[k] = w.arm; s[k] = 12 + 8 * w.l; });
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aColor', new THREE.BufferAttribute(c, 3)); g.setAttribute('aArm', new THREE.BufferAttribute(ar, 1)); g.setAttribute('aSize', new THREE.BufferAttribute(s, 1));
  const m = pointsMat({
    vs: `${maskGLSL} attribute vec3 aColor; attribute float aArm; attribute float aSize; uniform float uPR; uniform float uScale; uniform float uTime; varying vec3 vC; varying float vA; varying float vT;
      void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; float ps=aSize*uScale/-mv.z;
        gl_PointSize=clamp(ps,10.,110.)*uPR; vA=maskOf(aArm)*smoothstep(.0,1.,ps/14.); vC=aColor; vT=uTime; }`,
    fs: `varying vec3 vC; varying float vA; varying float vT; void main(){ vec2 q=gl_PointCoord-.5; float d=length(q)*2.;
        float ring=smoothstep(.035,.0,abs(d-.62-.025*sin(vT*1.6)))*.55;
        float spikes=(exp(-abs(q.x)*90.)+exp(-abs(q.y)*90.))*exp(-d*3.2)*.8;
        float soft=exp(-d*d*9.)*.35; float a=(ring+spikes+soft)*vA; if(a<.004) discard; gl_FragColor=vec4(vC*a,1.); }`,
  });
  const pts = new THREE.Points(g, m); pts.renderOrder = 6; galaxy.add(pts);
}

// ---------- arm labels ----------
const labelLayer = document.createElement('div'); labelLayer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:3';
document.body.appendChild(labelLayer);
const armLabels = ARMS.slice(0, 5).map((a, i) => {
  const el = document.createElement('div');
  el.textContent = a.k;
  el.style.cssText = `position:absolute;left:0;top:0;font-family:var(--kai);font-size:${isMobile ? 13 : 16}px;color:${a.c};letter-spacing:.2em;opacity:0;transition:opacity .4s;text-shadow:0 0 14px #000;white-space:nowrap`;
  labelLayer.appendChild(el);
  const r = R_MAX * (isMobile ? 0.7 : 0.86), th = armTheta(i, r);
  return { el, pos: new THREE.Vector3(Math.cos(th) * r, 0, Math.sin(th) * r), i };
});

// ---------- camera framing ----------
let W_, H_;
const view = { offX: 0, offY: 0, tx: 0, ty: 0 };
function homeDistance() {
  const vf = THREE.MathUtils.degToRad(camera.fov) / 2; const hf = Math.atan(Math.tan(vf) * camera.aspect);
  return (R_MAX * (isMobile ? 1.0 : 0.92)) / Math.tan(Math.min(vf, hf * 1.25));
}
function resize() {
  W_ = innerWidth; H_ = innerHeight;
  renderer.setSize(W_, H_, false); camera.aspect = W_ / H_;
  applyViewOffset(); camera.updateProjectionMatrix();
  uniforms.uScale.value = (H_ * 0.5) / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
}
function applyViewOffset() {
  if (Math.abs(view.offX) < .5 && Math.abs(view.offY) < .5) camera.clearViewOffset();
  else camera.setViewOffset(W_, H_, view.offX, view.offY, W_, H_);
}
addEventListener('resize', resize); resize();

const HOME_DIR = (isMobile ? new THREE.Vector3(0, 0.9, 0.5) : new THREE.Vector3(0, 0.62, 0.78)).normalize();
const home = () => HOME_DIR.clone().multiplyScalar(homeDistance());
camera.position.copy(reduceMotion ? home() : new THREE.Vector3(0, 1700, 2600)); controls.target.set(0, 0, 0); camera.lookAt(0, 0, 0);

// ---------- fly animation ----------
let fly = null; let lock = null; // lock = work index whose star the camera follows
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
function worldOf(i, out = new THREE.Vector3()) { return out.fromArray(local, i * 3).applyMatrix4(galaxy.matrixWorld); }
function flyTo(toPos, toTarget, dur = 1.6, onDone) {
  fly = { t0: performance.now(), dur: reduceMotion ? 0.01 : dur * 1000, p0: camera.position.clone(), q0: controls.target.clone(), p1: toPos, q1: toTarget, onDone,
    arc: Math.min(120, camera.position.distanceTo(toPos) * 0.18) };
}
function flyToWork(w) {
  lock = null;
  const P = worldOf(w.i);
  const dir = camera.position.clone().sub(P).normalize();
  dir.y = Math.max(dir.y, 0.32); dir.normalize();
  const dist = 30 + 18 * w.l;
  const end = P.clone().add(dir.multiplyScalar(dist));
  // destination is where the star will be when we arrive (galaxy rotates)
  flyTo(end, P, 1.8, () => { lock = { i: w.i, last: worldOf(w.i) }; });
  fly.track = w.i;
}

// ---------- interaction ----------
const panel = document.getElementById('panel');
const scrollEl = panel.querySelector('.scroll');
function syncPanelOverflow() {
  const can = scrollEl.scrollHeight - scrollEl.clientHeight > 12;
  const atBot = scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - 8;
  panel.classList.toggle('can-scroll', can);
  panel.classList.toggle('at-bottom', atBot);
}
function onPanelScroll() {
  if (scrollEl.scrollTop > 6) panel.classList.add('scrolled');
  syncPanelOverflow();
}
scrollEl.addEventListener('scroll', onPanelScroll, { passive: true });
addEventListener('resize', () => { if (panel.classList.contains('open')) syncPanelOverflow(); });

const tip = document.getElementById('tip');
let selected = null, hoverI = -1;
const tmpV = new THREE.Vector3();

function pick(cx, cy, radius) {
  const rect = canvas.getBoundingClientRect(); const px = cx - rect.left, py = cy - rect.top;
  let best = -1, bestScore = 1e9;
  const mvz = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    const w = W[i]; if (uniforms.uMask.value[w.arm] < .5) continue;
    worldOf(i, tmpV); mvz.copy(tmpV).applyMatrix4(camera.matrixWorldInverse); if (mvz.z > -0.5) continue;
    tmpV.project(camera);
    const sx = (tmpV.x * .5 + .5) * rect.width, sy = (-tmpV.y * .5 + .5) * rect.height;
    const sizePx = starGeo.attributes.aSize.array[i] * uniforms.uScale.value / -mvz.z;
    const d = Math.hypot(sx - px, sy - py); const r = Math.max(radius, sizePx * .5);
    if (d > r) continue;
    const score = d - Math.min(sizePx, 30) * .4 + (-mvz.z) * .002;
    if (score < bestScore) { bestScore = score; best = i; }
  }
  return best;
}

let down = null;
canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; canvas.classList.add('dragging'); explore(); fly = null; lock = selected ? lock : null; });
addEventListener('pointerup', e => {
  canvas.classList.remove('dragging');
  if (!down) return; const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y); const dt = performance.now() - down.t; down = null;
  if (e.target !== canvas || moved > 7 || dt > 600) return;
  const i = pick(e.clientX, e.clientY, e.pointerType === 'touch' ? 24 : 14);
  if (i >= 0) select(W[i]); else if (selected) closePanel();
});
let hoverReq = null;
canvas.addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse' || down) return;
  hoverReq = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointerleave', () => { hoverReq = null; setHover(-1); });
controls.addEventListener('start', () => { fly = null; explore(); });
function setHover(i, x, y) {
  hoverI = i; uniforms.uHover.value = i;
  canvas.classList.toggle('hovering', i >= 0);
  if (i < 0) { tip.classList.remove('on'); return; }
  const w = W[i];
  tip.style.setProperty('--c', ARMS[w.arm].c);
  tip.innerHTML = `${esc(w.t)}<small>${esc(w.a)}　${w.pt}</small>`;
  tip.style.left = Math.min(x + 16, innerWidth - 260) + 'px'; tip.style.top = (y - 14) + 'px';
  tip.classList.add('on');
}
function esc(s) { return String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])); }
function explore() {
  if (!document.body.classList.contains('explored')) {
    document.body.classList.add('explored');
    scheduleHelpFade();
  }
}

function select(w) {
  selected = w; uniforms.uSel.value = w.i; explore();
  vel.set(0, 0, 0);
  fillPanel(w); panel.classList.add('open'); panel.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => requestAnimationFrame(syncPanelOverflow));
  document.body.classList.add('looking');
  tip.classList.remove('on');
  flyToWork(w);
  history.replaceState(null, '', '#' + encodeURIComponent(w.t));
}
function closePanel() {
  selected = null; lock = null; uniforms.uSel.value = -1;
  panel.classList.remove('open', 'can-scroll', 'at-bottom', 'scrolled'); panel.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('looking');
  history.replaceState(null, '', location.pathname + location.search);
}
document.getElementById('close').addEventListener('click', closePanel);

function fillPanel(w) {
  const arm = ARMS[w.arm];
  panel.style.setProperty('--arm', arm.c);
  document.getElementById('p-arm').textContent = w.arm < 5 ? `${arm.k}旋臂` : `${w.g}，散落在星系盘面`;
  document.getElementById('p-title').textContent = w.t;
  document.getElementById('p-author').innerHTML = `账号　<b>${esc(w.a)}</b>`;
  document.getElementById('p-plays').textContent = w.pt || fmtPlays(w.p);
  document.getElementById('p-rankline').textContent = `播放量在 ${N} 部里排第 ${w.rank} 名` + (w.br ? `，日榜最高第 ${w.br} 名` : '');
  const facts = [['上线日期', esc(w.d || '未标注')], ['题材', esc(w.g)], ['类型', esc(w.y || '未标注')]];
  if (w.e) facts.push(['集数', `${w.e} 集`]);
  if (w.tr && w.tr.length) facts.push(['推断标签', `<span class="tags">${w.tr.map(t => `<span>${esc(t)}</span>`).join('')}</span>`]);
  if (w.b) facts.push(['原著', `《${esc(w.b)}》`]);
  document.getElementById('p-facts').innerHTML = facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  const names = ['日榜', '周榜', '月榜'];
  document.getElementById('p-boards').innerHTML = names.map((nm, k) => {
    const v = (w.c && w.c[k]) || 0;
    return `<div class="board"><span>${nm}</span><span class="bar"><i style="--v:${(v / PERIODS[k]).toFixed(3)}"></i></span><span class="v">${v} / ${PERIODS[k]} 期</span></div>`;
  }).join('');
  const link = document.getElementById('p-link');
  if (w.dy) {
    link.href = w.dy;
    link.innerHTML = `在抖音看这部剧 <small>打开抖音短剧页</small>`;
  } else {
    const kind = /漫剧/.test(w.y || '') ? '漫剧' : '短剧';
    const q = [w.t, w.a, kind].filter(Boolean).join(' ');
    link.href = 'https://www.douyin.com/search/' + encodeURIComponent(q) + '?type=video';
    link.innerHTML = `去抖音搜一搜 <small>按剧名和账号搜索，不一定能直接搜到</small>`;
  }
  const others = (byAuthor.get(w.a) || []).filter(o => o !== w);
  document.getElementById('p-same-h').textContent = others.length ? `${w.a} 的其他上榜作品（${others.length}）` : `${w.a} 只有这一部上榜`;
  document.getElementById('p-same').innerHTML = others.slice(0, 30).map(o => `<li><button type="button" data-i="${o.i}"><span class="t">${esc(o.t)}</span><span class="n">${o.pt}</span></button></li>`).join('');
  scrollEl.scrollTop = 0;
  panel.classList.remove('scrolled');
  // replay bar animation
  panel.classList.remove('open'); void panel.offsetWidth;
}
document.getElementById('p-same').addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (b) select(W[+b.dataset.i]); });

// legend
const legend = document.getElementById('legend');
ARMS.forEach((a, i) => {
  const li = document.createElement('li');
  li.innerHTML = `<button type="button" aria-pressed="true" style="--c:${a.c}"><span class="sw"></span>${a.k}<span class="cnt">${armCount[i]}</span></button>`;
  li.firstChild.addEventListener('click', ev => {
    const b = ev.currentTarget; const on = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', String(on)); maskTarget[i] = on ? 1 : 0;
    if (selected && !on && selected.arm === i) closePanel();
  });
  legend.appendChild(li);
});
const maskTarget = new Array(6).fill(1);

// search
const q = document.getElementById('q'), resultsEl = document.getElementById('results'), sw = document.getElementById('searchWrap');
let hits = [], active = 0;
const norm = s => String(s || '').toLowerCase().replace(/\s+/g, '');
W.forEach(w => { w._t = norm(w.t); w._a = norm(w.a); });
function runSearch() {
  const s = norm(q.value); if (!s) { closeResults(); return; }
  const t = [], a = [];
  for (const w of byPlays) { if (w._t.includes(s)) t.push(w); else if (w._a.includes(s)) a.push(w); if (t.length > 12) break; }
  hits = t.concat(a).slice(0, 10); active = 0; renderResults();
}
function renderResults() {
  resultsEl.innerHTML = hits.length ? hits.map((w, k) => `<li role="option" data-k="${k}" aria-selected="${k === active}"><span class="dot" style="background:${ARMS[w.arm].c}"></span><span class="t">${esc(w.t)}<small>${esc(w.a)}</small></span><span class="n">${w.pt}</span></li>`).join('')
    : `<li class="empty">没有找到，换个剧名或账号试试</li>`;
  resultsEl.classList.add('open'); sw.setAttribute('aria-expanded', 'true');
}
function closeResults() { resultsEl.classList.remove('open'); sw.setAttribute('aria-expanded', 'false'); }
function choose(w) { if (!w) return; if (uniforms.uMask.value[w.arm] < .5) { maskTarget[w.arm] = 1; legend.querySelectorAll('button')[w.arm].setAttribute('aria-pressed', 'true'); } closeResults(); q.blur(); select(w); }
q.addEventListener('input', runSearch);
q.addEventListener('focus', () => { if (q.value) runSearch(); });
q.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { active = Math.min(active + 1, hits.length - 1); renderResults(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { active = Math.max(active - 1, 0); renderResults(); e.preventDefault(); }
  else if (e.key === 'Enter') { choose(hits[active]); }
});
resultsEl.addEventListener('pointerdown', e => { const li = e.target.closest('li[data-k]'); if (li) { e.preventDefault(); choose(hits[+li.dataset.k]); } });
q.addEventListener('blur', () => setTimeout(closeResults, 120));

document.getElementById('rand').addEventListener('click', () => {
  const pool = W.filter(w => maskTarget[w.arm] > .5 && w !== selected); if (pool.length) select(pool[Math.floor(Math.random() * pool.length)]);
});
const note = document.getElementById('note');
document.getElementById('noteBtn').addEventListener('click', () => note.classList.toggle('open'));

// ---------- keyboard fly (WASD / arrows, QE, Shift) ----------
const MOVE_CODES = new Set(['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','ShiftLeft','ShiftRight','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);
const held = new Set();
const vel = new THREE.Vector3();
const wish = new THREE.Vector3();
const fwd = new THREE.Vector3();
const right = new THREE.Vector3();
const worldUp = new THREE.Vector3(0, 1, 0);
const LIM = 2400;

function typingInField() {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  return el.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}
function takeManualControl() {
  if (intro.active) { intro.active = false; controls.enabled = true; }
  fly = null; lock = null; explore();
}
addEventListener('keydown', e => {
  if (e.key === 'Escape' && !typingInField()) {
    if (resultsEl.classList.contains('open')) closeResults();
    else if (selected) closePanel();
    return;
  }
  if (typingInField() || !MOVE_CODES.has(e.code)) return;
  e.preventDefault();
  const fresh = !held.has(e.code);
  held.add(e.code);
  if (fresh) takeManualControl();
});
addEventListener('keyup', e => { held.delete(e.code); });
addEventListener('blur', () => held.clear());
document.addEventListener('visibilitychange', () => { if (document.hidden) held.clear(); });

function applyMove(dt) {
  if (typingInField()) { held.clear(); vel.set(0, 0, 0); return; }
  let x = 0, y = 0, z = 0;
  if (held.has('KeyW') || held.has('ArrowUp')) z += 1;
  if (held.has('KeyS') || held.has('ArrowDown')) z -= 1;
  if (held.has('KeyD') || held.has('ArrowRight')) x += 1;
  if (held.has('KeyA') || held.has('ArrowLeft')) x -= 1;
  if (held.has('KeyE')) y += 1;
  if (held.has('KeyQ')) y -= 1;
  const boosting = held.has('ShiftLeft') || held.has('ShiftRight');
  camera.getWorldDirection(fwd);
  right.crossVectors(fwd, worldUp);
  if (right.lengthSq() < 1e-8) right.set(1, 0, 0); else right.normalize();
  wish.set(0, 0, 0);
  if (z) wish.addScaledVector(fwd, z);
  if (x) wish.addScaledVector(right, x);
  if (y) wish.addScaledVector(worldUp, y);
  if (wish.lengthSq() > 1e-8) wish.normalize();
  const range = camera.position.length();
  const speed = Math.max(14, Math.min(320, range * 0.48)) * (boosting ? 2.6 : 1);
  wish.multiplyScalar(speed);
  const busy = wish.lengthSq() > 0;
  const k = 1 - Math.exp(-(busy ? 7 : 3.2) * dt);
  vel.lerp(wish, k);
  if (!busy && vel.lengthSq() < 0.04) vel.set(0, 0, 0);
  if (vel.lengthSq() === 0) return;
  const dx = vel.x * dt, dy = vel.y * dt, dz = vel.z * dt;
  const nx = camera.position.x + dx, ny = camera.position.y + dy, nz = camera.position.z + dz;
  const nlen = Math.hypot(nx, ny, nz);
  if (nlen > LIM) { vel.multiplyScalar(0.3); return; }
  camera.position.set(nx, ny, nz);
  controls.target.x += dx; controls.target.y += dy; controls.target.z += dz;
}

// help panel fold / fade
const help = document.getElementById('help');
const helpToggle = document.getElementById('helpToggle');
let helpPinned = false;
function setHelpCollapsed(on) {
  help.classList.toggle('collapsed', on);
  helpToggle.setAttribute('aria-expanded', String(!on));
  helpToggle.textContent = on ? '展开' : '收起';
}
helpToggle.addEventListener('click', () => {
  helpPinned = true; help.classList.remove('dim'); setHelpCollapsed(!help.classList.contains('collapsed'));
});
help.addEventListener('mouseenter', () => help.classList.remove('dim'));
function scheduleHelpFade() {
  setTimeout(() => {
    if (helpPinned) return;
    help.classList.add('dim'); setHelpCollapsed(true);
  }, 8000);
}

// ---------- loop ----------
const clock = new THREE.Clock(); let t = 0;
let fpsAcc = 0, fpsN = 0, lastAdapt = 0;
const intro = { t0: performance.now(), dur: reduceMotion ? 0 : 3400, from: camera.position.clone(), active: !reduceMotion };
controls.enabled = !intro.active;

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05); t += dt; uniforms.uTime.value = t;
  // slow rotation of the whole galaxy
  galaxy.rotation.y += dt * (reduceMotion ? 0.002 : 0.012);
  galaxy.updateMatrixWorld();
  // mask easing
  for (let i = 0; i < 6; i++) uniforms.uMask.value[i] += (maskTarget[i] - uniforms.uMask.value[i]) * Math.min(1, dt * 6);

  if (intro.active) {
    const k = Math.min(1, (performance.now() - intro.t0) / intro.dur); const e = 1 - Math.pow(1 - k, 3);
    camera.position.lerpVectors(intro.from, home(), e); controls.target.set(0, 0, 0);
    if (k >= 1) { intro.active = false; controls.enabled = true; }
  } else if (fly) {
    const k = Math.min(1, (performance.now() - fly.t0) / fly.dur); const e = ease(k);
    if (fly.track != null) { const P = worldOf(fly.track); const off = fly.p1.clone().sub(fly.q1); fly.q1 = P; fly.p1 = P.clone().add(off); }
    camera.position.lerpVectors(fly.p0, fly.p1, e); camera.position.y += Math.sin(Math.PI * e) * fly.arc;
    controls.target.lerpVectors(fly.q0, fly.q1, e);
    if (k >= 1) { const cb = fly.onDone; fly = null; cb && cb(); }
  } else if (lock) {
    const P = worldOf(lock.i); const d = P.clone().sub(lock.last); camera.position.add(d); controls.target.add(d); lock.last = P;
  }
  if (!intro.active && !fly) applyMove(dt);

  // panel view offset (keep the selected star clear of the panel)
  view.tx = selected && !isMobile && W_ > 760 ? 208 : 0; view.ty = selected && W_ <= 760 ? H_ * 0.22 : 0;
  const ox = view.offX, oy = view.offY;
  view.offX += (view.tx - view.offX) * Math.min(1, dt * 4); view.offY += (view.ty - view.offY) * Math.min(1, dt * 4);
  if (Math.abs(ox - view.offX) > .05 || Math.abs(oy - view.offY) > .05) { applyViewOffset(); camera.updateProjectionMatrix(); }

  controls.update();
  if (hoverReq && !fly) { const i = pick(hoverReq.x, hoverReq.y, 12); if (i !== hoverI || i >= 0) setHover(i, hoverReq.x, hoverReq.y); hoverReq = null; }

  // arm labels
  const camDist = camera.position.distanceTo(controls.target);
  armLabels.forEach(L => {
    tmpV.copy(L.pos).applyMatrix4(galaxy.matrixWorld); const mv = tmpV.clone().applyMatrix4(camera.matrixWorldInverse); tmpV.project(camera);
    const vis = mv.z < 0 && camDist > 160 && !selected && uniforms.uMask.value[L.i] > .5 && !intro.active;
    L.el.style.opacity = vis ? .85 : 0;
    if (vis) L.el.style.transform = `translate(${(tmpV.x * .5 + .5) * W_}px,${(-tmpV.y * .5 + .5) * H_}px) translate(-50%,-50%)`;
  });

  renderer.render(scene, camera);

  // adaptive quality
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 2) { const fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0;
    if (fps < 42 && pixelRatio > 0.8 && t - lastAdapt > 3) { pixelRatio = Math.max(0.75, pixelRatio - 0.25); renderer.setPixelRatio(pixelRatio); uniforms.uPR.value = pixelRatio; resize(); lastAdapt = t; }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
document.getElementById('loading').classList.add('gone');
window.__galaxy = { select: i => select(W[i]), search: s => { q.value = s; runSearch(); return hits.map(h => h.t); }, choose: k => choose(hits[k]), top: () => byPlays[0].i, ready: true,
  screenOf: i => { worldOf(i, tmpV).project(camera); return [(tmpV.x * .5 + .5) * W_, (-tmpV.y * .5 + .5) * H_]; }, rank: r => byPlays[r].i, sel: () => selected && selected.t,
  cam: () => camera.position.toArray(), introDone: () => !intro.active, vel: () => vel.length(), helpText: () => help.innerText };

// deep link: #剧名
if (location.hash) { const name = decodeURIComponent(location.hash.slice(1)); const w = W.find(x => x.t === name); if (w) setTimeout(() => select(w), reduceMotion ? 0 : 3500); }

// 点星空任意处时让搜索框失焦，避免键盘被输入框吃掉
canvas.addEventListener('pointerdown', () => { if (typingInField()) document.activeElement.blur(); });
