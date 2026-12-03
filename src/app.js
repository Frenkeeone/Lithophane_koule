import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const $ = (id) => document.getElementById(id);
const wrap = $('view');
const statusEl = $('status');
const status = (t) => { statusEl.textContent = t; };

// ---------- renderer ----------
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
} catch (e) {
  status('Tento prohlížeč nepodporuje WebGL 2 – zkus Chrome, Edge nebo Firefox.');
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;
wrap.appendChild(renderer.domElement);

const floatBlend = renderer.extensions.has('EXT_float_blend');
const floatLinear = renderer.extensions.has('OES_texture_float_linear');

const scene = new THREE.Scene();
scene.background = new THREE.Color('#07080c');
const thickScene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 5000);
camera.position.set(0, 30, 200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

// ---------- thickness pass (cube map rendered from the light) ----------
// Every surface adds +distance when the ray from the light leaves material
// and -distance when it enters it. The sum is the wall thickness along that ray.
const thickMat = new THREE.ShaderMaterial({
  uniforms: { uLight: { value: new THREE.Vector3() }, uRef: { value: 40 } },
  vertexShader: `varying vec3 vW; varying vec3 vN;
    void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vN = mat3(modelMatrix)*normal;
      gl_Position = projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform vec3 uLight; uniform float uRef; varying vec3 vW; varying vec3 vN;
    void main(){ vec3 d = vW-uLight; float s = dot(vN,d) > 0.0 ? 1.0 : -1.0;
      gl_FragColor = vec4(s*(length(d)-uRef),0.0,0.0,1.0); }`,
  side: THREE.DoubleSide,
  depthTest: false,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.OneFactor,
  blendDstAlpha: THREE.ZeroFactor,
});

const finalMat = new THREE.ShaderMaterial({
  uniforms: {
    uThick: { value: null },
    uLight: { value: new THREE.Vector3() },
    uRef: { value: 40 },
    uK: { value: 1.7 },
    uAbs: { value: new THREE.Vector3() },
    uPower: { value: 3.4 },
    uBlur: { value: 0.25 },
    uRoom: { value: 0.06 },
    uLightCol: { value: new THREE.Color('#ffb469') },
    uFil: { value: new THREE.Color('#ffffff') },
  },
  vertexShader: `varying vec3 vW; varying vec3 vN;
    void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vN = mat3(modelMatrix)*normal;
      gl_Position = projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform samplerCube uThick; uniform vec3 uLight; uniform float uRef, uK, uPower, uBlur, uRoom;
    uniform vec3 uAbs, uLightCol, uFil; varying vec3 vW; varying vec3 vN;
    const vec2 P[8] = vec2[8](vec2(-.613,.617),vec2(.170,-.540),vec2(-.299,-.791),vec2(.645,.493),
      vec2(-.651,-.018),vec2(.821,-.127),vec2(.117,.954),vec2(-.106,.258));
    vec3 tr(vec3 dir){ float t = max(textureCube(uThick,dir).r,0.0); return exp(-t*(vec3(uK)+uAbs)); }
    void main(){
      vec3 d = vW-uLight; float dist = max(length(d),1e-3); vec3 dir = d/dist;
      vec3 up = abs(dir.y) < 0.9 ? vec3(0.0,1.0,0.0) : vec3(1.0,0.0,0.0);
      vec3 t1 = normalize(cross(dir,up)); vec3 t2 = cross(dir,t1);
      float a = uBlur/dist;
      vec3 T = tr(dir)*2.0;
      for(int i=0;i<8;i++){ T += tr(normalize(dir+(t1*P[i].x+t2*P[i].y)*a)); }
      T /= 10.0;
      float fall = clamp((uRef*uRef)/(dist*dist), 0.0, 6.0);
      vec3 col = uLightCol*uPower*T*fall;
      vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;
      float dif = 0.3+0.7*max(dot(n,normalize(vec3(0.4,1.0,0.7))),0.0);
      col += uRoom*uFil*dif;
      gl_FragColor = vec4(col,1.0);
    }`,
  side: THREE.DoubleSide,
});

let cubeRes = 1024, thickRT = null, cubeCam = null;
function makeCube() {
  if (thickRT) thickRT.dispose();
  const type = floatBlend ? THREE.FloatType : THREE.HalfFloatType;
  const filt = type === THREE.FloatType && !floatLinear ? THREE.NearestFilter : THREE.LinearFilter;
  thickRT = new THREE.WebGLCubeRenderTarget(cubeRes, {
    type, format: THREE.RedFormat, minFilter: filt, magFilter: filt, generateMipmaps: false, depthBuffer: false,
  });
  cubeCam = new THREE.CubeCamera(0.05, 5000, thickRT);
  finalMat.uniforms.uThick.value = thickRT.texture;
}
makeCube();

const mesh = new THREE.Mesh(new THREE.BufferGeometry(), finalMat);
const tmesh = new THREE.Mesh(mesh.geometry, thickMat);
mesh.frustumCulled = tmesh.frustumCulled = false;
scene.add(mesh);
thickScene.add(tmesh);

const lightPos = new THREE.Vector3();
let lightOffset = 0;

function updateThickness() {
  const g = mesh.geometry;
  const pos = g.getAttribute('position');
  if (!pos) return;
  lightPos.set(0, lightOffset, 0);
  // reference radius: average distance of a vertex sample from the light (keeps float values small)
  let sum = 0, n = 0;
  const step = Math.max(1, Math.floor(pos.count / 20000));
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += step) { v.fromBufferAttribute(pos, i); sum += v.distanceTo(lightPos); n++; }
  const ref = n ? sum / n : 40;
  thickMat.uniforms.uLight.value.copy(lightPos);
  thickMat.uniforms.uRef.value = ref;
  finalMat.uniforms.uLight.value.copy(lightPos);
  finalMat.uniforms.uRef.value = ref;
  cubeCam.position.copy(lightPos);
  cubeCam.updateMatrixWorld(true);
  const prev = renderer.getClearColor(new THREE.Color());
  const prevA = renderer.getClearAlpha();
  renderer.setClearColor(0x000000, 0);
  cubeCam.update(renderer, thickScene);
  renderer.setClearColor(prev, prevA);
}

// ---------- post processing ----------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.7, 0.55, 0.8);
composer.addPass(bloom);
composer.addPass(new OutputPass());

function resize() {
  const w = Math.max(1, wrap.clientWidth), h = Math.max(1, wrap.clientHeight);
  renderer.setSize(w, h);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
const ro = new ResizeObserver(resize);
ro.observe(wrap);
resize();

// ---------- models ----------
const models = [];
let current = -1;

function prepGeometry(geom, zUp) {
  if (geom.index) geom = geom.toNonIndexed();
  for (const k of Object.keys(geom.attributes)) if (k !== 'position') geom.deleteAttribute(k);
  if (zUp) geom.rotateX(-Math.PI / 2);
  recentre(geom);
  return geom;
}
function recentre(geom) {
  geom.computeBoundingBox();
  const c = geom.boundingBox.getCenter(new THREE.Vector3());
  geom.translate(-c.x, -c.y, -c.z);
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
}

function addModel(name, geom) {
  models.push({ name, geom });
  selectModel(models.length - 1, true);
  renderList();
}

function selectModel(i, fit) {
  current = i;
  const g = models[i].geom;
  mesh.geometry = g;
  tmesh.geometry = g;
  const R = g.boundingSphere.radius;
  const s = $('lightH');
  s.min = (-R).toFixed(0);
  s.max = R.toFixed(0);
  lightOffset = models[i].light ?? 0;
  s.value = lightOffset;
  showLightH();
  updateThickness();
  if (fit) fitCamera(R);
  const tris = g.getAttribute('position').count / 3;
  const size = g.boundingBox.getSize(new THREE.Vector3());
  $('info').textContent = `${Math.round(tris).toLocaleString('cs-CZ')} trojúhelníků · ${size.x.toFixed(0)} × ${size.z.toFixed(0)} × ${size.y.toFixed(0)} mm`;
  renderList();
}

function fitDist(R) {
  const v = THREE.MathUtils.degToRad(camera.fov / 2);
  const h = Math.atan(Math.tan(v) * camera.aspect);
  return (R / Math.sin(Math.min(v, h))) * 1.15;
}
function fitCamera(R) {
  const dist = fitDist(R);
  controls.target.set(0, 0, 0);
  camera.position.set(0, dist * 0.18, dist);
  camera.near = Math.max(0.1, dist / 200);
  camera.far = dist * 20;
  camera.updateProjectionMatrix();
  controls.update();
}

function renderList() {
  const ul = $('models');
  ul.innerHTML = '';
  models.forEach((m, i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.textContent = m.name;
    b.className = i === current ? 'on' : '';
    b.addEventListener('click', () => selectModel(i, true));
    const x = document.createElement('button');
    x.textContent = '×';
    x.className = 'x';
    x.title = 'Odebrat';
    x.addEventListener('click', () => removeModel(i));
    li.append(b, x);
    ul.appendChild(li);
  });
  $('empty').hidden = models.length > 0;
}

function removeModel(i) {
  const [m] = models.splice(i, 1);
  if (models.length === 0) {
    current = -1;
    mesh.geometry = tmesh.geometry = new THREE.BufferGeometry();
    $('info').textContent = '';
  } else if (i === current || current >= models.length) {
    selectModel(Math.min(i, models.length - 1), true);
  } else if (i < current) {
    current--;
  }
  m.geom.dispose();
  renderList();
}

async function loadFiles(files) {
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) {
      try { await loadPreviewFile(f.name.replace(/\.zip$/i, ''), await f.arrayBuffer()); status(`Náhled ${f.name} načten.`); }
      catch (e) { console.error(e); status(`${f.name} není soubor náhledu.`); }
      continue;
    }
    if (!/\.stl$/i.test(f.name)) { status(`${f.name} není STL – přeskočeno.`); continue; }
    status(`Načítám ${f.name} (${(f.size / 1048576).toFixed(1)} MB)…`);
    await new Promise((r) => setTimeout(r, 30));
    try {
      const buf = await f.arrayBuffer();
      const geom = prepGeometry(new STLLoader().parse(buf), $('zup').checked);
      addModel(f.name.replace(/\.stl$/i, ''), geom);
      status(`Hotovo: ${f.name}`);
    } catch (e) {
      console.error(e);
      status(`Soubor ${f.name} se nepodařilo načíst.`);
    }
  }
}

$('file').addEventListener('change', (e) => { loadFiles([...e.target.files]); e.target.value = ''; });
['dragenter', 'dragover'].forEach((t) => document.addEventListener(t, (e) => { e.preventDefault(); document.body.classList.add('drag'); }));
['dragleave', 'drop'].forEach((t) => document.addEventListener(t, (e) => { e.preventDefault(); if (t === 'drop' || e.relatedTarget === null) document.body.classList.remove('drag'); }));
document.addEventListener('drop', (e) => { if (e.dataTransfer?.files?.length) loadFiles([...e.dataTransfer.files]); });

// ---------- demo ball ----------
function makeDemo() {
  const W = 1024, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#fff';
  for (let i = 0; i < 160; i++) {
    const x = rnd() * W, y = 40 + rnd() * 170, r = 1 + rnd() * 2.6;
    g.globalAlpha = 0.5 + rnd() * 0.5;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
  // moon
  g.beginPath(); g.arc(W * 0.62, 120, 34, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#000'; g.beginPath(); g.arc(W * 0.62 + 16, 110, 30, 0, Math.PI * 2); g.fill();
  // text
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.font = 'bold 64px Georgia, "Times New Roman", serif';
  g.fillText('Veselé Vánoce', W * 0.25, 300);
  g.fillText('PF 2027', W * 0.75, 300);
  // hills and trees
  g.fillStyle = '#9a9a9a';
  g.beginPath(); g.moveTo(0, H);
  for (let x = 0; x <= W; x += 8) g.lineTo(x, 380 + Math.sin(x / 70) * 14 + Math.sin(x / 23) * 5);
  g.lineTo(W, H); g.fill();
  g.fillStyle = '#000';
  for (let i = 0; i < 26; i++) {
    const x = (i / 26) * W + 10, h = 40 + rnd() * 34, base = 390 + Math.sin(x / 70) * 14;
    g.beginPath(); g.moveTo(x, base - h); g.lineTo(x - h * 0.33, base); g.lineTo(x + h * 0.33, base); g.fill();
  }
  const img = g.getImageData(0, 0, W, H).data;
  const lum = (u, v) => {
    const x = Math.min(W - 1, Math.max(0, u * (W - 1))), y = Math.min(H - 1, Math.max(0, v * (H - 1)));
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1);
    const fx = x - x0, fy = y - y0, p = (xx, yy) => img[(yy * W + xx) * 4] / 255;
    return (p(x0, y0) * (1 - fx) + p(x1, y0) * fx) * (1 - fy) + (p(x0, y1) * (1 - fx) + p(x1, y1) * fx) * fy;
  };
  const R = 40, SU = 640, SV = 320, vMax = Math.PI - 0.55;
  const pos = [], idx = [];
  const ring = (inner) => {
    const start = pos.length / 3;
    for (let iy = 0; iy <= SV; iy++) {
      const v = iy / SV, th = v * vMax;
      for (let ix = 0; ix <= SU; ix++) {
        const u = ix / SU, ph = u * Math.PI * 2;
        let r = R;
        if (inner) r = R - (0.8 + 2.4 * (1 - lum(u, th / Math.PI)));
        pos.push(-r * Math.cos(ph) * Math.sin(th), r * Math.cos(th), r * Math.sin(ph) * Math.sin(th));
      }
    }
    for (let iy = 0; iy < SV; iy++) for (let ix = 0; ix < SU; ix++) {
      const a = start + iy * (SU + 1) + ix + 1, b = start + iy * (SU + 1) + ix;
      const cc = start + (iy + 1) * (SU + 1) + ix, d = start + (iy + 1) * (SU + 1) + ix + 1;
      if (iy !== 0) inner ? idx.push(a, d, b) : idx.push(a, b, d);
      inner ? idx.push(b, d, cc) : idx.push(b, cc, d);
    }
    return start;
  };
  const o = ring(false), i0 = ring(true);
  // close the bottom rim between outer and inner wall
  const ro0 = o + SV * (SU + 1), ri0 = i0 + SV * (SU + 1);
  for (let ix = 0; ix < SU; ix++) {
    const a = ro0 + ix, b = ro0 + ix + 1, c2 = ri0 + ix, d = ri0 + ix + 1;
    idx.push(a, c2, b, b, c2, d);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setIndex(idx);
  // fix rim winding automatically: rim normal must point away from the ball centre axis region (downwards)
  const ng = prepGeometry(geom, false);
  addModel('Ukázková koule', ng);
}
$('demo').addEventListener('click', () => { status('Generuji ukázku…'); setTimeout(() => { makeDemo(); status('Ukázková koule je načtená.'); }, 20); });

// ---------- controls ----------
function showLightH() {
  const v = Number(lightOffset);
  $('lightHv').textContent = v === 0 ? 've středu' : `${v > 0 ? '+' : ''}${v} mm`;
}
$('lightH').addEventListener('input', (e) => {
  lightOffset = Number(e.target.value);
  if (current >= 0) models[current].light = lightOffset;
  showLightH();
  updateThickness();
});

let lightOn = true, power = 3.4;
const setPower = () => { finalMat.uniforms.uPower.value = lightOn ? power : 0; };
$('on').addEventListener('change', (e) => { lightOn = e.target.checked; setPower(); });
$('power').addEventListener('input', (e) => { power = Number(e.target.value); $('powerv').textContent = power.toFixed(1); setPower(); });

const setLightCol = (hex) => {
  finalMat.uniforms.uLightCol.value.set(hex);
  $('lcol').value = hex;
  document.querySelectorAll('.sw').forEach((b) => b.classList.toggle('on', b.dataset.c === hex));
};
document.querySelectorAll('.sw').forEach((b) => b.addEventListener('click', () => setLightCol(b.dataset.c)));
$('lcol').addEventListener('input', (e) => setLightCol(e.target.value));

const setFil = (hex) => {
  const c = new THREE.Color(hex);
  finalMat.uniforms.uFil.value.copy(c);
  const ab = (x) => -Math.log(Math.max(x, 0.03)) * 0.5;
  const lin = c.clone(); // already linear in three
  finalMat.uniforms.uAbs.value.set(ab(lin.r), ab(lin.g), ab(lin.b));
};
$('fil').addEventListener('input', (e) => setFil(e.target.value));
setFil('#ffffff');

$('k').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  finalMat.uniforms.uK.value = v;
  $('kv').textContent = v < 0.7 ? 'hodně průsvitný' : v < 1.8 ? "běžné bílé PLA" : 'málo průsvitný';
});
$('blur').addEventListener('input', (e) => { finalMat.uniforms.uBlur.value = Number(e.target.value); $('blurv').textContent = `${Number(e.target.value).toFixed(2)} mm`; });
$('room').addEventListener('input', (e) => { finalMat.uniforms.uRoom.value = Number(e.target.value); });
$('glow').addEventListener('input', (e) => { bloom.strength = Number(e.target.value); });
$('bg').addEventListener('input', (e) => { scene.background.set(e.target.value); });
$('quality').addEventListener('change', (e) => { cubeRes = Number(e.target.value); makeCube(); updateThickness(); });

function rotateCurrent(axis) {
  if (current < 0) return;
  const g = models[current].geom;
  if (axis === 'x') g.rotateX(Math.PI / 2); else if (axis === 'flip') g.rotateZ(Math.PI); else g.rotateZ(Math.PI / 2);
  if (axis === 'flip') models[current].light = -(models[current].light || 0);
  recentre(g);
  selectModel(current, false);
}
$('rotx').addEventListener('click', () => rotateCurrent('x'));
$('rotz').addEventListener('click', () => rotateCurrent('z'));
$('flip').addEventListener('click', () => rotateCurrent('flip'));
$('fit').addEventListener('click', () => { if (current >= 0) fitCamera(models[current].geom.boundingSphere.radius); });

let spin = false;
$('spin').addEventListener('change', (e) => { spin = e.target.checked; });

// ---------- export ----------
const modal = $('modal');
function showModal(kind, blob, filename) {
  const url = URL.createObjectURL(blob);
  const box = $('mbody');
  box.innerHTML = '';
  const el = document.createElement(kind === 'img' ? 'img' : 'video');
  el.src = url;
  if (kind === 'video') { el.controls = true; el.loop = true; el.autoplay = true; el.muted = true; el.playsInline = true; }
  box.appendChild(el);
  pending = { url, blob, filename };
  $('mmsg').textContent = '';
  modal.hidden = false;
}
let pending = null, dl = null;
if (window.claude && window.claude.use) window.claude.use('downloads').then((d) => { dl = d; }).catch(() => {});
$('mdl').addEventListener('click', async () => {
  if (!pending) return;
  const blob = pending.blob;
  if (dl) {
    try { await dl.save({ filename: pending.filename, data: blob }); $('mmsg').textContent = 'Uloženo.'; }
    catch (e) { $('mmsg').textContent = e && e.code === 'declined' ? 'Stažení zrušeno.' : 'Stažení se nepovedlo – zkus pravé tlačítko → Uložit jako.'; }
    return;
  }
  const a = document.createElement('a');
  a.href = pending.url; a.download = pending.filename;
  document.body.appendChild(a); a.click(); a.remove();
});
$('mclose').addEventListener('click', () => { modal.hidden = true; $('mbody').innerHTML = ''; });
modal.addEventListener('click', (e) => { if (e.target === modal) $('mclose').click(); });

const baseName = () => (current >= 0 ? models[current].name : 'koule').replace(/[^\p{L}\p{N} _.-]/gu, '');
$('snap').addEventListener('click', () => {
  composer.render();
  renderer.domElement.toBlob((b) => { if (b) showModal('img', b, `${baseName()} sviti.png`); }, 'image/png');
});

let rec = null;
$('rec').addEventListener('click', () => {
  if (rec || current < 0) return;
  if (!window.MediaRecorder || !renderer.domElement.captureStream) { status('Tento prohlížeč neumí nahrávat video.'); return; }
  const types = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  const mime = types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
  const stream = renderer.domElement.captureStream(30);
  const mr = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 10e6 } : undefined);
  const chunks = [];
  mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  mr.onstop = () => {
    const type = mr.mimeType || mime || 'video/webm';
    const blob = new Blob(chunks, { type });
    showModal('video', blob, `${baseName()} sviti.${type.includes('mp4') ? 'mp4' : 'webm'}`);
    $('rec').disabled = false;
    $('rec').textContent = 'Natočit video (8 s)';
    status('Video je hotové.');
  };
  rec = { mr, start: performance.now(), off: camera.position.clone().sub(controls.target) };
  $('rec').disabled = true;
  mr.start(250);
});

// ---------- loop ----------
let last = performance.now();
const Y = new THREE.Vector3(0, 1, 0);
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (rec) {
    const t = (now - rec.start) / 1000;
    const off = rec.off.clone().applyAxisAngle(Y, (Math.min(t, 8) / 8) * Math.PI * 2);
    camera.position.copy(controls.target).add(off);
    $('rec').textContent = `Nahrávám… ${Math.max(0, Math.ceil(8 - t))} s`;
    if (t >= 8) { const r = rec; rec = null; r.mr.stop(); }
  } else if (spin) {
    const off = camera.position.clone().sub(controls.target).applyAxisAngle(Y, dt * (Math.PI * 2) / 12);
    camera.position.copy(controls.target).add(off);
  }
  controls.update();
  composer.render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ---------- customer preview: compact file + viewer ----------
const PAGES_URL = 'https://frenkeeone.github.io/Lithophane_koule/';
const SETTING_IDS = ['power', 'lcol', 'fil', 'k', 'blur', 'room', 'glow', 'bg', 'quality'];

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
const streamBytes = (u8, tr) => new Response(new Blob([u8]).stream().pipeThrough(tr)).arrayBuffer();

function readSettings() {
  const o = {};
  for (const id of SETTING_IDS) o[id] = $(id).value;
  o.light = lightOffset;
  o.cam = camera.position.toArray().map((v) => +v.toFixed(2));
  o.target = controls.target.toArray().map((v) => +v.toFixed(2));
  return o;
}
function applySettings(o) {
  for (const id of SETTING_IDS) {
    if (o[id] === undefined) continue;
    const el = $(id);
    el.value = o[id];
    el.dispatchEvent(new Event(id === 'quality' ? 'change' : 'input'));
  }
  if (o.lcol) setLightCol(o.lcol);
}

async function encodeModel(m) {
  const g = m.geom;
  const pos = g.getAttribute('position').array;
  const n = pos.length / 3;
  const bb = g.boundingBox;
  const mn = bb.min.toArray(), sz = bb.getSize(new THREE.Vector3()).toArray().map((v) => Math.max(v, 1e-6));
  const map = new Map();
  const verts = [];
  const idx = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const qx = Math.round(((pos[i * 3] - mn[0]) / sz[0]) * 65535);
    const qy = Math.round(((pos[i * 3 + 1] - mn[1]) / sz[1]) * 65535);
    const qz = Math.round(((pos[i * 3 + 2] - mn[2]) / sz[2]) * 65535);
    const key = (qx * 65536 + qy) * 65536 + qz;
    let id = map.get(key);
    if (id === undefined) { id = verts.length / 3; map.set(key, id); verts.push(qx, qy, qz); }
    idx[i] = id;
  }
  for (let i = n - 1; i > 0; i--) idx[i] -= idx[i - 1];
  const head = new TextEncoder().encode(JSON.stringify({ v: 1, name: m.name, min: mn, size: sz, settings: readSettings() }));
  const vcount = verts.length / 3;
  const headPad = (4 - ((12 + head.length) % 4)) % 4;
  const vbytes = vcount * 6, vPad = (4 - (vbytes % 4)) % 4;
  const total = 12 + head.length + headPad + 8 + vbytes + vPad + n * 4;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  out.set([75, 79, 85, 76], 0); // KOUL
  dv.setUint32(4, 1, true);
  dv.setUint32(8, head.length, true);
  out.set(head, 12);
  let o = 12 + head.length + headPad;
  dv.setUint32(o, vcount, true); dv.setUint32(o + 4, n, true); o += 8;
  out.set(new Uint8Array(Uint16Array.from(verts).buffer), o); o += vbytes + vPad;
  out.set(new Uint8Array(idx.buffer), o);
  return out;
}

async function makeZip(name, raw) {
  const comp = new Uint8Array(await streamBytes(raw, new CompressionStream('deflate-raw')));
  const fname = new TextEncoder().encode(name);
  const crc = crc32(raw);
  const lh = new Uint8Array(30 + fname.length), ld = new DataView(lh.buffer);
  ld.setUint32(0, 0x04034b50, true); ld.setUint16(4, 20, true); ld.setUint16(8, 8, true);
  ld.setUint32(14, crc, true); ld.setUint32(18, comp.length, true); ld.setUint32(22, raw.length, true);
  ld.setUint16(26, fname.length, true); lh.set(fname, 30);
  const ch = new Uint8Array(46 + fname.length), cd = new DataView(ch.buffer);
  cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(10, 8, true);
  cd.setUint32(16, crc, true); cd.setUint32(20, comp.length, true); cd.setUint32(24, raw.length, true);
  cd.setUint16(28, fname.length, true); ch.set(fname, 46);
  const end = new Uint8Array(22), ed = new DataView(end.buffer);
  ed.setUint32(0, 0x06054b50, true); ed.setUint16(8, 1, true); ed.setUint16(10, 1, true);
  ed.setUint32(12, ch.length, true); ed.setUint32(16, lh.length + comp.length, true);
  return new Blob([lh, comp, ch, end], { type: 'application/zip' });
}

async function readZip(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x04034b50) throw new Error('not zip');
  const method = dv.getUint16(8, true), csize = dv.getUint32(18, true);
  const start = 30 + dv.getUint16(26, true) + dv.getUint16(28, true);
  const data = new Uint8Array(buf, start, csize);
  return method === 8 ? new Uint8Array(await streamBytes(data, new DecompressionStream('deflate-raw'))) : data.slice();
}

function decodeModel(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (String.fromCharCode(u8[0], u8[1], u8[2], u8[3]) !== 'KOUL') throw new Error('bad file');
  const hl = dv.getUint32(8, true);
  const head = JSON.parse(new TextDecoder().decode(u8.subarray(12, 12 + hl)));
  let o = 12 + hl; o += (4 - (o % 4)) % 4;
  const vcount = dv.getUint32(o, true), n = dv.getUint32(o + 4, true); o += 8;
  const q = new Uint16Array(u8.buffer.slice(u8.byteOffset + o, u8.byteOffset + o + vcount * 6));
  o += vcount * 6; o += (4 - (o % 4)) % 4;
  const d = new Int32Array(u8.buffer.slice(u8.byteOffset + o, u8.byteOffset + o + n * 4));
  const pos = new Float32Array(n * 3);
  const { min: mn, size: sz } = head;
  let id = 0;
  for (let i = 0; i < n; i++) {
    id += d[i];
    pos[i * 3] = mn[0] + (q[id * 3] / 65535) * sz[0];
    pos[i * 3 + 1] = mn[1] + (q[id * 3 + 1] / 65535) * sz[1];
    pos[i * 3 + 2] = mn[2] + (q[id * 3 + 2] / 65535) * sz[2];
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return { head, geom: prepGeometry(geom, false) };
}

const slugify = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'koule';
const randTag = () => Math.random().toString(36).slice(2, 6);
const baseUrl = () => (location.hostname.endsWith('github.io') ? location.origin + location.pathname.replace(/index\.html$/, '') : PAGES_URL);

const share = $('share');
function openShare() {
  if (current < 0) { status('Nejdřív nahraj STL.'); return; }
  $('sname').value = `${slugify(models[current].name)}-${randTag()}`;
  $('smsg').textContent = '';
  updateLink();
  $('linkbox').hidden = canApi;
  $('sopen').hidden = true;
  ghState();
  share.hidden = false;
  ghList();
}
function updateLink() {
  const slug = slugify($('sname').value);
  $('slink').value = `${baseUrl()}?k=${slug}`;
  $('sfile').textContent = `${slug}.zip`;
}
$('sharebtn').addEventListener('click', openShare);
$('sname').addEventListener('input', updateLink);
$('sclose').addEventListener('click', () => { share.hidden = true; });
share.addEventListener('click', (e) => { if (e.target === share) share.hidden = true; });
$('scopy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('slink').value); $('smsg').textContent = 'Odkaz zkopírován.'; }
  catch { $('slink').select(); $('smsg').textContent = 'Označeno – zkopíruj Ctrl+C.'; }
});
$('ssave').addEventListener('click', async () => {
  const btn = $('ssave');
  btn.disabled = true;
  $('smsg').textContent = 'Připravuji soubor…';
  try {
    const slug = slugify($('sname').value);
    const raw = await encodeModel(models[current]);
    const zip = await makeZip('koule.bin', raw);
    const fname = `${slug}.zip`;
    if (dl) {
      try { await dl.save({ filename: fname, data: zip }); $('smsg').textContent = `Uloženo (${(zip.size / 1048576).toFixed(1)} MB).`; }
      catch (e) { $('smsg').textContent = e && e.code === 'declined' ? 'Stažení zrušeno.' : 'Stažení se nepovedlo.'; }
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(zip); a.download = fname;
      document.body.appendChild(a); a.click(); a.remove();
      $('smsg').textContent = `Staženo (${(zip.size / 1048576).toFixed(1)} MB).`;
    }
  } catch (e) {
    console.error(e);
    $('smsg').textContent = 'Soubor se nepodařilo vytvořit (zkus Chrome nebo Edge).';
  }
  btn.disabled = false;
});

// ---------- direct upload to GitHub (works on the github.io version) ----------
const GH_REPO = 'Frenkeeone/Lithophane_koule';
const GH_API = `https://api.github.com/repos/${GH_REPO}/contents/nahledy`;
const canApi = location.hostname.endsWith('github.io') || location.hostname === 'localhost' || location.protocol === 'file:';
const lsGet = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const lsSet = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* no storage */ } };
const ghHeaders = () => ({ Authorization: `Bearer ${lsGet('ghToken')}`, Accept: 'application/vnd.github+json' });
const blobB64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });

function ghState() {
  $('ghbox').hidden = !canApi;
  $('ghelse').hidden = canApi;
  $('ghtok').hidden = !canApi || !!lsGet('ghToken');
  $('ghup').hidden = !canApi || !lsGet('ghToken');
  $('ghlistbox').hidden = !canApi || !lsGet('ghToken');
}
$('ghsave').addEventListener('click', () => {
  const t = $('ghtoken').value.trim();
  if (!t) return;
  lsSet('ghToken', t);
  $('ghtoken').value = '';
  ghState();
  $('smsg').textContent = 'Token uložen. Teď klikni na oranžové tlačítko Nahrát a vytvořit odkaz.';
  ghList();
});
$('ghforget').addEventListener('click', () => { lsSet('ghToken', ''); ghState(); $('smsg').textContent = 'Token smazán z prohlížeče.'; });

$('ghup').addEventListener('click', async () => {
  const btn = $('ghup');
  const slug = slugify($('sname').value);
  btn.disabled = true;
  $('smsg').textContent = 'Připravuji náhled…';
  try {
    const zip = await makeZip('koule.bin', await encodeModel(models[current]));
    $('smsg').textContent = `Nahrávám na GitHub (${(zip.size / 1048576).toFixed(1)} MB)…`;
    const res = await fetch(`${GH_API}/${slug}.zip`, {
      method: 'PUT',
      headers: { ...ghHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: `Náhled ${slug}`, content: await blobB64(zip) }),
    });
    if (res.status === 422) { $('smsg').textContent = 'Náhled s tímhle názvem už existuje – změň název.'; }
    else if (res.status === 401 || res.status === 403 || res.status === 404) {
      $('smsg').textContent = 'GitHub token nefunguje (neplatný, vypršel nebo nemá právo zapisovat). Zadej nový.';
      lsSet('ghToken', ''); ghState();
    } else if (!res.ok) { $('smsg').textContent = `GitHub odmítl nahrání (chyba ${res.status}).`; }
    else {
      updateLink();
      $('linkbox').hidden = false;
      $('slink').value = `${baseUrl()}?k=${slug}`;
      $('sopen').href = $('slink').value;
      $('sopen').hidden = false;
      try { await navigator.clipboard.writeText($('slink').value); $('smsg').textContent = `Hotovo – náhled „${slug}" je nahraný a odkaz zkopírovaný.`; }
      catch { $('smsg').textContent = `Hotovo – náhled „${slug}" je nahraný, zkopíruj odkaz.`; }
      ghList();
    }
  } catch (e) {
    console.error(e);
    $('smsg').textContent = 'Nahrání se nepovedlo – zkontroluj připojení.';
  }
  btn.disabled = false;
});

async function ghList() {
  const ul = $('ghlist');
  if (!canApi || !lsGet('ghToken')) return;
  ul.innerHTML = '<li class="fn">Načítám…</li>';
  try {
    const res = await fetch(`${GH_API}?t=${Date.now()}`, { headers: ghHeaders() });
    const items = res.ok ? (await res.json()).filter((f) => /\.zip$/i.test(f.name)) : [];
    ul.innerHTML = '';
    if (!items.length) { ul.innerHTML = '<li class="fn">Zatím žádné náhledy.</li>'; return; }
    for (const f of items) {
      const slug = f.name.replace(/\.zip$/i, '');
      const li = document.createElement('li');
      const nm = document.createElement('span'); nm.textContent = slug; nm.className = 'gname';
      const cp = document.createElement('button'); cp.type = 'button'; cp.textContent = 'Kopírovat odkaz';
      cp.addEventListener('click', async () => {
        const url = `${baseUrl()}?k=${slug}`;
        $('slink').value = url; $('linkbox').hidden = false; $('sopen').href = url; $('sopen').hidden = false;
        try { await navigator.clipboard.writeText(url); $('smsg').textContent = `Zkopírován odkaz na už nahraný náhled „${slug}".`; } catch { $('smsg').textContent = `Odkaz na „${slug}" je výš – zkopíruj ho.`; }
      });
      const del = document.createElement('button'); del.type = 'button'; del.textContent = 'Smazat';
      del.addEventListener('click', async () => {
        if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = 'Opravdu?'; return; }
        del.disabled = true;
        const r = await fetch(`${GH_API}/${f.name}`, {
          method: 'DELETE', headers: { ...ghHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: `Smazán náhled ${slug}`, sha: f.sha }),
        }).catch(() => null);
        $('smsg').textContent = r && r.ok ? `Náhled ${slug} smazán.` : 'Smazání se nepovedlo.';
        ghList();
      });
      li.append(nm, cp, del);
      ul.appendChild(li);
    }
  } catch (e) {
    console.error(e);
    ul.innerHTML = '<li class="fn">Seznam se nepodařilo načíst.</li>';
  }
}

// zip previews can also be opened in the tool itself (drag & drop or upload)
async function loadPreviewFile(name, buf) {
  const { head, geom } = decodeModel(await readZip(buf));
  addModel(head.name || name, geom);
  models[current].light = head.settings?.light ?? 0;
  selectModel(current, true);
  applySettings(head.settings || {});
  if (head.settings?.cam) {
    controls.target.fromArray(head.settings.target || [0, 0, 0]);
    const dir = new THREE.Vector3().fromArray(head.settings.cam).sub(controls.target).normalize();
    camera.position.copy(controls.target).addScaledVector(dir, fitDist(models[current].geom.boundingSphere.radius));
    controls.update();
  }
  return head;
}
window.__loadPreviewFile = loadPreviewFile;

// ---------- start ----------
const params = new URLSearchParams(location.search);
const key = (params.get('k') || '').replace(/[^a-z0-9-]/gi, '');
if (key) {
  document.body.classList.add('customer');
  resize();
  (async () => {
    try {
      let res = await fetch(`nahledy/${key}.zip`).catch(() => null);
      // a freshly uploaded preview is on GitHub before the Pages site rebuilds
      if (!res || !res.ok) res = await fetch(`https://raw.githubusercontent.com/Frenkeeone/Lithophane_koule/main/nahledy/${key}.zip?t=${Date.now()}`);
      if (!res.ok) throw new Error('missing');
      const total = Number(res.headers.get('content-length')) || 0;
      const reader = res.body.getReader();
      const parts = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value); got += value.length;
        status(total ? `Načítám náhled… ${Math.round((got / total) * 100)} %` : `Načítám náhled… ${(got / 1048576).toFixed(1)} MB`);
      }
      status('Připravuji světlo…');
      await new Promise((r) => setTimeout(r, 30));
      const buf = await new Blob(parts).arrayBuffer();
      await loadPreviewFile(key, buf);
      status('');
      spin = true;
      $('cspin').setAttribute('aria-pressed', 'true');
    } catch (e) {
      console.error(e);
      status('Náhled se nepodařilo načíst. Zkontrolujte prosím odkaz.');
    }
  })();
  controls.addEventListener('start', () => { spin = false; $('cspin').setAttribute('aria-pressed', 'false'); });
  $('clight').addEventListener('click', () => {
    lightOn = !lightOn; $('on').checked = lightOn; setPower();
    $('clight').textContent = lightOn ? 'Zhasnout' : 'Rozsvítit';
    finalMat.uniforms.uRoom.value = lightOn ? Number($('room').value) : 0.7;
  });
  $('cspin').addEventListener('click', () => { spin = !spin; $('cspin').setAttribute('aria-pressed', String(spin)); });
} else {
  makeDemo();
  status(floatBlend ? 'Připraveno. Přetáhni sem STL.' : 'Připraveno (snížená přesnost).');
}

