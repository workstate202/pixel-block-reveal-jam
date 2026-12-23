// 2D canvas version of Pixel Block Reveal Jam for browsers without WebGL 2. Levels 1-10 and the rules of the Unity game.
// Start it with LiteGame.start(containerElement).
(function () {
  var W = 540, H = 960, SLOT_X = [97, 184, 270, 356, 442], SLOT_Y = 606, QUEUE_Y = 698, ROW_GAP = 71, BLOCK = 64;
  var RETURN_Y = 645;          // a block released below this line goes back to the queue
  var base = "lite/", canvas, ctx, img = {}, sounds = {}, audio = null, muted = false;
  var screen = "home", levelIndex = 0, model, level, grid, sprites, drag = null, buttons = [];
  var jobs = [], flights = [], bits = [], pops = {}, colShift = [], picking = false, uses, moves = 0, revealAt = 0, endAt = 0, now = 0, toast = null;

  function loadImages(done) {
    var names = ["home_bg.jpg", "logo.png", "btn_green.png", "btn_blue.png", "hand.png", "round.png", "gear.png", "pill.png", "star.png", "tile.png", "tile_locked.png", "lock.png", "shuffle.png", "picker.png", "hidden.png"];
    var left = names.length;
    names.forEach(function (n) {
      var im = new Image(), tries = 0;
      im.onload = function () { if (--left === 0) done(); };
      im.onerror = function () {      // after 3 more tries the game starts without this picture
        if (tries++ < 3) setTimeout(function () { im.src = base + n + "?try=" + tries; }, 400); else im.onload();
      };
      im.src = base + n;
      img[n.split(".")[0]] = im;
    });
  }

  // Sound is optional: the game runs without it.
  function initAudio() {
    if (audio || !(window.AudioContext || window.webkitAudioContext)) return;
    try {
      audio = new (window.AudioContext || window.webkitAudioContext)();
      [["tick", "fillTick.wav"], ["slot", "slot.wav"], ["reveal", "reveal.wav"], ["win", "jingles_STEEL01.ogg"]].forEach(function (s) {
        fetch(base + s[1]).then(function (r) { return r.arrayBuffer(); }).then(function (b) {
          audio.decodeAudioData(b, function (d) { sounds[s[0]] = d; }, function () {});
        }).catch(function () {});
      });
    } catch (e) { audio = null; }
  }
  function play(name, volume, rate) {
    if (!audio || muted || !sounds[name]) return;
    var s = audio.createBufferSource(), g = audio.createGain();
    s.buffer = sounds[name]; s.playbackRate.value = rate || 1; g.gain.value = volume;
    s.connect(g); g.connect(audio.destination); s.start();
  }

  // ---------------------------------------------------------------- drawing helpers
  function rgb(c, f) {
    return "rgb(" + c.map(function (v) { return Math.round(f <= 1 ? v * f : v + (255 - v) * (f - 1)); }).join(",") + ")";
  }
  function rr(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  function box(g, x, y, w, h, r, fill) { rr(g, x, y, w, h, r); g.fillStyle = fill; g.fill(); }
  function text(s, x, y, size, fill, outline, width) {
    ctx.font = size + "px 'Lilita One', 'Arial Black', sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
    if (outline) { ctx.lineWidth = width || size * 0.24; ctx.strokeStyle = outline; ctx.strokeText(s, x, y); }
    ctx.fillStyle = fill; ctx.fillText(s, x, y);
  }
  function pic(name, x, y, w, h) { var i = img[name]; if (i && i.naturalWidth) ctx.drawImage(i, x - w / 2, y - h / 2, w, h); }
  function button(id, x, y, w, h, label, skin) {
    var i = img[skin || "btn_green"];
    if (i && i.naturalWidth) {          // keep the rounded ends, stretch the middle
      var s = h / i.naturalHeight, cap = 80, c = cap * s;
      ctx.drawImage(i, 0, 0, cap, i.naturalHeight, x - w / 2, y - h / 2, c, h);
      ctx.drawImage(i, cap, 0, i.naturalWidth - 2 * cap, i.naturalHeight, x - w / 2 + c - 0.5, y - h / 2, w - 2 * c + 1, h);
      ctx.drawImage(i, i.naturalWidth - cap, 0, cap, i.naturalHeight, x + w / 2 - c, y - h / 2, c, h);
    } else box(ctx, x - w / 2, y - h / 2, w, h, 14, "#36b32a");
    text(label, x, y - h * 0.03, h * 0.4, "#fff", "#1c3b1c");
    hit(id, x, y, w, h);
  }
  function hit(id, x, y, w, h) { buttons.push({ id: id, x: x - w / 2, y: y - h / 2, w: w, h: h }); }

  // ---------------------------------------------------------------- level
  function startLevel(i) {
    levelIndex = i; level = window.LITE_LEVELS[i]; model = new window.LiteModel(level);
    var cw = Math.min(410 / level.w, 372 / (level.h * 0.9)), ch = cw * 0.9;
    grid = { cw: cw, ch: ch, x: 270 - cw * level.w / 2, y: 551 - ch * level.h };
    sprites = level.pal.map(function (c) { return { cube: cubeSprite(c, cw, ch), c: c }; });
    jobs = []; flights = []; bits = []; pops = {}; drag = null; picking = false; moves = 0; revealAt = 0; endAt = 0; toast = null;
    colShift = model.cols.map(function () { return 0; });
    uses = { shuffle: 2, picker: 2 };
    screen = "play";
    save();
  }
  function save() { try { localStorage.setItem("blockreveal_lite_level", levelIndex); } catch (e) {} }

  function cubeSprite(c, w, h) {
    var k = 3, lift = h * 0.2, s = document.createElement("canvas"), g;
    s.width = Math.ceil(w * k); s.height = Math.ceil((h + lift) * k); g = s.getContext("2d"); g.scale(k, k);
    box(g, 0.3, 0.3, w - 0.6, h + lift - 0.6, w * 0.1, rgb(c, 0.55));
    box(g, 0.8, 0.8, w - 1.6, h - 0.6, w * 0.1, rgb(c, 0.8));
    box(g, w * 0.05, h * 0.03, w * 0.9, h * 0.12, w * 0.05, rgb(c, 1.5));
    box(g, w * 0.1, h * 0.12, w * 0.8, h * 0.74, w * 0.06, rgb(c, 1));
    return { s: s, lift: lift };
  }
  function cellPos(i) { return { x: grid.x + (i % level.w) * grid.cw, y: grid.y + (level.h - 1 - Math.floor(i / level.w)) * grid.ch }; }

  function drawGrid(glow) {
    var gw = grid.cw * level.w, gh = grid.ch * level.h, pad = 15;
    box(ctx, grid.x - pad, grid.y - pad + 7, gw + 2 * pad, gh + 2 * pad, 10, "#7d86e0");
    box(ctx, grid.x - pad, grid.y - pad, gw + 2 * pad, gh + 2 * pad, 10, "#eef5ff");
    box(ctx, grid.x - 1, grid.y - 1, gw + 2, gh + 2, 3, "#262040");
    var w = grid.cw, h = grid.ch, i, p, c;
    for (i = 0; i < model.state.length; i++) {
      if (model.state[i] === 0 || model.state[i] === 3) continue;
      p = cellPos(i); c = level.pal[level.cells[i]];
      box(ctx, p.x + 0.7, p.y + 0.7, w - 1.4, h - 1.4, w * 0.07, "#3d3660");
      if (model.state[i] === 2) {
        var lit = glow === level.cells[i] && !model.reserved[i];
        box(ctx, p.x + 0.7, p.y + 0.7, w - 1.4, h - 1.4, w * 0.07, rgb(c, lit ? 1.35 + 0.25 * Math.sin(now / 110) : 1));
        box(ctx, p.x + w * 0.17, p.y + h * 0.17, w * 0.66, h * 0.66, w * 0.08, rgb(c, 0.6));
        box(ctx, p.x + w * 0.2, p.y + h * 0.22, w * 0.6, h * 0.61, w * 0.07, "#3d3660");
      } else {
        box(ctx, p.x + w * 0.33, p.y + h * 0.33, w * 0.34, h * 0.36, w * 0.05, rgb(c, 0.65));
        box(ctx, p.x + w * 0.36, p.y + h * 0.35, w * 0.28, h * 0.27, w * 0.03, rgb(c, 1));
      }
    }
    for (var y = level.h - 1; y >= 0; y--) for (var x = 0; x < level.w; x++) {   // far rows first
      i = y * level.w + x;
      if (model.state[i] !== 3) continue;
      p = cellPos(i); var sp = sprites[level.cells[i]].cube, age = pops[i] ? (now - pops[i]) / 200 : 1, s = age < 1 ? 1 + 0.35 * Math.sin(Math.PI * age) : 1;
      ctx.drawImage(sp.s, p.x + w / 2 - w * s / 2, p.y - sp.lift - (s - 1) * h, w * s, (h + sp.lift) * s);
    }
  }

  function drawBlock(b, x, y, size, dim, count) {
    var c = level.pal[b.c], s = size, x0 = x - s / 2, y0 = y - s / 2;
    box(ctx, x0 - 1.5, y0 - 1.5, s + 3, s * 1.06 + 3, s * 0.13, "rgba(10,8,25,0.85)");
    if (b.hidden) {
      box(ctx, x0, y0, s, s * 1.06, s * 0.12, "#4b3aa8");
      ctx.save(); rr(ctx, x0, y0, s, s * 0.88, s * 0.12); ctx.clip(); pic("hidden", x, y - s * 0.06, s, s * 0.88); ctx.restore();
      return;
    }
    box(ctx, x0, y0, s, s * 1.06, s * 0.12, rgb(c, 0.5));
    box(ctx, x0, y0, s, s * 0.8, s * 0.12, rgb(c, 0.85));
    box(ctx, x0 + s * 0.05, y0 + s * 0.03, s * 0.9, s * 0.1, s * 0.05, rgb(c, 1.55));
    box(ctx, x0 + s * 0.1, y0 + s * 0.1, s * 0.8, s * 0.6, s * 0.07, rgb(c, 1));
    ctx.globalAlpha = dim ? 0.6 : 1;
    text(String(count === undefined ? b.n : count), x, y - s * 0.1, s * 0.5, "#fff", "#141020");
    ctx.globalAlpha = 1;
  }

  function colX(i) { return 270 + (i - (model.cols.length - 1) / 2) * 86; }

  function drawPlay() {
    ctx.fillStyle = "#322d4d"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 846, W, 3); ctx.fillStyle = "#2288ee"; ctx.fillRect(0, 849, W, H - 849);
    pic("round", 38, 56, 46, 46); pic("gear", 38, 55, 28, 28); hit("menu", 38, 56, 60, 60);
    pic("pill", 127, 56, 106, 38); text("Level " + (levelIndex + 1), 127, 55, 21, "#fff", "#18246b", 4);

    drawGrid(drag ? drag.block.c : -1);

    var full = model.freeSlot() < 0;
    SLOT_X.forEach(function (x, i) {
      rr(ctx, x - 33, SLOT_Y - 29, 66, 58, 8); ctx.fillStyle = "#332f40"; ctx.fill(); ctx.lineWidth = 3;
      ctx.strokeStyle = full && Math.sin(now / 130) > 0 ? "#ff3b4e" : "#cdc6f2"; ctx.stroke();
      var b = model.slots[i];
      if (b && !(drag && drag.block === b) && !b.fly) drawBlock(b, x, SLOT_Y - 7, BLOCK);
    });
    model.cols.forEach(function (q, c) {
      var rows = picking ? 3 : 2;
      for (var r = Math.min(rows, q.length) - 1; r >= 0; r--) {
        if (drag && drag.block === q[r]) continue;
        drawBlock(q[r], colX(c), QUEUE_Y + (r + colShift[c]) * ROW_GAP, BLOCK - (r ? 3 : 0), r > 0 && !picking);
        if (picking) { rr(ctx, colX(c) - 34, QUEUE_Y + r * ROW_GAP - 34, 68, 72, 10); ctx.lineWidth = 3; ctx.strokeStyle = "#fff"; ctx.stroke(); }
      }
    });

    if (picking) text("Picker: tap a block to fill its color", 270, 128, 24, "#fff", "#141020");
    else {
      booster("shuffle", 124, 6); booster("picker", 221, 9); booster("", 318, 12); booster("", 415, 16);
    }
    if (toast && now < toast.until) text(toast.text, 270, 128, 24, "#fff", "#141020");

    flights.forEach(function (f) { var t = Math.min(1, (now - f.t0) / f.ms), e = 1 - (1 - t) * (1 - t); drawBlock(f.block, f.x0 + (f.x1 - f.x0) * e, f.y0 + (f.y1 - f.y0) * e, BLOCK, false, f.count); });
    if (drag) drawBlock(drag.block, drag.x, drag.y, BLOCK + 4);
    if (levelIndex === 0 && moves === 0 && !drag && screen === "play") drawHand();
  }

  function booster(id, x, unlock) {
    var open = id && levelIndex + 1 >= unlock;
    pic(open ? "tile" : "tile_locked", x, 846, 76, 76);
    if (!open) { pic("lock", x, 838, 32, 40); text("Lv " + unlock, x, 870, 14, "#fff", "#2b2840", 3); return; }
    ctx.globalAlpha = uses[id] ? 1 : 0.4; pic(id, x, 845, 50, 50); ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(x + 34, 879, 14, 0, 7); ctx.fillStyle = "#cf1430"; ctx.fill(); text(String(uses[id]), x + 34, 879, 15, "#fff");
    hit(id, x, 846, 80, 80);
  }

  function drawHand() {
    for (var c = 0; c < model.cols.length; c++) {
      var b = model.cols[c][0], to = -1;
      for (var i = 0; b && i < model.state.length; i++) if (model.isTarget(i, b.c)) { to = i; break; }
      if (to < 0) continue;
      var p = cellPos(to), t = (now % 1900) / 1900, e = Math.max(0, Math.min(1, (t - 0.2) / 0.55)); e = e * e * (3 - 2 * e);
      pic("hand", colX(c) + (p.x + grid.cw - colX(c)) * e + 22, QUEUE_Y + (p.y - QUEUE_Y) * e + 42, 62, 77);
      return;
    }
  }

  function panel(title, y, h) {
    ctx.fillStyle = "rgba(12,8,35,0.72)"; ctx.fillRect(0, 0, W, H); buttons = [];
    box(ctx, 62, y + 6, 416, h, 26, "#123a9c"); box(ctx, 62, y, 416, h, 26, "#2f7df0"); box(ctx, 78, y + 76, 384, h - 94, 18, "#e8f1ff");
    text(title, 270, y + 40, 38, "#fff", "#16307e");
  }

  function drawHome() {
    var b = img.home_bg; if (b && b.naturalWidth) ctx.drawImage(b, 0, 0, W, H); else { ctx.fillStyle = "#2a6df0"; ctx.fillRect(0, 0, W, H); }
    var l = img.logo; if (l && l.naturalWidth) pic("logo", 270, 270, 430, 430 * l.naturalHeight / l.naturalWidth);
    button("play", 270, 620, 330, 97, "Level " + (levelIndex + 1));
    text("Choose a level", 270, 706, 20, "#fff", "#2a2466");
    for (var i = 0; i < 10; i++) {
      var x = 126 + (i % 5) * 72, y = 752 + Math.floor(i / 5) * 68;
      pic(i === levelIndex ? "tile" : "tile_locked", x, y, 58, 58); text(String(i + 1), x, y - 1, 25, "#fff", "#22204a"); hit("level" + i, x, y, 62, 62);
    }
  }

  function draw() {
    var s = canvas.width / W; ctx.setTransform(s, 0, 0, s, 0, 0); buttons = [];
    if (screen === "home") return drawHome();
    drawPlay();
    if (screen === "won") {
      panel("Level Complete!", 290, 370);
      for (var k = -1; k <= 1; k++) pic("star", 270 + k * 92, k ? 440 : 428, k ? 78 : 96, k ? 77 : 94);
      if (levelIndex === 9) text("That was the last level of the 2D demo", 270, 516, 19, "#2b3f86");
      else text("The picture is revealed", 270, 516, 24, "#2b3f86");
      button("next", 270, 588, 250, 80, levelIndex === 9 ? "Play Again" : "Next Level");
    } else if (screen === "lost") {
      panel("No Free Slot!", 310, 330); text("All 5 waiting slots are full", 270, 450, 24, "#2b3f86"); button("retry", 270, 556, 250, 80, "Try Again");
    } else if (screen === "menu") {
      panel("Paused", 240, 470);
      button("resume", 270, 368, 270, 74, "Continue"); button("retry", 270, 456, 270, 74, "Restart");
      button("sound", 270, 544, 270, 74, muted ? "Sound: Off" : "Sound: On", "btn_blue"); button("home", 270, 632, 270, 74, "Home", "btn_blue");
    }
    bits.forEach(function (b) { ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.r); ctx.fillStyle = b.c; ctx.fillRect(-6, -4, 12, 8); ctx.restore(); });
  }

  // ---------------------------------------------------------------- rules in time
  function step(dt) {
    if (screen !== "play" && screen !== "won") return;
    jobs.slice().forEach(function (j) {
      while (j.cells.length && now >= j.next) {
        var i = j.cells.shift(); model.commit(i); pops[i] = now; j.next = now + j.gap; play("tick", 0.35, 1 + 0.012 * j.done++);
      }
      if (!j.cells.length) jobs.splice(jobs.indexOf(j), 1);
    });
    flights = flights.filter(function (f) { if (now - f.t0 < f.ms) return true; f.block.fly = false; if (f.done) f.done(); return false; });
    colShift = colShift.map(function (v) { return Math.max(0, v - dt / 140); });
    if (revealAt && now >= revealAt) { revealAt = 0; if (model.revealFronts()) play("reveal", 0.5); }
    bits = bits.filter(function (b) { b.x += b.vx * dt; b.y += b.vy * dt; b.vy += 0.0009 * dt; b.r += b.vr * dt; return b.y < H + 20; });
    if (screen === "play" && model.won() && !jobs.length && !endAt) {
      endAt = now + 900; play("win", 0.6);
      for (var i = 0; i < 110; i++) bits.push({ x: 270 + (Math.random() - 0.5) * 300, y: 380, vx: (Math.random() - 0.5) * 0.7, vy: -0.3 - Math.random() * 0.6, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.02, c: rgb(level.pal[i % level.pal.length], 1.1) });
    }
    if (screen === "play" && endAt && now >= endAt) { endAt = 0; screen = model.lost ? "lost" : "won"; }
  }

  function resolve(src, start, x, y) {
    var before = (src.slot !== undefined ? model.slots[src.slot] : model.cols[src.col][src.row || 0]).n;
    var r = model.drop(src, start); moves++;
    if (r.cells.length) jobs.push({ cells: r.cells.slice(), next: now + 60, gap: Math.max(16, Math.min(45, 700 / r.cells.length)), done: 0 });
    if (r.lost) { endAt = now + 700; r.block.n = before - r.cells.length; return r; }
    if (src.slot === undefined) { if (!src.row) colShift[src.col] = 1; revealAt = now + 260; }
    if (r.slot >= 0) {
      r.block.fly = true; flights.push({ block: r.block, x0: x, y0: y, x1: SLOT_X[r.slot], y1: SLOT_Y - 7, t0: now, ms: 220 }); play("slot", 0.5);
    }
    return r;
  }

  // The socket under the block, or the nearest one the block covers.
  function findTarget(c, x, y) {
    var best = -1, bd = 1e9;
    for (var i = 0; i < model.state.length; i++) {
      if (!model.isTarget(i, c)) continue;
      var p = cellPos(i), dx = Math.abs(p.x + grid.cw / 2 - x), dy = Math.abs(p.y + grid.ch / 2 - y), d = dx * dx + dy * dy;
      if (dx <= Math.max(BLOCK / 2, grid.cw * 0.75) && dy <= Math.max(BLOCK / 2, grid.ch * 0.75) && d < bd) { bd = d; best = i; }
    }
    return best;
  }

  // ---------------------------------------------------------------- input
  function point(e) { var r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height }; }
  function blockAt(p) {
    var rows = picking ? 3 : 1, half = 38;
    for (var c = 0; c < model.cols.length; c++) for (var r = 0; r < Math.min(rows, model.cols[c].length); r++)
      if (Math.abs(p.x - colX(c)) < half && Math.abs(p.y - QUEUE_Y - r * ROW_GAP) < 36) return { col: c, row: r };
    if (!picking) for (var s = 0; s < 5; s++) if (model.slots[s] && !model.slots[s].fly && Math.abs(p.x - SLOT_X[s]) < half && Math.abs(p.y - SLOT_Y) < 38) return { slot: s };
    return null;
  }
  function down(e) {
    e.preventDefault(); initAudio(); if (audio && audio.state === "suspended") audio.resume();
    if (drag) return;
    var p = point(e), b = buttons.filter(function (b) { return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h; }).pop();
    if (screen === "play" && !endAt) {
      var src = blockAt(p);
      if (picking) {
        picking = false;
        if (src) {
          var q = model.cols[src.col][src.row]; q.hidden = false; uses.picker--;
          resolve(src, model.pickerTarget(q.c), colX(src.col), QUEUE_Y + src.row * ROW_GAP);
        }
        return;
      }
      var block = src && (src.slot !== undefined ? model.slots[src.slot] : model.cols[src.col][0]);
      if (block && !block.hidden) {
        drag = { src: src, block: block, x: p.x, y: p.y - 26, id: e.pointerId };
        try { canvas.setPointerCapture(e.pointerId); } catch (x) {}
        return;
      }
    }
    if (b) click(b.id);
  }
  function move(e) { if (!drag || e.pointerId !== drag.id) return; e.preventDefault(); var p = point(e); drag.x = p.x; drag.y = p.y - 26; }
  function up(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var d = drag; drag = null;
    var home = d.src.slot !== undefined ? { x: SLOT_X[d.src.slot], y: SLOT_Y - 7 } : { x: colX(d.src.col), y: QUEUE_Y };
    var target = e.type === "pointercancel" ? -1 : findTarget(d.block.c, d.x, d.y);
    if (target < 0 && (e.type === "pointercancel" || d.src.slot !== undefined || d.y > RETURN_Y - 10)) { d.x = home.x; d.y = home.y; return; }
    resolve(d.src, target, d.x, d.y);
  }
  function click(id) {
    if (id === "play") startLevel(levelIndex);
    else if (id.indexOf("level") === 0) startLevel(+id.slice(5));
    else if (id === "next") startLevel((levelIndex + 1) % 10);
    else if (id === "retry") startLevel(levelIndex);
    else if (id === "menu") { if (!endAt) screen = "menu"; }
    else if (id === "resume") screen = "play";
    else if (id === "home") screen = "home";
    else if (id === "sound") muted = !muted;
    else if (id === "picker") { if (uses.picker && !jobs.length && model.cols.some(function (q) { return q.length; })) picking = true; }
    else if (id === "shuffle") {
      if (!uses.shuffle || jobs.length || model.cols.reduce(function (n, q) { return n + q.length; }, 0) < 2) return;
      uses.shuffle--; model.shuffle(); revealAt = now + 260; colShift = colShift.map(function () { return 1; }); toast = { text: "Shuffled!", until: now + 900 }; play("slot", 0.5);
    }
  }

  function resize() {
    var r = canvas.getBoundingClientRect(), k = Math.min(2, window.devicePixelRatio || 1);
    var w = Math.max(270, Math.round(r.width * k)), h = Math.round(w * H / W);
    if (canvas.width !== w) { canvas.width = w; canvas.height = h; }
  }

  function start(container) {
    if (canvas) return;
    canvas = document.createElement("canvas"); canvas.id = "lite-canvas"; container.appendChild(canvas); ctx = canvas.getContext("2d");
    try { levelIndex = Math.max(0, Math.min(9, +localStorage.getItem("blockreveal_lite_level") || 0)); } catch (e) {}
    canvas.addEventListener("pointerdown", down); canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
    window.addEventListener("resize", resize); resize();
    if (window.FontFace) new FontFace("Lilita One", "url(" + base + "LilitaOne.ttf)").load().then(function (f) { document.fonts.add(f); }).catch(function () {});
    loadImages(function () {
      var last = performance.now();
      (function frame() {
        now = performance.now(); step(Math.min(50, now - last)); last = now; draw(); requestAnimationFrame(frame);
      })();
      LiteGame.ready = true;
    });
  }

  // state(): what is on the screen and where, for the automatic play test
  window.LiteGame = { start: start, ready: false, state: function () {
    return { screen: screen, level: levelIndex, model: model, busy: !!(jobs.length || flights.length || revealAt || endAt || drag), buttons: buttons, grid: grid, uses: uses,
      queueX: model ? model.cols.map(function (q, i) { return colX(i); }) : [], queueY: QUEUE_Y, slotX: SLOT_X, slotY: SLOT_Y };
  } };
})();
