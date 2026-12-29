/* ============================================================================
 * ELECT-ERA'27 — Slow Cinematic Mechanical Dragon Wheel Entrance (GSAP)
 * Total duration: 6.85s (6 distinct deliberate scenes + 7-layer Web Audio SFX)
 *   0.00 - 0.80s : Scene 1 — Cinematic black entry & deep ambience drone
 *   0.80 - 2.20s : Scene 2 — Slow heavy rotating wheel enters from left edge
 *   2.20 - 4.00s : Scene 3 — Two distinct slow heavy metallic jumps + landings
 *   4.00 - 5.50s : Scene 4 — Slow center approach, expansion & rising rumble
 *   5.50 - 6.20s : Scene 5 — Powerful mechanical CLUNK lock, recoil, sparks, pulse
 *   6.20 - 6.85s : Scene 6 — Dashboard activation chime & smooth HUD reveal
 * ============================================================================ */
(function (global) {
  'use strict';

  // 7-Layer Synchronized Web Audio Synthesizer (zero external audio files needed)
  function createMechanicalSoundEngine() {
    let ctx = null;
    let droneGain = null;
    let droneOscA = null;
    let droneOscB = null;
    let tensionGain = null;
    let tensionOsc = null;
    let rollSrc = null;
    let rollGain = null;
    let realRollAudio = null;
    let realRollFade = null;

    function getRealRollAudio() {
      if (!realRollAudio && typeof Audio !== 'undefined') {
        realRollAudio = new Audio('/audio/wheel_rotation.mpeg');
        realRollAudio.loop = true;
        realRollAudio.preload = 'auto';
      }
      return realRollAudio;
    }

    function ensureCtx() {
      if (!ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (AC) ctx = new AC();
      }
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => { });
      return ctx;
    }

    function createNoiseBuffer(c, seconds) {
      const len = Math.floor(c.sampleRate * seconds);
      const buf = c.createBuffer(1, len, c.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      return buf;
    }

    // 1. Deep atmospheric cinematic ambience throughout the transition
    function startAmbience() {
      const c = ensureCtx(); if (!c) return;
      const now = c.currentTime;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(160, now);

      droneGain = c.createGain();
      droneGain.gain.setValueAtTime(0.001, now);
      droneGain.gain.linearRampToValueAtTime(0.14, now + 0.7);
      lp.connect(droneGain);
      droneGain.connect(c.destination);

      droneOscA = c.createOscillator();
      droneOscA.type = 'sawtooth';
      droneOscA.frequency.setValueAtTime(55, now);
      droneOscA.connect(lp);
      droneOscA.start(now);

      droneOscB = c.createOscillator();
      droneOscB.type = 'triangle';
      droneOscB.frequency.setValueAtTime(82.41, now);
      droneOscB.connect(lp);
      droneOscB.start(now);
    }

    function stopAllAudio() {
      const c = ctx;
      if (realRollFade) { clearInterval(realRollFade); realRollFade = null; }
      if (realRollAudio) {
        const startVol = realRollAudio.volume;
        let i = 0;
        realRollFade = setInterval(() => {
          i += 1;
          realRollAudio.volume = Math.max(0, startVol * (1 - i / 12));
          if (i >= 12) {
            clearInterval(realRollFade);
            realRollFade = null;
            try { realRollAudio.pause(); realRollAudio.currentTime = 0; } catch (_e) { }
          }
        }, 30);
      }
      if (!c) return;
      const now = c.currentTime;
      if (droneGain) {
        droneGain.gain.cancelScheduledValues(now);
        droneGain.gain.setTargetAtTime(0.0001, now, 0.25);
      }
      if (tensionGain) {
        tensionGain.gain.cancelScheduledValues(now);
        tensionGain.gain.setTargetAtTime(0.0001, now, 0.08);
      }
      if (rollGain) {
        rollGain.gain.cancelScheduledValues(now);
        rollGain.gain.setTargetAtTime(0.0001, now, 0.12);
      }
      setTimeout(() => {
        try { if (droneOscA) droneOscA.stop(); } catch (_e) { }
        try { if (droneOscB) droneOscB.stop(); } catch (_e) { }
        try { if (tensionOsc) tensionOsc.stop(); } catch (_e) { }
        try { if (rollSrc) rollSrc.stop(); } catch (_e) { }
        droneOscA = droneOscB = tensionOsc = rollSrc = null;
        droneGain = tensionGain = rollGain = null;
      }, 600);
    }

    // 2. Real wheel rotation audio (/audio/wheel_rotation.mpeg) with smooth fade-in
    function startRollingSound() {
      const audio = getRealRollAudio();
      if (audio) {
        if (realRollFade) { clearInterval(realRollFade); realRollFade = null; }
        audio.currentTime = 0;
        audio.volume = 0.05;
        audio.play().catch(() => { });
        let i = 0;
        realRollFade = setInterval(() => {
          i += 1;
          audio.volume = Math.min(0.65, 0.05 + (i / 18) * 0.6);
          if (i >= 18) {
            clearInterval(realRollFade);
            realRollFade = null;
          }
        }, 35);
        return;
      }
      // Fallback synthesized metallic rolling sound if Audio element unavailable
      const c = ensureCtx(); if (!c) return;
      const now = c.currentTime;
      const src = c.createBufferSource();
      src.buffer = createNoiseBuffer(c, 5.2);
      src.loop = true;

      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(190, now);
      bp.frequency.linearRampToValueAtTime(340, now + 3.2);
      bp.Q.value = 2.6;

      rollGain = c.createGain();
      rollGain.gain.setValueAtTime(0.001, now);
      rollGain.gain.linearRampToValueAtTime(0.075, now + 0.5);
      rollGain.gain.linearRampToValueAtTime(0.001, now + 4.8);

      src.connect(bp); bp.connect(rollGain); rollGain.connect(c.destination);
      src.start(now);
      rollSrc = src;
    }

    // Gentle passing whoosh
    function playWhoosh(duration = 0.85, peakFreq = 620, peakVol = 0.11) {
      const c = ensureCtx(); if (!c) return;
      const now = c.currentTime;
      const src = c.createBufferSource();
      src.buffer = createNoiseBuffer(c, duration);

      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(140, now);
      bp.frequency.exponentialRampToValueAtTime(peakFreq, now + duration * 0.5);
      bp.frequency.exponentialRampToValueAtTime(120, now + duration);
      bp.Q.value = 1.6;

      const g = c.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(peakVol, now + duration * 0.45);
      g.gain.exponentialRampToValueAtTime(0.001, now + duration);

      src.connect(bp); bp.connect(g); g.connect(c.destination);
      src.start(now);
    }

    // 3 & 4. Soft / deep metallic landing impact for each jump
    function playLandingImpact(heavy = false) {
      const c = ensureCtx(); if (!c) return;
      const now = c.currentTime;

      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(heavy ? 98 : 118, now);
      osc.frequency.exponentialRampToValueAtTime(heavy ? 32 : 42, now + (heavy ? 0.34 : 0.25));
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(heavy ? 0.24 : 0.17, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.38 : 0.28));
      osc.connect(g); g.connect(c.destination);
      osc.start(now); osc.stop(now + 0.42);

      // Subtle metallic ring overtone
      const clink = c.createOscillator();
      const cg = c.createGain();
      clink.type = 'sine';
      clink.frequency.setValueAtTime(heavy ? 410 : 520, now);
      clink.frequency.exponentialRampToValueAtTime(220, now + 0.14);
      cg.gain.setValueAtTime(heavy ? 0.055 : 0.04, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      clink.connect(cg); cg.connect(c.destination);
      clink.start(now); clink.stop(now + 0.2);
    }

    // 5. Gradually building mechanical tension & low-frequency rumble
    function startTensionBuild(duration = 1.5) {
      const c = ensureCtx(); if (!c) return;
      const now = c.currentTime;
      const osc = c.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(48, now);
      osc.frequency.exponentialRampToValueAtTime(112, now + duration);

      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(120, now);
      lp.frequency.exponentialRampToValueAtTime(520, now + duration);

      tensionGain = c.createGain();
      tensionGain.gain.setValueAtTime(0.001, now);
      tensionGain.gain.linearRampToValueAtTime(0.16, now + duration * 0.92);
      tensionGain.gain.exponentialRampToValueAtTime(0.001, now + duration + 0.06);

      osc.connect(lp); lp.connect(tensionGain); tensionGain.connect(c.destination);
      osc.start(now); osc.stop(now + duration + 0.1);
      tensionOsc = osc;
    }

    // 6. Powerful metallic CLUNK / heavy gear locking sound + short bass impact
    function playMechanicalClunk() {
      const c = ensureCtx(); if (!c) return;
      const now = c.currentTime;

      // Deep bass impact
      const sub = c.createOscillator();
      const sg = c.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(125, now);
      sub.frequency.exponentialRampToValueAtTime(28, now + 0.42);
      sg.gain.setValueAtTime(0.001, now);
      sg.gain.linearRampToValueAtTime(0.36, now + 0.008);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      sub.connect(sg); sg.connect(c.destination);
      sub.start(now); sub.stop(now + 0.5);

      // Heavy metal gear clunk burst
      const src = c.createBufferSource();
      src.buffer = createNoiseBuffer(c, 0.22);
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(820, now);
      bp.frequency.exponentialRampToValueAtTime(240, now + 0.18);
      bp.Q.value = 3.2;
      const ng = c.createGain();
      ng.gain.setValueAtTime(0.28, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      src.connect(bp); bp.connect(ng); ng.connect(c.destination);
      src.start(now);

      // Secondary latch resonance
      const latch = c.createOscillator();
      const lg = c.createGain();
      latch.type = 'square';
      latch.frequency.setValueAtTime(280, now + 0.03);
      latch.frequency.exponentialRampToValueAtTime(92, now + 0.2);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(640, now + 0.03);
      lg.gain.setValueAtTime(0.11, now + 0.03);
      lg.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      latch.connect(lp); lp.connect(lg); lg.connect(c.destination);
      latch.start(now + 0.03); latch.stop(now + 0.25);
    }

    // 7. Subtle futuristic energy activation chime for dashboard reveal
    function playActivationChime() {
      const c = ensureCtx(); if (!c) return;
      const now = c.currentTime;
      const freqs = [220, 329.63, 440];
      freqs.forEach((f, idx) => {
        const osc = c.createOscillator();
        const g = c.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + idx * 0.05);
        g.gain.setValueAtTime(0.001, now + idx * 0.05);
        g.gain.linearRampToValueAtTime(0.065, now + idx * 0.05 + 0.14);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
        osc.connect(g); g.connect(c.destination);
        osc.start(now + idx * 0.05);
        osc.stop(now + 0.9);
      });
    }

    return {
      unlock: ensureCtx,
      startAmbience,
      startRollingSound,
      playWhoosh,
      playLandingImpact,
      startTensionBuild,
      playMechanicalClunk,
      playActivationChime,
      stopAllAudio
    };
  }

  class WheelEntranceTransition {
    constructor() {
      this.running = false;
      this.tl = null;
      this.rafId = null;
      this.particles = [];
      this.trail = [];
      this.pulse = { active: false, r: 0, alpha: 0, x: 0, y: 0 };
      this.sfx = createMechanicalSoundEngine();
      this._buildOverlay();
    }

    _buildOverlay() {
      const root = document.createElement('div');
      root.id = 'wheelEntranceOverlay';
      root.setAttribute('aria-hidden', 'true');
      Object.assign(root.style, {
        position: 'fixed',
        inset: '0',
        zIndex: '70',
        backgroundColor: '#000000',
        opacity: '0',
        pointerEvents: 'none',
        display: 'none',
        overflow: 'hidden'
      });

      const canvas = document.createElement('canvas');
      Object.assign(canvas.style, {
        position: 'absolute',
        inset: '0',
        width: '100%',
        height: '100%',
        pointerEvents: 'none'
      });
      root.appendChild(canvas);

      const wheel = document.createElement('img');
      wheel.src = '/assets/golden-wheel.jpg';
      wheel.alt = '';
      Object.assign(wheel.style, {
        position: 'fixed',
        left: '0px',
        top: '0px',
        width: '400px',
        height: '400px',
        objectFit: 'contain',
        mixBlendMode: 'screen',
        WebkitMaskImage: 'radial-gradient(circle closest-side, #000 0%, #000 84%, transparent 96%)',
        maskImage: 'radial-gradient(circle closest-side, #000 0%, #000 84%, transparent 96%)',
        pointerEvents: 'none',
        transformOrigin: '50% 50%',
        willChange: 'transform, opacity'
      });
      root.appendChild(wheel);

      document.body.appendChild(root);
      this.root = root;
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.wheelEl = wheel;
    }

    _fitCanvas() {
      const dpr = Math.min(global.devicePixelRatio || 1, 2);
      const w = global.innerWidth;
      const h = global.innerHeight;
      this.canvas.width = Math.max(1, Math.floor(w * dpr));
      this.canvas.height = Math.max(1, Math.floor(h * dpr));
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { w, h };
    }

    _spawnSparks(x, y, count, speedMul = 1) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = (80 + Math.random() * 260) * speedMul;
        this.particles.push({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - 45 * speedMul,
          life: 0.45 + Math.random() * 0.5,
          maxLife: 0.95,
          size: 1.6 + Math.random() * 3.0,
          color: i % 3 === 0 ? '#fff6d1' : '#f4c15a'
        });
      }
    }

    _renderFx() {
      const w = global.innerWidth;
      const h = global.innerHeight;
      const ctx = this.ctx;
      ctx.clearRect(0, 0, w, h);

      // Circular energy lock pulse only (no golden dots/trail below the wheel)
      if (this.pulse.active && this.pulse.alpha > 0.01) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(this.pulse.x, this.pulse.y, this.pulse.r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 238, 170, ${this.pulse.alpha.toFixed(2)})`;
        ctx.lineWidth = 3.5 + this.pulse.alpha * 6;
        ctx.shadowColor = '#f4c15a';
        ctx.shadowBlur = 26;
        ctx.stroke();
        ctx.restore();
      }
    }

    /**
     * Play the slow, deliberate 6.85s cinematic mechanical entrance.
     * @param {Object} hub  - { x, y, wheelDiameter } matching dragon's hands
     * @param {Object} cbs  - { onLockReveal, onComplete }
     */
    play(hub, cbs = {}) {
      if (this.running) return;
      if (!global.gsap) {
        if (typeof cbs.onLockReveal === 'function') cbs.onLockReveal();
        if (typeof cbs.onComplete === 'function') cbs.onComplete();
        return;
      }

      this.running = true;
      this.sfx.unlock();

      const { w, h } = this._fitCanvas();
      const targetX = hub && typeof hub.x === 'number' ? hub.x : w * 0.5;
      const targetY = hub && typeof hub.y === 'number' ? hub.y : h * 0.655;
      const finalSize = hub && typeof hub.wheelDiameter === 'number'
        ? hub.wheelDiameter
        : Math.min(h * 0.56, w * 0.34, 490);

      this.wheelEl.style.width = `${Math.round(finalSize)}px`;
      this.wheelEl.style.height = `${Math.round(finalSize)}px`;
      this.root.style.display = 'block';
      this.root.style.opacity = '0';
      this.root.style.pointerEvents = 'auto';

      this.particles = [];
      this.trail = [];
      this.pulse = { active: false, r: 20, alpha: 0, x: targetX, y: targetY };

      const groundY = targetY + Math.min(h * 0.085, 62);
      const startX = -finalSize * 0.25;
      const state = {
        x: startX,
        y: groundY,
        scale: 0.14,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
        opacity: 1,
        shakeX: 0,
        shakeY: 0
      };

      const applyTransform = () => {
        const tx = state.x - finalSize * 0.5 + state.shakeX;
        const ty = state.y - finalSize * 0.5 + state.shakeY;
        this.wheelEl.style.transform =
          `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) ` +
          `rotate(${state.rotation.toFixed(1)}deg) ` +
          `scale(${(state.scale * state.scaleX).toFixed(3)}, ${(state.scale * state.scaleY).toFixed(3)})`;
        this.wheelEl.style.opacity = String(state.opacity);

        if (state.x > -20 && state.x < w + 20 && state.opacity > 0.2) {
          this.trail.push({ x: state.x, y: state.y, r: finalSize * state.scale * 0.5 });
          if (this.trail.length > 18) this.trail.shift();
        }
      };

      applyTransform();

      const loop = () => {
        if (!this.running) return;
        applyTransform();
        this._renderFx();
        this.rafId = global.requestAnimationFrame(loop);
      };
      this.rafId = global.requestAnimationFrame(loop);

      const tl = global.gsap.timeline({
        onComplete: () => {
          this.running = false;
          this.sfx.stopAllAudio();
          if (this.rafId) {
            global.cancelAnimationFrame(this.rafId);
            this.rafId = null;
          }
          this.root.style.display = 'none';
          this.root.style.pointerEvents = 'none';
          this.trail = [];
          this.particles = [];
          if (typeof cbs.onComplete === 'function') cbs.onComplete();
        }
      });
      this.tl = tl;

      // ----------------------------------------------------------------------
      // SCENE 1 (0.00 - 0.80s): Cinematic Black Entry + Deep Ambience Drone
      // ----------------------------------------------------------------------
      tl.call(() => this.sfx.startAmbience(), null, 0.00);
      tl.to(this.root, { opacity: 1, duration: 0.48, ease: 'power2.inOut' }, 0.00);

      // ----------------------------------------------------------------------
      // SCENE 2 (0.80 - 2.20s): Slow Rotating Heavy Wheel Enters From Left
      // ----------------------------------------------------------------------
      tl.call(() => {
        this.sfx.startRollingSound();
        this.sfx.playWhoosh(1.25, 420, 0.085);
      }, null, 0.80);
      tl.to(state, { x: w * 0.19, duration: 1.40, ease: 'power1.inOut' }, 0.80);
      // Heavy slow clockwise rolling rotation (stops cleanly at exact 1080° final orientation)
      tl.to(state, { rotation: 360, duration: 1.40, ease: 'none' }, 0.80);

      // ----------------------------------------------------------------------
      // SCENE 3 (2.20 - 4.00s): TWO Controlled Slow Heavy Metallic Jumps
      // ----------------------------------------------------------------------
      // JUMP 1 (2.20 - 3.00s): Moderate height, visible landing, suspension recoil
      tl.call(() => this.sfx.playWhoosh(0.68, 560, 0.10), null, 2.20);
      tl.to(state, { x: w * 0.33, duration: 0.78, ease: 'none' }, 2.20);
      tl.to(state, { y: groundY - h * 0.155, duration: 0.39, ease: 'power2.out' }, 2.20);
      tl.to(state, { y: groundY, duration: 0.39, ease: 'power2.in' }, 2.59);
      tl.to(state, { scale: 0.25, duration: 0.78, ease: 'power1.inOut' }, 2.20);
      tl.to(state, { rotation: 630, duration: 0.78, ease: 'none' }, 2.20);

      // Landing 1: soft metallic thud + suspension dip (no stray golden dots)
      tl.call(() => {
        this.sfx.playLandingImpact(false);
      }, null, 2.98);
      tl.to(state, { scaleX: 1.075, scaleY: 0.925, duration: 0.06, ease: 'power2.out' }, 2.98);
      tl.to(state, { scaleX: 1.0, scaleY: 1.0, duration: 0.10, ease: 'power1.out' }, 3.04);

      // JUMP 2 (3.14 - 4.00s): Slightly higher, more dramatic second jump
      tl.call(() => this.sfx.playWhoosh(0.76, 680, 0.12), null, 3.14);
      tl.to(state, { x: w * 0.435, duration: 0.86, ease: 'none' }, 3.14);
      tl.to(state, { y: groundY - h * 0.205, duration: 0.43, ease: 'power2.out' }, 3.14);
      tl.to(state, { y: groundY, duration: 0.43, ease: 'power2.in' }, 3.57);
      tl.to(state, { scale: 0.38, duration: 0.86, ease: 'power1.inOut' }, 3.14);
      tl.to(state, { rotation: 900, duration: 0.86, ease: 'none' }, 3.14);

      // Landing 2: deeper metallic thud + suspension recoil (no stray golden dots)
      tl.call(() => {
        this.sfx.playLandingImpact(true);
      }, null, 4.00);
      tl.to(state, { scaleX: 1.085, scaleY: 0.915, duration: 0.06, ease: 'power2.out' }, 4.00);
      tl.to(state, { scaleX: 1.0, scaleY: 1.0, duration: 0.11, ease: 'power1.out' }, 4.06);

      // ----------------------------------------------------------------------
      // SCENE 4 (4.00 - 5.50s): Slow Center Approach, Expansion & Rumble
      // ----------------------------------------------------------------------
      tl.call(() => this.sfx.startTensionBuild(1.5), null, 4.05);
      tl.to(state, {
        x: targetX,
        y: targetY,
        scale: 0.98,
        rotation: 1080,
        duration: 1.44,
        ease: 'power2.inOut'
      }, 4.06);

      // ----------------------------------------------------------------------
      // SCENE 5 (5.50 - 6.20s): Powerful Mechanical Lock (CLUNK + Recoil)
      // ----------------------------------------------------------------------
      tl.to(state, { scale: 1.045, duration: 0.07, ease: 'power3.in' }, 5.50);
      tl.call(() => {
        this.sfx.playMechanicalClunk();
        this.pulse = { active: true, r: finalSize * 0.30, alpha: 0.95, x: targetX, y: targetY };
        global.gsap.to(this.pulse, { r: finalSize * 0.98, alpha: 0, duration: 0.58, ease: 'power2.out' });
        if (typeof cbs.onLockReveal === 'function') cbs.onLockReveal();
      }, null, 5.57);
      // Short firm mechanical recoil into locked position
      tl.to(state, { scale: 0.985, shakeX: -8, shakeY: 5, duration: 0.05 }, 5.57);
      tl.to(state, { scale: 1.015, shakeX: 6, shakeY: -4, duration: 0.06 }, 5.62);
      tl.to(state, { scale: 1.0, shakeX: -3, shakeY: 2, duration: 0.06 }, 5.68);
      tl.to(state, { shakeX: 0, shakeY: 0, duration: 0.10, ease: 'power2.out' }, 5.74);

      // ----------------------------------------------------------------------
      // SCENE 6 (6.20 - 6.85s): Dashboard Activation Chime & Clean HUD Reveal
      // ----------------------------------------------------------------------
      tl.call(() => this.sfx.playActivationChime(), null, 6.20);
      tl.to(state, { opacity: 0, duration: 0.35, ease: 'power2.out' }, 6.20);
      tl.to(this.root, { opacity: 0, duration: 0.65, ease: 'power2.inOut' }, 6.20);

      // Slow overall timeline cleanly to exactly ~8.0 seconds while keeping all cues synced
      tl.timeScale(6.85 / 8.0);
    }
  }

  global.WheelEntranceTransition = WheelEntranceTransition;
})(window);
