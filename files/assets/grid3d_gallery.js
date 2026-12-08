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

function makeTileGeoForCell(baseGeo, col, row, cols, rows, half) {
  // Clone geometry and map XY coordinates cleanly into the tile's cell inside pad_atlas.jpg
  const g = baseGeo.clone();
  const pos = g.attributes.position;
  const uvs = new Float32Array(pos.count * 2);
  const padPx = 0.025; // slight UV inset to prevent atlas seam bleeding
  const u0 = (col + padPx) / cols;
  const u1 = (col + 1 - padPx) / cols;
  // Canvas/JPEG row 0 is top of image (V = 1.0 in WebGL with flipY = true)
  const vTop = 1.0 - (row + padPx) / rows;
  const vBot = 1.0 - (row + 1 - padPx) / rows;
  const span = half * 2.04;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const tx = Math.min(1, Math.max(0, (x + half * 1.02) / span));
    const ty = Math.min(1, Math.max(0, (y + half * 1.02) / span));
    uvs[i * 2] = u0 + tx * (u1 - u0);
    uvs[i * 2 + 1] = vBot + ty * (vTop - vBot);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return g;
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
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b0d12);

  function addPanel(colorHex, intensity, pos, scale) {
    const col = new THREE.Color(colorHex).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(scale[0], scale[1]), mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
  }

  addPanel(0xffdfb8, 4.4, [-8.0, -2.5, 6.2], [9.5, 7.5]);
  addPanel(0x8ec0ff, 3.2, [7.2, 6.8, 4.4], [8.5, 6.5]);
  addPanel(0xeef3ff, 1.35, [0.0, -0.5, 9.5], [12.0, 9.0]);
  addPanel(0xd8e4ff, 0.95, [4.5, -7.5, 3.8], [7.0, 4.0]);
  addPanel(0xff9b82, 0.65, [-7.0, 4.5, 1.8], [5.5, 3.0]);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt.texture;
}

function makeWavyCarpetFloor() {
  // Procedural wavy carpet albedo + height bump map matching studio_bg.js + radial alpha feather
  const W = 512;
  const cCol = document.createElement('canvas');
  cCol.width = W; cCol.height = W;
  const ctx = cCol.getContext('2d');
  const imgCol = ctx.createImageData(W, W);

  const cBump = document.createElement('canvas');
  cBump.width = W; cBump.height = W;
  const bctx = cBump.getContext('2d');
  const imgBump = bctx.createImageData(W, W);

  function hash2(x, y) {
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return s - Math.floor(s);
  }

  for (let y = 0; y < W; y++) {
    const v = y / W;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      // Domain-warped wavy carpet ridges + woven tuft grain
      const wx = Math.sin(u * 9.0 + v * 4.5) * 0.14 + Math.cos(v * 6.5 - u * 3.0) * 0.10;
      const wy = Math.cos(u * 7.5 - v * 5.2) * 0.14;
      const wave1 = 0.5 + 0.5 * Math.sin((v + wy) * 26.0 + Math.sin((u + wx) * 8.0) * 1.4);
      const wave2 = 0.5 + 0.5 * Math.sin(((u + wx) * 0.7 + (v + wy) * 1.4) * 20.0);
      const wave = 0.68 * wave1 + 0.32 * wave2;
      const tuft = hash2(Math.floor(x * 0.75), Math.floor(y * 0.75));
      const weave = 0.5 + 0.5 * Math.sin(x * 0.85 + Math.sin(y * 0.18) * 2.5);
      const h = 0.58 * wave + 0.24 * tuft + 0.18 * weave;

      // Subtle obsidian carpet base matching studio_bg.js so floor melts seamlessly into background
      const dk = Math.exp(-(((u - 0.18) / 0.55) ** 2 + ((v - 0.58) / 0.58) ** 2));
      const dr = Math.exp(-(((u - 0.90) / 0.38) ** 2 + ((v - 0.32) / 0.52) ** 2));
      const r = Math.min(255, Math.round((8 + dk * 26 + dr * 8) * (0.70 + 0.52 * h)));
      const g = Math.min(255, Math.round((9 + dk * 18 + dr * 14) * (0.70 + 0.52 * h)));
      const b = Math.min(255, Math.round((12 + dk * 11 + dr * 26) * (0.70 + 0.52 * h)));

      const i = (y * W + x) * 4;
      imgCol.data[i] = r;
      imgCol.data[i + 1] = g;
      imgCol.data[i + 2] = b;
      imgCol.data[i + 3] = 255;

      const bv = Math.min(255, Math.max(0, Math.round(h * 255)));
      imgBump.data[i] = bv;
      imgBump.data[i + 1] = bv;
      imgBump.data[i + 2] = bv;
      imgBump.data[i + 3] = 255;
    }
  }
  ctx.putImageData(imgCol, 0, 0);
  bctx.putImageData(imgBump, 0, 0);

  const map = new THREE.CanvasTexture(cCol);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(cBump);

  const cAlp = document.createElement('canvas');
  cAlp.width = 256; cAlp.height = 256;
  const actx = cAlp.getContext('2d');
  actx.fillStyle = '#000000';
  actx.fillRect(0, 0, 256, 256);
  const gA = actx.createRadialGradient(128, 128, 42, 128, 128, 118);
  gA.addColorStop(0, '#ffffff');
  gA.addColorStop(0.52, '#a8a8a8');
  gA.addColorStop(0.80, '#222222');
  gA.addColorStop(1, '#000000');
  actx.fillStyle = gA;
  actx.fillRect(0, 0, 256, 256);
  const alphaMap = new THREE.CanvasTexture(cAlp);

  return { map, bumpMap, alphaMap };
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
    rgba[j + 3] = Math.min(255, Math.round(src[i] * 0.68));
  }
  const tex = new THREE.DataTexture(rgba, res, res, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function makePointCloudMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uOpacity: { value: 1.0 },
      uGlow: { value: 0.0 },
      uSize: { value: 18.0 },
    },
    vertexShader: `
      attribute vec3 color;
      varying vec3 vColor;
      varying float vElev;
      uniform float uSize;
      void main() {
        vColor = color;
        vElev = smoothstep(0.002, 0.008, position.z);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float sz = clamp(uSize / max(-mv.z, 0.4), 1.8, 9.0);
        gl_PointSize = sz * (0.72 + 0.28 * vElev);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vElev;
      uniform float uOpacity;
      uniform float uGlow;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float edge = 1.0 - smoothstep(0.13, 0.25, r2);
        vec3 coral = vec3(1.0, 0.56, 0.47);
        vec3 col = mix(vColor, coral, uGlow * 0.55) * (1.0 + uGlow * 0.75);
        float aElev = mix(0.50, 1.0, vElev);
        gl_FragColor = vec4(col, uOpacity * edge * aElev);
      }
    `,
  });
}

function decodeCloudFrames(cloudBuf, cMeta, cMin, cSpan) {
  const nF = cMeta.nFrames;
  const nP = cMeta.nPts;
  const dv = new DataView(cloudBuf, cMeta.off, nF * nP * 7);
  const framesPos = [];
  const framesCol = [];
  const mx = cMin[0], my = cMin[1], mz = cMin[2];
  const sx = cSpan[0] / 1023.0, sy = cSpan[1] / 1023.0, sz = cSpan[2] / 1023.0;
  let off = 0;
  for (let f = 0; f < nF; f++) {
    const pos = new Float32Array(nP * 3);
    const col = new Float32Array(nP * 3);
    for (let i = 0; i < nP; i++) {
      const p = dv.getUint32(off, true);
      const qx = p & 1023;
      const qy = (p >>> 10) & 1023;
      const qz = (p >>> 20) & 1023;
      const j = i * 3;
      pos[j] = mx + qx * sx;
      pos[j + 1] = my + qy * sy;
      pos[j + 2] = mz + qz * sz;
      col[j] = dv.getUint8(off + 4) / 255.0;
      col[j + 1] = dv.getUint8(off + 5) / 255.0;
      col[j + 2] = dv.getUint8(off + 6) / 255.0;
      off += 7;
    }
    framesPos.push(pos);
    framesCol.push(col);
  }
  return { framesPos, framesCol, nF, nP };
}

function smoothstep(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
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
  renderer.toneMappingExposure = 1.15;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.environment = makeStudioEnv(renderer);

  const camera = new THREE.PerspectiveCamera(35, 1, 0.08, 65);
  camera.up.set(0, 0, 1);
  // Fit all 42 pads (7x6 grid: 35 objects + 7 robot simulation tasks) cleanly in view
  const defaultCam = {
    pos: new THREE.Vector3(0.0, -5.25, 3.65),
    target: new THREE.Vector3(0.0, -0.02, 0.04),
  };
  camera.position.copy(defaultCam.pos);

  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(defaultCam.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = false;
  controls.maxPolarAngle = Math.PI * 0.44;
  controls.minPolarAngle = 0.20;
  controls.minDistance = 0.80;
  controls.maxDistance = 9.5;
  controls.panSpeed = 1.15;
  controls.rotateSpeed = 0.78;
  controls.zoomSpeed = 0.95;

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
    canvas.style.cursor = mode === 'pan' ? 'grab' : 'move';
  }
  applyNavMode('pan');

  // Warm-key / cool-rim studio lighting matching the video
  const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x382c22, 0.56);
  hemi.position.set(0, 0, 10);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffdfb8, 2.50);
  keyLight.position.set(-6.0, -2.0, 5.8);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.left = -3.8;
  keyLight.shadow.camera.right = 3.8;
  keyLight.shadow.camera.top = 3.4;
  keyLight.shadow.camera.bottom = -3.4;
  keyLight.shadow.camera.near = 1.0;
  keyLight.shadow.camera.far = 18.0;
  keyLight.shadow.bias = -0.00045;
  keyLight.shadow.normalBias = 0.008;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x94c0ff, 1.45);
  rimLight.position.set(5.2, 5.2, 3.8);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0xf0f5ff, 0.50);
  fillLight.position.set(1.4, -4.8, 3.6);
  scene.add(fillLight);

  // Cycles-rendered dark grainy studio floor tightly feathered into the 4K flowing Cycles background
  const texLoader = new THREE.TextureLoader();
  const floorTexCycles = texLoader.load(base + 'bg_floor_1k.jpg');
  floorTexCycles.colorSpace = THREE.SRGBColorSpace;
  floorTexCycles.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const carpetFloor = makeWavyCarpetFloor();
  const floorGeo = new THREE.PlaneGeometry(8.4, 7.2);
  const floorMat = new THREE.MeshPhysicalMaterial({
    map: floorTexCycles,
    bumpMap: floorTexCycles,
    bumpScale: 0.016,
    alphaMap: carpetFloor.alphaMap,
    transparent: true,
    opacity: 0.80,
    roughness: 0.72,
    metalness: 0.05,
    sheen: 0.18,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color(0x6c82a8),
    envMapIntensity: 0.50,
    depthWrite: false,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.z = -0.022;
  floor.receiveShadow = true;
  scene.add(floor);

  // Load the real tabletop texture atlas (all 42 real desk/table surfaces in one image)
  const atlasTex = texLoader.load(base + (manifest.atlas || 'pad_atlas.jpg'));
  atlasTex.colorSpace = THREE.SRGBColorSpace;
  atlasTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  atlasTex.minFilter = THREE.LinearMipmapLinearFilter;
  atlasTex.magFilter = THREE.LinearFilter;

  const tileShape = roundedRectShape(manifest.tileHalf, manifest.tileRadius);
  const baseTileGeo = new THREE.ExtrudeGeometry(tileShape, {
    depth: 0.016,
    bevelEnabled: true,
    bevelThickness: 0.0045,
    bevelSize: 0.0045,
    bevelSegments: 4,
    curveSegments: 14,
  });
  baseTileGeo.translate(0, 0, -0.0205);

  const ringShape = roundedRectShape(manifest.tileHalf + 0.015, manifest.tileRadius + 0.014);
  ringShape.holes.push(roundedRectPath(manifest.tileHalf + 0.004, manifest.tileRadius + 0.004));
  const ringGeo = new THREE.ExtrudeGeometry(ringShape, {
    depth: 0.0035, bevelEnabled: false, curveSegments: 12,
  });
  ringGeo.translate(0, 0, -0.002);

  // Shared probe & robot link geometries
  const probeGeos = {};
  for (const [pk, pm] of Object.entries(manifest.probes || {})) {
    probeGeos[pk] = decodeMesh(buf, pm, false);
  }
  const robotGeos = {};
  for (const [rtype, links] of Object.entries(manifest.robots || {})) {
    robotGeos[rtype] = {};
    for (const [lname, lm] of Object.entries(links)) {
      robotGeos[rtype][lname] = decodeMesh(buf, lm, true);
    }
  }

  const probeMat = new THREE.MeshPhysicalMaterial({
    color: PROBE_BLUE, roughness: 0.34, metalness: 0.10,
    clearcoat: 0.35, clearcoatRoughness: 0.26, envMapIntensity: 1.15,
  });
  const robotMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.36, metalness: 0.28,
    clearcoat: 0.25, clearcoatRoughness: 0.30, envMapIntensity: 1.15, side: THREE.DoubleSide,
  });
  const objMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.52, metalness: 0.05,
    envMapIntensity: 0.85, side: THREE.DoubleSide,
  });

  const shaftGeo = new THREE.CylinderGeometry(0.0058, 0.0058, 1.0, 14);
  shaftGeo.rotateZ(-Math.PI / 2);
  shaftGeo.translate(0.5, 0, 0);
  const headGeo = new THREE.ConeGeometry(0.0135, 0.029, 16);
  headGeo.rotateZ(-Math.PI / 2);
  headGeo.translate(0.0145, 0, 0);
  const arrowMat = new THREE.MeshStandardMaterial({
    color: PB_CORAL, emissive: PB_CORAL, emissiveIntensity: 1.75,
    roughness: 0.28, metalness: 0.05,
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

    // Real tabletop texture per pad mapped from pad_atlas.jpg + subtle real-texture micro-bump
    const cellTileGeo = makeTileGeoForCell(baseTileGeo, it.col, it.row, cols, rows, manifest.tileHalf);
    const tileMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: atlasTex,
      bumpMap: atlasTex,
      bumpScale: 0.0035,
      roughness: 0.58,
      metalness: 0.03,
      clearcoat: 0.16,
      clearcoatRoughness: 0.45,
      envMapIntensity: 0.88,
    });
    const tileMesh = new THREE.Mesh(cellTileGeo, tileMat);
    tileMesh.receiveShadow = true;
    tileMesh.castShadow = true;
    tileMesh.userData.padIdx = idx;
    root.add(tileMesh);
    pickables.push(tileMesh);

    const isRobot = it.category === 'robot';
    const ringMat = new THREE.MeshStandardMaterial({
      color: isRobot ? 0x323b4e : 0x262b36,
      emissive: PB_CORAL,
      emissiveIntensity: 0.0,
      roughness: 0.36,
      metalness: 0.28,
      envMapIntensity: 1.0,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.userData.padIdx = idx;
    root.add(ringMesh);

    if (isRobot) {
      // Animated robot simulation tile (shared robot links + moving objects + fixed scene)
      const simGroup = new THREE.Group();
      root.add(simGroup);

      const bodyGroups = [];
      const linkLib = robotGeos[it.robotType] || {};
      (it.linkNames || []).forEach((lname) => {
        const g = new THREE.Group();
        const geo = linkLib[lname];
        if (geo) {
          const m = new THREE.Mesh(geo, robotMat);
          m.scale.setScalar(it.scale);
          m.castShadow = true;
          m.receiveShadow = true;
          m.userData.padIdx = idx;
          g.add(m);
          pickables.push(m);
        }
        simGroup.add(g);
        bodyGroups.push(g);
      });

      (it.objMeshes || []).forEach((omMeta) => {
        const g = new THREE.Group();
        const oGeo = decodeMesh(buf, omMeta, true);
        const m = new THREE.Mesh(oGeo, objMat);
        m.scale.setScalar(it.scale);
        m.castShadow = true;
        m.receiveShadow = true;
        m.userData.padIdx = idx;
        g.add(m);
        pickables.push(m);
        simGroup.add(g);
        bodyGroups.push(g);
      });

      if (it.fixed) {
        const fGeo = decodeMesh(buf, it.fixed, true);
        const fMesh = new THREE.Mesh(fGeo, objMat);
        fMesh.castShadow = true;
        fMesh.receiveShadow = true;
        fMesh.userData.padIdx = idx;
        simGroup.add(fMesh);
        pickables.push(fMesh);
      }

      if (it.shadow) {
        const shTex = makeContactShadowTexture(buf, it.shadow);
        const shMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(it.shadow.sx, it.shadow.sy),
          new THREE.MeshBasicMaterial({
            map: shTex, transparent: true, depthWrite: false,
            polygonOffset: true, polygonOffsetFactor: -1,
          })
        );
        shMesh.position.set(it.shadow.cx, it.shadow.cy, 0.0014);
        root.add(shMesh);
      }

      const animData = new Float32Array(buf, it.anim.off, it.anim.n * it.anim.nBodies * 7);
      pads.push({
        idx, item: it, isRobot: true, root, gx, gy,
        tileMat, ringMat, simGroup, bodyGroups,
        animData, nFrames: it.anim.n, nBodies: it.anim.nBodies, fps: it.anim.fps,
        phase: it.anim.phase || 0, glow: 0, targetGlow: 0, dimmed: false,
      });
    } else {
      // Object tile: simGroup (fitted mesh + probe + force arrow) + async camera point-cloud relay!
      const simGroup = new THREE.Group();
      root.add(simGroup);

      const objGroup = new THREE.Group();
      simGroup.add(objGroup);
      const oGeo = decodeMesh(buf, it.obj, true);
      const oMesh = new THREE.Mesh(oGeo, objMat);
      oMesh.scale.setScalar(it.scale);
      oMesh.castShadow = true;
      oMesh.receiveShadow = true;
      oMesh.userData.padIdx = idx;
      objGroup.add(oMesh);
      pickables.push(oMesh);

      if (it.shadow) {
        const shTex = makeContactShadowTexture(buf, it.shadow);
        const shMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(it.shadow.sx, it.shadow.sy),
          new THREE.MeshBasicMaterial({
            map: shTex, transparent: true, depthWrite: false,
            polygonOffset: true, polygonOffsetFactor: -1,
          })
        );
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
          simGroup.add(shMesh);
        }
      }

      let fMesh = null;
      if (it.fixed) {
        const fGeo = decodeMesh(buf, it.fixed, true);
        fMesh = new THREE.Mesh(fGeo, objMat);
        fMesh.castShadow = true;
        fMesh.receiveShadow = true;
        fMesh.userData.padIdx = idx;
        simGroup.add(fMesh);
        pickables.push(fMesh);
      }

      const probeGroup = new THREE.Group();
      simGroup.add(probeGroup);
      const pm = manifest.probes[it.probeKey];
      const pMesh = new THREE.Mesh(probeGeos[it.probeKey], probeMat);
      const oldScale = it.probeTransform.s * it.scale;
      const oldPos = new THREE.Vector3(
        it.probeTransform.c[0] * it.scale,
        it.probeTransform.c[1] * it.scale,
        it.probeTransform.c[2] * it.scale,
      );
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
      simGroup.add(arrowGroup);

      const animData = new Float32Array(buf, it.anim.off, it.anim.n * 15);
      const tipLocal = tipGroup.clone();

      pads.push({
        idx, item: it, isRobot: false, root, gx, gy,
        tileMat, ringMat, simGroup, objGroup, oMesh, fMesh,
        probeGroup, arrowGroup, shaftMesh, headMesh, tipLocal,
        animData, nFrames: it.anim.n, fps: it.anim.fps,
        maxForce: Math.max(it.anim.maxForce || 1.0, 0.5),
        phase: it.anim.phase || 0,
        cloud: null, cloudPoints: null, cloudMat: null, cloudGeo: null, lastCloudFrame: -1,
        glow: 0, targetGlow: 0, dimmed: false,
      });
    }
  });

  // Stream real camera RGB-D point clouds asynchronously so the 3D scene boots instantly
  if (manifest.cloudsFile) {
    fetch(base + manifest.cloudsFile)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((cloudBuf) => {
        if (!cloudBuf) return;
        const cMin = manifest.cloudMin || [-0.32, -0.32, -0.005];
        const cSpan = manifest.cloudSpan || [0.64, 0.64, 0.48];
        pads.forEach((p) => {
          if (p.isRobot || !p.item.cloud) return;
          const dec = decodeCloudFrames(cloudBuf, p.item.cloud, cMin, cSpan);
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(dec.framesPos[0]), 3));
          geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(dec.framesCol[0]), 3));
          const mat = makePointCloudMaterial();
          const pts = new THREE.Points(geo, mat);
          pts.visible = false;
          pts.frustumCulled = false;
          p.root.add(pts);
          p.cloud = dec;
          p.cloudPoints = pts;
          p.cloudMat = mat;
          p.cloudGeo = geo;
          p.lastCloudFrame = 0;
        });
        window.__grid3d.cloudsReady = true;
      })
      .catch((e) => console.warn('Cloud stream skipped:', e));
  }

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
  controls.addEventListener('start', () => { camAnim = null; });

  function applyFilter(cat) {
    wrap.querySelectorAll('[data-filter]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.filter === cat ? 'true' : 'false');
    });
    pads.forEach((p) => {
      const match = (cat === 'all' || p.item.category === cat);
      p.dimmed = !match;
      const mult = match ? 1.0 : 0.28;
      p.tileMat.color.setScalar(mult);
    });
    if (cat === 'all') {
      flyTo(defaultCam.pos, defaultCam.target);
    } else if (cat === 'sliding') {
      flyTo(new THREE.Vector3(0.0, -3.55, 2.25), new THREE.Vector3(0.0, -1.05, 0.04));
    } else if (cat === 'articulated') {
      flyTo(new THREE.Vector3(0.0, -1.80, 2.05), new THREE.Vector3(0.0, 0.70, 0.08));
    } else if (cat === 'robot') {
      flyTo(new THREE.Vector3(0.0, -0.55, 1.90), new THREE.Vector3(0.0, 1.75, 0.14));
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
      const catText = it.category === 'robot'
        ? 'Robot simulation · Click for robot trials'
        : (it.category === 'articulated' ? 'Articulated · Click to open' : 'Sliding · Click to open');
      tip.innerHTML = '<strong>' + it.label + '</strong><span>' + catText + '</span>';
      const r = wrap.getBoundingClientRect();
      const tx = Math.min(Math.max(ev.clientX - r.left, 95), r.width - 115);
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
    if (idx !== hoverIdx) { hoverIdx = idx; updateHighlights(); }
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
        const href = manifest.items[idx].href;
        if (href.startsWith('#')) {
          const el = document.querySelector(href);
          if (el) el.scrollIntoView({ behavior: 'smooth' });
        } else {
          window.location.href = href;
        }
      }
    }
    pointerDown = null;
    canvas.style.cursor = hoverIdx >= 0 ? 'pointer' : (navMode === 'pan' ? 'grab' : 'move');
  });

  canvas.addEventListener('pointerleave', () => {
    hoverIdx = -1; updateHighlights(); showTip(-1);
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

  function updateRobotPad(p, simTime) {
    const playDur = Math.max((p.nFrames - 1) / p.fps, 2.2);
    const holdStart = 0.45, holdEnd = 0.95;
    const cycle = holdStart + playDur + holdEnd;
    const tLocal = (simTime + p.phase * cycle) % cycle;
    let fFloat;
    if (tLocal < holdStart) fFloat = 0;
    else if (tLocal < holdStart + playDur) fFloat = ((tLocal - holdStart) / playDur) * (p.nFrames - 1);
    else fFloat = p.nFrames - 1;

    const k0 = Math.floor(fFloat);
    const k1 = Math.min(k0 + 1, p.nFrames - 1);
    const a = fFloat - k0;
    const stride = p.nBodies * 7;
    const D = p.animData;

    for (let b = 0; b < p.nBodies; b++) {
      const o0 = k0 * stride + b * 7;
      const o1 = k1 * stride + b * 7;
      const g = p.bodyGroups[b];
      _p0.set(D[o0], D[o0 + 1], D[o0 + 2]);
      _p1.set(D[o1], D[o1 + 1], D[o1 + 2]);
      g.position.lerpVectors(_p0, _p1, a);
      _q0.set(D[o0 + 3], D[o0 + 4], D[o0 + 5], D[o0 + 6]);
      _q1.set(D[o1 + 3], D[o1 + 4], D[o1 + 5], D[o1 + 6]);
      g.quaternion.slerpQuaternions(_q0, _q1, a);
    }

    p.glow += (p.targetGlow - p.glow) * 0.18;
    p.ringMat.emissiveIntensity = p.glow * 2.5 + 0.12;
    p.root.position.z = p.glow * 0.016;
  }

  function updateObjectPad(p, simTime) {
    // Relay pattern matching the video:
    // Phase 1 (0 .. 2.75s): real camera RGB-D point cloud push
    // Wave transition (~2.85s): coral light flash across ring + point glow
    // Phase 2 (2.90 .. 6.20s): in-sim fitted mesh + probe CAD + coral force arrow
    const hasCloud = !!p.cloud;
    let ringWave = 0;
    let simFrameFloat = 0;

    if (hasCloud) {
      const pcDur = 2.65;
      const swT = 2.85;
      const simDur = 2.60;
      const holdEnd = 0.75;
      const cycle = swT + 0.20 + simDur + holdEnd;
      const tLocal = (simTime + p.phase * cycle) % cycle;

      const pcAlpha = 1.0 - smoothstep(swT - 0.16, swT + 0.16, tLocal);
      const showSim = tLocal >= swT - 0.06;
      ringWave = Math.exp(-Math.pow((tLocal - swT) / 0.17, 2)) * 2.4;

      if (pcAlpha > 0.01) {
        p.cloudPoints.visible = true;
        p.cloudMat.uniforms.uOpacity.value = pcAlpha;
        p.cloudMat.uniforms.uGlow.value = Math.min(1.0, ringWave * 0.45);
        const uPc = Math.min(1, Math.max(0, (tLocal - 0.15) / (pcDur - 0.15)));
        const cf = Math.min(p.cloud.nF - 1, Math.floor(uPc * p.cloud.nF));
        if (cf !== p.lastCloudFrame) {
          p.cloudGeo.attributes.position.array.set(p.cloud.framesPos[cf]);
          p.cloudGeo.attributes.color.array.set(p.cloud.framesCol[cf]);
          p.cloudGeo.attributes.position.needsUpdate = true;
          p.cloudGeo.attributes.color.needsUpdate = true;
          p.lastCloudFrame = cf;
        }
      } else {
        p.cloudPoints.visible = false;
      }

      p.simGroup.visible = showSim;
      if (showSim) {
        const tSim = tLocal - (swT + 0.12);
        if (tSim <= 0) simFrameFloat = 0;
        else if (tSim < simDur) simFrameFloat = (tSim / simDur) * (p.nFrames - 1);
        else simFrameFloat = p.nFrames - 1;
      }
    } else {
      // Before clouds finish streaming: play in-sim push directly
      p.simGroup.visible = true;
      const playDur = Math.max((p.nFrames - 1) / p.fps, 1.8);
      const holdStart = 0.40, holdEnd = 0.85;
      const cycle = holdStart + playDur + holdEnd;
      const tLocal = (simTime + p.phase * cycle) % cycle;
      if (tLocal < holdStart) simFrameFloat = 0;
      else if (tLocal < holdStart + playDur) simFrameFloat = ((tLocal - holdStart) / playDur) * (p.nFrames - 1);
      else simFrameFloat = p.nFrames - 1;
    }

    if (p.simGroup.visible) {
      const k0 = Math.floor(simFrameFloat);
      const k1 = Math.min(k0 + 1, p.nFrames - 1);
      const a = simFrameFloat - k0;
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
    }

    p.glow += (p.targetGlow - p.glow) * 0.18;
    p.ringMat.emissiveIntensity = Math.max(p.glow * 2.6, ringWave);
    p.root.position.z = p.glow * 0.016;
  }

  pads.forEach((p) => (p.isRobot ? updateRobotPad(p, 0.8) : updateObjectPad(p, 0.8)));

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

    controls.target.x = THREE.MathUtils.clamp(controls.target.x, -3.0, 3.0);
    controls.target.y = THREE.MathUtils.clamp(controls.target.y, -2.4, 2.8);
    controls.target.z = THREE.MathUtils.clamp(controls.target.z, -0.05, 0.6);
    controls.update();

    if (playing) simTime += dt;
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (p.isRobot) updateRobotPad(p, simTime);
      else updateObjectPad(p, simTime);
    }
    renderer.render(scene, camera);
  }
  requestAnimationFrame(tick);

  if (status) status.remove();
  window.__grid3d = { scene, camera, controls, pads, manifest, applyFilter, applyNavMode, cloudsReady: false };
}

initGrid3D().catch((err) => {
  console.error('Grid3D failed:', err);
  const status = document.getElementById('g3d-status');
  if (status) status.textContent = '3D view could not load.';
});
