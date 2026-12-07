// Interactive 3D Objects Overview for PokeBot (one pad per object, looping push, direct click to object page).
import * as THREE from 'three';
import { OrbitControls } from './three/OrbitControls.js';

const PB_CORAL = 0xff8f78;
const PROBE_BLUE = 0x2b368c;

function roundedRectShape(half, r) {
  const s = new THREE.Shape();
  const x = -half, y = -half, w = half * 2, h = half * 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function roundedRectPath(half, r) {
  const p = new THREE.Path();
  const x = -half, y = -half, w = half * 2, h = half * 2;
  p.moveTo(x + r, y);
  p.lineTo(x + w - r, y);
  p.quadraticCurveTo(x + w, y, x + w, y + r);
  p.lineTo(x + w, y + h - r);
  p.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  p.lineTo(x + r, y + h);
  p.quadraticCurveTo(x, y + h, x, y + h - r);
  p.lineTo(x, y + r);
  p.quadraticCurveTo(x, y, x + r, y);
  return p;
}

function makeFloorTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0e1015';
  ctx.fillRect(0, 0, 512, 512);
  const g1 = ctx.createRadialGradient(170, 290, 20, 256, 256, 300);
  g1.addColorStop(0, 'rgba(62, 54, 48, 0.42)');
  g1.addColorStop(0.55, 'rgba(26, 30, 38, 0.24)');
  g1.addColorStop(1, 'rgba(12, 14, 18, 0.0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, 512, 512);
  const g2 = ctx.createRadialGradient(390, 140, 15, 370, 160, 240);
  g2.addColorStop(0, 'rgba(46, 66, 98, 0.34)');
  g2.addColorStop(1, 'rgba(12, 14, 18, 0.0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function decodeMesh(buf, m, hasColor) {
  const q = new Int16Array(buf, m.posOff, m.nv * 3);
  const pos = new Float32Array(m.nv * 3);
  const cx = m.center[0], cy = m.center[1], cz = m.center[2];
  const sx = m.scale[0] / 32767, sy = m.scale[1] / 32767, sz = m.scale[2] / 32767;
  for (let i = 0; i < m.nv; i++) {
    const k = i * 3;
    pos[k]     = cx + q[k]     * sx;
    pos[k + 1] = cy + q[k + 1] * sy;
    pos[k + 2] = cz + q[k + 2] * sz;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (hasColor && m.colOff != null) {
    const c = new Uint8Array(buf, m.colOff, m.nv * 3);
    const col = new Float32Array(m.nv * 3);
    for (let i = 0; i < m.nv * 3; i++) {
      const v = c[i] / 255;
      col[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  const idx = m.idx32
    ? new Uint32Array(buf, m.idxOff, m.nf * 3)
    : new Uint16Array(buf, m.idxOff, m.nf * 3);
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}

function srgbToLin(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

async function initGrid3D() {
  const wrap = document.getElementById('g3d-wrap');
  const canvas = document.getElementById('g3d-canvas');
  const tip = document.getElementById('g3d-tip');
  const status = document.getElementById('g3d-status');
  const hint = document.getElementById('g3d-hint');
  if (!wrap || !canvas) return;

  const base = wrap.dataset.base || 'files/assets/grid3d/';
  const [manifest, buf] = await Promise.all([
    fetch(base + 'grid3d_manifest.json').then((r) => { if (!r.ok) throw new Error('manifest ' + r.status); return r.json(); }),
    fetch(base + 'grid3d_data.bin').then((r) => { if (!r.ok) throw new Error('data ' + r.status); return r.arrayBuffer(); }),
  ]);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d0f14);
  scene.fog = new THREE.FogExp2(0x0d0f14, 0.055);

  const camera = new THREE.PerspectiveCamera(38, 1.6, 0.05, 40);
  camera.up.set(0, 0, 1);

  const defaultCam = {
    pos: new THREE.Vector3(0.0, -4.45, 3.25),
    target: new THREE.Vector3(0.0, 0.02, 0.03),
  };
  camera.position.copy(defaultCam.pos);

  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(defaultCam.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.screenSpacePanning = false;
  controls.panSpeed = 1.15;
  controls.rotateSpeed = 0.72;
  controls.zoomSpeed = 1.0;
  controls.minDistance = 0.75;
  controls.maxDistance = 8.8;
  controls.maxPolarAngle = Math.PI * 0.465;
  controls.minPolarAngle = 0.12;

  let navMode = 'pan';
  function applyNavMode(mode) {
    navMode = mode;
    if (mode === 'pan') {
      controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
      controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
    } else {
      controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
      controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    }
    wrap.querySelectorAll('[data-nav]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.nav === mode ? 'true' : 'false');
    });
  }
  applyNavMode('pan');
  controls.update();

  // Studio lighting matching the video grid
  const hemi = new THREE.HemisphereLight(0xe4ecff, 0x1a1d24, 0.85);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffe0c0, 2.25);
  keyLight.position.set(-4.8, -2.2, 5.2);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.left = -3.8;
  keyLight.shadow.camera.right = 3.8;
  keyLight.shadow.camera.top = 3.2;
  keyLight.shadow.camera.bottom = -3.2;
  keyLight.shadow.camera.near = 1.0;
  keyLight.shadow.camera.far = 16.0;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x9bc4ff, 1.15);
  rimLight.position.set(4.5, 4.6, 3.4);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0xf0f4ff, 0.45);
  fillLight.position.set(1.2, -4.5, 3.2);
  scene.add(fillLight);

  const floorGeo = new THREE.PlaneGeometry(28, 28);
  const floorMat = new THREE.MeshStandardMaterial({
    map: makeFloorTexture(),
    roughness: 0.72,
    metalness: 0.08,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.z = -0.020;
  floor.receiveShadow = true;
  scene.add(floor);

  const tileShape = roundedRectShape(manifest.tileHalf, manifest.tileRadius);
  const tileGeo = new THREE.ExtrudeGeometry(tileShape, {
    depth: 0.015, bevelEnabled: true, bevelThickness: 0.0035, bevelSize: 0.0035, bevelSegments: 3, curveSegments: 10,
  });
  tileGeo.translate(0, 0, -0.0185);

  const ringShape = roundedRectShape(manifest.tileHalf + 0.015, manifest.tileRadius + 0.014);
  ringShape.holes.push(roundedRectPath(manifest.tileHalf + 0.004, manifest.tileRadius + 0.004));
  const ringGeo = new THREE.ExtrudeGeometry(ringShape, {
    depth: 0.003, bevelEnabled: false, curveSegments: 10,
  });
  ringGeo.translate(0, 0, -0.002);

  const probeGeos = {};
  for (const [pk, pm] of Object.entries(manifest.probes)) {
    probeGeos[pk] = decodeMesh(buf, pm, false);
  }
  const probeMat = new THREE.MeshStandardMaterial({
    color: PROBE_BLUE, roughness: 0.42, metalness: 0.14,
  });

  const shaftGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 1.0, 14);
  shaftGeo.rotateZ(-Math.PI / 2);
  shaftGeo.translate(0.5, 0, 0);
  const headGeo = new THREE.ConeGeometry(0.013, 0.028, 16);
  headGeo.rotateZ(-Math.PI / 2);
  headGeo.translate(0.014, 0, 0);
  const arrowMat = new THREE.MeshStandardMaterial({
    color: PB_CORAL, emissive: PB_CORAL, emissiveIntensity: 1.35, roughness: 0.35,
  });

  const objMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.62, metalness: 0.04, side: THREE.DoubleSide,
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

    const tr = it.tableRgb || [0.35, 0.33, 0.30];
    const padColor = new THREE.Color(srgbToLin(tr[0]), srgbToLin(tr[1]), srgbToLin(tr[2]));
    const tileMat = new THREE.MeshStandardMaterial({
      color: padColor, roughness: 0.84, metalness: 0.03,
    });
    const tileMesh = new THREE.Mesh(tileGeo, tileMat);
    tileMesh.receiveShadow = true;
    tileMesh.castShadow = true;
    tileMesh.userData.padIdx = idx;
    root.add(tileMesh);
    pickables.push(tileMesh);

    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x222630, emissive: PB_CORAL, emissiveIntensity: 0.0, roughness: 0.45, metalness: 0.1,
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
    const pMesh = new THREE.Mesh(probeGeos[it.probeKey], probeMat);
    const ps = it.probeTransform.s;
    const pc = it.probeTransform.c;
    pMesh.position.set(pc[0] * it.scale, pc[1] * it.scale, pc[2] * it.scale);
    pMesh.scale.setScalar(ps * it.scale);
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
    const tipLocal = new THREE.Vector3(
      it.probeTransform.tip[0] * it.scale,
      it.probeTransform.tip[1] * it.scale,
      it.probeTransform.tip[2] * it.scale,
    );

    pads.push({
      idx, item: it, root, gx, gy,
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
    if (hint) hint.classList.add('faded');
  });

  function applyFilter(cat) {
    wrap.querySelectorAll('[data-filter]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.filter === cat ? 'true' : 'false');
    });
    pads.forEach((p) => {
      const match = (cat === 'all' || p.item.category === cat);
      p.dimmed = !match;
      const mult = match ? 1.0 : 0.32;
      p.tileMat.color.copy(p.padColor).multiplyScalar(mult);
    });
    if (cat === 'all') {
      flyTo(defaultCam.pos, defaultCam.target);
    } else if (cat === 'sliding') {
      flyTo(new THREE.Vector3(0.0, -3.2, 2.15), new THREE.Vector3(0.0, -0.70, 0.04));
    } else if (cat === 'articulated') {
      flyTo(new THREE.Vector3(0.0, -1.65, 2.05), new THREE.Vector3(0.0, 1.05, 0.08));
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

  const listEl = document.getElementById('g3d-list');
  if (listEl) {
    listEl.innerHTML = manifest.items.map((it) =>
      '<a class="g3d-chip" href="' + it.href + '">' +
      '<span class="dot ' + it.category + '"></span>' + it.label + '</a>'
    ).join('');
  }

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

  function updatePad(p, simTime) {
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
        const len = Math.min(0.14, 0.03 + 0.11 * (forceN / p.maxForce));
        const hl = 0.028;
        // Arrow ends right above the probe tip, pointing along probe +X into the contact point (matching render_grid2.py)
        _tipW.copy(p.tipLocal).applyQuaternion(_tq).add(_tp);
        _tipW.z += 0.03 * p.item.scale;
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

    p.glow += (p.targetGlow - p.glow) * 0.18;
    p.ringMat.emissiveIntensity = p.glow * 2.2;
    p.root.position.z = p.glow * 0.012;
  }

  pads.forEach((p) => updatePad(p, 0.8));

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
    for (let i = 0; i < pads.length; i++) updatePad(pads[i], simTime);
    renderer.render(scene, camera);
  }
  requestAnimationFrame(tick);

  if (status) status.remove();
  window.__grid3d = { scene, camera, controls, pads, manifest, applyFilter, applyNavMode };
}

initGrid3D().catch((err) => {
  console.error('Grid3D failed:', err);
  const status = document.getElementById('g3d-status');
  if (status) status.textContent = '3D view could not load. Use the object list below.';
  const det = document.getElementById('g3d-list-wrap');
  if (det) det.open = true;
});
