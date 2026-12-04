(() => {
  const H = HarmonyGen;
  const PREFIX = "dtg.harmony.";
  const LEVELS = ["easy", "medium", "hard"];
  // Key-signature accidentals: staff step on the treble staff (bass is 2 lower).
  const ACC_STEP = { "♯F": 8, "♯C": 5, "♯G": 9, "♭B": 4, "♭E": 7, "♭A": 5 };
  const BAR_SECONDS = 0.85;
  const SQUARE = { T: "🟩", PD: "🟨", D: "🟥" };

  const $ = (id) => document.getElementById(id);
  const scoreEl = $("score"), statusEl = $("status"), paletteEl = $("palette"), invsEl = $("invs");
  const hintEl = $("hintbox"), timeEl = $("time"), bestEl = $("best");
  const newBtn = $("new"), playBtn = $("play"), shareBtn = $("share");

  function load(k) { try { return JSON.parse(localStorage.getItem(PREFIX + k)); } catch { return null; } }
  function save(k, v) { try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); } catch { /* ignore */ } }

  function today() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function fmt(s) { return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }

  let prefs = load("prefs");
  if (!prefs || typeof prefs !== "object") prefs = {};
  if (!LEVELS.includes(prefs.level)) prefs.level = "medium";
  if (prefs.mode !== "random") prefs.mode = "daily";
  if (!prefs.randomSeeds || typeof prefs.randomSeeds !== "object") prefs.randomSeeds = {};

  let puzzle, L, codes, seed, entries, sel, history, elapsed, solved, hints, timer, perRow;
  let barEls, bassEls, slotEls, paletteBtns, invBtns;

  const gameKey = () => `game.${prefs.level}.${seed}`;
  const isGiven = (i) => !!(puzzle.clues[i] && puzzle.clues[i].type === "chord");

  // ---------- lifecycle ----------

  function start(newRandom = false) {
    stopPlayback();
    const lv = prefs.level;
    if (prefs.mode === "daily") {
      seed = `daily/${today()}`;
    } else {
      if (newRandom || !prefs.randomSeeds[lv]) prefs.randomSeeds[lv] = `random/${Date.now()}`;
      seed = prefs.randomSeeds[lv];
    }
    save("prefs", prefs);

    puzzle = H.generate(seed, lv);
    L = H.LEVELS[lv];
    codes = new Set(H.codesFor(L));
    entries = puzzle.clues.map((c) => (c && c.type === "chord" ? c.code : null));
    const saved = load(gameKey());
    if (saved && Array.isArray(saved.entries)) {
      saved.entries.forEach((c, i) => { if (!isGiven(i) && codes.has(c)) entries[i] = c; });
    }
    elapsed = saved ? saved.elapsed || 0 : 0;
    solved = saved ? !!saved.solved : false;
    hints = saved ? saved.hints || 0 : 0;
    history = [];
    sel = firstOpen(0);
    hintEl.hidden = true;

    perRow = null;
    build();
    buildRules();
    syncControls();
    render();
    runTimer();
  }

  function persist() { save(gameKey(), { entries, elapsed, solved, hints }); }

  function runTimer() {
    clearInterval(timer);
    timeEl.textContent = fmt(elapsed);
    if (solved) return;
    timer = setInterval(() => {
      if (document.hidden) return;
      elapsed++;
      timeEl.textContent = fmt(elapsed);
      if (elapsed % 5 === 0) persist();
    }, 1000);
  }

  function firstOpen(from) {
    const n = puzzle.n;
    for (let k = 0; k < n; k++) {
      const i = (from + k) % n;
      if (!isGiven(i) && entries[i] == null) return i;
    }
    for (let i = 0; i < n; i++) if (!isGiven(i)) return i;
    return 0;
  }

  // ---------- building ----------

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  const stepY = (s) => 62 - 6 * s;
  const trebleStep = (pos) => puzzle.key.letter + pos - 2;
  const bassStep = (pos) => puzzle.key.letter + pos + 3;

  function romanHTML(code) {
    const [up, down] = H.figures(code);
    const fig = !up ? "" : down ? `<span class="fig"><span>${up}</span><span>${down}</span></span>` : `<sup class="fig1">${up}</sup>`;
    return H.roman(puzzle.key, H.chordOf(code)) + fig;
  }

  // Bars per row: everything on one row unless bars would get too narrow.
  function computePerRow() {
    const n = puzzle.n;
    const narrow = window.innerWidth <= 420; // matches the CSS media query
    const avail = Math.max(200, scoreEl.clientWidth - (narrow ? 8 + 54 : 16 + 62));
    const minBar = L.inversions ? 42 : 32;
    const rows = Math.max(1, Math.ceil((n * minBar) / avail));
    return Math.ceil(n / rows);
  }

  function clefHead(bass) {
    const head = el("div", "staff");
    head.append(el("span", bass ? "clef f" : "clef", bass ? "𝄢" : "𝄞"));
    puzzle.key.sig.forEach((a, i) => {
      const acc = el("span", "acc", a[0]);
      acc.style.left = `${32 + i * 8}px`;
      acc.style.top = `${stepY(ACC_STEP[a] - (bass ? 2 : 0))}px`;
      head.append(acc);
    });
    return head;
  }

  function noteHead(parent, step, acc, cls) {
    const h = el("span", "head" + (cls ? " " + cls : ""));
    h.style.top = `${stepY(step)}px`;
    parent.append(h);
    if (acc) {
      const a = el("span", "nacc", acc);
      a.style.top = `${stepY(step)}px`;
      parent.append(a);
    }
  }

  function build() {
    const { n, key, melody } = puzzle;
    perRow = computePerRow();
    scoreEl.replaceChildren();
    barEls = []; bassEls = []; slotEls = [];

    for (let from = 0; from < n; from += perRow) {
      const idx = [];
      for (let i = from; i < Math.min(n, from + perRow); i++) idx.push(i);
      const sys = el("div", "system");
      sys.style.setProperty("--bars", idx.length);

      sys.append(clefHead(false));
      for (const i of idx) {
        const bar = el("div", "staff bar" + (i === n - 1 ? " last" : ""));
        bar.dataset.bar = i;
        const deg = H.mod7(melody[i]);
        noteHead(bar, trebleStep(melody[i]), H.accidental(key, deg, key.pcs[deg]));
        sys.append(bar);
        barEls[i] = bar;
      }
      sys.append(el("div"));
      for (const i of idx) sys.append(el("div", "notename", key.notes[H.mod7(melody[i])]));
      sys.append(clefHead(true));
      for (const i of idx) {
        const bar = el("div", "staff bar bass" + (i === n - 1 ? " last" : ""));
        sys.append(bar);
        bassEls[i] = bar;
      }
      sys.append(el("div"));
      for (const i of idx) {
        const b = el("button", "slot");
        b.dataset.i = i;
        sys.append(b);
        slotEls[i] = b;
      }
      scoreEl.append(sys);
    }

    const nChords = L.sevenths ? 9 : 7;
    paletteEl.style.setProperty("--chords", nChords);
    paletteEl.replaceChildren();
    paletteBtns = [];
    for (let c = 0; c < nChords; c++) {
      const b = el("button", "f-" + H.func(c));
      b.dataset.c = c;
      const rn = el("span", "rn");
      rn.innerHTML = romanHTML(c * 4);
      b.append(rn, el("span", "cn", H.chordName(key, c * 4)), el("span", "tn"));
      b.title = `${H.label(key, c * 4)}: ${H.chordName(key, c * 4)} (key ${c + 1})`;
      paletteEl.append(b);
      paletteBtns.push(b);
    }

    invsEl.hidden = !L.inversions;
    invsEl.replaceChildren();
    invBtns = [0, 1, 2, 3].map((inv) => {
      const b = el("button");
      b.dataset.inv = inv;
      b.append(el("span", "rn"), el("span", "sub"));
      b.title = `${H.INV_NAME[inv]} (key ${"QWER"[inv]})`;
      invsEl.append(b);
      return b;
    });

    $("key").textContent = `${key.name} ${key.mode}`;
    $("cadence").textContent = H.CADENCES[puzzle.cadence].name;
  }

  function buildRules() {
    const key = puzzle.key, R = (c) => H.roman(key, c);
    const cls = (c) => `c-${H.func(c)}`;
    const span = (c) => `<span class="${cls(c)}">${R(c)}</span>`;
    const flow = H.NEXT.map((to, c) =>
      `<span class="from">${span(c)}</span><span>→ ${c === 0 ? "anything" : to.map(span).join(", ")}</span>`).join("");
    const V = L.sevenths ? `${R(4)} or ${R(4)}⁷` : R(4);
    const cad = {
      authentic: `the authentic cadence <b>${V} → ${R(0)}</b>`,
      plagal: `the plagal cadence <b>${R(3)} → ${R(0)}</b>`,
      half: `a half cadence: the last chord is <b>${R(4)}</b>`,
      deceptive: `the deceptive cadence <b>${V} → ${R(5)}</b>`,
    }[puzzle.cadence];
    const items = [
      `Each chord must <b>contain the melody note</b> of its bar.`,
      `Start on <b>${R(0)}</b>. This puzzle ends with ${cad}${L.inversions ? ", in root position" : ""}.`,
      `Chords move along the flow chart (never the same chord twice in a row):<div class="flow">${flow}</div>`,
    ];
    if (L.parallels) {
      items.push(`<b>No consecutive octaves or fifths</b> between melody and bass: if the melody is an octave
        (or a perfect 5th) above the bass in one bar, it can't be again in the next bar while both voices move.
        ${L.inversions ? "The bass is the chord note you choose." : "The bass plays each chord's root."}`);
    }
    if (L.inversions) {
      items.push(`<b>Bass and inversions.</b> The bass can be any chord note: root position, ⁶ (3rd in the bass),
        ⁶₄ (5th), and for 7th chords ⁷ ⁶₅ ⁴₃ ⁴₂.
        <ul>
          <li>${R(6)} ${key.mode === "minor" ? `and ${R(1)} are` : "is"} only used in first inversion (⁶).</li>
          <li>Second inversion (⁶₄) is only the cadential ${R(0)}⁶₄, followed by ${R(4)} in root position.</li>
          <li>The bass moves by step (or stays) into and out of an inverted chord.</li>
          <li>An inverted chord can't have its bass note in the melody too.</li>
        </ul>`);
      items.push(`<b>7th chords</b> (${R(4)}⁷, ${R(1)}⁷): the 7th must be in the melody or the bass,
        and it falls by step in the next bar.`);
    }
    if (L.clues.length) {
      items.push(`Clues: ${L.clues.includes("func") ? `a coloured <b class="c-T">T</b> / <b class="c-PD">PD</b> / <b class="c-D">D</b> gives the bar's function` : ""}${L.clues.includes("bass") ? `; a white note on the bass staff is the bass` : ""}.`);
    }
    $("rules").innerHTML = `<h2>Rules</h2><ol>${items.map((x) => `<li>${x}</li>`).join("")}</ol>`;
  }

  // ---------- rendering ----------

  function render() {
    const { n, key, melody, clues } = puzzle;
    const chk = H.check(puzzle, entries);

    const line = H.bassLine(puzzle, entries);
    bassEls.forEach((bar, i) => {
      bar.replaceChildren();
      const b = line[i];
      if (!b) return;
      const fixed = clues[i] && (clues[i].type === "bass" || clues[i].type === "chord");
      noteHead(bar, bassStep(b.pos), H.accidental(key, b.deg, b.pc), fixed ? "" : "user");
    });

    slotEls.forEach((s, i) => {
      const code = entries[i], clue = clues[i];
      let f = null;
      if (code != null) {
        f = H.func(H.chordOf(code));
        const r = H.role(key, H.chordOf(code), melody[i]);
        s.innerHTML = `<span class="rn">${romanHTML(code)}</span><span class="cn">${H.chordName(key, code)}</span>` +
          `<span class="sub">♪ ${r >= 0 ? H.MEMBER[r] : "–"}</span>`;
      } else if (clue && clue.type === "func") {
        f = clue.f;
        s.innerHTML = `<span class="rn">?</span><span class="clue c-${f}">${f}</span>`;
      } else if (clue && clue.type === "bass") {
        s.innerHTML = `<span class="rn">?</span><span class="sub">bass ${H.noteName(key, clue.deg, clue.pc)}</span>`;
      } else {
        s.innerHTML = `<span class="rn">?</span>`;
      }
      if (clue && clue.type === "func") f = clue.f;
      s.className = "slot" + (isGiven(i) ? " given" : "") + (f ? " f-" + f : "") +
        (i === sel && !solved ? " sel" : "") + (chk.bars.has(i) ? " err" : "") + (chk.links.has(i) ? " link-err" : "");
      s.setAttribute("aria-label", `Bar ${i + 1}, melody ${key.notes[H.mod7(melody[i])]}: ` +
        (code == null ? "empty" : `${H.label(key, code)} ${H.chordName(key, code)}`) + (isGiven(i) ? " (given)" : ""));
    });

    const m = H.mod7(melody[sel]), mpc = key.pcs[m];
    const editable = !solved && !isGiven(sel);
    const cur = entries[sel];
    paletteBtns.forEach((b, c) => {
      b.lastChild.innerHTML = H.members(key, c)
        .map((x) => { const nm = H.noteName(key, x.deg, x.pc); return x.deg === m && x.pc === mpc ? `<b>${nm}</b>` : nm; })
        .join(" ");
      b.disabled = !editable;
      b.setAttribute("aria-pressed", String(cur != null && H.chordOf(cur) === c));
    });

    if (L.inversions) {
      const c = cur == null ? null : H.chordOf(cur);
      invBtns.forEach((b, inv) => {
        const ok = c != null && inv < H.size(c);
        const code = ok ? c * 4 + inv : (H.isSeventh(c ?? 0) ? 7 * 4 : 0) + inv;
        const [rn, sub] = b.children;
        if (ok) {
          const [up, down] = H.figures(code);
          rn.innerHTML = !up ? "root" : down ? `<span class="fig" style="font-size:0.8em"><span>${up}</span><span>${down}</span></span>` : up;
          const mem = H.members(key, c)[inv];
          sub.textContent = `bass ${H.noteName(key, mem.deg, mem.pc)}`;
        } else {
          rn.textContent = ["root", "⁶", "⁶₄", "⁴₂"][inv];
          sub.textContent = ["", "1st inv.", "2nd inv.", "3rd inv."][inv] || "";
        }
        b.disabled = !editable || !ok;
        b.setAttribute("aria-pressed", String(ok && H.invOf(cur) === inv));
      });
    }

    const filled = entries.filter((c) => c != null).length;
    if (!solved && filled === n && chk.messages.length === 0) win();
    scoreEl.classList.toggle("solved", solved);

    statusEl.classList.toggle("bad", !solved && chk.messages.length > 0);
    if (solved) statusEl.textContent = `Solved in ${fmt(elapsed)}${hints ? ` with ${hints} hint${hints > 1 ? "s" : ""}` : ""}! Press Play to hear it.`;
    else if (chk.messages.length) statusEl.textContent = chk.messages[0];
    else statusEl.textContent = `${filled} / ${n} bars harmonized.`;

    shareBtn.hidden = !solved;
    const best = load("best." + prefs.level);
    bestEl.textContent = best ? fmt(best) : "–";
  }

  function win() {
    solved = true;
    clearInterval(timer);
    if (prefs.mode === "daily") {
      const best = load("best." + prefs.level);
      if (!best || elapsed < best) save("best." + prefs.level, elapsed);
    }
    persist();
    setTimeout(play, 300);
  }

  function syncControls() {
    for (const b of $("mode").children) b.setAttribute("aria-pressed", String(b.dataset.mode === prefs.mode));
    for (const b of $("level").children) b.setAttribute("aria-pressed", String(b.dataset.level === prefs.level));
    newBtn.hidden = prefs.mode !== "random";
  }

  // ---------- editing ----------

  function edit(code) {
    if (solved || isGiven(sel) || entries[sel] === code) return false;
    history.push(entries.slice());
    if (history.length > 200) history.shift();
    entries[sel] = code;
    persist();
    return true;
  }

  function setChord(c) {
    if (c >= paletteBtns.length) return;
    const cur = entries[sel];
    const inv = cur != null && H.invOf(cur) < H.size(c) ? H.invOf(cur) : 0;
    if (!edit(c * 4 + inv)) return;
    preview(sel);
    // On Hard you usually pick the bass next, so stay on the bar.
    if (!L.inversions) {
      const next = firstOpen(sel + 1);
      if (entries[next] == null) sel = next;
    }
    render();
  }

  function setInv(inv) {
    const cur = entries[sel];
    if (!L.inversions || cur == null || inv >= H.size(H.chordOf(cur))) return;
    if (!edit(H.chordOf(cur) * 4 + inv)) return;
    preview(sel);
    render();
  }

  function erase() { if (edit(null)) render(); }

  function select(i) {
    sel = Math.max(0, Math.min(puzzle.n - 1, i));
    render();
  }

  function showHint() {
    if (solved) return;
    const h = H.hint(puzzle, entries, sel);
    if (!h) return;
    hints++;
    persist();
    hintEl.textContent = `💡 ${h.text}`;
    hintEl.hidden = false;
    select(h.bar);
    const s = slotEls[h.bar];
    s.classList.remove("hinted");
    void s.offsetWidth;
    s.classList.add("hinted");
    setTimeout(() => s.classList.remove("hinted"), 2800);
  }

  function shareText() {
    const lv = prefs.level[0].toUpperCase() + prefs.level.slice(1);
    const head = `Harmonize · ${lv} · ${prefs.mode === "daily" ? today() : "random"}`;
    const stats = `${puzzle.key.name} ${puzzle.key.mode} · ⏱ ${fmt(elapsed)} · 💡 ${hints}`;
    const sq = entries.map((c) => SQUARE[H.func(H.chordOf(c))]);
    const rows = [];
    for (let i = 0; i < sq.length; i += 6) rows.push(sq.slice(i, i + 6).join(""));
    return [head, stats, ...rows].join("\n");
  }

  async function share() {
    const text = shareText();
    try {
      await navigator.clipboard.writeText(text);
      statusEl.textContent = "Result copied to the clipboard.";
      return;
    } catch { /* fall back below */ }
    const ta = el("textarea");
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { /* ignore */ }
    ta.remove();
    if (ok) statusEl.textContent = "Result copied to the clipboard.";
    else { hintEl.textContent = text; hintEl.hidden = false; statusEl.textContent = "Copy your result from the box below."; }
  }

  scoreEl.addEventListener("click", (e) => {
    const t = e.target.closest("[data-i], [data-bar]");
    if (!t) return;
    if (t.dataset.bar != null) { previewNote(Number(t.dataset.bar)); return; }
    const i = Number(t.dataset.i);
    select(i);
    if ((isGiven(i) || solved) && entries[i] != null) preview(i);
  });

  paletteEl.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b) setChord(Number(b.dataset.c));
  });
  invsEl.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b) setInv(Number(b.dataset.inv));
  });

  $("erase").addEventListener("click", erase);
  $("hint").addEventListener("click", showHint);
  $("undo").addEventListener("click", () => {
    if (solved || !history.length) return;
    entries = history.pop();
    persist();
    render();
  });
  $("clear").addEventListener("click", () => {
    if (solved || entries.every((c, i) => isGiven(i) || c == null)) return;
    history.push(entries.slice());
    entries = entries.map((c, i) => (isGiven(i) ? c : null));
    sel = firstOpen(0);
    hintEl.hidden = true;
    persist();
    render();
  });
  newBtn.addEventListener("click", () => start(true));
  shareBtn.addEventListener("click", share);
  playBtn.addEventListener("click", () => (playing ? stopPlayback() : play()));

  $("mode").addEventListener("click", (e) => {
    const m = e.target.dataset.mode;
    if (!m || m === prefs.mode) return;
    persist();
    prefs.mode = m;
    start();
  });
  $("level").addEventListener("click", (e) => {
    const lv = e.target.dataset.level;
    if (!lv || lv === prefs.level) return;
    persist();
    prefs.level = lv;
    start();
  });

  document.addEventListener("keydown", (e) => {
    if (e.altKey) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); $("undo").click(); return; }
    if (e.ctrlKey || e.metaKey) return;
    if (e.key === "ArrowLeft") { e.preventDefault(); select(sel - 1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); select(sel + 1); }
    else if (/^[1-9]$/.test(e.key)) setChord(Number(e.key) - 1);
    else if ("qwer".includes(k) && k.length === 1) setInv("qwer".indexOf(k));
    else if (e.key === "Backspace" || e.key === "Delete" || e.key === "0") { e.preventDefault(); erase(); }
    else if (k === "h") showHint();
    else if (k === "p") playBtn.click();
  });

  window.addEventListener("resize", () => {
    if (puzzle && computePerRow() !== perRow) { build(); render(); }
  });
  window.addEventListener("pagehide", () => persist());

  // ---------- audio ----------

  let ctx = null, master = null, playing = null;

  function audio() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp).connect(ctx.destination);
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

  function tone(midi, t, dur, type, vol) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.value = hz(midi);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(vol * 0.5, t + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }

  function soundBar(i, line, t, dur) {
    const key = puzzle.key, code = entries[i];
    const out = [tone(H.melodyMidi(key, puzzle.melody[i]) + 12, t, dur, "triangle", 0.26)];
    const b = line[i];
    if (b) {
      const bass = H.bassMidi(key, b.pos, b.pc);
      out.push(tone(bass, t, dur, "sine", 0.34));
      if (code != null) for (const m of H.innerMidi(key, code, bass)) out.push(tone(m, t, dur, "triangle", 0.08));
    }
    return out;
  }

  function preview(i) {
    if (playing || !audio()) return;
    soundBar(i, H.bassLine(puzzle, entries), ctx.currentTime + 0.01, 0.7);
  }

  function previewNote(i) {
    if (playing || !audio()) return;
    tone(H.melodyMidi(puzzle.key, puzzle.melody[i]) + 12, ctx.currentTime + 0.01, 0.6, "triangle", 0.3);
  }

  function play() {
    stopPlayback();
    if (!audio()) { statusEl.textContent = "Audio isn't available in this browser."; return; }
    const line = H.bassLine(puzzle, entries);
    const t0 = ctx.currentTime + 0.05;
    const oscs = [], timers = [];
    puzzle.melody.forEach((_, i) => {
      const last = i === puzzle.n - 1;
      oscs.push(...soundBar(i, line, t0 + i * BAR_SECONDS, last ? BAR_SECONDS * 2.2 : BAR_SECONDS * 1.05));
      timers.push(setTimeout(() => highlight(i), (0.05 + i * BAR_SECONDS) * 1000));
    });
    timers.push(setTimeout(stopPlayback, (0.05 + (puzzle.n + 1.2) * BAR_SECONDS) * 1000));
    playing = { oscs, timers };
    playBtn.textContent = "■ Stop";
  }

  function highlight(i) {
    barEls.forEach((b, j) => b.classList.toggle("playing", i === j));
    bassEls.forEach((b, j) => b.classList.toggle("playing", i === j));
  }

  function stopPlayback() {
    if (!playing) return;
    playing.timers.forEach(clearTimeout);
    const now = ctx.currentTime;
    playing.oscs.forEach((o) => { try { o.stop(now + 0.05); } catch { /* already stopped */ } });
    playing = null;
    highlight(-1);
    playBtn.textContent = "▶ Play";
  }

  start();
})();
