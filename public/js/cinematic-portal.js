/* ============================================================================
 * ELECT-ERA'27 — Wheel of Time
 * Single-Canvas Three.js + Custom GLSL + GSAP Master Timeline VFX Engine
 *
 * Continuous overlapping shot (T = 0.00s at exact countdown completion):
 *   T -3.00 -> -1.00 : Countdown 3->2 energy buildup, micro-jerks, cracks
 *   T -1.00 ->  0.00 : Countdown 1 max strain, camera dolly push begins
 *   T  0.00 ->  0.20 : Mechanical lock, reverse recoil, impact shake, core tear
 *   T  0.12 ->  0.55 : Wheel & dragon claw metallic 3D fragmentation
 *   T  0.15 ->  0.85 : Black hole gravitational lensing & energy spiral
 *   T  0.35 ->  1.30 : Accelerating Bezier camera fly-through 3D tunnel
 *   T  0.55 ->  1.60 : Original VideoTexture revealed inside portal with UV warp
 *   T  1.30 ->  1.90 : Portal exits all 4 corners -> crisp full-screen video
 *   T  1.90+         : Seamless uninterrupted playback on exact same texture
 * ============================================================================ */
(function (global) {
  'use strict';

  if (!global.THREE || !global.gsap) {
    console.warn('[CinematicPortal] Three.js or GSAP missing — falling back.');
    return;
  }

  const THREE = global.THREE;
  const gsap = global.gsap;

  const DRAGON_NAT_W = 1344;
  const DRAGON_NAT_H = 756;

  // Normalized artwork hub & claw coordinates on dragon-bg.jpg
  const HUB_UV = { u: 0.50, v: 0.655 };
  const LEFT_CLAW_UV = { u: 0.392, v: 0.655 };
  const RIGHT_CLAW_UV = { u: 0.608, v: 0.655 };

  function hash(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  // ==========================================================================
  // CUSTOM GLSL SHADERS
  // ==========================================================================

  // 1. Dragon backdrop shader: cleanly erases intact clawed hands after fracture
  const DRAGON_VERT = `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;

  const DRAGON_FRAG = `
    uniform sampler2D uMap;
    uniform float uHandsBroken;
    uniform float uDim;
    uniform float uOpacity;
    varying vec2 vUv;
    void main() {
      vec4 col = texture2D(uMap, vUv);
      // Convert uv (bottom-left) to artwork top-left coords
      vec2 art = vec2(vUv.x, 1.0 - vUv.y);
      float dL = length((art - vec2(0.392, 0.655)) * vec2(1.0, 0.72));
      float dR = length((art - vec2(0.608, 0.655)) * vec2(1.0, 0.72));
      float maskL = smoothstep(0.055, 0.115, dL);
      float maskR = smoothstep(0.055, 0.115, dR);
      float handMask = mix(1.0, min(maskL, maskR), uHandsBroken);
      // Dim surrounding space during countdown 2 -> 1 while keeping dragon center regal
      float vig = smoothstep(0.85, 0.25, length(art - vec2(0.50, 0.62)));
      float brightness = mix(1.0 - uDim * 0.52, 1.0, vig);
      // Faint dark cosmic tone behind removed hands (zero ghost claws)
      vec3 finalRgb = mix(vec3(0.012, 0.018, 0.036), col.rgb * brightness, handMask);
      gl_FragColor = vec4(finalRgb, uOpacity);
    }
  `;

  // 2. Wheel shader: black-key alpha (no square/black ring), golden crack leak & blue arcs
  const WHEEL_FRAG = `
    uniform sampler2D uMap;
    uniform float uEnergy;
    uniform float uCrackGlow;
    uniform float uBlueArc;
    uniform float uTime;
    uniform float uOpacity;
    varying vec2 vUv;
    void main() {
      vec4 col = texture2D(uMap, vUv);
      vec2 c = vUv - 0.5;
      float r = length(c);
      if (r > 0.495) discard;
      float lum = dot(col.rgb, vec3(0.299, 0.587, 0.114));
      float alpha = smoothstep(0.035, 0.22, lum) * smoothstep(0.495, 0.455, r) * uOpacity;
      if (alpha < 0.01) discard;

      float ang = atan(c.y, c.x);
      // Glowing golden energy leaking between engraved spokes
      float spokes = pow(abs(sin(ang * 3.0 + uTime * 2.0)), 14.0) * smoothstep(0.10, 0.46, r);
      vec3 goldLeak = vec3(1.0, 0.80, 0.34) * (spokes * uCrackGlow * 1.65);

      // Subtle sapphire blue lightning arcs traveling through the wheel
      float arc = pow(abs(sin(ang * 5.0 - uTime * 9.0 + r * 26.0)), 24.0) * smoothstep(0.15, 0.48, r);
      vec3 blueLeak = vec3(0.22, 0.72, 1.0) * (arc * uBlueArc * 1.85);

      vec3 rgb = col.rgb * (1.0 + uEnergy * 0.55) + goldLeak + blueLeak;
      gl_FragColor = vec4(rgb, alpha);
    }
  `;

  // 3. Dimensional Black Hole Portal + Gravitational Lensing + Seamless VideoTexture
  const PORTAL_FRAG = `
    uniform sampler2D uVideo;
    uniform float uTime;
    uniform float uPortalOpen;    // 0 -> 1 (grows from tiny core to full-screen exit)
    uniform float uVideoReveal;   // 0 -> 1 (fades video inside portal core)
    uniform float uDistortion;    // 1 -> 0 (curved UV warp near edge -> crisp flat video)
    uniform float uSwirl;         // spiralling gold & sapphire energy intensity
    uniform vec2 uCenter;         // normalized screen center of portal
    uniform float uAspect;        // viewport w/h
    uniform float uVideoAspect;   // video natural w/h
    uniform float uVideoZoom;     // subtle continuous perspective settle
    varying vec2 vUv;

    float n2(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }
    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = n2(i);
      float b = n2(i + vec2(1.0, 0.0));
      float c = n2(i + vec2(0.0, 1.0));
      float d = n2(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }
    float fbm(vec2 p) {
      float v = 0.0;
      float amp = 0.5;
      for (int i = 0; i < 4; i++) {
        v += amp * noise(p);
        p *= 2.03;
        amp *= 0.5;
      }
      return v;
    }

    vec2 coverContainUv(vec2 screenUv, float screenAsp, float vidAsp, float zoom) {
      vec2 p = (screenUv - 0.5) / zoom;
      if (screenAsp > vidAsp) {
        p.x *= screenAsp / vidAsp;
      } else {
        p.y *= vidAsp / screenAsp;
      }
      return p + 0.5;
    }

    void main() {
      vec2 p = vUv - uCenter;
      p.x *= uAspect;
      float dist = length(p);
      float ang = atan(p.y, p.x);

      // Organic irregular tearing boundary using animated FBM noise
      float edgeNoise = (fbm(vec2(ang * 2.4 + uTime * 1.1, dist * 4.5 - uTime * 1.6)) - 0.5) * 0.095 * (1.0 - uPortalOpen * 0.85);
      float radius = uPortalOpen * 1.48;
      float feather = mix(0.045, 0.012, uPortalOpen);
      float hole = 1.0 - smoothstep(radius - feather, radius + feather, dist + edgeNoise);

      // Deep black gravitational core before video fully emerges
      vec3 coreCol = vec3(0.005, 0.008, 0.02);

      // Curved radial & angular UV distortion near portal boundary (central portion stable!)
      float normD = clamp(dist / max(0.001, radius), 0.0, 1.5);
      float edgeFactor = smoothstep(0.18, 1.0, normD) * uDistortion;
      float radialPull = -edgeFactor * 0.14 * (1.0 - uPortalOpen * 0.5);
      float twist = edgeFactor * 0.42;
      float ca = cos(twist);
      float sa = sin(twist);
      vec2 warpedP = mat2(ca, -sa, sa, ca) * (p * (1.0 + radialPull));
      warpedP.x /= uAspect;
      vec2 vidScreenUv = clamp(warpedP + uCenter, 0.0, 1.0);
      vec2 vidUv = coverContainUv(vidScreenUv, uAspect, uVideoAspect, uVideoZoom);

      vec3 vidRgb = coreCol;
      if (vidUv.x >= 0.0 && vidUv.x <= 1.0 && vidUv.y >= 0.0 && vidUv.y <= 1.0) {
        vidRgb = texture2D(uVideo, vidUv).rgb;
      }

      // Spiralling majestic gold & electric sapphire accretion ring around portal rim
      float ringBand = exp(-pow((dist + edgeNoise - radius) / mix(0.07, 0.04, uPortalOpen), 2.0));
      float swirlTex = fbm(vec2(ang * 3.8 - uTime * 3.2 + dist * 6.0, dist * 7.5 - uTime * 2.4));
      float electricArc = pow(abs(sin(ang * 7.0 + uTime * 11.0 + swirlTex * 6.0)), 10.0);

      vec3 gold = vec3(0.98, 0.76, 0.30);
      vec3 sapphire = vec3(0.14, 0.66, 1.0);
      vec3 amber = vec3(1.0, 0.54, 0.18);

      vec3 rimCol = mix(gold, amber, swirlTex) * ringBand * (1.2 + swirlTex * 1.1)
                  + sapphire * ringBand * (0.65 + electricArc * 1.6);

      // Subtle inner gravitational bloom & tunnel depth glow
      float innerGlow = smoothstep(0.0, 1.0, normD) * exp(-pow(normD - 0.92, 2.0) * 6.0) * uSwirl;
      vec3 innerCol = mix(sapphire, gold, swirlTex) * innerGlow * 0.45;

      // Blend outgoing black hole core smoothly into already-playing original video
      vec3 inside = mix(coreCol + innerCol, vidRgb, uVideoReveal);
      float outsideRimAlpha = clamp(ringBand * uSwirl * (1.0 - smoothstep(0.86, 1.0, uPortalOpen)), 0.0, 1.0);

      vec3 finalRgb = inside * hole + rimCol * uSwirl * (1.0 - smoothstep(0.88, 1.0, uPortalOpen));
      float finalAlpha = clamp(max(hole, outsideRimAlpha), 0.0, 1.0);

      gl_FragColor = vec4(finalRgb, finalAlpha);
    }
  `;

  // 4. Procedural 3D tunnel wall shader (storm clouds + electric blue & gold streaks)
  const TUNNEL_FRAG = `
    uniform float uTime;
    uniform float uOpacity;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(41.1, 289.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    void main() {
      vec2 uv = vec2(vUv.x * 6.0 - uTime * 3.8, vUv.y * 8.0);
      float n = noise(uv) * 0.6 + noise(uv * 2.1 + uTime) * 0.4;
      float streak = pow(abs(sin(vUv.y * 37.699 + n * 4.0 + uTime * 2.5)), 16.0);
      vec3 navy = vec3(0.02, 0.05, 0.14);
      vec3 sapphire = vec3(0.14, 0.66, 1.0);
      vec3 gold = vec3(0.98, 0.76, 0.30);
      vec3 col = navy * (0.6 + n * 0.8) + mix(sapphire, gold, smoothstep(0.3, 0.8, n)) * streak * 1.4;
      float edgeFade = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
      gl_FragColor = vec4(col, edgeFade * uOpacity);
    }
  `;

  // ==========================================================================
  // PROCEDURAL WEB AUDIO SOUND DESIGN (Synced with T=0..1.9s)
  // ==========================================================================
  function createTransitionSfx() {
    let ctx = null;
    function getCtx() {
      if (!ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (AC) ctx = new AC();
      }
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => { });
      return ctx;
    }

    function playMetallicLock() {
      const c = getCtx(); if (!c) return;
      const now = c.currentTime;
      // Heavy metallic clank + sub impact
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.32);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(520, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.32, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      osc.connect(lp); lp.connect(gain); gain.connect(c.destination);
      osc.start(now); osc.stop(now + 0.45);
    }

    function playFractureAndShatter() {
      const c = getCtx(); if (!c) return;
      const now = c.currentTime;
      const bufSize = Math.floor(c.sampleRate * 0.45);
      const buf = c.createBuffer(1, bufSize, c.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufSize * 0.28));
      }
      const src = c.createBufferSource();
      src.buffer = buf;
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2200, now);
      bp.Q.value = 1.4;
      const gain = c.createGain();
      gain.gain.setValueAtTime(0.24, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      src.connect(bp); bp.connect(gain); gain.connect(c.destination);
      src.start(now);
    }

    function playPortalRumbleAndWhoosh() {
      const c = getCtx(); if (!c) return;
      const now = c.currentTime;
      // Low-frequency portal rumble
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(42, now);
      osc.frequency.exponentialRampToValueAtTime(92, now + 0.9);
      osc.frequency.exponentialRampToValueAtTime(36, now + 1.65);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.22, now + 0.28);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.65);
      osc.connect(gain); gain.connect(c.destination);
      osc.start(now); osc.stop(now + 1.7);

      // Reversed suction -> directional whoosh
      const bufSize = Math.floor(c.sampleRate * 1.45);
      const buf = c.createBuffer(1, bufSize, c.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        const t = i / bufSize;
        data[i] = (Math.random() * 2 - 1) * Math.sin(t * Math.PI);
      }
      const src = c.createBufferSource();
      src.buffer = buf;
      const lp = c.createBiquadFilter();
      lp.type = 'bandpass';
      lp.frequency.setValueAtTime(220, now);
      lp.frequency.exponentialRampToValueAtTime(2400, now + 0.85);
      lp.frequency.exponentialRampToValueAtTime(380, now + 1.45);
      lp.Q.value = 1.6;
      const g2 = c.createGain();
      g2.gain.setValueAtTime(0.001, now);
      g2.gain.linearRampToValueAtTime(0.20, now + 0.78);
      g2.gain.exponentialRampToValueAtTime(0.001, now + 1.45);
      src.connect(lp); lp.connect(g2); g2.connect(c.destination);
      src.start(now);
    }

    return { unlock: getCtx, playMetallicLock, playFractureAndShatter, playPortalRumbleAndWhoosh };
  }

  // ==========================================================================
  // MAIN CONTROLLER
  // ==========================================================================
  class CinematicPortal {
    constructor(videoEl) {
      this.videoEl = videoEl;
      this.sfx = createTransitionSfx();
      this.active = false;
      this.completed = false;
      this.rafId = null;
      this.timeline = null;
      this.clock = new THREE.Clock();
      this.elapsed = 0;
      this.onFinish = null;
      this.mode = 'IDLE'; // 'IDLE' | 'TENSION' | 'TRANSITION' | 'PLAYING'

      // State proxy animated strictly by GSAP master timeline
      this.state = {
        wheelSpinSpeed: 12.0,
        wheelAngle: 0,
        wheelVib: 0,
        wheelJerkAngle: 0,
        wheelEnergy: 0.4,
        wheelCrack: 0,
        wheelBlueArc: 0,
        wheelOpacity: 1,
        dragonDim: 0,
        handsBroken: 0,
        dragonOpacity: 1,
        fragProgress: 0,
        portalOpen: 0,
        videoReveal: 0,
        distortion: 1,
        swirl: 0,
        videoZoom: 1.16,
        tunnelOpacity: 0,
        camX: 0,
        camY: 0,
        camZ: 10.0,
        camShake: 0,
        particlePull: 0,
        particleAlpha: 0
      };

      this._initDom();
      this._initScene();
      this._bindResize();
    }

    _initDom() {
      this.canvas = document.createElement('canvas');
      this.canvas.id = 'vfxPortalCanvas';
      this.canvas.setAttribute('aria-hidden', 'true');
      Object.assign(this.canvas.style, {
        position: 'fixed',
        inset: '0',
        width: '100%',
        height: '100%',
        zIndex: '42',
        pointerEvents: 'none',
        display: 'none'
      });
      document.body.appendChild(this.canvas);
    }

    _initScene() {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance'
      });
      this.renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
      this.renderer.setSize(global.innerWidth, global.innerHeight, false);

      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(48, global.innerWidth / global.innerHeight, 0.1, 100);
      this.camera.position.set(0, 0, 10);

      // Orthographic fullscreen overlay scene for seamless GLSL portal + VideoTexture
      this.portalScene = new THREE.Scene();
      this.portalCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

      const texLoader = new THREE.TextureLoader();
      this.dragonTex = texLoader.load('/assets/dragon-bg.jpg');
      this.dragonTex.minFilter = THREE.LinearFilter;
      this.wheelTex = texLoader.load('/assets/golden-wheel.jpg');
      this.wheelTex.minFilter = THREE.LinearFilter;

      // VideoTexture bound directly to the single existing <video> element!
      if (this.videoEl && !this.videoEl.getAttribute('src')) {
        this.videoEl.src = '/video/reveal.mp4';
        this.videoEl.preload = 'auto';
        try { this.videoEl.load(); } catch (_err) { }
      }
      this.videoTex = new THREE.VideoTexture(this.videoEl);
      this.videoTex.minFilter = THREE.LinearFilter;
      this.videoTex.magFilter = THREE.LinearFilter;
      this.videoTex.generateMipmaps = false;
      if (THREE.SRGBColorSpace) {
        this.videoTex.colorSpace = THREE.SRGBColorSpace;
      }

      // 1. Dragon Backdrop Plane (world coordinates aligned to camera Z=0)
      this.dragonMat = new THREE.ShaderMaterial({
        vertexShader: DRAGON_VERT,
        fragmentShader: DRAGON_FRAG,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uMap: { value: this.dragonTex },
          uHandsBroken: { value: 0 },
          uDim: { value: 0 },
          uOpacity: { value: 1 }
        }
      });
      this.dragonMesh = new THREE.Mesh(new THREE.PlaneGeometry(16, 9), this.dragonMat);
      this.dragonMesh.position.set(0, 0, -2.2);
      this.scene.add(this.dragonMesh);

      // 2. Central Intact Wheel Mesh (hidden instantaneously on fragmentation at T=+0.12s)
      this.wheelMat = new THREE.ShaderMaterial({
        vertexShader: DRAGON_VERT,
        fragmentShader: WHEEL_FRAG,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uMap: { value: this.wheelTex },
          uEnergy: { value: 0.4 },
          uCrackGlow: { value: 0 },
          uBlueArc: { value: 0 },
          uTime: { value: 0 },
          uOpacity: { value: 1 }
        }
      });
      this.wheelGroup = new THREE.Group();
      this.wheelMesh = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), this.wheelMat);
      this.wheelGroup.add(this.wheelMesh);
      this.scene.add(this.wheelGroup);

      // 3. Textured 3D Wheel Fragments (28 wedges cut from golden-wheel.jpg)
      this.fragGroup = new THREE.Group();
      this.fragGroup.visible = false;
      this.wheelFrags = [];
      const wheelCount = 28;
      for (let i = 0; i < wheelCount; i++) {
        const a0 = (Math.PI * 2 / wheelCount) * i;
        const span = (Math.PI * 2 / wheelCount) * (0.8 + hash(i * 5) * 0.35);
        const rIn = 0.55 + hash(i * 7) * 0.7;
        const rOut = 2.12 + hash(i * 11) * 0.14;
        const geo = new THREE.RingGeometry(rIn, rOut, 4, 1, a0, span);
        // Remap UVs to match original golden-wheel.jpg coordinates
        const pos = geo.attributes.position;
        const uv = geo.attributes.uv;
        for (let k = 0; k < pos.count; k++) {
          uv.setXY(k, pos.getX(k) / 4.4 + 0.5, pos.getY(k) / 4.4 + 0.5);
        }
        const mat = new THREE.MeshBasicMaterial({
          map: this.wheelTex,
          transparent: true,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        });
        const mesh = new THREE.Mesh(geo, mat);
        const midA = a0 + span * 0.5;
        const isForeground = i % 5 === 0;
        const speed = isForeground ? (4.8 + hash(i * 13) * 3.5) : (2.2 + hash(i * 17) * 3.6);
        const vz = isForeground ? (8.5 + hash(i * 19) * 5.0) : (hash(i * 23) * 3.0 - 1.2);
        this.fragGroup.add(mesh);
        this.wheelFrags.push({
          mesh,
          vx: Math.cos(midA) * speed,
          vy: Math.sin(midA) * speed,
          vz,
          rx: (hash(i * 29) - 0.5) * 9,
          ry: (hash(i * 31) - 0.5) * 9,
          rz: (hash(i * 37) - 0.5) * 6,
          pullIn: !isForeground && i % 3 === 0
        });
      }

      // 4. Textured 3D Dragon Claw & Wrist Armour Fragments (20 chunks from dragon-bg.jpg)
      this.clawFrags = [];
      for (let side = 0; side < 2; side++) {
        const dir = side === 0 ? -1 : 1;
        const baseX = dir * 2.05;
        const baseY = -1.25;
        const u0 = side === 0 ? 0.34 : 0.56;
        for (let k = 0; k < 10; k++) {
          const seed = side * 50 + k;
          const w = 0.42 + hash(seed + 1) * 0.48;
          const h = 0.34 + hash(seed + 2) * 0.42;
          const geo = new THREE.PlaneGeometry(w, h);
          const uv = geo.attributes.uv;
          const cu = u0 + hash(seed + 3) * 0.08;
          const cv = 1.0 - (0.58 + hash(seed + 4) * 0.14);
          uv.setXY(0, cu, cv + 0.06);
          uv.setXY(1, cu + 0.05, cv + 0.06);
          uv.setXY(2, cu, cv);
          uv.setXY(3, cu + 0.05, cv);
          const mat = new THREE.MeshBasicMaterial({
            map: this.dragonTex,
            transparent: true,
            side: THREE.DoubleSide
          });
          const mesh = new THREE.Mesh(geo, mat);
          this.fragGroup.add(mesh);
          this.clawFrags.push({
            mesh,
            ox: baseX + (hash(seed + 5) - 0.5) * 0.85,
            oy: baseY + (hash(seed + 6) - 0.5) * 1.1,
            vx: dir * (2.6 + hash(seed + 7) * 4.4),
            vy: (hash(seed + 8) - 0.3) * 3.8,
            vz: 2.0 + hash(seed + 9) * 8.5,
            rx: (hash(seed + 10) - 0.5) * 12,
            ry: (hash(seed + 11) - 0.5) * 12,
            rz: (hash(seed + 12) - 0.5) * 8
          });
        }
      }
      this.scene.add(this.fragGroup);

      // 5. Curved 3D Dimensional Tunnel
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.8, 0.2),
        new THREE.Vector3(0.35, -0.35, -4.5),
        new THREE.Vector3(-0.2, 0.0, -9.5),
        new THREE.Vector3(0, 0, -15.0)
      ]);
      const tunnelGeo = new THREE.TubeGeometry(curve, 36, 3.6, 20, false);
      this.tunnelMat = new THREE.ShaderMaterial({
        vertexShader: DRAGON_VERT,
        fragmentShader: TUNNEL_FRAG,
        transparent: true,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0 }
        }
      });
      this.tunnelMesh = new THREE.Mesh(tunnelGeo, this.tunnelMat);
      this.scene.add(this.tunnelMesh);

      // 6. Depth-aware GPU Particles (520 golden & sapphire sparks spiralling inward)
      const pCount = 520;
      const pPos = new Float32Array(pCount * 3);
      const pCol = new Float32Array(pCount * 3);
      this.pMeta = [];
      for (let i = 0; i < pCount; i++) {
        const a = hash(i * 3) * Math.PI * 2;
        const r = 0.6 + hash(i * 5) * 6.5;
        const z = -2.0 + hash(i * 7) * 9.0;
        pPos[i * 3] = Math.cos(a) * r;
        pPos[i * 3 + 1] = Math.sin(a) * r - 0.9;
        pPos[i * 3 + 2] = z;
        const isGold = i % 3 !== 0;
        pCol[i * 3] = isGold ? 0.98 : 0.18;
        pCol[i * 3 + 1] = isGold ? 0.78 : 0.72;
        pCol[i * 3 + 2] = isGold ? 0.32 : 1.0;
        this.pMeta.push({ a, r, z, speed: 0.8 + hash(i * 11) * 1.8 });
      }
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
      pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
      // Soft round glow sprite so sparks render as cinematic glowing orbs (never hard squares!)
      const sparkCanvas = document.createElement('canvas');
      sparkCanvas.width = 32; sparkCanvas.height = 32;
      const sctx = sparkCanvas.getContext('2d');
      const sgrad = sctx.createRadialGradient(16, 16, 1, 16, 16, 16);
      sgrad.addColorStop(0, 'rgba(255,255,255,1)');
      sgrad.addColorStop(0.35, 'rgba(255,255,255,0.75)');
      sgrad.addColorStop(1, 'rgba(255,255,255,0)');
      sctx.fillStyle = sgrad;
      sctx.fillRect(0, 0, 32, 32);
      const sparkTex = new THREE.CanvasTexture(sparkCanvas);

      this.pMat = new THREE.PointsMaterial({
        size: 0.22,
        map: sparkTex,
        alphaTest: 0.01,
        vertexColors: true,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      this.points = new THREE.Points(pGeo, this.pMat);
      this.scene.add(this.points);

      // 7. Fullscreen Dimensional Portal + Seamless VideoTexture Shader Quad
      this.portalMat = new THREE.ShaderMaterial({
        vertexShader: DRAGON_VERT,
        fragmentShader: PORTAL_FRAG,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uVideo: { value: this.videoTex },
          uTime: { value: 0 },
          uPortalOpen: { value: 0 },
          uVideoReveal: { value: 0 },
          uDistortion: { value: 1 },
          uSwirl: { value: 0 },
          uCenter: { value: new THREE.Vector2(0.5, 0.345) },
          uAspect: { value: global.innerWidth / global.innerHeight },
          uVideoAspect: { value: 16 / 9 },
          uVideoZoom: { value: 1.16 }
        }
      });
      this.portalQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.portalMat);
      this.portalScene.add(this.portalQuad);

      this._syncLayout();
    }

    _syncLayout() {
      const vw = global.innerWidth;
      const vh = global.innerHeight;
      this.renderer.setSize(vw, vh, false);
      this.camera.aspect = vw / vh;
      this.camera.updateProjectionMatrix();
      this.portalMat.uniforms.uAspect.value = vw / vh;

      // Exact full-bleed cover sizing for dragon backdrop at z = -2.2 (1.48x overscan fills past bottom edge even during cam push on "1"!)
      const dist = 10 - (-2.2);
      const frustumH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
      const frustumW = frustumH * (vw / vh);
      const natAsp = DRAGON_NAT_W / DRAGON_NAT_H;
      const viewAsp = vw / vh;
      let dw, dh;
      if (viewAsp > natAsp) { dw = frustumW * 1.48; dh = dw / natAsp; }
      else { dh = frustumH * 1.48; dw = dh * natAsp; }
      this.dragonMesh.scale.set(dw / 16, dh / 9, 1);

      // Anchor dragonMesh centered vertically with 1.48x overscan so BOTH dragon hands, head & bottom castle stay cleanly in frame!
      const hubX = (HUB_UV.u - 0.5) * dw;
      const hubY = (0.5 - HUB_UV.v) * dh;
      this.dragonMesh.position.set(0, 0.35, -2.2);
      this.hubWorld = new THREE.Vector3(hubX, hubY + 0.35, -1.6);
      this.wheelGroup.position.copy(this.hubWorld);
      this.fragGroup.position.copy(this.hubWorld);
      this.portalHubScreen = new THREE.Vector2(0.5, 0.5 + this.hubWorld.y / frustumH);
      this._projVec = new THREE.Vector3();
    }

    _bindResize() {
      global.addEventListener('resize', () => this._syncLayout());
      global.addEventListener('fullscreenchange', () => this._syncLayout());
      this.videoEl.addEventListener('loadedmetadata', () => {
        if (this.videoEl.videoWidth && this.videoEl.videoHeight) {
          this.portalMat.uniforms.uVideoAspect.value = this.videoEl.videoWidth / this.videoEl.videoHeight;
        }
      });
    }

    // Call during countdown 3 -> 1 to start mechanical tension buildup inside WebGL
    enterTension(secondsLeft) {
      if (this.mode === 'TRANSITION' || this.mode === 'PLAYING') return;
      if (this.mode !== 'TENSION') {
        this.mode = 'TENSION';
        document.body.classList.add('vfx-tension');
        this.wheelGroup.visible = true;
        this.fragGroup.visible = false;
        this.state.wheelOpacity = 1;
        this.canvas.style.display = 'block';
        this.elapsed = 0;
        this.sfx.unlock();
        if (!this.rafId) this._startLoop();
      }
      if (secondsLeft === 3) {
        gsap.to(this.state, { wheelEnergy: 0.7, wheelCrack: 0.25, dragonDim: 0.15, particleAlpha: 0.35, duration: 0.8 });
      } else if (secondsLeft === 2) {
        gsap.to(this.state, { wheelEnergy: 0.95, wheelCrack: 0.65, wheelBlueArc: 0.6, dragonDim: 0.42, wheelVib: 0.04, particleAlpha: 0.6, duration: 0.8 });
      } else if (secondsLeft === 1) {
        gsap.to(this.state, {
          wheelEnergy: 1.35, wheelCrack: 1.0, wheelBlueArc: 1.0, dragonDim: 0.68,
          wheelVib: 0.09, camZ: 9.0, particleAlpha: 0.85, duration: 0.95, ease: 'power2.inOut'
        });
      }
    }

    // Start the single overlapping GSAP master timeline at T = 0.00s
    startMasterTransition(onFinish) {
      if (this.mode === 'TRANSITION' || this.mode === 'PLAYING') return;
      this.mode = 'TRANSITION';
      this.onFinish = onFinish || null;
      this.canvas.style.display = 'block';
      this.completed = false;
      this.sfx.unlock();
      if (!this.rafId) this._startLoop();

      // Ensure original video is already loaded & playing continuously before entering the portal!
      if (this.videoEl) {
        try {
          if (!this.videoEl.getAttribute('src')) {
            this.videoEl.src = '/video/reveal.mp4';
            this.videoEl.load();
          }
          if (this.videoEl.videoWidth && this.videoEl.videoHeight) {
            this.portalMat.uniforms.uVideoAspect.value = this.videoEl.videoWidth / this.videoEl.videoHeight;
          }
          this.videoEl.hidden = false;
          this.videoEl.currentTime = 0;
          this.videoEl.muted = false;
          this.videoEl.volume = 1.0;
          const p = this.videoEl.play();
          if (p && p.catch) {
            p.catch(() => {
              this.videoEl.muted = true;
              const autoUnmute = () => {
                this.videoEl.muted = false;
                global.removeEventListener('pointerdown', autoUnmute);
                global.removeEventListener('keydown', autoUnmute);
              };
              global.addEventListener('pointerdown', autoUnmute, { passive: true });
              global.addEventListener('keydown', autoUnmute, { passive: true });
              this.videoEl.play().catch(() => { });
            });
          }
        } catch (_err) { }
      }

      if (this.timeline) this.timeline.kill();
      const s = this.state;
      const tl = gsap.timeline({
        onComplete: () => {
          this.mode = 'PLAYING';
          // Hand off seamlessly to the native hardware-decoded <video> element (ZERO restart, ZERO blank frame!)
          this.canvas.style.display = 'none';
          if (typeof this.onFinish === 'function') this.onFinish();
        }
      });
      this.timeline = tl;

      // T = 0.00 -> 0.20s : Mechanical lock, violent reverse recoil, camera impact shake, tiny black hole tear
      tl.call(() => this.sfx.playMetallicLock(), null, 0.00);
      tl.to(s, { wheelSpinSpeed: 0, wheelJerkAngle: -0.22, camShake: 0.28, duration: 0.08, ease: 'power4.out' }, 0.00);
      tl.to(s, { wheelJerkAngle: 0.14, camShake: 0.16, duration: 0.07, ease: 'power2.inOut' }, 0.08);
      tl.to(s, { wheelJerkAngle: -0.05, camShake: 0.0, duration: 0.05, ease: 'power1.out' }, 0.15);
      tl.to(s, { portalOpen: 0.08, swirl: 0.85, particlePull: 0.65, duration: 0.20, ease: 'power2.out' }, 0.00);

      // T = 0.12 -> 0.55s : Wheel fragmentation & dragon hand breakage (same rotational torque!)
      tl.call(() => {
        this.wheelGroup.visible = false;
        this.fragGroup.visible = true;
        this.sfx.playFractureAndShatter();
      }, null, 0.12);
      tl.to(s, { handsBroken: 1.0, duration: 0.06 }, 0.12);
      tl.to(s, { fragProgress: 1.0, duration: 1.25, ease: 'power2.out' }, 0.12);

      // T = 0.15 -> 0.85s : Dimensional portal expansion & inward energy flow
      tl.call(() => this.sfx.playPortalRumbleAndWhoosh(), null, 0.15);
      tl.to(s, { portalOpen: 0.34, swirl: 1.25, tunnelOpacity: 0.72, particlePull: 1.0, particleAlpha: 1.0, duration: 0.70, ease: 'power2.inOut' }, 0.15);

      // T = 0.35 -> 1.30s : Continuous accelerating Bezier dolly-in camera through debris into tunnel
      tl.to(s, {
        camX: this.hubWorld.x * 0.65,
        camY: this.hubWorld.y * 0.55,
        camZ: 1.4,
        duration: 0.95,
        ease: 'power2.in'
      }, 0.35);

      // T = 0.55 -> 1.60s : Original VideoTexture becomes progressively visible INSIDE portal
      tl.to(s, { videoReveal: 1.0, portalOpen: 0.78, duration: 1.05, ease: 'power2.inOut' }, 0.55);

      // T = 1.30 -> 1.90s : Camera crosses portal boundary; distortion drops to 0; full crisp video
      tl.to(s, {
        portalOpen: 1.06,
        distortion: 0.0,
        swirl: 0.0,
        tunnelOpacity: 0.0,
        videoZoom: 1.0,
        particleAlpha: 0.0,
        dragonOpacity: 0.0,
        duration: 0.60,
        ease: 'power3.out'
      }, 1.30);
    }

    reset() {
      if (this.timeline) { this.timeline.kill(); this.timeline = null; }
      this.mode = 'IDLE';
      document.body.classList.remove('vfx-tension');
      this.canvas.style.display = 'none';
      this.wheelGroup.visible = true;
      this.fragGroup.visible = false;
      Object.assign(this.state, {
        wheelSpinSpeed: 12.0, wheelAngle: 0, wheelVib: 0, wheelJerkAngle: 0,
        wheelEnergy: 0.4, wheelCrack: 0, wheelBlueArc: 0, wheelOpacity: 1,
        dragonDim: 0, handsBroken: 0, dragonOpacity: 1, fragProgress: 0,
        portalOpen: 0, videoReveal: 0, distortion: 1, swirl: 0, videoZoom: 1.16,
        tunnelOpacity: 0, camX: 0, camY: 0, camZ: 10.0, camShake: 0,
        particlePull: 0, particleAlpha: 0
      });
      this.portalMat.uniforms.uPortalOpen.value = 0;
      this.portalMat.uniforms.uVideoReveal.value = 0;
      this.portalMat.uniforms.uDistortion.value = 1;
      this.portalMat.uniforms.uSwirl.value = 0;
      this.portalMat.uniforms.uVideoZoom.value = 1.16;
    }

    _startLoop() {
      const tick = () => {
        this.rafId = global.requestAnimationFrame(tick);
        const dt = Math.min(0.05, this.clock.getDelta() || 0.016);
        this.elapsed += dt;
        const s = this.state;

        // Update wheel & dragon uniforms
        s.wheelAngle += dt * s.wheelSpinSpeed;
        // Negative Z rotation in Three.js = CLOCKWISE on screen (matches CSS wheel rotation!)
        this.wheelMesh.rotation.z = -(s.wheelAngle + s.wheelJerkAngle);
        this.wheelGroup.position.x = this.hubWorld.x + (Math.random() - 0.5) * s.wheelVib;
        this.wheelGroup.position.y = this.hubWorld.y + (Math.random() - 0.5) * s.wheelVib;

        this.wheelMat.uniforms.uEnergy.value = s.wheelEnergy;
        this.wheelMat.uniforms.uCrackGlow.value = s.wheelCrack;
        this.wheelMat.uniforms.uBlueArc.value = s.wheelBlueArc;
        this.wheelMat.uniforms.uTime.value = this.elapsed;
        this.wheelMat.uniforms.uOpacity.value = s.wheelOpacity;

        this.dragonMat.uniforms.uHandsBroken.value = s.handsBroken;
        this.dragonMat.uniforms.uDim.value = s.dragonDim;
        this.dragonMat.uniforms.uOpacity.value = s.dragonOpacity;

        // Update 3D wheel & claw debris physics
        if (this.fragGroup.visible) {
          const fp = s.fragProgress;
          for (const f of this.wheelFrags) {
            const pull = f.pullIn ? Math.pow(fp, 1.8) * 0.85 : 0;
            f.mesh.position.set(
              f.vx * fp * (1 - pull),
              f.vy * fp * (1 - pull) - 0.5 * 2.2 * fp * fp,
              f.vz * fp
            );
            f.mesh.rotation.set(f.rx * fp, f.ry * fp, f.rz * fp);
            f.mesh.material.opacity = Math.max(0, 1 - Math.max(0, (fp - 0.55) / 0.45));
          }
          for (const c of this.clawFrags) {
            c.mesh.position.set(
              c.ox + c.vx * fp,
              c.oy + c.vy * fp - 0.5 * 3.1 * fp * fp,
              c.vz * fp
            );
            c.mesh.rotation.set(c.rx * fp, c.ry * fp, c.rz * fp);
            c.mesh.material.opacity = Math.max(0, 1 - Math.max(0, (fp - 0.55) / 0.45));
          }
        }

        // Update GPU spiralling particle field
        this.pMat.opacity = s.particleAlpha;
        if (s.particleAlpha > 0.01) {
          const attr = this.points.geometry.attributes.position;
          for (let i = 0; i < this.pMeta.length; i++) {
            const pm = this.pMeta[i];
            pm.a += dt * (1.2 + s.particlePull * 4.5) * pm.speed;
            pm.r = Math.max(0.15, pm.r - dt * s.particlePull * 3.2);
            if (pm.r < 0.2) pm.r = 6.2;
            attr.setXYZ(
              i,
              this.hubWorld.x + Math.cos(pm.a) * pm.r,
              this.hubWorld.y + Math.sin(pm.a) * pm.r,
              pm.z
            );
          }
          attr.needsUpdate = true;
        }

        // Update curved 3D tunnel
        this.tunnelMat.uniforms.uTime.value = this.elapsed;
        this.tunnelMat.uniforms.uOpacity.value = s.tunnelOpacity;

        // Update camera (subtle Bezier pull + impact shake)
        const sx = (Math.random() - 0.5) * s.camShake;
        const sy = (Math.random() - 0.5) * s.camShake;
        this.camera.position.set(s.camX + sx, s.camY + sy, s.camZ);
        this.camera.lookAt(this.hubWorld.x * (1 - s.portalOpen * 0.5), this.hubWorld.y * (1 - s.portalOpen * 0.5), -2.2);

        // Pixel-exact lock: project WebGL wheel hub through active camera straight onto CSS .cd-ring
        // so "3", "2", "1" sit DEAD CENTER inside the golden wheel hub on every screen!
        if (this.mode === 'TENSION' && this._projVec) {
          if (!this._cdRingEl) this._cdRingEl = document.querySelector('.cd-ring');
          if (this._cdRingEl) {
            this._projVec.copy(this.wheelGroup.position).project(this.camera);
            const px = (this._projVec.x * 0.5 + 0.5) * global.innerWidth;
            const py = (-this._projVec.y * 0.5 + 0.5) * global.innerHeight;
            this._cdRingEl.style.left = `${px.toFixed(1)}px`;
            this._cdRingEl.style.top = `${py.toFixed(1)}px`;
          }
        }

        // Keep VideoTexture fresh whenever browser decodes a frame
        if (this.videoEl && this.videoEl.readyState >= 2) {
          this.videoTex.needsUpdate = true;
        }

        // Update fullscreen dimensional portal shader & VideoTexture
        const cx = this.portalHubScreen.x + (0.5 - this.portalHubScreen.x) * Math.min(1, s.portalOpen * 1.1);
        const cy = this.portalHubScreen.y + (0.5 - this.portalHubScreen.y) * Math.min(1, s.portalOpen * 1.1);
        this.portalMat.uniforms.uCenter.value.set(cx, cy);
        this.portalMat.uniforms.uTime.value = this.elapsed;
        this.portalMat.uniforms.uPortalOpen.value = s.portalOpen;
        this.portalMat.uniforms.uVideoReveal.value = s.videoReveal;
        this.portalMat.uniforms.uDistortion.value = s.distortion;
        this.portalMat.uniforms.uSwirl.value = s.swirl;
        this.portalMat.uniforms.uVideoZoom.value = s.videoZoom;

        this.renderer.clear();
        this.renderer.render(this.scene, this.camera);
        this.renderer.autoClear = false;
        this.renderer.render(this.portalScene, this.portalCam);
        this.renderer.autoClear = true;
      };
      this.rafId = global.requestAnimationFrame(tick);
    }
  }

  global.CinematicPortal = CinematicPortal;
})(window);
