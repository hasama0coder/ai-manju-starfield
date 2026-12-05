import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const params = new URLSearchParams(location.search);
const RECORD = params.has('record');
const VERTICAL = params.get('ratio') === '9:16' || RECORD;
if (RECORD) document.body.classList.add('recording');

const COLORS = {
  '逆袭': new THREE.Color('#ffd28a'),
  '甜宠': new THREE.Color('#ff8fb8'),
  '重生穿越': new THREE.Color('#7ad7ff'),
  '年代种田': new THREE.Color('#9dffb0'),
  '玄幻系统': new THREE.Color('#c9a0ff'),
  '豪门职场': new THREE.Color('#ffb38a'),
  '市井生活': new THREE.Color('#ffe6a8'),
  '古风权谋': new THREE.Color('#ffd86b'),
  '末世': new THREE.Color('#ff6b6b'),
  '女频': new THREE.Color('#ff9ec8'),
  '男频': new THREE.Color('#8ecbff'),
  '都市日常': new THREE.Color('#b8c4ff'),
  '其他': new THREE.Color('#d0d6e8'),
};
const FALLBACK = new THREE.Color('#cfd5e6');
function colorFor(tag) {
  return (COLORS[tag] || FALLBACK).clone();
}

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(0x000000, 0);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 5000);
camera.position.set(0, 40, 280);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.minDistance = 40;
controls.maxDistance = 680;
controls.autoRotate = false;
controls.autoRotateSpeed = 0.35;

let width = 0, height = 0;
function resize() {
  width = window.innerWidth;
  height = window.innerHeight;
  if (VERTICAL && RECORD) {
    // keep full window; recorder will set window size
  }
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
}
window.addEventListener('resize', resize);
resize();

// nebula backplate
const nebulaGeo = new THREE.SphereGeometry(1200, 32, 32);
const nebulaMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  uniforms: {
    uTime: { value: 0 },
  },
  vertexShader: `
    varying vec3 vPos;
    void main(){
      vPos = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
    }
  `,
  fragmentShader: `
    varying vec3 vPos;
    uniform float uTime;
    float hash(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7))) * 43758.5453); }
    void main(){
      vec3 n = normalize(vPos);
      float h = hash(floor(n*4.0));
      float mist = smoothstep(0.2, 1.0, n.y*0.5+0.5);
      vec3 col = mix(vec3(0.01,0.015,0.04), vec3(0.12,0.05,0.16), mist*0.55);
      col += vec3(0.18,0.08,0.02) * pow(max(0.0, n.y), 2.0) * 0.25;
      col += vec3(0.05,0.08,0.18) * h * 0.15;
      float stars = step(0.997, hash(n*400.0));
      col += stars * 0.7;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
});
scene.add(new THREE.Mesh(nebulaGeo, nebulaMat));

const raycaster = new THREE.Raycaster();
raycaster.params.Points.threshold = 2.8;
const mouse = new THREE.Vector2(-10, -10);
const tip = document.getElementById('tip');
const panel = document.getElementById('panel');

let works = [];
let points = null;
let positions, sizes, colors, picks;
let hovered = -1;
let selected = -1;
let tour = false;
let tourT = 0;
let clock = new THREE.Clock();
let recordPhase = 0;
let recordStart = 0;

function logSize(play) {
  const p = Math.max(play || 1, 1);
  const t = Math.log10(p);
  // ~6.5 (百万) to ~9.6 (几十亿)
  return THREE.MathUtils.clamp((t - 6.2) / 3.2, 0.15, 1.0);
}

const FOCUS_TAGS = ['逆袭','甜宠','重生穿越','年代种田','玄幻系统'];
function layoutGalaxy(list) {
  // spiral disc; five main genres are pulled into their own colour clusters
  const n = list.length;
  const pos = new Float32Array(n * 3);
  const centers = {};
  FOCUS_TAGS.forEach((t, i) => { const a = i / FOCUS_TAGS.length * Math.PI * 2 + 0.35; centers[t] = [Math.cos(a) * 125, (i % 2 ? 1 : -1) * 14, Math.sin(a) * 125]; });
  const rng = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
  for (let i = 0; i < n; i++) {
    const r1 = rng(i, 1), r2 = rng(i, 2), r3 = rng(i, 3), r4 = rng(i, 4);
    const arm = Math.floor(r1 * 4);
    const radius = 30 + Math.pow(r2, 0.65) * 210;
    const angle = arm * (Math.PI / 2) + radius * 0.018 + r3 * 0.9;
    const spread = (r4 - 0.5) * (12 + radius * 0.08);
    const y = (rng(i, 5) - 0.5) * (18 + (1 - radius / 250) * 50);
    let x = Math.cos(angle) * radius + spread, z = Math.sin(angle) * radius + (rng(i, 6) - 0.5) * spread * 1.2, yy = y;
    const c = centers[list[i].g];
    if (c) { x = c[0] + x * 0.30; z = c[2] + z * 0.30; yy = c[1] + y * 0.55; } else { x *= 0.82; z *= 0.82; }
    pos[i*3] = x; pos[i*3+1] = yy; pos[i*3+2] = z;
  }
  return pos;
}

function buildPoints(data) {
  works = data.works.slice().sort((a,b) => (b.p||0)-(a.p||0));
  const n = works.length;
  positions = layoutGalaxy(works);
  sizes = new Float32Array(n);
  colors = new Float32Array(n * 3);
  picks = new Float32Array(n * 3); // unique pick colors

  for (let i = 0; i < n; i++) {
    const w = works[i];
    sizes[i] = logSize(w.p);
    const c = colorFor(w.g);
    // brighten top plays
    const boost = 0.65 + sizes[i] * 0.55;
    colors[i*3] = Math.min(1, c.r * boost);
    colors[i*3+1] = Math.min(1, c.g * boost);
    colors[i*3+2] = Math.min(1, c.b * boost);
    // pick id
    const id = i + 1;
    picks[i*3] = ((id & 255)) / 255;
    picks[i*3+1] = (((id >> 8) & 255)) / 255;
    picks[i*3+2] = (((id >> 16) & 255)) / 255;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uScale: { value: window.innerHeight },
      uTime: { value: 0 },
      uHover: { value: -1 },
      uSelected: { value: -1 },
    },
    vertexShader: `
      attribute float aSize;
      attribute vec3 aColor;
      varying vec3 vColor;
      varying float vAlpha;
      uniform float uScale;
      uniform float uTime;
      uniform float uHover;
      uniform float uSelected;
      void main(){
        vColor = aColor;
        float twinkle = 0.85 + 0.15 * sin(uTime * 1.7 + position.x * 0.05 + position.z * 0.04);
        float m = aSize;
        if (float(gl_VertexID) == uHover || float(gl_VertexID) == uSelected) {
          m *= 1.85;
          twinkle = 1.0;
        }
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (m * 18.0 + 2.0) * (uScale / -mv.z) * twinkle;
        vAlpha = 0.35 + aSize * 0.65;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;
      void main(){
        vec2 uv = gl_PointCoord - 0.5;
        float d = length(uv);
        float core = smoothstep(0.22, 0.0, d);
        float glow = smoothstep(0.5, 0.0, d);
        float a = (core * 1.0 + glow * 0.55) * vAlpha;
        if (a < 0.02) discard;
        vec3 col = vColor * (0.55 + core * 1.2);
        gl_FragColor = vec4(col, a);
      }
    `,
  });

  points = new THREE.Points(geo, mat);
  scene.add(points);

  // dust field
  const dustN = 1800;
  const dustPos = new Float32Array(dustN * 3);
  for (let i = 0; i < dustN; i++) {
    const r = 40 + Math.random() * 320;
    const th = Math.random() * Math.PI * 2;
    const y = (Math.random() - 0.5) * 120;
    dustPos[i*3] = Math.cos(th) * r;
    dustPos[i*3+1] = y;
    dustPos[i*3+2] = Math.sin(th) * r;
  }
  const dust = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(dustPos, 3)),
    new THREE.PointsMaterial({ color: 0x8899cc, size: 0.7, transparent: true, opacity: 0.35, depthWrite: false })
  );
  scene.add(dust);

  document.getElementById('hook').textContent = data.hook || `我把抖音上${data.n}部AI漫剧做进了一个星空`;
  document.getElementById('hud').textContent = `${data.n} 部作品 · 数据来自潮汐情报抖音漫剧榜 · 拖动旋转 / 滚轮缩放`;

  // legend top categories
  const counts = {};
  for (const w of works) counts[w.g] = (counts[w.g] || 0) + 1;
  const top = Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0, 8);
  const legend = document.getElementById('legend');
  legend.innerHTML = top.map(([g,c]) => {
    const col = colorFor(g);
    const hex = '#' + col.getHexString();
    return `<div class="row"><i style="background:${hex};color:${hex}"></i>${g} · ${c}</div>`;
  }).join('');

  document.getElementById('loader').classList.add('hide');
}

function showTip(i, x, y) {
  if (i < 0) { tip.classList.remove('on'); return; }
  const w = works[i];
  tip.querySelector('.t').textContent = w.t;
  tip.querySelector('.m').textContent = `${w.pt || ''} · ${w.a || '未知账号'}${w.g ? ' · ' + w.g : ''}`;
  tip.style.left = Math.min(Math.max(x, 120), width - 120) + 'px';
  tip.style.top = y + 'px';
  tip.classList.add('on');
}

function openPanel(i) {
  selected = i;
  if (points) points.material.uniforms.uSelected.value = i;
  const w = works[i];
  document.getElementById('pTitle').textContent = w.t;
  const lines = [
    w.pt ? `累计播放（榜单快照） ${w.pt}` : null,
    w.a ? `账号 ${w.a}` : null,
    w.d ? `上线 ${w.d}` : null,
    w.y ? `类型 ${w.y}` : null,
    w.g ? `题材 ${w.g}` : null,
    w.e ? `集数 ${w.e}` : null,
  ].filter(Boolean);
  document.getElementById('pMeta').innerHTML = lines.join('<br>');
  panel.classList.add('on');
  document.getElementById('hero').classList.add('dim');
}

function closePanel() {
  selected = -1;
  if (points) points.material.uniforms.uSelected.value = -1;
  panel.classList.remove('on');
  if (!RECORD) document.getElementById('hero').classList.remove('dim');
}

document.getElementById('closePanel').onclick = closePanel;
document.getElementById('btnReset').onclick = () => {
  tour = false;
  camera.position.set(0, 40, 280);
  controls.target.set(0, 0, 0);
  closePanel();
};
document.getElementById('btnTour').onclick = () => {
  tour = !tour;
  document.getElementById('btnTour').textContent = tour ? '停止巡游' : '自动巡游';
  if (tour) { closePanel(); document.getElementById('hero').classList.add('dim'); }
  else if (!RECORD) document.getElementById('hero').classList.remove('dim');
};

canvas.addEventListener('pointermove', (e) => {
  if (RECORD) return;
  mouse.x = (e.clientX / width) * 2 - 1;
  mouse.y = -(e.clientY / height) * 2 + 1;
  raycaster.setFromCamera(mouse, camera);
  if (!points) return;
  const hits = raycaster.intersectObject(points);
  const i = hits.length ? hits[0].index : -1;
  hovered = i;
  points.material.uniforms.uHover.value = i;
  showTip(i, e.clientX, e.clientY);
  canvas.style.cursor = i >= 0 ? 'pointer' : 'grab';
});
canvas.addEventListener('pointerleave', () => {
  hovered = -1;
  if (points) points.material.uniforms.uHover.value = -1;
  tip.classList.remove('on');
});
canvas.addEventListener('click', (e) => {
  if (RECORD) return;
  if (hovered >= 0) openPanel(hovered);
  else closePanel();
});

function setCaption(text, show) {
  const el = document.getElementById('caption');
  document.getElementById('captionText').textContent = text || '';
  el.classList.toggle('show', !!show);
}

function updateRecord(t) {
  // 0-3s hero, 3-12 fly-in, 12-22 cruise + caption, 22-32 focus big stars, 32-42 pullback
  const hero = document.getElementById('hero');
  if (t < 3.2) {
    hero.classList.remove('dim');
    setCaption('', false);
    camera.position.set(0, 30 + t * 2, 320 - t * 8);
    controls.target.set(0, 0, 0);
  } else if (t < 12) {
    hero.classList.add('dim');
    const k = (t - 3.2) / 8.8;
    const ang = k * Math.PI * 1.2;
    const r = 260 - k * 90;
    camera.position.set(Math.sin(ang) * r, 25 + Math.sin(k*3)*12, Math.cos(ang) * r);
    controls.target.set(0, 0, 0);
    setCaption('', false);
  } else if (t < 22) {
    hero.classList.add('dim');
    const k = (t - 12) / 10;
    const ang = Math.PI * 1.2 + k * Math.PI * 0.9;
    const r = 170 - k * 40;
    camera.position.set(Math.sin(ang) * r, 18 + Math.cos(k*4)*10, Math.cos(ang) * r);
    // focus near a bright region
    controls.target.set(Math.sin(ang)*20, 0, Math.cos(ang)*20);
    if (t < 14) setCaption('点开一颗星，就是一部漫剧', true);
    else if (t < 18) setCaption('越大越亮，播放量越高', true);
    else setCaption('颜色是题材：逆袭、甜宠、重生…', true);
  } else if (t < 34) {
    const k = (t - 22) / 12;
    // dive toward top-play star approx position 0
    const tx = positions[0], ty = positions[1], tz = positions[2];
    camera.position.lerpVectors(
      new THREE.Vector3(120, 40, 120),
      new THREE.Vector3(tx + 18, ty + 10, tz + 28),
      Math.min(1, k * 1.1)
    );
    controls.target.set(tx, ty, tz);
    if (t < 26) {
      openPanel(0);
      setCaption(works[0].t, true);
    } else if (t < 30) {
      openPanel(1);
      setCaption(works[1].t, true);
    } else {
      openPanel(2);
      setCaption(works[2].t, true);
    }
  } else {
    closePanel();
    const k = Math.min(1, (t - 34) / 8);
    camera.position.lerpVectors(
      camera.position.clone(),
      new THREE.Vector3(0, 50, 300),
      0.04
    );
    controls.target.lerp(new THREE.Vector3(0,0,0), 0.05);
    hero.classList.remove('dim');
    setCaption(`一共 ${works.length} 部，全是真榜单`, true);
  }
  controls.update();
}

function animate() {
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();
  if (points) {
    points.material.uniforms.uTime.value = t;
    points.material.uniforms.uScale.value = height;
    points.rotation.y = t * 0.012;
  }
  nebulaMat.uniforms.uTime.value = t;

  if (RECORD) {
    let rt;
    if (typeof window.__RECORD_TIME__ === 'number') {
      rt = window.__RECORD_TIME__;
    } else {
      if (!recordStart) recordStart = performance.now();
      rt = (performance.now() - recordStart) / 1000;
    }
    updateRecord(rt);
    document.body.dataset.recordTime = rt.toFixed(2);
    if (rt >= 42) document.body.dataset.recordDone = '1';
  } else if (tour) {
    tourT += 0.0045;
    const r = 180 + Math.sin(tourT * 0.7) * 40;
    camera.position.x = Math.sin(tourT) * r;
    camera.position.z = Math.cos(tourT) * r;
    camera.position.y = 25 + Math.sin(tourT * 1.3) * 18;
    controls.target.set(0, 0, 0);
    controls.update();
  } else {
    controls.update();
  }
  renderer.render(scene, camera);
}

async function main() {
  const res = await fetch('./works.json');
  const data = await res.json();
  buildPoints(data);
  if (RECORD) {
    document.getElementById('hero').classList.remove('dim');
    controls.enabled = false;
  }
  animate();
  // expose for recorder
  window.__STARFIELD__ = { works, getTime: () => (performance.now() - recordStart) / 1000 };
}
main().catch(err => {
  console.error(err);
  document.getElementById('loader').innerHTML = '<div style="color:#f8b">加载失败，请用本地服务器打开</div>';
});
