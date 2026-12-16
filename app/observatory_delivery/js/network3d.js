/* PMI R2 - interactive 3D network explorer (Canvas 2D perspective renderer, no dependencies).
 * Recreated clean-room: the original three.js bundle was not opened or reused.
 * Interactions: drag = rotate, Shift/right-drag = pan, wheel/pinch buttons = zoom, click = select neuron,
 * arrow keys rotate, Shift+arrows pan, +/- zoom, F fullscreen, Space play/pause.
 */
(function (root) {
  "use strict";
  var BLUE = [31, 78, 158], RED = [214, 69, 69], INK = "#1B2430", MUTED = "#5B6573";
  var LAYER_NAMES = ["Input · 9 standardized features", "Hidden 1 · 16 ReLU", "Hidden 2 · 8 ReLU", "Output · ProjDura (std.)"];

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function rgba(c, a) { return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a.toFixed(3) + ")"; }

  function Network3D(container, model, opts) {
    opts = opts || {};
    var self = this;
    this.model = model;
    this.onSelect = opts.onSelect || function () {};
    this.onState = opts.onState || function () {};
    this.container = container;
    this.canvas = document.createElement("canvas");
    this.canvas.className = "net3d-canvas";
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute("role", "img");
    this.canvas.setAttribute("aria-label", "Interactive 3D view of the 9-16-8-1 Duration V1 network. Use the controls or keyboard to rotate, pan and zoom.");
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext("2d");

    // geometry
    var sizes = model.architecture;
    this.nodes = [];
    this.layerStart = [];
    sizes.forEach(function (n, l) {
      self.layerStart.push(self.nodes.length);
      var cols = n === 8 ? 4 : Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols);
      for (var i = 0; i < n; i++) {
        var r = Math.floor(i / cols), c = i % cols;
        self.nodes.push({ id: "L" + l + "N" + i, layer: l, index: i,
          x: (l - 1.5) * 2.4, y: (((rows - 1) / 2) - r) * 0.95, z: (c - (cols - 1) / 2) * 0.95,
          label: l === 0 ? model.features[i] : (l === 3 ? "ProjDura" : (l === 1 ? "h1[" : "h2[") + i + "]") });
      }
    });
    this.edges = [];
    var maxAbs = 0;
    model.layers.forEach(function (layer, l) {
      layer.W.forEach(function (row, j) {
        row.forEach(function (w, i) {
          self.edges.push({ layer: l, from: self.layerStart[l] + i, to: self.layerStart[l + 1] + j, w: w });
          if (Math.abs(w) > maxAbs) maxAbs = Math.abs(w);
        });
      });
    });
    this.maxAbs = maxAbs;

    this.state = { yaw: -0.55, pitch: 0.32, dist: 9.5, panX: 0, panY: 0,
      threshold: 0, sign: "all", layer: "all", selected: null, t: 3, playing: false, labels: true };
    this.defaults = JSON.parse(JSON.stringify(this.state));
    this.acts = null;
    this.dirty = true;
    this._bind();
    this._resize();
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(function () { self._resize(); }).observe(container);
    document.addEventListener("fullscreenchange", function () { self._resize(); self._emit(); });
    var last = performance.now();
    function loop(now) {
      var dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (self.state.playing) {
        self.state.t += dt * 0.9;
        if (self.state.t >= 3) { self.state.t = 3; self.state.playing = false; self._emit(); }
        self.dirty = true;
      }
      if (self.dirty) { self._draw(); self.dirty = false; }
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  }

  var P = Network3D.prototype;

  P._resize = function () {
    var r = this.container.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;
    var w = Math.max(200, Math.round(r.width)), h = Math.max(240, Math.round(r.height));
    this.canvas.width = w * dpr; this.canvas.height = h * dpr;
    this.canvas.style.width = w + "px"; this.canvas.style.height = h + "px";
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w; this.h = h; this.dirty = true;
  };

  P._project = function (n) {
    var s = this.state, cy = Math.cos(s.yaw), sy = Math.sin(s.yaw), cp = Math.cos(s.pitch), sp = Math.sin(s.pitch);
    var x = n.x * cy + n.z * sy, z = -n.x * sy + n.z * cy;
    var y = n.y * cp - z * sp; z = n.y * sp + z * cp;
    x += s.panX; y += s.panY;
    // fit the ~7.4-unit-wide network (plus label margins) to the canvas at the default distance
    var k = Math.min(Math.max(this.w - (this.w < 480 ? 120 : 190), 110) / 7.4, (this.h - 70) / 4.4) * 9.5;
    var f = k / Math.max(0.5, s.dist + z);
    return { x: this.w / 2 + x * f, y: this.h / 2 - y * f, depth: z, scale: f };
  };

  P._edgeVisible = function (e) {
    var s = this.state;
    if (Math.abs(e.w) < s.threshold) return false;
    if (s.sign === "pos" && e.w <= 0) return false;
    if (s.sign === "neg" && e.w >= 0) return false;
    if (s.layer !== "all" && String(e.layer) !== String(s.layer)) return false;
    return true;
  };

  P._nodeAct = function (n) {
    if (!this.acts) return null;
    return this.acts[n.layer][n.index];
  };

  P._draw = function () {
    var ctx = this.ctx, self = this, s = this.state;
    ctx.clearRect(0, 0, this.w, this.h);
    var proj = this.nodes.map(function (n) { return self._project(n); });
    var sel = s.selected != null ? this.nodes.findIndex(function (n) { return n.id === s.selected; }) : -1;

    // edges
    var visible = 0;
    this.edges.forEach(function (e) {
      if (!self._edgeVisible(e)) return;
      visible++;
      var a = proj[e.from], b = proj[e.to], m = Math.abs(e.w) / self.maxAbs;
      var connected = sel < 0 || e.from === sel || e.to === sel;
      var reveal = clamp(s.t - e.layer, 0, 1);
      var alpha = (0.12 + 0.7 * m) * (connected ? 1 : 0.12) * (0.25 + 0.75 * (reveal >= 1 ? 1 : 0.35));
      ctx.strokeStyle = rgba(e.w >= 0 ? BLUE : RED, alpha);
      ctx.lineWidth = (0.4 + 2.6 * m) * (connected && sel >= 0 ? 1.4 : 1);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      if (s.playing && reveal > 0 && reveal < 1 && self.acts) {
        var src = self.acts[e.layer][self.nodes[e.from].index] || 0, sig = e.w * src;
        if (Math.abs(sig) > 0.02) {
          var px = a.x + (b.x - a.x) * reveal, py = a.y + (b.y - a.y) * reveal;
          ctx.fillStyle = rgba(sig >= 0 ? BLUE : RED, clamp(0.35 + Math.abs(sig), 0.35, 1));
          ctx.beginPath(); ctx.arc(px, py, 1.6 + clamp(Math.abs(sig) * 2, 0, 3), 0, 6.283); ctx.fill();
        }
      }
    });
    this.visibleEdges = visible;

    // nodes, far to near
    var order = this.nodes.map(function (n, i) { return i; }).sort(function (i, j) { return proj[j].depth - proj[i].depth; });
    var layerMax = [0, 0, 0, 0];
    if (this.acts) this.acts.forEach(function (arr, l) { arr.forEach(function (v) { layerMax[l] = Math.max(layerMax[l], Math.abs(v)); }); });
    order.forEach(function (i) {
      var n = self.nodes[i], p = proj[i];
      var r = clamp(p.scale * 0.17, 4, 22);
      var lit = s.t >= n.layer;
      var act = self._nodeAct(n), fill = "#FFFFFF";
      if (act != null && lit) {
        var m = layerMax[n.layer] > 0 ? Math.abs(act) / layerMax[n.layer] : 0;
        fill = act === 0 ? "#E4E7EC" : rgba(act > 0 ? BLUE : RED, 0.18 + 0.82 * m);
      }
      ctx.fillStyle = fill;
      ctx.strokeStyle = i === sel ? "#D64545" : INK;
      ctx.lineWidth = i === sel ? 3 : 1.2;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.283); ctx.fill(); ctx.stroke();
      if (act === 0 && lit && n.layer > 0 && n.layer < 3) { // ReLU-inactive marker (not colour alone)
        ctx.strokeStyle = MUTED; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(p.x - r * 0.5, p.y); ctx.lineTo(p.x + r * 0.5, p.y); ctx.stroke();
      }
      p.r = r;
      if (s.labels && (n.layer === 0 || n.layer === 3 || i === sel)) {
        ctx.fillStyle = INK; ctx.font = (self.w < 480 ? "600 9px" : "600 11px") + " system-ui, 'Segoe UI', sans-serif";
        ctx.textAlign = n.layer === 0 ? "right" : "left"; ctx.textBaseline = "middle";
        ctx.fillText(n.label, p.x + (n.layer === 0 ? -r - 5 : r + 5), p.y);
      }
    });
    this._proj = proj;

    // layer captions
    ctx.font = (this.w < 480 ? "600 9px" : "600 12px") + " system-ui, 'Segoe UI', sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "bottom";
    var short = this.w < 480 ? ["Input 9", "Hidden 16", "Hidden 8", "Output"] : LAYER_NAMES;
    for (var l = 0; l < 4; l++) {
      var idx = this.layerStart[l], cnt = this.model.architecture[l], minY = Infinity, sx = 0;
      for (var k = idx; k < idx + cnt; k++) { minY = Math.min(minY, proj[k].y - (proj[k].r || 8)); sx += proj[k].x; }
      ctx.fillStyle = MUTED; ctx.fillText(short[l], sx / cnt, minY - 8);
    }
  };

  P._pick = function (mx, my) {
    if (!this._proj) return null;
    var best = null, bd = Infinity, self = this;
    this._proj.forEach(function (p, i) {
      var d = Math.hypot(p.x - mx, p.y - my);
      if (d < (p.r || 8) + 6 && d < bd) { bd = d; best = self.nodes[i]; }
    });
    return best;
  };

  P._bind = function () {
    var self = this, c = this.canvas, drag = null;
    c.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    c.addEventListener("pointerdown", function (e) {
      c.focus(); c.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, pan: e.shiftKey || e.button === 2 || e.button === 1 };
    });
    c.addEventListener("pointermove", function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
      if (drag.pan) self.pan(dx * 0.012, -dy * 0.012); else self.rotate(dx * 0.008, dy * 0.008);
    });
    c.addEventListener("pointerup", function (e) {
      if (drag && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) {
        var r = c.getBoundingClientRect(), n = self._pick(e.clientX - r.left, e.clientY - r.top);
        self.select(n ? n.id : null);
      }
      drag = null;
    });
    c.addEventListener("wheel", function (e) { e.preventDefault(); self.zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
    c.addEventListener("keydown", function (e) {
      var k = e.key, h = true;
      if (k === "ArrowLeft") e.shiftKey ? self.pan(-0.3, 0) : self.rotate(-0.12, 0);
      else if (k === "ArrowRight") e.shiftKey ? self.pan(0.3, 0) : self.rotate(0.12, 0);
      else if (k === "ArrowUp") e.shiftKey ? self.pan(0, 0.3) : self.rotate(0, -0.1);
      else if (k === "ArrowDown") e.shiftKey ? self.pan(0, -0.3) : self.rotate(0, 0.1);
      else if (k === "+" || k === "=") self.zoom(0.88);
      else if (k === "-" || k === "_") self.zoom(1.14);
      else if (k === "f" || k === "F") self.toggleFullscreen();
      else if (k === " ") self.state.playing ? self.pause() : self.play();
      else if (k === "Escape") self.select(null);
      else h = false;
      if (h) e.preventDefault();
    });
  };

  P._emit = function () { this.dirty = true; this.onState(this.getState()); };
  P.rotate = function (dy, dp) { this.state.yaw += dy; this.state.pitch = clamp(this.state.pitch + dp, -1.45, 1.45); this._emit(); };
  P.pan = function (dx, dy) { this.state.panX = clamp(this.state.panX + dx, -8, 8); this.state.panY = clamp(this.state.panY + dy, -8, 8); this._emit(); };
  P.zoom = function (f) { this.state.dist = clamp(this.state.dist * f, 4, 30); this._emit(); };
  P.reset = function () {
    var keep = { threshold: this.state.threshold, sign: this.state.sign, layer: this.state.layer, selected: this.state.selected };
    this.state = Object.assign(JSON.parse(JSON.stringify(this.defaults)), keep); this._emit();
  };
  P.setFilter = function (f) { Object.assign(this.state, f); this._emit(); };
  P.setLabels = function (on) { this.state.labels = !!on; this._emit(); };
  P.setActivations = function (acts) { this.acts = acts; this._emit(); };
  P.play = function () { this.state.t = 0; this.state.playing = true; this._emit(); };
  P.pause = function () { this.state.playing = false; this._emit(); };
  P.select = function (id) {
    this.state.selected = id; this._emit();
    var n = id ? this.nodes.find(function (x) { return x.id === id; }) : null;
    this.onSelect(n ? this.describe(n) : null);
  };
  P.describe = function (n) {
    var self = this, incoming = [], outgoing = [];
    this.edges.forEach(function (e) {
      if (self.nodes[e.to] === n) incoming.push({ from: self.nodes[e.from].label, w: e.w });
      if (self.nodes[e.from] === n) outgoing.push({ to: self.nodes[e.to].label, w: e.w });
    });
    var bias = n.layer > 0 ? this.model.layers[n.layer - 1].b[n.index] : null;
    return { id: n.id, layer: n.layer, index: n.index, label: n.label, bias: bias,
      activation: this._nodeAct(n), incoming: incoming, outgoing: outgoing };
  };
  P.toggleFullscreen = function () {
    var self = this, el = this.container.closest(".net3d-stage") || this.container;
    var p = document.fullscreenElement ? document.exitFullscreen() : (el.requestFullscreen ? el.requestFullscreen() : null);
    if (!p) { this.fullscreenError = "Fullscreen API unavailable"; this.onFullscreenError(this.fullscreenError); return null; }
    return p.then(function () { self.fullscreenError = null; self._resize(); self._emit(); },
      function (err) { self.fullscreenError = (err && err.message) || "Fullscreen request was refused"; self.onFullscreenError(self.fullscreenError); });
  };
  P.onFullscreenError = function () {};
  P.getState = function () {
    var s = this.state, self = this;
    this.visibleEdges = this.edges.filter(function (e) { return self._edgeVisible(e); }).length;
    return { yaw: s.yaw, pitch: s.pitch, dist: s.dist, panX: s.panX, panY: s.panY, threshold: s.threshold,
      sign: s.sign, layer: s.layer, selected: s.selected, playing: s.playing, t: s.t,
      visibleEdges: this.visibleEdges, totalEdges: this.edges.length, fullscreen: !!document.fullscreenElement,
      width: this.w, height: this.h };
  };

  root.PMI_R2 = root.PMI_R2 || {};
  root.PMI_R2.Network3D = Network3D;
})(window);
