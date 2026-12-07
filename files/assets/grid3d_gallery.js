import * as THREE from 'three';
import { OrbitControls } from './three/OrbitControls.js';

const PB_CORAL = 0xFF8F78;
const PROBE_BLUE = 0x3b48c4;

function srgbToLin(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function roundedRectShape(half, r) {
  const s = new THREE.Shape();
  const h = half;
  s.moveTo(-h + r, -h);
  s.lineTo(h - r, -h);
  s.quadraticCurveTo(h, -h, h, -h + r);
  s.lineTo(h, h - r);
  s.quadraticCurveTo(h, h, h - r, h);
  s.lineTo(-h + r, h);
  s.quadraticCurveTo(-h, h, -h, h - r);
  s.lineTo(-h, -h + r);
  s.quadraticCurveTo(-h, -h, -h + r, -h);
  return s;
}

function roundedRectPath(half, r) {
  const p = new THREE.Path();
  const h = half;
  p.moveTo(-h + r, -h);
  p.lineTo(h - r, -h);
  p.quadraticCurveTo(h, -h, h, -h + r);
  p.lineTo(h, h - r);
  p.quadraticCurveTo(h, h, h - r, h);
  p.lineTo(-h + r, h);
  p.quadraticCurveTo(-h, h, -h, h - r);
  p.lineTo(-h, -h + r);
  p.quadraticCurveTo(-h, -h, -h + r, -h);
  return p;
}

function decodeMesh(buf, meta, hasColors) {
  const nv = meta.nv, nf = meta.nf;
  const q = new Int16Array(buf, meta.posOff, nv * 3);
  const pos = new Float32Array(nv * 3);
  const cx = meta.center[0], cy = meta.center[1], cz = meta.center[2];
  const sx = meta.scale[0] / 32767.0, sy = meta.scale[1] / 32767.0, sz = meta.scale[2] / 32767.0;
  for (let i = 0; i < nv; i++) {
    const j = i * 3;
    pos[j] = q[j] * sx + cx;
    pos[j + 1] = q[j + 1] * sy + cy;
    pos[j + 2] = q[j + 2] * sz + cz;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));

  if (hasColors && meta.colOff !== undefined) {
    const colU8 = new Uint8Array(buf, meta.colOff, nv * 3);
    const col = new Float32Array(nv * 3);
    for (let i = 0; i < nv * 3; i++) col[i] = srgbToLin(colU8[i] / 255.0);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }

  const idx = meta.idx32
    ? new Uint32Array(buf, meta.idxOff, nf * 3)
    : new Uint16Array(buf, meta.idxOff, nf * 3);
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  return geo;
}

function makeStudioEnv(renderer) {
  // Custom procedural 3-softbox studio HDR environment matching Blender render_grid2.py lights
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b0d12);

  function addPanel(colorHex, intensity, pos, scale, lookAt = [0, 0, 0]) {
    const col = new THREE.Color(colorHex).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(scale[0], scale[1]), mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(mesh);
  }

  // Warm golden key softbox (left-front-high)
  addPanel(0xffdfb8, 4.4, [-8.0, -2.5, 6.2], [9.0, 7.5]);
  // Cool ice-blue rim softbox (right-back)
  addPanel(0x8ec0ff, 3.2, [7.2, 6.8, 4.4], [8.5, 6.5]);
  // Soft overhead studio diffuser
  addPanel(0xeef3ff, 1.35, [0.0, -0.5, 9.5], [12.0, 9.0]);
  // Subtle front-right fill strip for crisp bevel speculars
  addPanel(0xd8e4ff, 0.95, [4.5, -7.5, 3.8], [7.0, 4.0]);
  // Warm subtle coral bounce kicker on low-left
  addPanel(0xff9b82, 0.65, [-7.0, 4.5, 1.8], [5.5, 3.0]);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt.texture;
}

function makeFloorTextures() {
  // Warm-left to cool-right satin studio surface + smooth radial alpha feather into the page shader
  const cCol = document.createElement('canvas');
  cCol.width = 512; cCol.height = 512;
  const ctx = cCol.getContext('2d');
  ctx.fillStyle = '#12141a';
  ctx.fillRect(0, 0, 512, 512);

  const gKey = ctx.createRadialGradient(115, 290, 12, 115, 290, 340);
  gKey.addColorStop(0, 'rgba(92, 66, 44, 0.72)');
  gKey.addColorStop(0.55, 'rgba(50, 38, 28, 0.32)');
  gKey.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = gKey;
  ctx.fillRect(0, 0, 512, 512);

  const gRim = ctx.createRadialGradient(440, 155, 10, 440, 155, 300);
  gRim.addColorStop(0, 'rgba(42, 74, 126, 0.68)');
  gRim.addColorStop(0.55, 'rgba(22, 38, 68, 0.28)');
  gRim.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = gRim;
  ctx.fillRect(0, 0, 512, 512);

  const map = new THREE.CanvasTexture(cCol);
  map.colorSpace = THREE.SRGBColorSpace;

  const cAlp = document.createElement('canvas');
  cAlp.width = 256; cAlp.height = 256;
  const actx = cAlp.getContext('2d');
  actx.fillStyle = '#000000';
  actx.fillRect(0, 0, 256, 256);
  const gA = actx.createRadialGradient(128, 128, 54, 128, 128, 124);
  gA.addColorStop(0, '#ffffff');
  gA.addColorStop(0.62, '#d8d8d8');
  gA.addColorStop(0.86, '#404040');
  gA.addColorStop(1, '#000000');
  actx.fillStyle = gA;
  actx.fillRect(0, 0, 256, 256);
  const alphaMap = new THREE.CanvasTexture(cAlp);
  return { map, alphaMap };
}

function makeContactShadowTexture(buf, shMeta) {
  const res = shMeta.res;
  const src = new Uint8Array(buf, shMeta.off, res * res);
  const rgba = new Uint8Array(res * res * 4);
  for (let i = 0; i < res * res; i++) {
    const j = i * 4;
    rgba[j] = 10;
    rgba[j + 1] = 11;
    rgba[j + 2] = 15;
    rgba[j + 3] = Math.min(255, Math.round(src[i] * 0.66));
  }
  const tex = new THREE.DataTexture(rgba, res, res, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

async function initGrid3D() {
  const wrap = document.getElementById('g3d-wrap');
  const canvas = document.getElementById('g3d-canvas');
  const tip = document.getElementById('g3d-tip');
  const status = document.getElementById('g3d-status');
  if (!wrap || !canvas) return;

  const base = wrap.dataset.base || 'files/assets/grid3d/';
  const [manifest, buf] = await Promise.all([
    fetch(base + 'grid3d_manifest.json').then((r) => {
      if (!r.ok) throw new Error('manifest ' + r.status);
      return r.json();
    }),
    fetch(base + 'grid3d_data.bin').then((r) => {
      if (!r.ok) throw new Error('data ' + r.status);
      return r.arrayBuffer();
    }),
  ]);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.environment = makeStudioEnv(renderer);

  const camera = new THREE.PerspectiveCamera(35, 1, 0.08, 60);
  camera.up.set(0, 0, 1);
  // Dramatic studio framing showing all 35 pads cleanly inside the viewport
  const defaultCam = {
    pos: new THREE.Vector3(0.0, -4.78, 3.35),
    target: new THREE.Vector3(0.0, -0.04, 0.03),
  };
  camera.position.copy(defaultCam.pos);

  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(defaultCam.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = false;
  controls.maxPolarAngle = Math.PI * 0.44;
  controls.minPolarAngle = 0.22;
  controls.minDistance = 0.85;
  controls.maxDistance = 8.2;
  controls.panSpeed = 1.15;
  controls.rotateSpeed = 0.78;
  controls.zoomSpeed = 0.95;

  let navMode = 'pan';
  function applyNavMode(mode) {
    navMode = mode;
    if (mode === 'pan') {
      controls.mouseButtons = {
        LEFT: THREE.MOUSE.PAN,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.ROTATE,
      };
      controls.touches = {
        ONE: THREE.TOUCH.PAN,
        TWO: THREE.TOUCH.DOLLY_ROTATE,
      };
    } else {
      controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN,
      };
      controls.touches = {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };
    }
    wrap.querySelectorAll('[data-nav]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.nav === mode ? 'true' : 'false');
    });
    canvas.style.cursor = mode === 'pan' ? 'grab' : 'move';
  }
  applyNavMode('pan');

  // Warm-key / cool-rim studio lighting matching render_grid2.py
  const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x382c22, 0.55);
  hemi.position.set(0, 0, 10);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffdfb8, 2.55);
  keyLight.position.set(-5.8, -1.9, 5.4);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.left = -3.4;
  keyLight.shadow.camera.right = 3.4;
  keyLight.shadow.camera.top = 2.8;
  keyLight.shadow.camera.bottom = -2.8;
  keyLight.shadow.camera.near = 1.0;
  keyLight.shadow.camera.far = 16.0;
  keyLight.shadow.bias = -0.00045;
  keyLight.shadow.normalBias = 0.008;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x94c0ff, 1.45);
  rimLight.position.set(4.8, 4.9, 3.5);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0xf0f5ff, 0.52);
  fillLight.position.set(1.4, -4.6, 3.4);
  scene.add(fillLight);

  // Smoothly feathered satin studio deck that catches warm/cool speculars and melts into the page shader
  const floorTex = makeFloorTextures();
  const floorGeo = new THREE.PlaneGeometry(11.5, 9.2);
  const floorMat = new THREE.MeshPhysicalMaterial({
    map: floorTex.map,
    alphaMap: floorTex.alphaMap,
    transparent: true,
    opacity: 0.90,
    roughness: 0.34,
    metalness: 0.18,
    clearcoat: 0.35,
    clearcoatRoughness: 0.32,
    envMapIntensity: 1.05,
    depthWrite: false,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.z = -0.022;
  floor.receiveShadow = true;
  scene.add(floor);

  const tileShape = roundedRectShape(manifest.tileHalf, manifest.tileRadius);
  const tileGeo = new THREE.ExtrudeGeometry(tileShape, {
    depth: 0.016,
    bevelEnabled: true,
    bevelThickness: 0.0045,
    bevelSize: 0.0045,
    bevelSegments: 4,
    curveSegments: 14,
  });
  tileGeo.translate(0, 0, -0.0205);

  const ringShape = roundedRectShape(manifest.tileHalf + 0.015, manifest.tileRadius + 0.014);
  ringShape.holes.push(roundedRectPath(manifest.tileHalf + 0.004, manifest.tileRadius + 0.004));
  const ringGeo = new THREE.ExtrudeGeometry(ringShape, {
    depth: 0.0035, bevelEnabled: false, curveSegments: 12,
  });
  ringGeo.translate(0, 0, -0.002);

  const probeGeos = {};
  for (const [pk, pm] of Object.entries(manifest.probes)) {
    probeGeos[pk] = decodeMesh(buf, pm, false);
  }
  const probeMat = new THREE.MeshPhysicalMaterial({
    color: PROBE_BLUE,
    roughness: 0.34,
    metalness: 0.10,
    clearcoat: 0.35,
    clearcoatRoughness: 0.26,
    envMapIntensity: 1.15,
  });

  const shaftGeo = new THREE.CylinderGeometry(0.0058, 0.0058, 1.0, 16);
  shaftGeo.rotateZ(-Math.PI / 2);
  shaftGeo.translate(0.5, 0, 0);
  const headGeo = new THREE.ConeGeometry(0.0135, 0.029, 18);
  headGeo.rotateZ(-Math.PI / 2);
  headGeo.translate(0.0145, 0, 0);
  const arrowMat = new THREE.MeshStandardMaterial({
    color: PB_CORAL,
    emissive: PB_CORAL,
    emissiveIntensity: 1.75,
    roughness: 0.28,
    metalness: 0.05,
  });

  const objMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.52,
    metalness: 0.05,
    envMapIntensity: 0.85,
    side: THREE.DoubleSide,
  });

  const SP = manifest.spacing;
  const rows = manifest.rows, cols = manifest.cols;
  const pads = [];
  const pickables = [];

  manifest.items.forEach((it, idx) => {
    const gx = (it.col - (cols - 1) / 2) * SP;
    const gy = (it.row - (rows - 1) / 2) * SP;

    const root = new THREE.Group();
    root.position.set(gx, gy, 0);
    scene.add(root);

    const tr = it.tableRgb || [0.46, 0.43, 0.40];
    const padColor = new THREE.Color(srgbToLin(tr[0]), srgbToLin(tr[1]), srgbToLin(tr[2]));
    const tileMat = new THREE.MeshPhysicalMaterial({
      color: padColor,
      roughness: 0.56,
      metalness: 0.04,
      clearcoat: 0.22,
      clearcoatRoughness: 0.40,
      envMapIntensity: 0.92,
    });
    const tileMesh = new THREE.Mesh(tileGeo, tileMat);
    tileMesh.receiveShadow = true;
    tileMesh.castShadow = true;
    tileMesh.userData.padIdx = idx;
    root.add(tileMesh);
    pickables.push(tileMesh);

    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x262b36,
      emissive: PB_CORAL,
      emissiveIntensity: 0.0,
      roughness: 0.38,
      metalness: 0.25,
      envMapIntensity: 1.0,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.userData.padIdx = idx;
    root.add(ringMesh);

    const objGroup = new THREE.Group();
    root.add(objGroup);
    const oGeo = decodeMesh(buf, it.obj, true);
    const oMesh = new THREE.Mesh(oGeo, objMat);
    oMesh.scale.setScalar(it.scale);
    oMesh.castShadow = true;
    oMesh.receiveShadow = true;
    oMesh.userData.padIdx = idx;
    objGroup.add(oMesh);
    pickables.push(oMesh);

    // Precomputed soft ground contact shadow (moves with sliding objects, anchors articulated assemblies)
    if (it.shadow) {
      const shTex = makeContactShadowTexture(buf, it.shadow);
      const shGeo = new THREE.PlaneGeometry(it.shadow.sx, it.shadow.sy);
      const shMat = new THREE.MeshBasicMaterial({
        map: shTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      const shMesh = new THREE.Mesh(shGeo, shMat);
      if (it.shadow.moving && it.shadow.r0Inv && it.shadow.p0) {
        const qInv = new THREE.Quaternion(
          it.shadow.r0Inv[0], it.shadow.r0Inv[1], it.shadow.r0Inv[2], it.shadow.r0Inv[3]
        );
        const p0 = new THREE.Vector3(it.shadow.p0[0], it.shadow.p0[1], it.shadow.p0[2]);
        const cPad = new THREE.Vector3(it.shadow.cx, it.shadow.cy, 0.0014);
        shMesh.position.copy(cPad).sub(p0).applyQuaternion(qInv);
        shMesh.quaternion.copy(qInv);
        objGroup.add(shMesh);
      } else {
        shMesh.position.set(it.shadow.cx, it.shadow.cy, 0.0014);
        root.add(shMesh);
      }
    }

    let fMesh = null;
    if (it.fixed) {
      const fGeo = decodeMesh(buf, it.fixed, true);
      fMesh = new THREE.Mesh(fGeo, objMat);
      fMesh.castShadow = true;
      fMesh.receiveShadow = true;
      fMesh.userData.padIdx = idx;
      root.add(fMesh);
      pickables.push(fMesh);
    }

    const probeGroup = new THREE.Group();
    root.add(probeGroup);
    const pm = manifest.probes[it.probeKey];
    const pMesh = new THREE.Mesh(probeGeos[it.probeKey], probeMat);
    const oldScale = it.probeTransform.s * it.scale;
    const oldPos = new THREE.Vector3(
      it.probeTransform.c[0] * it.scale,
      it.probeTransform.c[1] * it.scale,
      it.probeTransform.c[2] * it.scale,
    );
    // Pin the probe's front contact tip to the recorded contact point while keeping
    // the probe body a consistent physical size across all 35 pads.
    const cadTip = new THREE.Vector3(pm.center[0] + pm.scale[0], pm.center[1], pm.center[2]);
    const tipGroup = cadTip.clone().multiplyScalar(oldScale).add(oldPos);
    const normScale = it.category === 'articulated' ? 0.78 : 0.92;
    pMesh.position.copy(tipGroup).addScaledVector(cadTip, -normScale);
    pMesh.scale.setScalar(normScale);
    pMesh.castShadow = true;
    pMesh.userData.padIdx = idx;
    probeGroup.add(pMesh);

    const arrowGroup = new THREE.Group();
    const shaftMesh = new THREE.Mesh(shaftGeo, arrowMat);
    const headMesh = new THREE.Mesh(headGeo, arrowMat);
    arrowGroup.add(shaftMesh);
    arrowGroup.add(headMesh);
    arrowGroup.visible = false;
    root.add(arrowGroup);

    const animData = new Float32Array(buf, it.anim.off, it.anim.n * 15);
    const tipLocal = tipGroup.clone();
    const radialDist = Math.hypot(gx, gy) / 2.6;

    pads.push({
      idx, item: it, root, gx, gy, radialDist,
      tileMat, padColor, ringMat, objGroup, oMesh, fMesh,
      probeGroup, arrowGroup, shaftMesh, headMesh, tipLocal,
      animData, nFrames: it.anim.n, fps: it.anim.fps,
      maxForce: Math.max(it.anim.maxForce || 1.0, 0.5),
      phase: it.anim.phase || 0,
      glow: 0, targetGlow: 0, dimmed: false,
    });
  });

  let hoverIdx = -1;
  function updateHighlights() {
    pads.forEach((p) => {
      p.targetGlow = (p.idx === hoverIdx) ? 1.0 : 0.0;
    });
  }

  let camAnim = null;
  function flyTo(pos, target, dur = 0.55) {
    camAnim = {
      t0: performance.now(), dur: dur * 1000,
      p0: camera.position.clone(), p1: pos.clone(),
      g0: controls.target.clone(), g1: target.clone(),
    };
  }
  controls.addEventListener('start', () => {
    camAnim = null;
  });

  function applyFilter(cat) {
    wrap.querySelectorAll('[data-filter]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.filter === cat ? 'true' : 'false');
    });
    pads.forEach((p) => {
      const match = (cat === 'all' || p.item.category === cat);
      p.dimmed = !match;
      const mult = match ? 1.0 : 0.30;
      p.tileMat.color.copy(p.padColor).multiplyScalar(mult);
    });
    if (cat === 'all') {
      flyTo(defaultCam.pos, defaultCam.target);
    } else if (cat === 'sliding') {
      flyTo(new THREE.Vector3(-0.12, -2.85, 1.92), new THREE.Vector3(0.0, -0.72, 0.04));
    } else if (cat === 'articulated') {
      flyTo(new THREE.Vector3(-0.10, -1.35, 1.85), new THREE.Vector3(0.0, 1.05, 0.08));
    }
  }
  wrap.querySelectorAll('[data-filter]').forEach((b) => {
    b.addEventListener('click', () => applyFilter(b.dataset.filter));
  });
  wrap.querySelectorAll('[data-nav]').forEach((b) => {
    b.addEventListener('click', () => applyNavMode(b.dataset.nav));
  });

  let playing = !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const playBtn = wrap.querySelector('[data-action="play"]');
  function syncPlayBtn() {
    if (!playBtn) return;
    playBtn.textContent = playing ? 'Pause' : 'Play';
    playBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
  }
  syncPlayBtn();
  if (playBtn) playBtn.addEventListener('click', () => { playing = !playing; syncPlayBtn(); });

  const resetBtn = wrap.querySelector('[data-action="reset"]');
  if (resetBtn) resetBtn.addEventListener('click', () => applyFilter('all'));

  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let pointerDown = null;

  function pick(ev) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(pickables, false);
    if (!hits.length) return -1;
    const idx = hits[0].object.userData.padIdx;
    return typeof idx === 'number' ? idx : -1;
  }

  function showTip(idx, ev) {
    if (idx >= 0) {
      const it = manifest.items[idx];
      const catText = it.category === 'articulated' ? 'Articulated' : 'Sliding';
      tip.innerHTML = '<strong>' + it.label + '</strong><span>' + catText + ' · Click to open</span>';
      const r = wrap.getBoundingClientRect();
      const tx = Math.min(Math.max(ev.clientX - r.left, 90), r.width - 110);
      const ty = Math.max(ev.clientY - r.top - 14, 48);
      tip.style.left = tx + 'px';
      tip.style.top = ty + 'px';
      tip.classList.add('on');
    } else {
      tip.classList.remove('on');
    }
  }

  canvas.addEventListener('pointermove', (ev) => {
    if (ev.buttons !== 0) {
      if (hoverIdx !== -1) { hoverIdx = -1; updateHighlights(); showTip(-1); }
      return;
    }
    const idx = pick(ev);
    if (idx !== hoverIdx) {
      hoverIdx = idx;
      updateHighlights();
    }
    canvas.style.cursor = idx >= 0 ? 'pointer' : (navMode === 'pan' ? 'grab' : 'move');
    showTip(idx, ev);
  });

  canvas.addEventListener('pointerdown', (ev) => {
    pointerDown = { x: ev.clientX, y: ev.clientY, button: ev.button };
    if (hoverIdx < 0) canvas.style.cursor = 'grabbing';
  });

  canvas.addEventListener('pointerup', (ev) => {
    if (pointerDown && pointerDown.button === 0 && Math.hypot(ev.clientX - pointerDown.x, ev.clientY - pointerDown.y) < 6) {
      const idx = pick(ev);
      if (idx >= 0) {
        window.location.href = manifest.items[idx].href;
      }
    }
    pointerDown = null;
    canvas.style.cursor = hoverIdx >= 0 ? 'pointer' : (navMode === 'pan' ? 'grab' : 'move');
  });

  canvas.addEventListener('pointerleave', () => {
    hoverIdx = -1;
    updateHighlights();
    showTip(-1);
  });

  function resize() {
    const w = Math.max(240, wrap.clientWidth);
    const h = Math.max(240, wrap.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  new ResizeObserver(resize).observe(wrap);

  const _p0 = new THREE.Vector3(), _p1 = new THREE.Vector3();
  const _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion();
  const _tp = new THREE.Vector3(), _tq = new THREE.Quaternion();
  const _tipW = new THREE.Vector3();
  const bootTs = performance.now();

  function updatePad(p, simTime, waveAge) {
    const playDur = Math.max((p.nFrames - 1) / p.fps, 1.0);
    const holdStart = 0.45, holdEnd = 0.90;
    const cycle = holdStart + playDur + holdEnd;
    const tLocal = ((simTime + p.phase * cycle) % cycle);
    let fFloat;
    if (tLocal < holdStart) fFloat = 0;
    else if (tLocal < holdStart + playDur) fFloat = ((tLocal - holdStart) / playDur) * (p.nFrames - 1);
    else fFloat = p.nFrames - 1;

    const k0 = Math.floor(fFloat);
    const k1 = Math.min(k0 + 1, p.nFrames - 1);
    const a = fFloat - k0;
    const o0 = k0 * 15, o1 = k1 * 15;
    const D = p.animData;

    _p0.set(D[o0], D[o0 + 1], D[o0 + 2]);
    _p1.set(D[o1], D[o1 + 1], D[o1 + 2]);
    p.objGroup.position.lerpVectors(_p0, _p1, a);
    _q0.set(D[o0 + 3], D[o0 + 4], D[o0 + 5], D[o0 + 6]);
    _q1.set(D[o1 + 3], D[o1 + 4], D[o1 + 5], D[o1 + 6]);
    p.objGroup.quaternion.slerpQuaternions(_q0, _q1, a);

    const vis0 = D[o0 + 9] > -100;
    const vis1 = D[o1 + 9] > -100;
    if (vis0 && vis1) {
      p.probeGroup.visible = true;
      _p0.set(D[o0 + 7], D[o0 + 8], D[o0 + 9]);
      _p1.set(D[o1 + 7], D[o1 + 8], D[o1 + 9]);
      _tp.lerpVectors(_p0, _p1, a);
      p.probeGroup.position.copy(_tp);
      _q0.set(D[o0 + 10], D[o0 + 11], D[o0 + 12], D[o0 + 13]);
      _q1.set(D[o1 + 10], D[o1 + 11], D[o1 + 12], D[o1 + 13]);
      _tq.slerpQuaternions(_q0, _q1, a);
      p.probeGroup.quaternion.copy(_tq);

      const forceN = D[o0 + 14] * (1 - a) + D[o1 + 14] * a;
      if (forceN > 0.14) {
        const len = Math.min(0.14, 0.032 + 0.108 * (forceN / p.maxForce));
        const hl = 0.029;
        _tipW.copy(p.tipLocal).applyQuaternion(_tq).add(_tp);
        _tipW.z += 0.026;
        p.arrowGroup.visible = true;
        p.arrowGroup.position.copy(_tipW);
        p.arrowGroup.quaternion.copy(_tq);
        p.shaftMesh.scale.set(len, 1, 1);
        p.shaftMesh.position.set(-(len + hl), 0, 0);
        p.headMesh.position.set(-hl, 0, 0);
      } else {
        p.arrowGroup.visible = false;
      }
    } else {
      p.probeGroup.visible = false;
      p.arrowGroup.visible = false;
    }

    // Subtle coral studio welcome wave across the rings on first reveal (like grid3d1201)
    let waveGlow = 0;
    if (waveAge < 2.2) {
      const diff = waveAge - (0.15 + p.radialDist * 0.95);
      waveGlow = Math.exp(-(diff * diff) / 0.045) * 0.85;
    }

    p.glow += (p.targetGlow - p.glow) * 0.18;
    p.ringMat.emissiveIntensity = Math.max(p.glow * 2.6, waveGlow * 2.0);
    p.root.position.z = p.glow * 0.016;
  }

  pads.forEach((p) => updatePad(p, 0.8, 3.0));

  let visible = true;
  if ('IntersectionObserver' in window) {
    new IntersectionObserver((es) => {
      visible = es[0].isIntersecting;
    }, { rootMargin: '160px 0px' }).observe(wrap);
  }

  let simTime = 0.8;
  let lastTs = performance.now();

  function tick(ts) {
    requestAnimationFrame(tick);
    const dt = Math.min((ts - lastTs) / 1000, 0.05);
    lastTs = ts;
    if (!visible) return;

    if (camAnim) {
      const u = Math.min(1, (ts - camAnim.t0) / camAnim.dur);
      const e = u * u * (3 - 2 * u);
      camera.position.lerpVectors(camAnim.p0, camAnim.p1, e);
      controls.target.lerpVectors(camAnim.g0, camAnim.g1, e);
      if (u >= 1) camAnim = null;
    }

    controls.target.x = THREE.MathUtils.clamp(controls.target.x, -2.8, 2.8);
    controls.target.y = THREE.MathUtils.clamp(controls.target.y, -2.2, 2.2);
    controls.target.z = THREE.MathUtils.clamp(controls.target.z, -0.05, 0.5);
    controls.update();

    if (playing) simTime += dt;
    const waveAge = (ts - bootTs) / 1000.0;
    for (let i = 0; i < pads.length; i++) updatePad(pads[i], simTime, waveAge);
    renderer.render(scene, camera);
  }
  requestAnimationFrame(tick);

  if (status) status.remove();
  window.__grid3d = { scene, camera, controls, pads, manifest, applyFilter, applyNavMode };
}

initGrid3D().catch((err) => {
  console.error('Grid3D failed:', err);
  const status = document.getElementById('g3d-status');
  if (status) status.textContent = '3D view could not load.';
});
