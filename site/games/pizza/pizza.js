(() => {
  const { TOPPINGS, generate, chef: solveChef, evaluate, percent, masker, endpoints } = PizzaGen;
  const PREFIX = "dtg.pizza.";
  const TAU = Math.PI * 2;
  const GAP = 0.03;         // width of the gap a cut leaves, in pizza radii
  const HANDLE_R = 1.08;    // where the cut handles sit, in pizza radii
  const HANDLE_PX = 12;

  const $ = (id) => document.getElementById(id);
  const canvas = $("pizza"), ctx = canvas.getContext("2d");
  const statusEl = $("status"), slicesEl = $("slices");
  const scoreEl = $("score"), chefEl = $("chef");
  const newBtn = $("new"), shareBtn = $("share"), chefBtn = $("show-chef"), shareBox = $("share-box");
  const editBtn = $("edit-again"), topBtn = $("best");
  const finalizeBtn = $("finalize"), undoBtn = $("undo"), clearBtn = $("clear"), removeBtn = $("remove");

  function load(k) { try { return JSON.parse(localStorage.getItem(PREFIX + k)); } catch { return null; } }
  function save(k, v) { try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); } catch { /* ignore */ } }

  let prefs = load("prefs") || {};
  if (prefs.mode !== "random") prefs.mode = "daily";
  if (prefs.level !== "hard") prefs.level = "easy";
  if (!prefs.randomSeeds || typeof prefs.randomSeeds !== "object") prefs.randomSeeds = {};
  let puzzle, seed, cuts, history, selected, chef, showChef, result;
  let done; // { cuts, pct } while this pizza is finalized
  let seen; // { pct } once it has been finalized at least once: chef revealed
  let top; // { cuts, pct, fair } the fairest valid position reached so far on this pizza
  let size = 0, R = 0, dpr = 1;
  let drag = null; // { kind: "new", from, to } | { kind: "handle", cut, end }

  function today() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  // ---------- setup ----------

  function start(newRandom = false) {
    const level = prefs.level;
    if (prefs.mode === "daily") seed = `daily/${level}/${today()}`;
    else {
      if (newRandom || !prefs.randomSeeds[level]) prefs.randomSeeds[level] = `random/${level}/${Date.now()}`;
      seed = prefs.randomSeeds[level];
    }
    save("prefs", prefs);
    puzzle = generate(seed, level);
    renderLegend();
    done = load("v2/done/" + seed);
    if (!done || !Array.isArray(done.cuts) || typeof done.pct !== "number") done = null;
    seen = load("v2/seen/" + seed);
    if (!seen || typeof seen.pct !== "number") seen = done ? { pct: done.pct } : null;
    top = load("v2/top/" + seed);
    if (!top || !Array.isArray(top.cuts) || typeof top.pct !== "number" || typeof top.fair !== "number") top = null;
    const saved = done ? done.cuts : load("v2/cuts/" + seed);
    cuts = Array.isArray(saved) ? saved.filter((c) => c && isFinite(c.a) && isFinite(c.b)).slice(0, puzzle.cuts) : [];
    history = [];
    selected = cuts.length - 1;
    showChef = false;
    chef = null;
    shareBox.hidden = true;
    $("goal-slices").textContent = puzzle.slices;
    $("goal-cuts").textContent = puzzle.cuts;
    const each = puzzle.total / puzzle.slices;
    $("total").textContent = puzzle.total;
    $("each").textContent = Number.isInteger(each) ? each : each.toFixed(1);
    document.querySelectorAll("#mode button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === prefs.mode)));
    document.querySelectorAll("#level button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.level === prefs.level)));
    newBtn.hidden = prefs.mode !== "random";
    chefEl.textContent = "…";
    update();

    // The chef's search takes a moment; let the pizza paint first.
    const forSeed = seed;
    const cached = load("v2/chef/" + seed);
    setTimeout(() => {
      if (forSeed !== seed) return;
      chef = cached && Array.isArray(cached.cuts) ? cached : solveChef(puzzle);
      save("v2/chef/" + seed, chef);
      update();
    }, 30);
  }

  function resize() {
    dpr = window.devicePixelRatio || 1;
    size = canvas.clientWidth;
    R = size * 0.43;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    draw();
  }

  // ---------- state ----------

  function remember() {
    history.push(JSON.stringify(cuts));
    if (history.length > 100) history.shift();
  }

  function update() {
    result = evaluate(puzzle, cuts);
    const valid = cuts.length > 0 && result.pieces === puzzle.slices;
    if (!done) save("v2/cuts/" + seed, cuts);
    if (!done && valid) {
      // Remember the best position so far, to come back to after trying others.
      const pct = percent(result), fair = result.fairness;
      if (!top || pct > top.pct || (pct === top.pct && fair > top.fair + 1e-9)) {
        top = { cuts: cuts.map((c) => ({ ...c })), pct, fair };
        save("v2/top/" + seed, top);
      }
    }

    // The chef stays hidden until the cut is final. In Random mode the player
    // may reopen a finalized pizza; the chef stays revealed.
    const shown = done || seen;
    // Score: the final one once finalized, else the live score of the current cut.
    scoreEl.textContent = done ? done.pct + "%" : valid ? percent(result) + "%" : "–";
    chefEl.textContent = !shown ? "?" : chef ? chef.percent + "%" : "…";
    finalizeBtn.hidden = !!done;
    finalizeBtn.disabled = !valid;
    undoBtn.hidden = clearBtn.hidden = !!done;
    removeBtn.hidden = !!done || !cuts[selected];
    removeBtn.textContent = cuts[selected] ? `Remove cut ${selected + 1}` : "Remove cut";
    chefBtn.hidden = !shown || !chef;
    editBtn.hidden = !done || prefs.mode !== "random";
    topBtn.hidden = !!done || !top || sameCuts(cuts, top.cuts);
    topBtn.textContent = top ? `Back to best (${top.pct}%)` : "Back to best";
    chefBtn.textContent = showChef ? "Hide chef's cut" : "Show chef's cut";
    shareBtn.hidden = !done;
    canvas.style.cursor = done ? "default" : "";

    renderSlices(valid);
    statusEl.textContent = statusText(valid);
    draw();
  }

  function sameCuts(x, y) {
    return x.length === y.length && x.every((c, i) => c.a === y[i].a && c.b === y[i].b);
  }

  function statusText(valid) {
    if (done) {
      const pct = done.pct;
      let s = result.min === result.max
        ? `Perfectly fair: every slice is worth ${result.min}! Score ${pct}%.`
        : `Slices from ${result.min} to ${result.max}. Score ${pct}%.`;
      if (!chef) return s + " The chef is still cutting…";
      if (pct > chef.percent) return s + ` You beat the chef (${chef.percent}%)!`;
      if (pct === chef.percent) return s + " As good as the chef.";
      return s + ` The chef got ${chef.percent}%.`;
    }
    const left = puzzle.cuts - cuts.length;
    if (!cuts.length) return `Drag across the pizza to cut it into ${puzzle.slices} fair slices.`;
    if (!valid) {
      const n = result.pieces;
      const more = left ? ` ${left} cut${left > 1 ? "s" : ""} left.` : " Drag a handle to move a cut, or Undo.";
      return `That's ${n} slice${n > 1 ? "s" : ""}; you need ${puzzle.slices}.` + more;
    }
    return result.min === result.max
      ? `Every slice is worth ${result.min}. Press Finalize to lock it in.`
      : `Slices from ${result.min} to ${result.max}. Keep adjusting, or Finalize.`;
  }

  function renderSlices(valid) {
    slicesEl.innerHTML = "";
    if (!cuts.length) return;
    const vals = [...result.values].sort((a, b) => b - a);
    for (const v of vals) {
      const li = document.createElement("li");
      li.textContent = v;
      if (valid) {
        if (result.min === result.max) li.className = "even";
        else if (v === result.min) li.className = "min";
        else if (v === result.max) li.className = "max";
      }
      slicesEl.appendChild(li);
    }
  }

  // ---------- geometry ----------

  function toUnit(e) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left - size / 2) / R, y: (e.clientY - r.top - size / 2) / R };
  }

  function handlePos(angle) {
    return { x: Math.cos(angle) * HANDLE_R, y: Math.sin(angle) * HANDLE_R };
  }

  // The chord of the unit circle along the line through p and q, or null.
  function chordThrough(p, q) {
    let dx = q.x - p.x, dy = q.y - p.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return null;
    dx /= len; dy /= len;
    const t0 = -(p.x * dx + p.y * dy);
    const cx = p.x + t0 * dx, cy = p.y + t0 * dy;
    const d2 = cx * cx + cy * cy;
    if (d2 > 0.96 * 0.96) return null;
    const h = Math.sqrt(1 - d2);
    return { a: Math.atan2(cy - h * dy, cx - h * dx), b: Math.atan2(cy + h * dy, cx + h * dx) };
  }

  function distToCut(cut, p) {
    const [ax, ay, bx, by] = endpoints(cut);
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / l2));
    return Math.hypot(ax + t * dx - p.x, ay + t * dy - p.y);
  }

  // Per slice: centroid (from a grid of sample points) and its pull-apart offset.
  function sliceLayout() {
    const mask = masker(cuts);
    const acc = new Map();
    const step = 0.04;
    for (let y = -1 + step / 2; y < 1; y += step) {
      for (let x = -1 + step / 2; x < 1; x += step) {
        if (x * x + y * y > 1) continue;
        const m = mask(x, y);
        const a = acc.get(m) || { x: 0, y: 0, n: 0 };
        a.x += x; a.y += y; a.n++;
        acc.set(m, a);
      }
    }
    for (const it of puzzle.items) {
      const m = mask(it.x, it.y);
      if (!acc.has(m)) acc.set(m, { x: it.x, y: it.y, n: 1 });
    }
    // Each cut pushes the two sides apart along its normal by GAP / 2 each.
    // Slices on either side of a cut then differ by exactly GAP across it,
    // so every cut shows as an even gap along its whole length.
    const normals = cuts.map((cut) => {
      const [px, py, qx, qy] = endpoints(cut);
      const dx = qx - px, dy = qy - py, len = Math.hypot(dx, dy) || 1;
      return [-dy / len, dx / len]; // points to the side whose mask bit is 1
    });
    const out = new Map();
    for (const [m, a] of acc) {
      let ox = 0, oy = 0;
      normals.forEach(([nx, ny], i) => {
        const s = ((m >> i) & 1 ? 1 : -1) * GAP / 2;
        ox += nx * s; oy += ny * s;
      });
      out.set(m, { cx: a.x / a.n, cy: a.y / a.n, ox, oy });
    }
    return { mask, slices: out };
  }

  // ---------- drawing ----------

  function unitTransform(ox = 0, oy = 0) {
    const s = R * dpr;
    ctx.setTransform(s, 0, 0, s, (size / 2 + ox * R) * dpr, (size / 2 + oy * R) * dpr);
  }

  function pxTransform() { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }

  function circle(c, x, y, r, fill) { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = fill; c.fill(); }

  function drawBase(c, p) {
    circle(c, 0, 0, 1, "#c98a45");
    circle(c, 0, 0, 0.93, "#e0a75e");
    circle(c, 0, 0, 0.9, "#b83a26");
    circle(c, 0, 0, 0.87, "#eab54f");
    c.save();
    c.beginPath(); c.arc(0, 0, 0.87, 0, TAU); c.clip();
    for (const b of p.cheese) circle(c, b.x, b.y, b.r, "#f4d27a");
    c.restore();
  }

  function drawTopping(c, type, x, y, rot) {
    const { r } = TOPPINGS[type];
    c.save();
    c.translate(x, y);
    c.rotate(rot);
    if (type === 0) { // pepperoni
      circle(c, 0, 0, r, "#9e2a1d");
      circle(c, 0, 0, r * 0.86, "#b8392a");
      for (const [sx, sy] of [[0.35, -0.2], [-0.3, 0.3], [-0.15, -0.45], [0.2, 0.45]]) circle(c, sx * r, sy * r, r * 0.13, "#7d1d14");
    } else if (type === 1) { // mushroom slice
      c.fillStyle = "#d8c4a2";
      c.strokeStyle = "#7d6347";
      c.lineWidth = r * 0.14;
      c.beginPath();
      c.arc(0, -r * 0.1, r, Math.PI, 0);
      c.lineTo(r * 0.35, -r * 0.1);
      c.lineTo(r * 0.3, r * 0.75);
      c.lineTo(-r * 0.3, r * 0.75);
      c.lineTo(-r * 0.35, -r * 0.1);
      c.closePath();
      c.fill();
      c.stroke();
    } else if (type === 2) { // olive ring
      c.beginPath();
      c.arc(0, 0, r * 0.68, 0, TAU);
      c.lineWidth = r * 0.6;
      c.strokeStyle = "#1e1c1a";
      c.stroke();
      c.beginPath();
      c.arc(0, 0, r * 0.72, -2.4, -1.6);
      c.lineWidth = r * 0.15;
      c.strokeStyle = "#5a5650";
      c.stroke();
    } else if (type === 3) { // basil leaf
      c.beginPath();
      c.ellipse(0, 0, r, r * 0.5, 0, 0, TAU);
      c.fillStyle = "#2f8a3a";
      c.fill();
      c.beginPath();
      c.moveTo(-r, 0); c.lineTo(r * 0.9, 0);
      c.lineWidth = r * 0.1;
      c.strokeStyle = "#1c5a24";
      c.stroke();
    } else if (type === 4) { // pineapple chunk: a wedge of a ring
      c.beginPath();
      c.arc(-r * 0.9, 0, r * 1.8, -0.5, 0.5);
      c.arc(-r * 0.9, 0, r * 0.7, 0.55, -0.55, true);
      c.closePath();
      c.fillStyle = "#f6d548";
      c.fill();
      c.lineWidth = r * 0.12;
      c.strokeStyle = "#c99b1c";
      c.stroke();
      c.beginPath();
      for (const t of [-0.25, 0, 0.25]) {
        c.moveTo(-r * 0.9 + Math.cos(t) * r * 0.85, Math.sin(t) * r * 0.85);
        c.lineTo(-r * 0.9 + Math.cos(t) * r * 1.65, Math.sin(t) * r * 1.65);
      }
      c.lineWidth = r * 0.07;
      c.strokeStyle = "#e3b62a";
      c.stroke();
    } else if (type === 5) { // grilled chicken piece
      c.beginPath();
      c.moveTo(-r, -r * 0.35);
      c.quadraticCurveTo(-r * 0.6, -r * 0.85, r * 0.3, -r * 0.7);
      c.quadraticCurveTo(r * 1.05, -r * 0.5, r * 0.9, r * 0.2);
      c.quadraticCurveTo(r * 0.75, r * 0.85, -r * 0.1, r * 0.7);
      c.quadraticCurveTo(-r * 1.05, r * 0.55, -r, -r * 0.35);
      c.closePath();
      c.fillStyle = "#e7c793";
      c.fill();
      c.lineWidth = r * 0.1;
      c.strokeStyle = "#a9773f";
      c.stroke();
      c.beginPath();
      for (const gx of [-0.45, 0, 0.45]) { c.moveTo((gx - 0.2) * r, -r * 0.55); c.lineTo((gx + 0.2) * r, r * 0.55); }
      c.lineWidth = r * 0.14;
      c.strokeStyle = "#8a5a2b";
      c.stroke();
    } else if (type === 6) { // fly
      c.fillStyle = "rgba(215, 235, 255, 0.8)";
      c.strokeStyle = "rgba(60, 70, 90, 0.9)";
      c.lineWidth = r * 0.06;
      for (const sgn of [-1, 1]) {
        c.beginPath();
        c.ellipse(-r * 0.15, sgn * r * 0.45, r * 0.55, r * 0.3, sgn * 0.5, 0, TAU);
        c.fill();
        c.stroke();
      }
      c.beginPath();
      c.ellipse(-r * 0.1, 0, r * 0.6, r * 0.32, 0, 0, TAU);
      c.fillStyle = "#151515";
      c.fill();
      circle(c, r * 0.55, 0, r * 0.25, "#151515");
      circle(c, r * 0.65, -r * 0.14, r * 0.12, "#a3201b");
      circle(c, r * 0.65, r * 0.14, r * 0.12, "#a3201b");
    } else { // cockroach
      c.strokeStyle = "#2b160b";
      c.lineWidth = r * 0.07;
      c.beginPath();
      for (const lx of [-0.35, 0, 0.35]) for (const sgn of [-1, 1]) {
        c.moveTo(lx * r, 0);
        c.lineTo((lx - 0.2) * r, sgn * r * 0.75);
      }
      c.moveTo(r * 0.75, -r * 0.1); c.quadraticCurveTo(r * 1.2, -r * 0.3, r * 1.3, -r * 0.8);
      c.moveTo(r * 0.75, r * 0.1); c.quadraticCurveTo(r * 1.2, r * 0.3, r * 1.3, r * 0.8);
      c.stroke();
      c.beginPath();
      c.ellipse(-r * 0.1, 0, r * 0.8, r * 0.42, 0, 0, TAU);
      c.fillStyle = "#6b3517";
      c.fill();
      c.beginPath();
      c.moveTo(-r * 0.9, 0); c.lineTo(r * 0.55, 0);
      c.lineWidth = r * 0.06;
      c.strokeStyle = "#3d1d0c";
      c.stroke();
      circle(c, r * 0.72, 0, r * 0.22, "#4a250f");
    }
    c.restore();
  }

  // Clip to one slice: the disk intersected with one side of every cut.
  function clipSlice(m) {
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, TAU);
    ctx.clip();
    cuts.forEach((cut, i) => {
      const [px, py, qx, qy] = endpoints(cut);
      const dx = qx - px, dy = qy - py;
      const s = (m >> i) & 1 ? 1 : -1;
      const nx = -dy * s, ny = dx * s; // points to the side that bit means
      ctx.beginPath();
      ctx.moveTo(px - dx * 3, py - dy * 3);
      ctx.lineTo(qx + dx * 3, qy + dy * 3);
      ctx.lineTo(qx + dx * 3 + nx * 3, qy + dy * 3 + ny * 3);
      ctx.lineTo(px - dx * 3 + nx * 3, py - dy * 3 + ny * 3);
      ctx.closePath();
      ctx.clip();
    });
  }

  function dashedChord(cut, color, width, outline) {
    const [ax, ay, bx, by] = endpoints(cut);
    unitTransform();
    if (outline) {
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.lineWidth = (width + 3) / R;
      ctx.strokeStyle = outline;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.setLineDash([8 / R, 6 / R]);
    ctx.lineWidth = width / R;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function draw() {
    if (!puzzle || !size) return;
    pxTransform();
    ctx.clearRect(0, 0, size, size);

    const { mask, slices } = sliceLayout();
    const offsetOf = (m) => slices.get(m) || { ox: 0, oy: 0 };

    // Slices of pizza base, each nudged away from the centre.
    for (const m of slices.keys()) {
      const { ox, oy } = offsetOf(m);
      ctx.save();
      unitTransform(ox, oy);
      clipSlice(m);
      drawBase(ctx, puzzle);
      ctx.restore();
    }

    // Toppings travel with the slice their centre is in.
    for (const it of puzzle.items) {
      const { ox, oy } = offsetOf(mask(it.x, it.y));
      unitTransform(ox, oy);
      drawTopping(ctx, it.type, it.x, it.y, it.rot);
    }

    if (showChef && chef) chef.cuts.forEach((c) => dashedChord(c, "#ff2d2d", 3.5, "rgba(20,8,8,0.85)"));
    if (cuts[selected]) dashedChord(cuts[selected], "rgba(255,255,255,0.7)", 1.5);

    if (drag && drag.kind === "new") {
      const ch = chordThrough(drag.from, drag.to);
      if (ch) dashedChord(ch, "#ffffff", 2);
      else {
        unitTransform();
        ctx.beginPath();
        ctx.moveTo(drag.from.x, drag.from.y);
        ctx.lineTo(drag.to.x, drag.to.y);
        ctx.lineWidth = 2 / R;
        ctx.strokeStyle = "rgba(229,96,79,0.9)";
        ctx.stroke();
      }
    }

    // Slice values.
    pxTransform();
    const fontPx = Math.max(13, R * 0.12);
    ctx.font = `bold ${fontPx}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    if (cuts.length) {
      for (const [m, s] of slices) {
        if (!result.counted.has(m)) continue; // a sliver, not a slice
        const v = result.byMask.get(m) || 0;
        const x = size / 2 + (s.cx + s.ox) * R, y = size / 2 + (s.cy + s.oy) * R;
        ctx.lineWidth = 4;
        ctx.strokeStyle = "rgba(0,0,0,0.75)";
        ctx.strokeText(v, x, y);
        ctx.fillStyle = "#fff";
        ctx.fillText(v, x, y);
      }
    }

    // Handles on both ends of every cut.
    ctx.font = `bold 12px system-ui, sans-serif`;
    cuts.forEach((cut, i) => {
      for (const ang of [cut.a, cut.b]) {
        const h = handlePos(ang);
        const x = size / 2 + h.x * R, y = size / 2 + h.y * R;
        ctx.beginPath();
        ctx.arc(x, y, HANDLE_PX, 0, TAU);
        ctx.fillStyle = i === selected ? "#5ad17a" : "#2a2e3a";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#e8e8ee";
        ctx.stroke();
        ctx.fillStyle = i === selected ? "#0b0d10" : "#e8e8ee";
        ctx.fillText(i + 1, x, y + 1);
      }
    });
  }

  // ---------- input ----------

  function hitHandle(p) {
    let best = null, bestD = (HANDLE_PX + 8) / R;
    cuts.forEach((cut, i) => {
      for (const end of ["a", "b"]) {
        const h = handlePos(cut[end]);
        const d = Math.hypot(h.x - p.x, h.y - p.y);
        if (d < bestD) { best = { cut: i, end }; bestD = d; }
      }
    });
    return best;
  }

  function nearestCut(p) {
    let best = -1, bestD = 18 / R;
    cuts.forEach((cut, i) => {
      const d = distToCut(cut, p);
      if (d < bestD) { best = i; bestD = d; }
    });
    return best;
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || done) return;
    const p = toUnit(e);
    const h = hitHandle(p);
    try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic or stale pointer */ }
    if (h) {
      remember();
      selected = h.cut;
      drag = { kind: "handle", ...h };
    } else {
      drag = { kind: "new", from: p, to: p };
    }
    draw();
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const p = toUnit(e);
    if (drag.kind === "handle") {
      cuts[drag.cut][drag.end] = Math.atan2(p.y, p.x);
      update();
    } else {
      drag.to = p;
      draw();
    }
  });

  function endDrag(e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.kind === "handle") { update(); return; }
    const p = toUnit(e);
    if (Math.hypot(p.x - d.from.x, p.y - d.from.y) < 0.12) {
      // A tap: pick the cut under the finger.
      const i = nearestCut(p);
      if (i >= 0) selected = i;
      update();
      return;
    }
    if (cuts.length >= puzzle.cuts) {
      update();
      statusEl.textContent = "No cuts left. Drag a handle to move a cut, or Undo.";
      return;
    }
    const ch = chordThrough(d.from, p);
    if (!ch) {
      update();
      statusEl.textContent = "That cut missed the pizza.";
      return;
    }
    remember();
    cuts.push(ch);
    selected = cuts.length - 1;
    update();
  }
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", () => { drag = null; draw(); });

  canvas.addEventListener("keydown", (e) => {
    if (done) return;
    const n = Number(e.key);
    if (n >= 1 && n <= cuts.length) { selected = n - 1; update(); e.preventDefault(); return; }
    if (e.key === "Enter") {
      if (cuts.length < puzzle.cuts) {
        remember();
        const a = (cuts.length * Math.PI) / puzzle.cuts + 0.3;
        cuts.push({ a, b: a + Math.PI });
        selected = cuts.length - 1;
        update();
      }
      e.preventDefault();
      return;
    }
    const cut = cuts[selected];
    if (!cut) return;
    const step = e.shiftKey ? 0.1 : 0.015;
    let moved = true;
    if (e.key === "ArrowLeft") { cut.a -= step; cut.b -= step; }
    else if (e.key === "ArrowRight") { cut.a += step; cut.b += step; }
    else if (e.key === "ArrowUp") { cut.a += step; cut.b -= step; }
    else if (e.key === "ArrowDown") { cut.a -= step; cut.b += step; }
    else if (e.key === "Delete" || e.key === "Backspace") {
      remember();
      cuts.splice(selected, 1);
      selected = cuts.length - 1;
    } else moved = false;
    if (moved) {
      // Keep the chord from collapsing to nothing.
      const span = ((cut.b - cut.a) % TAU + TAU) % TAU;
      if (span < 0.3) cut.b = cut.a + 0.3;
      if (span > TAU - 0.3) cut.b = cut.a - 0.3;
      e.preventDefault();
      update();
    }
  });

  // ---------- buttons ----------

  finalizeBtn.addEventListener("click", () => {
    if (done || !cuts.length || result.pieces !== puzzle.slices) return;
    done = { cuts: cuts.map((c) => ({ ...c })), pct: percent(result) };
    seen = { pct: done.pct };
    save("v2/done/" + seed, done);
    save("v2/seen/" + seed, seen);
    selected = -1;
    update();
  });
  undoBtn.addEventListener("click", () => {
    if (done || !history.length) return;
    cuts = JSON.parse(history.pop());
    selected = cuts.length - 1;
    update();
  });
  // Remove the cut that was last drawn, moved or picked (the highlighted one).
  removeBtn.addEventListener("click", () => {
    if (done || !cuts[selected]) return;
    remember();
    cuts.splice(selected, 1);
    selected = cuts.length - 1;
    update();
  });
  clearBtn.addEventListener("click", () => {
    if (done || !cuts.length) return;
    remember();
    cuts = [];
    selected = -1;
    update();
  });
  chefBtn.addEventListener("click", () => { showChef = !showChef; update(); });
  // Random mode only: unlock a finalized pizza to keep trying.
  editBtn.addEventListener("click", () => {
    if (!done || prefs.mode !== "random") return;
    done = null;
    save("v2/done/" + seed, null);
    history = [];
    selected = cuts.length - 1;
    shareBox.hidden = true;
    update();
  });
  // Return to the best position reached so far (Undo can return from it).
  topBtn.addEventListener("click", () => {
    if (done || !top) return;
    remember();
    cuts = top.cuts.map((c) => ({ ...c }));
    selected = cuts.length - 1;
    update();
  });
  newBtn.addEventListener("click", () => start(true));
  $("level").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.dataset.level === prefs.level) return;
    prefs.level = b.dataset.level;
    start();
  });
  $("mode").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.dataset.mode === prefs.mode) return;
    prefs.mode = b.dataset.mode;
    start();
  });

  function shareText() {
    const pct = done.pct;
    const fair = puzzle.total / puzzle.slices;
    const squares = [...result.values].sort((a, b) => b - a).map((v) => {
      const off = Math.abs(v - fair) / fair;
      return off <= 0.05 ? "🟩" : off <= 0.15 ? "🟨" : "🟥";
    }).join("");
    return [
      `Cut the Pizza 🍕 ${prefs.level === "hard" ? "Hard" : "Easy"} · ${prefs.mode === "daily" ? today() : "random"}`,
      `${puzzle.slices} slices · ${cuts.length} cuts`,
      `Score ${pct}%` + (chef ? ` · chef ${chef.percent}%` : ""),
      squares,
    ].join("\n");
  }

  shareBtn.addEventListener("click", async () => {
    const text = shareText();
    try {
      await navigator.clipboard.writeText(text);
      statusEl.textContent = "Result copied to the clipboard.";
      return;
    } catch { /* fall back below */ }
    shareBox.value = text;
    shareBox.hidden = false;
    shareBox.select();
    statusEl.textContent = "Copy your result from the box below.";
  });

  // ---------- legend ----------

  // Only the toppings on this pizza.
  function renderLegend() {
    const ul = $("legend");
    ul.innerHTML = "";
    for (const type of puzzle.types) legendItem(ul, type);
  }

  function legendItem(ul, type) {
    const t = TOPPINGS[type];
    const li = document.createElement("li");
    const c = document.createElement("canvas");
    const px = 26 * (window.devicePixelRatio || 1);
    c.width = c.height = px;
    const g = c.getContext("2d");
    g.setTransform(px / 2 / 0.09, 0, 0, px / 2 / 0.09, px / 2, px / 2);
    circle(g, 0, 0, 0.088, "#eab54f");
    drawTopping(g, type, 0, 0, type === 3 ? -0.6 : 0);
    li.append(c, `${t.name} `);
    const b = document.createElement("b");
    b.textContent = t.value;
    if (t.value < 0) { b.className = "neg"; li.title = "Negative: it lowers the slice's value"; }
    li.append(b);
    ul.appendChild(li);
  }

  new ResizeObserver(resize).observe(canvas);
  start();
  resize();
})();
