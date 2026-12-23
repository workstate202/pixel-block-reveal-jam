// Rules of Pixel Block Reveal Jam for the 2D version (levels 1-10). Cell index = y * w + x, y = 0 is the bottom row.
(function (root) {
  var NONE = 0, DOT = 1, SOCKET = 2, FILLED = 3;

  function Model(level) {
    this.w = level.w; this.h = level.h; this.color = level.cells;
    this.unfilled = 0; this.lost = false;
    this.state = level.cells.map(function (c, i) {
      if (c < 0) return NONE;
      if (level.pre.indexOf(i) >= 0) return FILLED;
      this.unfilled++;
      return Math.floor(i / level.w) < level.open ? SOCKET : DOT;
    }, this);
    this.reserved = level.cells.map(function () { return false; });
    this.cols = level.cols.map(function (q) { return q.map(function (b) { return { c: b[0], n: b[1], hidden: !!b[2] }; }); });
    this.slots = [null, null, null, null, null];
  }
  var P = Model.prototype;

  P.neighbours = function (i) {
    var x = i % this.w, y = Math.floor(i / this.w), out = [];
    if (x > 0) out.push(i - 1);
    if (x < this.w - 1) out.push(i + 1);
    if (y < this.h - 1) out.push(i + this.w);
    if (y > 0) out.push(i - this.w);
    return out;
  };
  P.isTarget = function (i, c) { return this.state[i] === SOCKET && !this.reserved[i] && this.color[i] === c; };
  P.freeSlot = function () { return this.slots.indexOf(null); };
  P.won = function () { return this.unfilled === 0; };

  // Nearest cells first, only over cells of the same colour that have no cube yet.
  P.plan = function (start, c, n) {
    var seen = {}, queue = [start], out = [];
    seen[start] = true;
    while (queue.length && out.length < n) {
      var i = queue.shift();
      out.push(i);
      this.neighbours(i).forEach(function (k) {
        if (seen[k] || this.color[k] !== c || this.reserved[k] || (this.state[k] !== DOT && this.state[k] !== SOCKET)) return;
        seen[k] = true; queue.push(k);
      }, this);
    }
    return out;
  };

  // Takes the block src = {slot} or {col, row} and fills from cell 'start' (-1 = no fill, the block goes to a slot).
  // The planned cells are reserved; the caller lands them one by one with commit().
  P.drop = function (src, start) {
    var fromSlot = src.slot !== undefined;
    var block = fromSlot ? this.slots[src.slot] : this.cols[src.col][src.row || 0];
    var cells = start >= 0 ? this.plan(start, block.c, block.n) : [];
    cells.forEach(function (i) { this.reserved[i] = true; }, this);
    block.n -= cells.length;
    var result = { cells: cells, block: block, slot: -1, lost: false };
    if (fromSlot) {
      if (block.n <= 0) this.slots[src.slot] = null; else result.slot = src.slot;
      return result;
    }
    if (block.n > 0) {
      result.slot = this.freeSlot();
      if (result.slot < 0) { this.lost = result.lost = true; return result; }
      this.slots[result.slot] = block;
    }
    this.cols[src.col].splice(src.row || 0, 1);
    return result;
  };

  P.commit = function (i) {
    this.state[i] = FILLED; this.reserved[i] = false; this.unfilled--;
    this.neighbours(i).forEach(function (k) { if (this.state[k] === DOT) this.state[k] = SOCKET; }, this);
  };

  P.revealFronts = function () {
    var changed = false;
    this.cols.forEach(function (q) { if (q.length && q[0].hidden) { q[0].hidden = false; changed = true; } });
    return changed;
  };

  // Picker booster: the lowest, then leftmost open or closed cell of the colour.
  P.pickerTarget = function (c) {
    for (var i = 0; i < this.state.length; i++)
      if (this.color[i] === c && !this.reserved[i] && (this.state[i] === DOT || this.state[i] === SOCKET)) return i;
    return -1;
  };

  // Shuffle booster: the queue blocks change places, every column keeps its length.
  P.shuffle = function () {
    var all = [].concat.apply([], this.cols);
    for (var i = all.length - 1; i > 0; i--) { var k = Math.floor(Math.random() * (i + 1)), t = all[i]; all[i] = all[k]; all[k] = t; }
    this.cols = this.cols.map(function (q) { return all.splice(0, q.length); });
  };

  root.LiteModel = Model;
})(typeof window !== "undefined" ? window : globalThis);
