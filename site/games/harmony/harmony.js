(() => {
  const H = HarmonyGen;
  const PREFIX = "dtg.harmony.";
  const ACC_STEP = { "♯F": 8, "♯C": 5, "♯G": 9, "♭B": 4, "♭E": 7, "♭A": 5 };
  const BAR_SECONDS = 0.85;

  const $ = (id) => document.getElementById(id);
  const scoreEl = $("score"), statusEl = $("status"), paletteEl = $("palette");
  const timeEl = $("time"), bestEl = $("best"), newBtn = $("new"), playBtn = $("play");

  function load(k) { try { return JSON.parse(localStorage.getItem(PREFIX + k)); } catch { return null; } }
  function save(k, v) { try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); } catch { /* ignore */ } }

  function today() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function fmt(s) { return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }

  let prefs = load("prefs") || { mode: "daily", randomSeed: null };
  let puzzle, seed, chords, sel, history, elapsed, solved, timer;
  let barEls, slotEls, paletteBtns;

  // ---------- lifecycle ----------

  function start(newRandom = false) {
    stopPlayback();
    if (prefs.mode === "daily") {
      seed = `daily/${today()}`;
    } else {
      if (newRandom || !prefs.randomSeed) prefs.randomSeed = `random/${Date.now()}`;
      seed = prefs.randomSeed;
    }
    save("prefs", prefs);

    puzzle = H.generate(seed);
    const saved = load("game." + seed);
    chords = puzzle.given.slice();
    if (saved && Array.isArray(saved.chords)) {
      saved.chords.forEach((c, i) => {
        if (puzzle.given[i] == null && Number.isInteger(c) && c >= 0 && c < 7) chords[i] = c;
      });
    }
    elapsed = saved ? saved.elapsed || 0 : 0;
    solved = saved ? !!saved.solved : false;
    history = [];
    sel = firstOpen(0);

    build();
    syncControls();
    render();
    runTimer();
  }

  function persist() { save("game." + seed, { chords, elapsed, solved }); }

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
      if (puzzle.given[i] == null && chords[i] == null) return i;
    }
    for (let i = 0; i < n; i++) if (puzzle.given[i] == null) return i;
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

  function build() {
    const { n, key, melody } = puzzle;
    scoreEl.style.setProperty("--n", n);
    scoreEl.replaceChildren();

    const head = el("div", "staff");
    head.append(el("span", "clef", "𝄞"));
    key.sig.forEach((a, i) => {
      const acc = el("span", "acc", a[0]);
      acc.style.left = `${30 + i * 9}px`;
      acc.style.top = `${stepY(ACC_STEP[a])}px`;
      head.append(acc);
    });
    scoreEl.append(head);

    barEls = melody.map((p, i) => {
      const bar = el("div", "staff bar" + (i === n - 1 ? " last" : ""));
      const h = el("span", "head");
      h.style.top = `${stepY(key.letter + p - 2)}px`;
      bar.append(h);
      bar.dataset.i = i;
      scoreEl.append(bar);
      return bar;
    });

    scoreEl.append(el("div"));
    melody.forEach((p) => scoreEl.append(el("div", "notename", key.notes[H.mod7(p)])));

    scoreEl.append(el("div"));
    slotEls = melody.map((_, i) => {
      const b = el("button", "slot");
      b.dataset.i = i;
      b.append(el("span", "rn"), el("span", "cn"), el("span", "role"));
      if (puzzle.given[i] != null) b.classList.add("given");
      scoreEl.append(b);
      return b;
    });

    paletteEl.replaceChildren();
    paletteBtns = H.ROMAN.map((rn, c) => {
      const b = el("button", "f-" + H.FUNC[c]);
      b.dataset.c = c;
      b.append(el("span", "rn", rn), el("span", "cn", H.chordName(puzzle, c)), el("span", "tn"));
      b.title = `${rn}: ${H.chordName(puzzle, c)} (key ${c + 1})`;
      paletteEl.append(b);
      return b;
    });

    $("key").textContent = `${key.name} major`;
  }

  function buildFlow() {
    const flow = $("flow");
    const cls = { T: "t", PD: "pd", D: "d" };
    const span = (c) => `<span class="${cls[H.FUNC[c]]}">${H.ROMAN[c]}</span>`;
    flow.innerHTML = H.NEXT.map((to, c) =>
      `<span class="from">${span(c)}</span><span>→ ${c === 0 ? "anything" : to.map(span).join(", ")}</span>`).join("");
  }

  // ---------- rendering ----------

  function render() {
    const { n, key, melody } = puzzle;
    const chk = H.check(puzzle, chords);
    slotEls.forEach((s, i) => {
      const c = chords[i];
      const [rn, cn, role] = s.children;
      rn.textContent = c == null ? "?" : H.ROMAN[c];
      cn.textContent = c == null ? "" : H.chordName(puzzle, c);
      const r = c == null ? -1 : H.role(c, melody[i]);
      role.textContent = r < 0 ? "" : H.ROLE[r];
      s.className = "slot" + (puzzle.given[i] != null ? " given" : "") +
        (c != null ? " f-" + H.FUNC[c] : "") +
        (i === sel ? " sel" : "") +
        (chk.bars.has(i) ? " err" : "") +
        (chk.links.has(i) ? " link-err" : "");
      s.setAttribute("aria-label", `Bar ${i + 1}, melody ${key.notes[H.mod7(melody[i])]}: ` +
        (c == null ? "empty" : `${H.ROMAN[c]} ${H.chordName(puzzle, c)}`) + (puzzle.given[i] != null ? " (given)" : ""));
    });

    const m = H.mod7(melody[sel]);
    const editable = !solved && puzzle.given[sel] == null;
    paletteBtns.forEach((b, c) => {
      b.lastChild.innerHTML = H.tones(c).map((d) => d === m ? `<b>${key.notes[d]}</b>` : key.notes[d]).join(" ");
      b.disabled = !editable;
      b.setAttribute("aria-pressed", String(chords[sel] === c));
    });

    const filled = chords.filter((c) => c != null).length;
    if (!solved && filled === n && chk.messages.length === 0) win();
    scoreEl.classList.toggle("solved", solved);

    statusEl.classList.toggle("bad", !solved && chk.messages.length > 0);
    if (solved) statusEl.textContent = `Solved in ${fmt(elapsed)}! Press Play to hear it.`;
    else if (chk.messages.length) statusEl.textContent = chk.messages[0];
    else statusEl.textContent = `${filled} / ${n} bars harmonized.`;

    const best = load("best");
    bestEl.textContent = best ? fmt(best) : "–";
  }

  function win() {
    solved = true;
    clearInterval(timer);
    if (prefs.mode === "daily") {
      const best = load("best");
      if (!best || elapsed < best) save("best", elapsed);
    }
    persist();
    setTimeout(play, 300);
  }

  function syncControls() {
    for (const b of $("mode").children) b.setAttribute("aria-pressed", String(b.dataset.mode === prefs.mode));
    newBtn.hidden = prefs.mode !== "random";
  }

  // ---------- editing ----------

  function setChord(c) {
    if (solved || puzzle.given[sel] != null) return;
    if (chords[sel] === c) return;
    history.push(chords.slice());
    if (history.length > 200) history.shift();
    chords[sel] = c;
    if (c != null) preview(c, sel);
    persist();
    if (c != null) {
      const next = firstOpen(sel + 1);
      if (chords[next] == null) sel = next;
    }
    render();
  }

  function select(i) {
    sel = Math.max(0, Math.min(puzzle.n - 1, i));
    render();
  }

  scoreEl.addEventListener("click", (e) => {
    const t = e.target.closest("[data-i]");
    if (!t) return;
    const i = Number(t.dataset.i);
    if (t.classList.contains("bar")) { previewNote(i); return; }
    select(i);
    if (puzzle.given[i] != null || solved) { if (chords[i] != null) preview(chords[i], i); }
  });

  paletteEl.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b) setChord(Number(b.dataset.c));
  });

  $("erase").addEventListener("click", () => setChord(null));
  $("undo").addEventListener("click", () => {
    if (solved || !history.length) return;
    chords = history.pop();
    persist();
    render();
  });
  $("clear").addEventListener("click", () => {
    if (solved || chords.every((c, i) => c === puzzle.given[i])) return;
    history.push(chords.slice());
    chords = puzzle.given.slice();
    sel = firstOpen(0);
    persist();
    render();
  });
  newBtn.addEventListener("click", () => start(true));
  playBtn.addEventListener("click", () => (playing ? stopPlayback() : play()));

  $("mode").addEventListener("click", (e) => {
    const m = e.target.dataset.mode;
    if (!m || m === prefs.mode) return;
    persist();
    prefs.mode = m;
    start();
  });

  document.addEventListener("keydown", (e) => {
    if (e.altKey) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); $("undo").click(); return; }
    if (e.ctrlKey || e.metaKey) return;
    if (e.key === "ArrowLeft") { e.preventDefault(); select(sel - 1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); select(sel + 1); }
    else if (/^[1-7]$/.test(e.key)) setChord(Number(e.key) - 1);
    else if (e.key === "Backspace" || e.key === "Delete" || e.key === "0") { e.preventDefault(); setChord(null); }
    else if (e.key.toLowerCase() === "p") playBtn.click();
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

  function soundBar(i, c, t, dur) {
    const out = [tone(H.melodyMidi(puzzle.key, puzzle.melody[i]) + 12, t, dur, "triangle", 0.28)];
    if (c != null) {
      const [bass, ...triad] = H.chordMidi(puzzle.key, c);
      out.push(tone(bass, t, dur, "sine", 0.32));
      for (const m of triad) out.push(tone(m, t, dur, "triangle", 0.09));
    }
    return out;
  }

  function preview(c, i) {
    if (playing || !audio()) return;
    soundBar(i, c, ctx.currentTime + 0.01, 0.7);
  }

  function previewNote(i) {
    if (playing || !audio()) return;
    tone(H.melodyMidi(puzzle.key, puzzle.melody[i]) + 12, ctx.currentTime + 0.01, 0.6, "triangle", 0.3);
  }

  function play() {
    stopPlayback();
    if (!audio()) { statusEl.textContent = "Audio isn't available in this browser."; return; }
    const t0 = ctx.currentTime + 0.05;
    const oscs = [], timers = [];
    puzzle.melody.forEach((_, i) => {
      const last = i === puzzle.n - 1;
      oscs.push(...soundBar(i, chords[i], t0 + i * BAR_SECONDS, last ? BAR_SECONDS * 2.2 : BAR_SECONDS * 1.05));
      timers.push(setTimeout(() => highlight(i), (0.05 + i * BAR_SECONDS) * 1000));
    });
    timers.push(setTimeout(stopPlayback, (0.05 + (puzzle.n + 1.2) * BAR_SECONDS) * 1000));
    playing = { oscs, timers };
    playBtn.textContent = "■ Stop";
  }

  function highlight(i) { barEls.forEach((b, j) => b.classList.toggle("playing", i === j)); }

  function stopPlayback() {
    if (!playing) return;
    playing.timers.forEach(clearTimeout);
    const now = ctx.currentTime;
    playing.oscs.forEach((o) => { try { o.stop(now + 0.05); } catch { /* already stopped */ } });
    playing = null;
    highlight(-1);
    playBtn.textContent = "▶ Play";
  }

  buildFlow();
  start();
})();
