// PokeBot full-page studio shader: rich wavy carpet-pile texture lit by the video's
// warm golden-amber key light (upper-left) and cool slate-blue rim light (right).
(function () {
  const canvas = document.getElementById('studio-bg');
  if (!canvas) return;
  const gl = canvas.getContext('webgl', {
    alpha: false, antialias: false, depth: false, stencil: false,
    powerPreference: 'low-power', preserveDrawingBuffer: false,
  });
  if (!gl) return;

  const vsSrc = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }
  `;

  const fsSrc = `
    precision highp float;
    varying vec2 vUv;
    uniform float uTime;
    uniform float uScroll;
    uniform vec2 uRes;

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    float noise(vec2 p) {
      vec2 i = floor(p); vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                 mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
    }
    float fbm(vec2 p) {
      float v = 0.0; float a = 0.5;
      mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = rot * p * 2.03 + vec2(17.1, 31.7);
        a *= 0.5;
      }
      return v;
    }

    // Macro wavy plush carpet undulations (domain-warped flowing ridges)
    float macroWave(vec2 q, float t) {
      vec2 w = vec2(
        fbm(q * 0.42 + vec2(0.0, t * 0.03)),
        fbm(q * 0.42 + vec2(4.7, 1.9 - t * 0.025))
      );
      vec2 qw = q + 1.85 * (w - 0.5);
      float r1 = 0.5 + 0.5 * sin(qw.y * 2.85 + 1.45 * sin(qw.x * 0.85) + t * 0.08);
      float r2 = 0.5 + 0.5 * sin((qw.x * 0.72 + qw.y * 1.45) * 2.3 + w.x * 3.2 - t * 0.06);
      return smoothstep(0.06, 0.94, 0.68 * r1 + 0.32 * r2);
    }

    // Fine carpet loop / woven pile tufts following the wave direction
    float microPile(vec2 q, float wave, float t) {
      vec2 w = vec2(noise(q * 0.85), noise(q * 0.85 + vec2(3.1, 7.4)));
      vec2 qw = q + 0.65 * (w - 0.5);
      float tuft = noise(qw * 14.0);
      float weaveA = noise(vec2(qw.x * 68.0, qw.y * 11.0 + qw.x * 3.5));
      float weaveB = noise(vec2(qw.x * 12.0 - qw.y * 3.0, qw.y * 64.0));
      float nap = mix(weaveA, weaveB, wave);
      float fine = noise(qw * 38.0);
      return 0.42 * tuft + 0.38 * nap + 0.20 * fine;
    }

    void main() {
      vec2 p = vec2(vUv.x, 1.0 - vUv.y);
      float aspect = uRes.x / max(uRes.y, 1.0);
      float t = uTime;
      float sc = clamp(uScroll, 0.0, 1.0);

      // Surface coords with smooth vertical scroll parallax
      vec2 q = vec2(p.x * aspect, p.y) * 3.1 + vec2(0.0, sc * 2.8);

      float eM = 0.035;
      float w0 = macroWave(q, t);
      float wx = macroWave(q + vec2(eM, 0.0), t);
      float wy = macroWave(q + vec2(0.0, eM), t);

      float eF = 0.008;
      float m0 = microPile(q, w0, t);
      float mx = microPile(q + vec2(eF, 0.0), w0, t);
      float my = microPile(q + vec2(0.0, eF), w0, t);

      // Combined surface normal: sweeping carpet ridges + crisp loop-pile grain
      vec2 grad = vec2((w0 - wx) / eM, (w0 - wy) / eM) * 0.42
                + vec2((m0 - mx) / eF, (m0 - my) / eF) * 0.016;
      vec3 n = normalize(vec3(grad.x, grad.y, 1.0));

      float h = 0.60 * w0 + 0.40 * m0;

      // Obsidian studio carpet base
      vec3 base = vec3(13.0, 14.0, 17.0) / 255.0;
      vec3 albedo = base * (0.68 + 0.68 * h);

      // Warm golden-amber key light from upper-left
      vec2 keyPos = vec2(0.15 + 0.03 * sin(t * 0.10), 0.18 + sc * 0.12);
      vec2 dk = (p - keyPos) / vec2(0.64, 0.74);
      float key = exp(-dot(dk, dk));
      vec3 keyDir = normalize(vec3(-0.78, -0.52, 0.48));
      float keyDiff = max(dot(n, keyDir), 0.0);

      // Cool slate-sapphire rim light from the right
      vec2 rimPos = vec2(1.02, 0.44 - sc * 0.14 + 0.03 * sin(t * 0.08));
      vec2 dr = (p - rimPos) / vec2(0.42, 0.64);
      float rim = exp(-dot(dr, dr));
      vec3 rimDir = normalize(vec3(0.84, -0.14, 0.36));
      float rimDiff = max(dot(n, rimDir), 0.0);

      // Soft ambient sky fill & warm coral core
      vec2 ds = (p - vec2(0.84, 0.12)) / vec2(0.48, 0.46);
      float sky = exp(-dot(ds, ds));
      vec2 dc = (p - vec2(0.24, 0.32 + sc * 0.16)) / vec2(0.50, 0.56);
      float coral = exp(-dot(dc, dc));

      // Velvet/carpet sheen (brighter on grazing wave crests, soft dark valleys)
      float crest = smoothstep(0.42, 0.92, w0);
      float tuftHighlight = smoothstep(0.56, 0.94, m0) * (0.45 + 0.55 * crest);

      vec3 col = albedo;
      col += key * (vec3(84.0, 58.0, 36.0) / 255.0) * (0.36 + 1.05 * keyDiff) * (0.60 + 0.65 * h);
      col += coral * (vec3(36.0, 19.0, 15.0) / 255.0) * (0.50 + 0.70 * crest);
      col += rim * (vec3(32.0, 56.0, 96.0) / 255.0) * (0.34 + 1.15 * rimDiff) * (0.60 + 0.65 * h);
      col += sky * (vec3(18.0, 30.0, 52.0) / 255.0) * (0.55 + 0.55 * h);

      // Crisp micro-fiber pile tips catching warm & cool studio lights
      col += tuftHighlight * (
        key * vec3(0.082, 0.056, 0.036) +
        rim * vec3(0.030, 0.052, 0.090) +
        vec3(0.012, 0.013, 0.016)
      );

      // Soft vignette
      vec2 vc = p - 0.5;
      col *= 1.0 - 0.24 * dot(vc, vc);

      // Triangular-PDF fine dithering (zero banding)
      float d1 = hash(gl_FragCoord.xy + fract(t));
      float d2 = hash(gl_FragCoord.xy * 1.37 - fract(t * 1.13));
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
    const scale = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(240, Math.floor(window.innerWidth * scale));
    const h = Math.max(180, Math.floor(window.innerHeight * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w; canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
  }
  resize();
  window.addEventListener('resize', resize, { passive: true });

  const t0 = performance.now();
  let last = 0;
  function draw(ts) {
    if (!document.hidden && (reduce || ts - last > 32)) {
      last = ts;
      gl.uniform1f(uTime, reduce ? 0.0 : (ts - t0) / 1000.0);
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
