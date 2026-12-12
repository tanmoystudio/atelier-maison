/* =========================================================
   ATELIER MAISON — cinematic scroll film + site interactions
   Vanilla JS. GSAP + ScrollTrigger enhance section motion when available.
   ========================================================= */
(() => {
  'use strict';

  const root = document.documentElement;
  root.classList.add('js');

  /* ---------- helpers ---------- */
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => Array.from(c.querySelectorAll(s));
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const small = matchMedia('(max-width: 820px)').matches;
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const touch = matchMedia('(pointer: coarse)').matches;
  const pad = (n) => String(n).padStart(2, '0');
  const pad3 = (n) => String(n).padStart(3, '0');
  const once = (el, ev, ms) => new Promise((res, rej) => {
    let t;
    const ok = () => { clearTimeout(t); el.removeEventListener('error', bad); res(); };
    const bad = () => { clearTimeout(t); el.removeEventListener(ev, ok); rej(new Error(ev + ' failed')); };
    el.addEventListener(ev, ok, { once: true });
    el.addEventListener('error', bad, { once: true });
    if (ms) t = setTimeout(() => { el.removeEventListener(ev, ok); el.removeEventListener('error', bad); rej(new Error(ev + ' timeout')); }, ms);
  });

  /* ---------- film configuration ---------- */
  const FPS = 24;
  const SCENES = [
    { id: 'exterior-to-interior',   weight: 2.0,  frames: 65, pframes: 97 },
    { id: 'wall-painting',          weight: 1.15, frames: 20, pframes: 29 },
    { id: 'lighting-installation',  weight: 1.5,  frames: 37, pframes: 55 },
    { id: 'carpet-installation',    weight: 1.3,  frames: 29, pframes: 43 },
    { id: 'furniture-installation', weight: 1.75, frames: 36, pframes: 54 },
    { id: 'home-decor-styling',     weight: 1.4,  frames: 30, pframes: 44 },
    { id: 'final-interior-reveal',  weight: 1.7,  frames: 55, pframes: 82 },
  ];
  const CHAPTER_LABELS = ['The Arrival', 'The Beginning', 'The Foundation', 'The Atmosphere', 'The Details', 'The Composition', 'The Personal Touch', 'The Final Reveal'];
  // caption-band colours sampled from each scene's first and last frame: [ [top, bottom] at start, [top, bottom] at end ]
  const BANDS = [
    [['#17212b', '#434535'], ['#232320', '#3e3e3c']],
    [['#232320', '#3e3e3c'], ['#28221a', '#403e3b']],
    [['#28221a', '#403e3b'], ['#2b2017', '#4b3d30']],
    [['#2b2017', '#4b3d30'], ['#2b2117', '#483d32']],
    [['#2b2117', '#483d32'], ['#2b2017', '#4c3c2f']],
    [['#2b2017', '#4c3c2f'], ['#2b2117', '#4c3c2e']],
    [['#2b2117', '#4c3c2e'], ['#2e2116', '#5a3f2c']],
  ];
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mixRGB = (a, b, t) => { const x = hex(a), y = hex(b); return x.map((v, i) => v + (y[i] - v) * t); };
  const mix = (a, b, t) => { const x = hex(a), y = hex(b); return 'rgb(' + x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(',') + ')'; };
  const FILM_END = 0.93;    // global hero progress where the film finishes; the rest is the ivory hand-off
  const BLEND = 0.07;       // share of a scene's end used to cross-blend into the next clip
  const FADE = 0.02;        // chapter text fade window (global progress)
  const VIDEO_DIR = 'assets/video/' + (small ? 'mobile/' : '');
  const POSTER_DIR = 'assets/images/posters/';
  const FRAME_DIR = 'assets/frames/';
  const PFRAME_DIR = 'assets/frames-portrait/';
  // Phones and tablets held upright: draw the film from a portrait image sequence on a canvas.
  // iOS Safari often refuses to paint frames while scrubbing a paused <video>; images always work.
  const PORTRAIT_FILM = touch && !reduced && matchMedia('(orientation: portrait)').matches && Math.min(innerWidth, innerHeight) <= 1100;

  // scene ranges in film space (0..1)
  const total = SCENES.reduce((s, x) => s + x.weight, 0);
  let acc = 0;
  SCENES.forEach((s) => { s.start = acc / total; acc += s.weight; s.end = acc / total; s.len = s.end - s.start; });
  const filmToGlobal = (f) => f * FILM_END;

  /* =========================================================
     CINEMA — scroll-controlled film stage
     ========================================================= */
  class Cinema {
    constructor() {
      this.hero = $('#home');
      this.stage = $('#stage');
      this.media = $('#stageMedia');
      this.layersEl = $('#stageLayers');
      this.canvas = $('#stageCanvas');
      this.ctx = this.canvas.getContext('2d', { alpha: false });
      this.poster = $('#stagePoster');
      this.fade = $('#stageFade');

      this.mode = reduced ? 'static' : (PORTRAIT_FILM ? 'frames' : 'video');
      this.fdir = PORTRAIT_FILM ? PFRAME_DIR : FRAME_DIR;
      this.fkey = PORTRAIT_FILM ? 'pframes' : 'frames';
      this.target = 0;            // scrollProgress (raw)
      this.p = 0;                 // smoothed progress
      this.currentScene = 0;
      this.lastNow = performance.now();
      this.seekStats = [];
      this.posterCache = new Map();
      this.frameCache = SCENES.map(() => null);

      this.layers = SCENES.map((s, i) => this.createLayer(s, i));
      this.setupChapters();
      this.setupRail();
      this.measure();
      this.onScroll();

      if (this.mode === 'static') { this.mode = ''; this.enterCanvasMode('static'); }
      else if (this.mode === 'frames') { this.mode = ''; this.enterCanvasMode('frames'); }
      addEventListener('scroll', () => this.onScroll(), { passive: true });
      addEventListener('resize', () => { this.measure(); this.onScroll(); this.sizeCanvas(); }, { passive: true });
    }

    /* ---- layers ---- */
    createLayer(scene, i) {
      const layer = { scene, i, ready: false, duration: 0, seeking: false, queued: null, seekId: 0, shownAt: -1, el: null };
      if (this.mode !== 'video') return layer;
      const v = document.createElement('video');
      v.muted = true; v.defaultMuted = true;
      v.playsInline = true;
      v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
      v.setAttribute('preload', 'metadata');
      v.setAttribute('aria-hidden', 'true');
      v.setAttribute('tabindex', '-1');
      v.disablePictureInPicture = true;
      v.setAttribute('disableremoteplayback', '');
      v.poster = POSTER_DIR + scene.id + '.jpg';
      v.controls = false; v.loop = false; v.autoplay = false;
      v.style.zIndex = String(i + 1);
      v.addEventListener('seeked', () => this.onSeekDone(layer, layer.seekId));
      this.layersEl.appendChild(v);
      layer.el = v;
      return layer;
    }

    /* ---- loading ---- */
    async fetchBlob(url, onProgress) {
      if (location.protocol === 'file:') throw new Error('file protocol');
      const res = await fetch(url, { cache: 'force-cache' });
      if (!res.ok) throw new Error(res.status + ' ' + url);
      const len = +res.headers.get('content-length') || 0;
      if (!res.body || !len || !onProgress) return URL.createObjectURL(await res.blob());
      const reader = res.body.getReader(); const chunks = []; let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value); got += value.length; onProgress(got / len);
      }
      return URL.createObjectURL(new Blob(chunks, { type: 'video/mp4' }));
    }

    async loadLayer(layer, onProgress) {
      const v = layer.el; const url = VIDEO_DIR + layer.scene.id + '.mp4';
      try {
        v.src = await this.fetchBlob(url, onProgress);   // whole clip in memory → instant, range-free seeking
        v.setAttribute('preload', 'auto');
      } catch (e) {
        v.setAttribute('preload', 'auto');
        v.src = url;                                     // direct streaming fallback (file:// or fetch blocked)
      }
      await once(v, 'loadedmetadata', 15000);
      if (!isFinite(v.duration) || v.duration <= 0) throw new Error('no duration');
      layer.duration = v.duration;
      if (v.readyState < 2) await once(v, 'loadeddata', 15000);
      if (touch) {   // iOS/Android: one muted play/pause primes the decoder so scrubbing paints frames
        try { await v.play(); } catch (_) { /* autoplay refused — seeking still works on most engines */ }
        v.pause();
      }
      layer.ready = true;
      const s = this.sceneAt(this.p);
      v.currentTime = layer.i < s.i ? this.lastFrameTime(layer) : (layer.i === s.i ? s.local * this.lastFrameTime(layer) : 0);
    }

    async load(onProgress) {
      if (this.mode === 'static') { await this.loadPosters(); onProgress(1); return; }
      if (this.mode === 'frames') {
        // wait for the whole first scene, show progress, stream the rest in the background
        const first = this.frameCache[0].filter((_, k, l) => k % 4 === 0 || k === l.length - 1);
        await new Promise((res) => {
          const check = () => {
            const done = first.filter((im) => im.ready || im.failed).length;
            onProgress(done / first.length);
            if (done >= first.length) res(); else setTimeout(check, 120);
          };
          check();
        });
        onProgress(1);
        this.loadPosters();   // fallback stills, after the film has its head start
        return;
      }
      try {
        await this.loadLayer(this.layers[0], onProgress);
        onProgress(1);
      } catch (e) {
        console.warn('[Atelier] video unavailable, using frame sequence', e);
        this.enterCanvasMode('frames');
        onProgress(1);
        return;
      }
      // remaining clips in film order, in the background, one at a time
      (async () => {
        for (let i = 1; i < this.layers.length; i++) {
          if (this.mode !== 'video') break;
          try { await this.loadLayer(this.layers[i]); }
          catch (e) { console.warn('[Atelier] clip failed', this.layers[i].scene.id, e); this.enterCanvasMode('frames'); break; }
        }
      })();
    }

    lastFrameTime(layer) { return Math.max(0, layer.duration - 1 / FPS * 0.6); }

    /* ---- canvas modes (frame sequence / reduced-motion stills) ---- */
    enterCanvasMode(mode) {
      if (this.mode === mode) return;
      this.mode = mode;
      this.stage.classList.add('mode-frames');
      this.layers.forEach((l) => { if (l.el) { l.el.removeAttribute('src'); l.el.load(); } });
      this.sizeCanvas();
      if (mode === 'frames') this.initFrames();
      if (mode !== 'frames' || this.layers.some((l) => l.el)) this.loadPosters();
      this.drawn = null;
    }
    sizeCanvas() {
      if (this.mode === 'video' || !this.mode) return;
      const r = this.media.getBoundingClientRect();
      const dpr = Math.min(devicePixelRatio || 1, 2);
      this.canvas.width = Math.max(1, Math.round(r.width * dpr));
      this.canvas.height = Math.max(1, Math.round(r.height * dpr));
      this.ctx.imageSmoothingQuality = 'high';
      this.drawn = null;
    }
    img(src) {
      if (this.posterCache.has(src)) return this.posterCache.get(src);
      const im = new Image(); im.decoding = 'async'; im.src = src;
      im.onerror = () => { im.failed = true; };
      this.posterCache.set(src, im);
      return im;
    }
    loadPosters() {
      return Promise.all(SCENES.map((s) => {
        const a = this.img(POSTER_DIR + s.id + '.jpg'); const b = this.img(POSTER_DIR + s.id + '-end.jpg');
        return Promise.all([a, b].map((im) => im.complete ? 0 : new Promise((r) => { im.addEventListener('load', r, { once: true }); im.addEventListener('error', r, { once: true }); })));
      }));
    }
    // frame sequence loader: first scene in full, then every scene coarse-to-fine, 6 requests at a time
    initFrames() {
      if (this.frameQueue) return;
      this.frameCache = SCENES.map((s) => Array.from({ length: s[this.fkey] }, (_, k) => {
        const im = new Image(); im.decoding = 'async';
        im._src = this.fdir + s.id + '/' + pad3(k + 1) + '.jpg';
        im._scene = SCENES.indexOf(s);
        return im;
      }));
      const order = [], seen = new Set();
      const push = (i, k) => { const id = i * 1000 + k; if (!seen.has(id)) { seen.add(id); order.push(this.frameCache[i][k]); } };
      for (let k = 0; k < this.frameCache[0].length; k += 4) push(0, k);   // enough to start: every 4th frame of scene 1
      push(0, this.frameCache[0].length - 1);
      [8, 4, 2, 1].forEach((stride) => this.frameCache.forEach((list, i) => {
        for (let k = 0; k < list.length; k += stride) push(i, k);
        push(i, list.length - 1);
      }));
      this.frameQueue = order;
      this.inflight = 0;
      this.pumpFrames();
    }
    pumpFrames() {
      while (this.inflight < 6 && this.frameQueue.length) {
        const im = this.frameQueue.shift();
        if (im.src) continue;
        this.inflight++;
        im.onload = () => { this.inflight--; im.ready = true; this.drawn = null; this.pumpFrames(); };
        im.onerror = () => { this.inflight--; im.failed = true; this.pumpFrames(); };
        im.src = im._src;
      }
    }
    prioritiseFrames(i) {
      if (!this.frameQueue || this.prioScene === i) return;
      this.prioScene = i;
      const hot = (im) => im._scene === i || im._scene === i + 1;
      this.frameQueue.sort((a, b) => (hot(a) ? 0 : 1) - (hot(b) ? 0 : 1));
    }
    // returns [imageA, imageB, mix] — B is the next frame, blended in by mix for smooth motion
    pick(i, local) {
      const s = SCENES[i];
      if (this.mode === 'static') {
        const end = this.img(POSTER_DIR + s.id + '-end.jpg');
        return [end.complete && !end.failed ? end : null, null, 0];
      }
      const list = this.frameCache[i];
      if (list && list.length) {
        const f = local * (list.length - 1), k0 = Math.floor(f), k1 = Math.min(list.length - 1, k0 + 1), t = f - k0;
        if (list[k0].ready && list[k1].ready) return [list[k0], k1 !== k0 ? list[k1] : null, t];
        const want = Math.round(f);
        for (let d = 0; d < list.length; d++) {
          for (const k of [want - d, want + d]) { const im = list[k]; if (im && im.ready) return [im, null, 0]; }
        }
      }
      const a = this.img(POSTER_DIR + s.id + (local > 0.5 ? '-end' : '') + '.jpg');
      return [a.complete && !a.failed ? a : null, null, 0];
    }
    drawCover(im, alpha) {
      if (!im || !im.naturalWidth) return;
      const cw = this.canvas.width, ch = this.canvas.height;
      const iw = im.naturalWidth, ih = im.naturalHeight;
      const sc = Math.max(cw / iw, ch / ih);
      const w = iw * sc, h = ih * sc;
      this.ctx.globalAlpha = alpha;
      this.ctx.drawImage(im, (cw - w) / 2, (ch - h) / 2, w, h);
      this.ctx.globalAlpha = 1;
    }
    renderCanvas(s) {
      if (this.mode === 'frames') this.prioritiseFrames(s.i);
      const [a, b, t] = this.pick(s.i, s.local);
      const n = s.blend > 0 && s.i + 1 < SCENES.length ? this.pick(s.i + 1, 0)[0] : null;
      const key = (a && a.src) + '|' + (b && b.src) + '|' + t.toFixed(2) + '|' + (n && n.src) + '|' + s.blend.toFixed(3);
      if (key === this.drawn) return;
      this.drawn = key;
      if (a) this.drawCover(a, 1);
      if (b && t > 0.02) this.drawCover(b, t);
      if (n) this.drawCover(n, s.blend);
      if (a) this.poster.style.opacity = '0';
    }

    /* ---- seeking (video mode) ---- */
    seek(layer, t) {
      const v = layer.el;
      if (!layer.ready) return;
      if (layer.seeking) { layer.queued = t; return; }
      if (Math.abs(v.currentTime - t) < 0.45 / FPS) return;
      layer.seeking = true; layer.queued = null;
      const id = ++layer.seekId;
      layer.seekStart = performance.now();
      if ('requestVideoFrameCallback' in v) v.requestVideoFrameCallback(() => this.onSeekDone(layer, id));
      v.currentTime = t;
      clearTimeout(layer.watchdog);
      layer.watchdog = setTimeout(() => { if (layer.seeking && layer.seekId === id) { this.recordSeek(2500); layer.seeking = false; } }, 2500);
    }
    onSeekDone(layer, id) {
      if (!layer.seeking || id !== layer.seekId) return;
      layer.seeking = false;
      clearTimeout(layer.watchdog);
      this.recordSeek(performance.now() - layer.seekStart);
      if (layer.queued != null) { const q = layer.queued; layer.queued = null; this.seek(layer, q); }
    }
    recordSeek(ms) {
      this.seekStats.push(ms);
      if (this.seekStats.length > 12) this.seekStats.shift();
      if (this.seekStats.length >= 10) {
        const avg = this.seekStats.reduce((a, b) => a + b, 0) / this.seekStats.length;
        if (avg > 380 && this.mode === 'video') {
          console.warn('[Atelier] video scrubbing too slow (' + Math.round(avg) + 'ms) — switching to frame sequence');
          this.enterCanvasMode('frames');
        }
      }
    }
    renderVideo(s) {
      const cur = this.layers[s.i];
      const next = this.layers[s.i + 1];
      // which layer can show the requested scene?
      if (cur.ready) {
        this.seek(cur, s.local * this.lastFrameTime(cur));
        const fresh = cur.shownAt !== s.i;
        cur.el.classList.add('is-visible'); cur.el.style.opacity = '1';
        cur.shownAt = s.i;
        if (fresh) this.poster.style.opacity = '0';
      } else {
        // not loaded yet: show the nearest still underneath
        const src = POSTER_DIR + cur.scene.id + (s.local > 0.5 ? '-end' : '') + '.jpg';
        if (!this.poster.src.endsWith(src)) this.poster.src = src;
        this.poster.style.opacity = '1';
      }
      if (next && next.ready && s.blend > 0) {
        this.seek(next, 0);
        next.el.classList.add('is-visible');
        next.el.style.opacity = String(s.blend);
      }
      // hide and park everything else (previous clips at their last frame, later clips at frame 0)
      this.layers.forEach((l) => {
        if (l === cur || (l === next && s.blend > 0) || !l.el) return;
        if (l.el.classList.contains('is-visible')) { l.el.classList.remove('is-visible'); l.el.style.opacity = '0'; l.shownAt = -1; }
        if (l.ready && !l.seeking) {
          const park = l.i < s.i ? this.lastFrameTime(l) : 0;
          if (Math.abs(l.el.currentTime - park) > 0.1) this.seek(l, park);
        }
      });
    }

    /* ---- progress → scene ---- */
    sceneAt(p) {
      const f = clamp(p / FILM_END);
      let i = SCENES.findIndex((s) => f < s.end);
      if (i === -1) i = SCENES.length - 1;
      const sc = SCENES[i];
      const local = clamp((f - sc.start) / sc.len);
      const blend = i < SCENES.length - 1 ? smooth(1 - BLEND, 1, local) : 0;
      return { i, local, blend, film: f };
    }

    measure() {
      this.heroTop = this.hero.offsetTop;
      this.heroRange = Math.max(1, this.hero.offsetHeight - this.stage.offsetHeight);
    }
    onScroll() {
      this.target = clamp((scrollY - this.heroTop) / this.heroRange);
    }

    /* ---- chapters / UI ---- */
    setupChapters() {
      const toGlobal = (str) => {
        const [si, loc] = str.split(':').map(Number);
        if (loc < 0) return -1;
        const s = SCENES[si];
        return filmToGlobal(s.start + loc * s.len);
      };
      const mqStacked = matchMedia('(max-width: 820px) and (orientation: portrait), (max-width: 600px)');
      this.centred = !mqStacked.matches;
      mqStacked.addEventListener('change', () => { this.centred = !mqStacked.matches; this.chapters.forEach((c) => { c.o = -1; }); });
      this.chapters = $$('.chapter').map((el, k) => ({
        el, k, from: toGlobal(el.dataset.from), to: toGlobal(el.dataset.to),
        side: el.classList.contains('chapter--right') ? 'r' : 'l', o: -1,
      }));
    }
    setupRail() {
      this.rail = $('#filmRail'); this.num = $('#filmNum'); this.label = $('#filmLabel'); this.cue = $('#scrollCue');
      const ticks = $('#filmTicks');
      this.ticks = this.chapters.map((c) => {
        const li = document.createElement('li');
        li.style.top = (clamp(c.from / FILM_END) * 100) + '%';
        ticks.appendChild(li);
        return li;
      });
    }
    renderUI(p) {
      let scrimL = 0, scrimR = 0, current = 0;
      for (const c of this.chapters) {
        const fin = c.from < 0 ? 1 : smooth(c.from, c.from + FADE, p);
        const fout = 1 - smooth(c.to - FADE, c.to, p);
        const o = Math.min(fin, fout);
        if (p >= c.from) current = c.k;
        if (Math.abs(o - c.o) > 0.001) {
          c.o = o;
          c.el.style.opacity = o.toFixed(3);
          c.el.style.visibility = o > 0.001 ? 'visible' : 'hidden';
          c.el.setAttribute('aria-hidden', o > 0.5 ? 'false' : 'true');
          if (!reduced) {
            const y = (1 - fin) * 30 - (1 - fout) * 18;
            c.el.style.transform = this.centred ? 'translate3d(0,calc(-50% + ' + y.toFixed(1) + 'px),0)' : 'translate3d(0,' + y.toFixed(1) + 'px,0)';
          }
        }
        if (c.side === 'l') scrimL = Math.max(scrimL, o); else scrimR = Math.max(scrimR, o);
      }
      const st = this.stage.style;
      st.setProperty('--scrim-l', scrimL.toFixed(3));
      st.setProperty('--scrim-r', scrimR.toFixed(3));
      if (current !== this.lastChapter) {
        this.lastChapter = current;
        this.num.textContent = pad(current + 1);
        this.label.textContent = CHAPTER_LABELS[current];
        this.ticks.forEach((t, k) => t.classList.toggle('is-passed', k <= current));
      }
      // stacked (portrait phone) layout: header + caption band share one colour that follows the frame
      if (!this.centred) {
        const s = this.sceneAt(p);
        const b = BANDS[s.i];
        let c = mixRGB(b[0][1], b[1][1], s.local);
        if (s.blend > 0 && BANDS[s.i + 1]) c = mixRGB(b[1][1], BANDS[s.i + 1][0][1], s.blend);
        c = c.map((v) => Math.round(v * 0.62));   // deepened: used as a translucent shade over the film
        const key = c.join(',');
        if (key !== this.bandKey) { this.bandKey = key; root.style.setProperty('--band-rgb', key); }
      }
      const film = clamp(p / FILM_END);
      this.rail.style.transform = 'scaleY(' + film.toFixed(4) + ')';
      this.cue.classList.toggle('is-hidden', p > 0.012);

      // ending: dim the film, then let warm ivory rise over it
      const end = smooth(FILM_END, 1, p);
      st.setProperty('--end-bright', (1 - 0.32 * smooth(FILM_END, 0.985, p)).toFixed(3));
      st.setProperty('--fade-o', smooth(FILM_END, FILM_END + 0.015, p).toFixed(3));
      st.setProperty('--fade-pos', (end * 100).toFixed(2) + '%');
      st.setProperty('--ui-o', (1 - smooth(FILM_END - 0.01, FILM_END + 0.02, p)).toFixed(3));
      this.endProgress = end;
    }

    /* ---- frame loop ---- */
    tick(now) {
      const dt = Math.min(0.1, (now - this.lastNow) / 1000);
      this.lastNow = now;
      const inView = scrollY < this.heroTop + this.hero.offsetHeight + innerHeight;
      if (reduced || this.mode === 'static') this.p = this.target;
      else {
        const k = 1 - Math.exp(-dt / 0.11);       // ~110 ms easing toward the scroll position
        this.p += (this.target - this.p) * k;
        if (Math.abs(this.target - this.p) < 0.00002) this.p = this.target;
      }
      if (!inView && this.settled === this.p) return;
      this.settled = this.p;
      const s = this.sceneAt(this.p);
      this.currentScene = s.i;
      if (this.mode === 'video') this.renderVideo(s); else this.renderCanvas(s);
      this.renderUI(this.p);
    }
  }

  /* =========================================================
     HEADER, NAV, DRAWER
     ========================================================= */
  const header = $('#header');
  const drawer = $('#drawer');
  const toggle = $('#menuToggle');
  const pageBar = $('#pageProgress');

  function setDrawer(open) {
    drawer.classList.toggle('is-open', open);
    drawer.setAttribute('aria-hidden', String(!open));
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    document.body.classList.toggle('is-locked', open);
    header.classList.toggle('is-menu', open);
    $$('a', drawer).forEach((a) => a.tabIndex = open ? 0 : -1);
    if (open) setTimeout(() => $('a', drawer).focus(), 300); else if (drawer.contains(document.activeElement)) toggle.focus();
  }
  $$('a', drawer).forEach((a) => a.tabIndex = -1);
  toggle.addEventListener('click', () => setDrawer(!drawer.classList.contains('is-open')));
  document.addEventListener('keydown', (e) => {
    if (!drawer.classList.contains('is-open')) return;
    if (e.key === 'Escape') setDrawer(false);
    if (e.key === 'Tab') {
      const f = [toggle, ...$$('a', drawer)];
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  addEventListener('resize', () => { if (innerWidth > 1024 && drawer.classList.contains('is-open')) setDrawer(false); }, { passive: true });

  // smooth anchor navigation
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute('href').slice(1);
    const el = id ? document.getElementById(id) : null;
    if (!el && id !== 'home') return;
    e.preventDefault();
    if (drawer.classList.contains('is-open')) setDrawer(false);
    const behavior = reduced ? 'auto' : 'smooth';
    if (id === 'home') scrollTo({ top: 0, behavior });
    else {
      const y = el.getBoundingClientRect().top + scrollY - (id === 'signature' ? 0 : 0);
      scrollTo({ top: y, behavior });
    }
    history.replaceState(null, '', '#' + id);
    if (el && id !== 'home') { el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true }); }
  });

  // active nav link
  const navMap = { home: 'home', approach: 'approach', process: 'approach', services: 'services', projects: 'projects', signature: 'projects', contact: 'contact' };
  const navLinks = $$('.nav a');
  const navIO = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (!en.isIntersecting) return;
      const key = navMap[en.target.id];
      navLinks.forEach((l) => l.classList.toggle('is-active', l.dataset.nav === key));
    });
  }, { rootMargin: '-45% 0px -50% 0px' });
  ['home', 'approach', 'process', 'services', 'projects', 'signature', 'contact'].forEach((id) => { const el = document.getElementById(id); if (el) navIO.observe(el); });

  function updateChrome(cinema) {
    const y = scrollY;
    const heroEnd = cinema.heroTop + cinema.hero.offsetHeight;
    header.classList.toggle('is-scrolled', y > 8);
    header.classList.toggle('is-solid', (cinema.endProgress || 0) > 0.55 || y > heroEnd - header.offsetHeight);
    const max = document.documentElement.scrollHeight - innerHeight;
    pageBar.style.transform = 'scaleX(' + (max > 0 ? clamp(y / max) : 0).toFixed(4) + ')';
  }

  /* =========================================================
     CURSOR (desktop only)
     ========================================================= */
  function setupCursor() {
    if (!finePointer || reduced) return null;
    document.body.classList.add('has-cursor');
    const el = $('.cursor');
    const pos = { x: innerWidth / 2, y: innerHeight / 2 }, cur = { ...pos };
    addEventListener('mousemove', (e) => { pos.x = e.clientX; pos.y = e.clientY; el.classList.add('is-visible'); }, { passive: true });
    document.addEventListener('mouseleave', () => el.classList.remove('is-visible'));
    document.addEventListener('mouseover', (e) => {
      const t = e.target;
      el.classList.toggle('is-view', !!t.closest('[data-cursor="view"]'));
      el.classList.toggle('is-link', !t.closest('[data-cursor="view"]') && !!t.closest('a, button'));
    });
    return () => {
      cur.x += (pos.x - cur.x) * 0.2; cur.y += (pos.y - cur.y) * 0.2;
      el.style.transform = 'translate3d(' + cur.x.toFixed(1) + 'px,' + cur.y.toFixed(1) + 'px,0)';
    };
  }

  /* =========================================================
     SECTION MOTION — GSAP when available, IntersectionObserver otherwise
     ========================================================= */
  // entrance directions: text and images arrive from the left, right, top and bottom
  function assignDirections() {
    const set = (sel, dir) => $$(sel).forEach((el) => { el.setAttribute('data-reveal', ''); el.dataset.dir = dir; });
    set('.section .eyebrow[data-reveal], .signature .eyebrow[data-reveal]', 'left');
    set('.section .display[data-reveal], .signature .display[data-reveal]', 'left');
    set('.philosophy .lead[data-reveal], .philosophy__aside', 'bottom');
    set('.philosophy__image', 'right');
    set('.section-head__aside', 'right');
    set('.signature .lead[data-reveal]', 'left');
    set('.signature .btn', 'bottom');
    const services = ['left', 'top', 'bottom', 'right'];
    $$('.service').forEach((el, k) => { el.dataset.dir = small ? (k % 2 ? 'right' : 'left') : services[k]; });
    const projects = ['left', 'bottom', 'right'];
    $$('.project').forEach((el, k) => { el.dataset.dir = small ? (k % 2 ? 'right' : 'left') : projects[k]; });
    $$('.step').forEach((el, k) => { el.dataset.dir = small ? 'right' : (k % 2 ? 'top' : 'bottom'); });
    set('.cta .eyebrow[data-reveal], .cta .display[data-reveal]', 'top');
    set('.cta .lead[data-reveal], .cta__actions', 'bottom');
  }

  // footer: the villa draws itself as you arrive, then its windows light up
  function setupFooter() {
    const art = $('#footerArt'), statement = $('.footer__statement');
    if (!art) return;
    if (reduced) { art.classList.add('is-lit'); statement.classList.add('is-in'); return; }
    const gsap = window.gsap, ST = window.ScrollTrigger;
    const sio = new IntersectionObserver((en) => { if (en[0].isIntersecting) { statement.classList.add('is-in'); sio.disconnect(); } }, { threshold: 0.4 });
    sio.observe(statement);
    const lines = $$('.draw', art);
    if (gsap && ST) {
      gsap.to(lines, {
        strokeDashoffset: 0, ease: 'none', stagger: { each: 0.012, from: 'start' },
        scrollTrigger: {
          trigger: art, start: 'top 92%', end: 'bottom bottom', scrub: 0.8,
          onUpdate: (self) => art.classList.toggle('is-lit', self.progress > 0.9),
        },
      });
    } else {
      const io = new IntersectionObserver((en) => {
        if (en[0].isIntersecting) { art.classList.add('is-drawn'); setTimeout(() => art.classList.add('is-lit'), 3000); io.disconnect(); }
      }, { threshold: 0.3 });
      io.observe(art);
    }
  }

  function setupSections() {
    setupFooter();
    assignDirections();
    const reveals = $$('[data-reveal]');
    const clips = $$('[data-clip-reveal]');
    const steps = $$('.step');
    const fill = $('#timelineFill');
    const vertical = matchMedia('(max-width: 820px)').matches;

    if (reduced) {
      [...reveals, ...clips].forEach((el) => el.classList.add('is-revealed'));
      steps.forEach((s) => s.classList.add('is-active'));
      if (fill) fill.style.transform = 'none';
      return;
    }

    const gsap = window.gsap, ST = window.ScrollTrigger;
    if (gsap && ST) {
      gsap.registerPlugin(ST);
      root.classList.add('has-gsap');
      ST.batch(reveals, {
        start: 'top 94%', once: true,
        onEnter: (batch) => {
          gsap.to(batch, { opacity: 1, x: 0, y: 0, duration: 1.35, ease: 'power3.out', stagger: 0.12, overwrite: 'auto' });
          // images settle from a gentle zoom as their card arrives
          batch.forEach((el) => {
            const imgs = $$('.media-frame img:not([data-parallax])', el);
            if (imgs.length) gsap.fromTo(imgs, { scale: 1.18 }, { scale: 1, duration: 1.8, ease: 'power3.out', clearProps: 'transform' });
          });
        },
      });
      clips.forEach((el) => gsap.to(el, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.7, ease: 'expo.out', scrollTrigger: { trigger: el, start: 'top 85%', once: true } }));
      $$('[data-parallax]').forEach((img) => {
        const amt = parseFloat(img.dataset.parallax) || 0.1;
        gsap.fromTo(img, { yPercent: -amt * 50 }, { yPercent: amt * 50, ease: 'none', scrollTrigger: { trigger: img.parentElement, start: 'top bottom', end: 'bottom top', scrub: true } });
      });
      if (fill) {
        gsap.fromTo(fill, vertical ? { scaleY: 0 } : { scaleX: 0 }, {
          ...(vertical ? { scaleY: 1 } : { scaleX: 1 }), ease: 'none',
          scrollTrigger: {
            trigger: '#timeline', start: 'top 72%', end: vertical ? 'bottom 60%' : 'top 30%', scrub: 0.6,
            onUpdate: (self) => steps.forEach((s, k) => s.classList.toggle('is-active', self.progress >= k / steps.length + 0.02 || self.progress > 0.98)),
          },
        });
      }
      // recalculate after fonts/images settle (prevents trigger drift)
      addEventListener('load', () => ST.refresh());
      return;
    }

    // Fallback without GSAP
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('is-revealed'); io.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -10% 0px' });
    [...reveals, ...clips].forEach((el) => io.observe(el));
    if (fill) {
      const tio = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting) {
          fill.style.transition = 'transform 2.4s cubic-bezier(.16,1,.3,1)';
          fill.style.transform = 'none';
          steps.forEach((s, k) => setTimeout(() => s.classList.add('is-active'), 400 + k * 450));
          tio.disconnect();
        }
      }, { threshold: 0.3 });
      tio.observe($('#timeline'));
    }
  }

  /* =========================================================
     BOOT
     ========================================================= */
  const loader = $('#loader'), loaderBar = $('#loaderBar'), loaderPct = $('#loaderPct');
  let shown = 0;
  const setLoad = (f) => {
    const v = Math.max(shown, Math.round(clamp(f) * 100));
    shown = v;
    loaderBar.style.transform = 'scaleX(' + (v / 100) + ')';
    loaderPct.textContent = v;
  };
  const hideLoader = () => {
    setLoad(1);
    loader.classList.add('is-done');
    document.body.classList.remove('is-loading');
    loader.setAttribute('aria-hidden', 'true');
  };

  function boot() {
    const y = $('#year'); if (y) y.textContent = new Date().getFullYear();
    const cinema = new Cinema();
    const cursorStep = setupCursor();
    const started = performance.now();
    const safety = setTimeout(hideLoader, 9000);          // never trap visitors behind the loader
    cinema.load((f) => setLoad(f * 0.96)).finally(() => {
      clearTimeout(safety);
      setTimeout(hideLoader, Math.max(0, 700 - (performance.now() - started)));
    });

    const loop = (now) => {
      cinema.tick(now);
      updateChrome(cinema);
      if (cursorStep) cursorStep();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);

    addEventListener('load', () => { cinema.measure(); cinema.onScroll(); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { cinema.measure(); cinema.onScroll(); });

    // GSAP scripts are deferred and run before this file; still guard for slow CDN
    if (window.gsap || document.readyState === 'complete') setupSections();
    else addEventListener('load', setupSections, { once: true });
    window.__atelier = cinema;  // handy for debugging in the console
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
