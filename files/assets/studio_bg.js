// PokeBot full-page studio shader background matching the video's warm-key / cool-rim studio lighting.
(function () {
  const canvas = document.getElementById('studio-bg');
  if (!canvas) return;

  const gl = canvas.getContext('webgl', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'low-power',
    preserveDrawingBuffer: false,
  });
  if (!gl) return;

  const vsSrc = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() {
      vUv = aPos * 0.5 + 0.5;
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  const fsSrc = `
    precision highp float;
    varying vec2 vUv;
    uniform float uTime;
    uniform float uScroll;
    uniform vec2 uRes;

    // Smooth value noise + 3-octave FBM for soft volumetric studio light drift
    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }
    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = rot * p * 2.02 + vec2(17.1, 31.7);
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec2 uv = vUv;
      // Top-down screen y to match video coordinates (y = 0 top, y = 1 bottom)
      vec2 p = vec2(uv.x, 1.0 - uv.y);
      float aspect = uRes.x / max(uRes.y, 1.0);

      // Slow organic light breathing + gentle scroll shift
      float t = uTime * 0.14;
      float sc = clamp(uScroll, 0.0, 1.0);

      vec2 q = vec2((p.x - 0.5) * aspect, p.y - 0.5);
      float w1 = fbm(q * 1.45 + vec2(t * 0.45, -t * 0.25 + sc * 0.65));
      float w2 = fbm(q * 2.35 + vec2(-t * 0.30 + w1 * 0.85, t * 0.22 + sc * 0.40));
      float silk = smoothstep(0.22, 0.88, w2);

      // Exact video obsidian studio base rgb(12, 13, 15)
      vec3 col = vec3(12.0, 13.0, 16.0) / 255.0;

      // Warm golden-amber studio key light from upper-left (video compose_v3.py key light)
      vec2 keyPos = vec2(0.16 + 0.04 * sin(t * 0.9), 0.18 + 0.06 * cos(t * 0.7) + sc * 0.10);
      vec2 dk = (p - keyPos) / vec2(0.58, 0.68);
      float key = exp(-dot(dk, dk));
      vec3 keyCol = vec3(62.0, 43.0, 27.0) / 255.0;
      col += key * keyCol * (0.88 + 0.24 * silk);

      // Secondary warm PokeBot coral atmospheric bloom nested inside the key cone
      vec2 coralPos = vec2(0.24 + 0.05 * cos(t * 0.6), 0.30 + 0.08 * sin(t * 0.5) + sc * 0.18);
      vec2 dc = (p - coralPos) / vec2(0.46, 0.54);
      float coralGlow = exp(-dot(dc, dc));
      col += coralGlow * (vec3(36.0, 19.0, 15.0) / 255.0) * (0.55 + 0.55 * w1);

      // Cool slate-sapphire rim light from the right (video compose_v3.py + grid3d1201 studio horizon)
      vec2 rimPos = vec2(1.02 - 0.03 * sin(t * 0.8), 0.42 + 0.07 * sin(t * 0.6) - sc * 0.12);
      vec2 dr = (p - rimPos) / vec2(0.36, 0.58);
      float rim = exp(-dot(dr, dr));
      vec3 rimCol = vec3(24.0, 42.0, 72.0) / 255.0;
      col += rim * rimCol * (0.90 + 0.28 * (1.0 - silk));

      // Subtle upper-right cool studio softbox sheen (like grid3d1201 right horizon)
      vec2 skyPos = vec2(0.86 + 0.04 * cos(t * 0.5), 0.12 + 0.04 * sin(t * 0.7));
      vec2 ds = (p - skyPos) / vec2(0.44, 0.42);
      float sky = exp(-dot(ds, ds));
      col += sky * (vec3(16.0, 26.0, 46.0) / 255.0) * (0.75 + 0.35 * w1);

      // Soft studio silk wave highlights (gives depth without distracting from content)
      float ribbon = exp(-pow((p.y - 0.48 - 0.12 * sin(p.x * 2.6 + t) - 0.10 * (w1 - 0.5)), 2.0) * 18.0);
      vec3 ribbonCol = mix(vec3(28.0, 19.0, 14.0), vec3(14.0, 24.0, 42.0), smoothstep(0.15, 0.85, p.x)) / 255.0;
      col += ribbon * ribbonCol * 0.45 * silk;

      // Gentle studio edge vignette
      vec2 vc = p - 0.5;
      float vig = 1.0 - 0.24 * dot(vc, vc);
      col *= vig;

      // Triangular-PDF fine dithering to eliminate 8-bit dark-gradient banding
      float d1 = hash(gl_FragCoord.xy + fract(uTime));
      float d2 = hash(gl_FragCoord.xy * 1.37 - fract(uTime * 1.13));
      col += (d1 - d2) / 255.0;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `;

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error('StudioBG shader error:', gl.getShaderInfoLog(s));
      return null;
    }
    return s;
  }

  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) return;

  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;

  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const uTime = gl.getUniformLocation(prog, 'uTime');
  const uScroll = gl.getUniformLocation(prog, 'uScroll');
  const uRes = gl.getUniformLocation(prog, 'uRes');

  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let scrollFrac = 0;

  function updateScroll() {
    const maxY = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    scrollFrac = Math.min(1, Math.max(0, window.scrollY / maxY));
  }
  updateScroll();
  window.addEventListener('scroll', updateScroll, { passive: true });

  function resize() {
    const scale = Math.min(window.devicePixelRatio || 1, 1.25) * 0.65;
    const w = Math.max(240, Math.floor(window.innerWidth * scale));
    const h = Math.max(180, Math.floor(window.innerHeight * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
  }
  resize();
  window.addEventListener('resize', resize, { passive: true });

  let t0 = performance.now();
  function draw(ts) {
    if (!document.hidden) {
      const elapsed = reduce ? 0.0 : (ts - t0) / 1000.0;
      gl.uniform1f(uTime, elapsed);
      gl.uniform1f(uScroll, scrollFrac);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    if (!reduce) requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
  if (reduce) {
    window.addEventListener('scroll', () => requestAnimationFrame(draw), { passive: true });
    window.addEventListener('resize', () => requestAnimationFrame(draw), { passive: true });
  }
})();
