// Harmonize: music data, rules, solver, hints and puzzle generator.
// Usable in the browser (global HarmonyGen) and in Node (require).
//
// A puzzle is a melody (one note per bar) in a major or minor key. The player
// writes one chord per bar, and on Hard also chooses which chord note is in
// the bass (the inversion). Every rule looks at one bar or at two
// neighbouring bars, so the solver is a simple pass along the bars.
//
// Entries are integer codes: chord * 4 + inversion (0 root, 1 first,
// 2 second, 3 third). Chords: 0..6 are the diatonic triads, 7 is V7, 8 is ii7.
var HarmonyGen = (() => {
  const LEVELS = {
    easy: {
      n: 6, minor: false, parallels: false, inversions: false, sevenths: false,
      cadences: ["authentic"], clues: [],
    },
    medium: {
      n: 8, minor: true, parallels: true, inversions: false, sevenths: false,
      cadences: ["authentic", "plagal", "half"], clues: ["func"],
    },
    hard: {
      n: 12, minor: true, parallels: true, inversions: true, sevenths: true,
      cadences: ["authentic", "plagal", "half", "deceptive"], clues: ["func", "bass"],
    },
  };

  const ROOT = [0, 1, 2, 3, 4, 5, 6, 4, 1];
  const FUNC_OF_DEG = ["T", "PD", "T", "PD", "D", "T", "D"];
  const FUNC_NAME = { T: "tonic", PD: "pre-dominant", D: "dominant" };
  // Where a chord may go next, by root degree (after Kostka & Payne's chord
  // flow chart, plus plagal IV -> I and deceptive V -> vi).
  const NEXT = [
    [1, 2, 3, 4, 5, 6], // I    -> anything
    [4, 6],             // ii   -> V, vii°
    [3, 5],             // iii  -> IV, vi
    [0, 1, 4, 6],       // IV   -> I, ii, V, vii°
    [0, 5],             // V    -> I, vi
    [1, 3],             // vi   -> ii, IV
    [0],                // vii° -> I
  ];
  const ROMAN = {
    major: ["I", "ii", "iii", "IV", "V", "vi", "vii°", "V", "ii"],
    minor: ["i", "ii°", "III", "iv", "V", "VI", "vii°", "V", "iiø"],
  };
  const QUALITY = {
    major: ["", "m", "m", "", "", "m", "°", "7", "m7"],
    minor: ["m", "°", "", "m", "", "", "°", "7", "ø7"],
  };
  // Figured-bass figures per inversion, as [upper, lower].
  const FIG_TRIAD = [[], ["6"], ["6", "4"]];
  const FIG_SEVENTH = [["7"], ["6", "5"], ["4", "3"], ["4", "2"]];
  const SUP = { 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷" };
  const SUB = { 2: "₂", 3: "₃", 4: "₄", 5: "₅", 6: "₆", 7: "₇" };
  const MEMBER = ["root", "3rd", "5th", "7th"];
  const INV_NAME = ["root position", "first inversion", "second inversion", "third inversion"];

  const CADENCES = {
    authentic: { name: "Authentic cadence", short: "V → I" },
    plagal: { name: "Plagal cadence", short: "IV → I" },
    half: { name: "Half cadence", short: "… → V" },
    deceptive: { name: "Deceptive cadence", short: "V → vi" },
  };

  const MAJOR_PCS = [0, 2, 4, 5, 7, 9, 11];
  const MINOR_PCS = [0, 2, 3, 5, 7, 8, 11]; // harmonic minor: raised 7th
  // Keys up to three sharps / flats. letter = tonic's letter (C=0 ... B=6),
  // for staff placement. Minor keys spell the raised 7th; nat7 is the
  // natural 7th, used only by III.
  const KEYS = [
    { name: "C", mode: "major", notes: ["C", "D", "E", "F", "G", "A", "B"], letter: 0, tonicPc: 0, sig: [] },
    { name: "G", mode: "major", notes: ["G", "A", "B", "C", "D", "E", "F♯"], letter: 4, tonicPc: 7, sig: ["♯F"] },
    { name: "D", mode: "major", notes: ["D", "E", "F♯", "G", "A", "B", "C♯"], letter: 1, tonicPc: 2, sig: ["♯F", "♯C"] },
    { name: "A", mode: "major", notes: ["A", "B", "C♯", "D", "E", "F♯", "G♯"], letter: 5, tonicPc: 9, sig: ["♯F", "♯C", "♯G"] },
    { name: "F", mode: "major", notes: ["F", "G", "A", "B♭", "C", "D", "E"], letter: 3, tonicPc: 5, sig: ["♭B"] },
    { name: "B♭", mode: "major", notes: ["B♭", "C", "D", "E♭", "F", "G", "A"], letter: 6, tonicPc: 10, sig: ["♭B", "♭E"] },
    { name: "E♭", mode: "major", notes: ["E♭", "F", "G", "A♭", "B♭", "C", "D"], letter: 2, tonicPc: 3, sig: ["♭B", "♭E", "♭A"] },
  ];
  const MINOR_KEYS = [
    { name: "A", mode: "minor", notes: ["A", "B", "C", "D", "E", "F", "G♯"], nat7: "G", ltAcc: "♯", letter: 5, tonicPc: 9, sig: [] },
    { name: "E", mode: "minor", notes: ["E", "F♯", "G", "A", "B", "C", "D♯"], nat7: "D", ltAcc: "♯", letter: 2, tonicPc: 4, sig: ["♯F"] },
    { name: "B", mode: "minor", notes: ["B", "C♯", "D", "E", "F♯", "G", "A♯"], nat7: "A", ltAcc: "♯", letter: 6, tonicPc: 11, sig: ["♯F", "♯C"] },
    { name: "D", mode: "minor", notes: ["D", "E", "F", "G", "A", "B♭", "C♯"], nat7: "C", ltAcc: "♯", letter: 1, tonicPc: 2, sig: ["♭B"] },
    { name: "G", mode: "minor", notes: ["G", "A", "B♭", "C", "D", "E♭", "F♯"], nat7: "F", ltAcc: "♯", letter: 4, tonicPc: 7, sig: ["♭B", "♭E"] },
    { name: "C", mode: "minor", notes: ["C", "D", "E♭", "F", "G", "A♭", "B"], nat7: "B♭", ltAcc: "♮", letter: 0, tonicPc: 0, sig: ["♭B", "♭E", "♭A"] },
  ];
  for (const k of KEYS) k.pcs = MAJOR_PCS;
  for (const k of MINOR_KEYS) k.pcs = MINOR_PCS;

  const mod7 = (x) => ((x % 7) + 7) % 7;
  const chordOf = (code) => code >> 2;
  const invOf = (code) => code & 3;
  const isSeventh = (c) => c >= 7;
  const size = (c) => (isSeventh(c) ? 4 : 3);
  const func = (c) => FUNC_OF_DEG[ROOT[c]];

  // ----- pitch helpers -----

  // The notes of chord c: [{ deg, pc }] from the root up (pc relative to tonic).
  function members(key, c) {
    const out = [];
    for (let k = 0; k < size(c); k++) {
      const deg = mod7(ROOT[c] + 2 * k);
      let pc = key.pcs[deg];
      if (key.mode === "minor" && c === 2 && deg === 6) pc = 10; // III uses the natural 7th
      out.push({ deg, pc });
    }
    return out;
  }

  const melodyPc = (key, p) => key.pcs[mod7(p)];

  function noteName(key, deg, pc) {
    return key.mode === "minor" && deg === 6 && pc === 10 ? key.nat7 : key.notes[deg];
  }

  // Accidental to draw on the staff for a note outside the key signature.
  function accidental(key, deg, pc) {
    return key.mode === "minor" && deg === 6 && pc === 11 ? key.ltAcc : "";
  }

  // Which member of chord c the melody position p is, or -1.
  function role(key, c, p) {
    const deg = mod7(p), pc = melodyPc(key, p);
    return members(key, c).findIndex((m) => m.deg === deg && m.pc === pc);
  }

  function bassOf(key, code) { return members(key, chordOf(code))[invOf(code)]; }

  // ----- names -----

  function roman(key, c) { return ROMAN[key.mode][c]; }

  function figures(code) {
    const c = chordOf(code), inv = invOf(code);
    return (isSeventh(c) ? FIG_SEVENTH : FIG_TRIAD)[inv];
  }

  // Plain-text label like "V⁶₅" or "I⁶₄".
  function label(key, code) {
    const f = figures(code);
    return roman(key, chordOf(code)) + (f[0] ? SUP[f[0]] : "") + (f[1] ? SUB[f[1]] : "");
  }

  // Letter name like "E7/G♯".
  function chordName(key, code) {
    const c = chordOf(code), inv = invOf(code), ms = members(key, c);
    const base = noteName(key, ms[0].deg, ms[0].pc) + QUALITY[key.mode][c];
    return inv ? `${base}/${noteName(key, ms[inv].deg, ms[inv].pc)}` : base;
  }

  // ----- rules -----

  function codesFor(L) {
    const out = [];
    const chords = L.sevenths ? 9 : 7;
    for (let c = 0; c < chords; c++)
      for (let inv = 0; inv < (L.inversions ? size(c) : 1); inv++) out.push(c * 4 + inv);
    return out;
  }

  // Why chord `code` can't stand in bar i on its own, or null.
  function unaryReason(p, i, code) {
    const { key, n } = p, L = LEVELS[p.level];
    const c = chordOf(code), inv = invOf(code), rn = roman(key, c), I = roman(key, 0);
    const mel = p.melody[i];
    if (role(key, c, mel) < 0) return `doesn't contain the melody note ${key.notes[mod7(mel)]}`;
    if (i === 0 && code !== 0) return `the first bar must be ${I}${L.inversions ? " in root position" : ""}`;

    const cad = p.cadence, V = roman(key, 4), last = i === n - 1, pen = i === n - 2;
    const rootPos = L.inversions ? " in root position" : "";
    if (cad === "authentic" || cad === "plagal") {
      if (last && code !== 0) return `the piece must end on ${I}${rootPos}`;
    }
    if (cad === "authentic" || cad === "deceptive") {
      if (pen && !(code === 4 * 4 || code === 7 * 4)) return `the cadence needs ${V}${L.sevenths ? " or V⁷" : ""}${rootPos} here`;
    }
    if (cad === "plagal" && pen && code !== 3 * 4) return `the plagal cadence needs ${roman(key, 3)}${rootPos} here`;
    if (cad === "half" && last && code !== 4 * 4) return `a half cadence ends on ${V}${rootPos}`;
    if (cad === "deceptive" && last && code !== 5 * 4) return `the deceptive cadence ends on ${roman(key, 5)}${rootPos}`;

    if (L.inversions) {
      if (c === 6 && inv !== 1) return "vii° is only used in first inversion (vii°⁶)";
      if (c === 1 && key.mode === "minor" && inv !== 1) return "ii° is only used in first inversion (ii°⁶)";
      if (isSeventh(c) && inv !== 3 && role(key, c, mel) !== 3) return "a 7th chord needs its 7th in the melody or the bass";
      if (!isSeventh(c) && inv === 2 && c !== 0) return `second inversion is only used as the cadential ${I}⁶₄`;
      if (inv > 0 && role(key, c, mel) === inv) return "an inverted chord can't have its bass note in the melody too";
    }

    const clue = p.clues[i];
    if (clue) {
      if (clue.type === "chord" && clue.code !== code) return "a different chord is given here";
      if (clue.type === "func" && func(c) !== clue.f) return `the clue says this bar is ${FUNC_NAME[clue.f]}`;
      if (clue.type === "bass") {
        const b = bassOf(key, code);
        if (b.deg !== clue.deg || b.pc !== clue.pc) return `the bass must be ${noteName(key, clue.deg, clue.pc)}`;
      }
    }
    return null;
  }

  // Why chord a in bar i can't be followed by chord b in bar i + 1, or null.
  function pairReason(p, i, a, b) {
    const { key } = p, L = LEVELS[p.level];
    const ca = chordOf(a), cb = chordOf(b), ra = ROOT[ca], rb = ROOT[cb];
    if (ra === rb) return `${roman(key, ca)} can't come twice in a row`;
    if (!NEXT[ra].includes(rb)) {
      const to = ra === 0 ? "anything" : NEXT[ra].map((d) => roman(key, d)).join(", ");
      return `${roman(key, ca)} can't move to ${roman(key, cb)} (${roman(key, ca)} → ${to})`;
    }
    if (ca === 0 && invOf(a) === 2 && !((cb === 4 || cb === 7) && invOf(b) === 0))
      return `${roman(key, 0)}⁶₄ must be followed by ${roman(key, 4)} in root position`;

    if (L.inversions && (invOf(a) || invOf(b))) {
      const d = mod7(bassOf(key, b).deg - bassOf(key, a).deg);
      if (d > 1 && d < 6) return "the bass must move by step (or stay) into and out of an inverted chord";
    }

    const ma = p.melody[i], mb = p.melody[i + 1];
    if (isSeventh(ca)) {
      const sev = members(key, ca)[3];
      if (role(key, ca, ma) === 3 && mb !== ma - 1) return `the 7th of ${label(key, a)} is in the melody and must fall by step`;
      if (invOf(a) === 3 && bassOf(key, b).deg !== mod7(sev.deg - 1)) return `the 7th of ${label(key, a)} is in the bass and must fall by step`;
    }

    if (L.parallels) {
      const ba = bassOf(key, a), bb = bassOf(key, b);
      const pa = melodyPc(key, ma), pb = melodyPc(key, mb);
      const ia = (pa - ba.pc + 12) % 12, ib = (pb - bb.pc + 12) % 12;
      if ((ia === 0 || ia === 7) && ia === ib && pa !== pb && ba.pc !== bb.pc)
        return `consecutive ${ia === 0 ? "octaves" : "fifths"} between melody and bass`;
    }
    return null;
  }

  // Problems among the chords entered so far, for live feedback.
  function check(p, entries) {
    const n = p.n, bars = new Set(), links = new Set(), messages = [];
    for (let i = 0; i < n; i++) {
      if (entries[i] == null) continue;
      const r = unaryReason(p, i, entries[i]);
      if (r) { bars.add(i); messages.push(`Bar ${i + 1} (${label(p.key, entries[i])}): ${r}.`); }
    }
    for (let i = 0; i + 1 < n; i++) {
      if (entries[i] == null || entries[i + 1] == null) continue;
      const r = pairReason(p, i, entries[i], entries[i + 1]);
      if (r) { links.add(i); messages.push(`Bars ${i + 1}–${i + 2}: ${r}.`); }
    }
    return { bars, links, messages };
  }

  // ----- solver -----

  // Number of solutions (capped at `limit`) with the given clues.
  function countSolutions(p, clues, limit = 2) {
    const q = { ...p, clues };
    const codes = codesFor(LEVELS[p.level]);
    let ways = new Map();
    for (const c of codes) if (!unaryReason(q, 0, c)) ways.set(c, 1);
    for (let i = 1; i < p.n; i++) {
      const next = new Map();
      for (const b of codes) {
        if (unaryReason(q, i, b)) continue;
        let s = 0;
        for (const [a, w] of ways) if (!pairReason(q, i - 1, a, b)) { s += w; if (s >= limit) break; }
        if (s) next.set(b, Math.min(s, limit));
      }
      ways = next;
      if (!ways.size) return 0;
    }
    let total = 0;
    for (const w of ways.values()) total += w;
    return Math.min(total, limit);
  }

  // ----- hints -----

  // One explained deduction for the player's current entries.
  // Returns { bar, text, reveal } or null when everything is filled in.
  function hint(p, entries, sel) {
    const { n, key } = p, L = LEVELS[p.level];
    const open = (i) => entries[i] == null;
    if (!(sel >= 0 && sel < n)) sel = 0;

    // 1. An entry that isn't part of the answer.
    const wrong = [];
    for (let i = 0; i < n; i++) if (!open(i) && entries[i] !== p.solution[i]) wrong.push(i);
    if (wrong.length) {
      const i = wrong.includes(sel) ? sel : wrong[0];
      return { bar: i, text: `Bar ${i + 1}: ${label(key, entries[i])} isn't part of the answer. Somewhere further on the rules can't all be met with it.` };
    }
    if (entries.every((e) => e != null)) return null;

    // 2. Propagate: candidates per bar, removing ones with no partner in a
    // neighbouring bar, and remember why each one went.
    const codes = codesFor(L);
    const dom = [], why = [];
    for (let i = 0; i < n; i++) {
      why.push(new Map());
      if (!open(i)) { dom.push([entries[i]]); continue; }
      dom.push(codes.filter((c) => {
        const r = unaryReason(p, i, c);
        if (r) why[i].set(c, r);
        return !r;
      }));
    }
    const settled = new Array(n).fill(Infinity);
    const chordSet = (i) => new Set(dom[i].map(chordOf));
    for (let i = 0; i < n; i++) if (open(i) && chordSet(i).size === 1) settled[i] = 0;

    for (let round = 1, changed = true; changed && round < 50; round++) {
      changed = false;
      for (let i = 0; i < n; i++) {
        if (!open(i)) continue;
        const keep = [];
        for (const c of dom[i]) {
          let r = null;
          if (i > 0 && !dom[i - 1].some((a) => !pairReason(p, i - 1, a, c)))
            r = dom[i - 1].length === 1 ? pairReason(p, i - 1, dom[i - 1][0], c)
              : `nothing in bar ${i} can come before it`;
          if (!r && i < n - 1 && !dom[i + 1].some((b) => !pairReason(p, i, c, b)))
            r = dom[i + 1].length === 1 ? pairReason(p, i, c, dom[i + 1][0])
              : `nothing in bar ${i + 2} can follow it`;
          if (r) { why[i].set(c, r); changed = true; } else keep.push(c);
        }
        dom[i] = keep;
        if (settled[i] === Infinity && chordSet(i).size === 1) settled[i] = round;
      }
    }

    // 3. Explain the bar that was settled first (the selected bar if it's settled).
    // The first bar and the cadence are set by rule 2; prefer other bars.
    const score = (i) => settled[i] + (i === 0 || i >= n - 2 ? 2.5 : 0);
    let best = -1;
    for (let i = 0; i < n; i++) {
      if (!open(i) || settled[i] === Infinity || !dom[i].length) continue;
      if (best < 0 || score(i) < score(best)) best = i;
    }
    if (best >= 0 && open(sel) && settled[sel] !== Infinity && dom[sel].length && score(sel) <= score(best)) best = sel;

    if (best >= 0) {
      const i = best, ans = chordOf(dom[i][0]);
      const note = key.notes[mod7(p.melody[i])];
      const fits = [];
      for (let c = 0; c < (L.sevenths ? 9 : 7); c++) if (role(key, c, p.melody[i]) >= 0) fits.push(c);
      const parts = [];
      for (const c of fits) {
        if (c === ans) continue;
        const rs = [...new Set(codes.filter((x) => chordOf(x) === c).map((x) => why[i].get(x)).filter(Boolean))];
        parts.push(`${roman(key, c)}${isSeventh(c) ? "⁷" : ""}: ${rs.slice(0, 2).join("; ")}.`);
      }
      let text = `Bar ${i + 1}: the melody note ${note} fits ${fits.map((c) => roman(key, c) + (isSeventh(c) ? "⁷" : "")).join(", ")}. `;
      text += parts.join(" ");
      text += ` So bar ${i + 1} is ${roman(key, ans)}${isSeventh(ans) ? "⁷" : ""}`;
      if (L.inversions) {
        const inv = invOf(dom[i][0]);
        text += dom[i].length > 1 ? " (the bass isn't settled yet)." : inv ? ` in ${INV_NAME[inv]} (${label(key, dom[i][0])}).` : " in root position.";
      } else text += ".";
      return { bar: i, text };
    }

    // 4. Nothing follows in one step: reveal a bar.
    const i = open(sel) ? sel : entries.findIndex((e) => e == null);
    return {
      bar: i, reveal: true,
      text: `No single step is forced from here; it takes looking several bars ahead. Bar ${i + 1} is ${label(key, p.solution[i])} (${chordName(key, p.solution[i])}).`,
    };
  }

  // ----- generator -----

  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashString(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  const pick = (rand, arr) => arr[Math.floor(rand() * arr.length)];

  function shuffle(rand, arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // Random order where heavier items tend to come first.
  function weightedOrder(rand, items) {
    return items.map((it) => ({ it, k: Math.pow(rand(), 1 / it.w) })).sort((a, b) => b.k - a.k).map((x) => x.it);
  }

  // Melody range: D4 .. G5 on the treble staff, as positions above the tonic.
  const melodyRange = (key) => [1 - key.letter, 11 - key.letter];
  // Bass range: F2 .. B3 on the bass staff, as positions above the tonic an octave lower.
  const bassRange = (key) => [-4 - key.letter, 6 - key.letter];

  // Chords and melody together, by randomized depth-first search.
  function compose(rand, p) {
    const L = LEVELS[p.level], n = p.n, codes = codesFor(L);
    const [lo, hi] = melodyRange(p.key);
    const seq = new Array(n);
    let steps = 0;
    const ending = p.cadence === "authentic" || p.cadence === "plagal";

    function dfs(i) {
      if (++steps > 4000) return false;
      if (i === n) return true;
      const cands = [];
      for (const code of codes) {
        const c = chordOf(code), inv = invOf(code);
        let wc = 1;
        if (c === 0 && i > 0 && i < n - 3) wc *= 0.2;
        if (isSeventh(c)) wc *= 0.7;
        wc *= [1, 0.5, 0.7, 0.35][inv];
        for (let pos = lo; pos <= hi; pos++) {
          p.melody[i] = pos;
          if (unaryReason(p, i, code)) continue;
          if (i > 0 && pairReason(p, i - 1, seq[i - 1], code)) continue;
          const d = i ? Math.abs(pos - p.melody[i - 1]) : Math.abs(pos - (lo + hi) / 2);
          let w = wc * (i ? [1, 6, 4, 2, 1, 0.3][Math.min(d, 5)] : 1 / (1 + d));
          if (i === n - 1 && ending && mod7(pos) === 0) w *= 5;
          cands.push({ code, pos, w });
        }
      }
      for (const { code, pos } of weightedOrder(rand, cands)) {
        seq[i] = code;
        p.melody[i] = pos;
        if (dfs(i + 1)) return true;
      }
      return false;
    }
    return dfs(0) ? seq : null;
  }

  function generate(seed, level = "medium") {
    const L = LEVELS[level] || LEVELS.medium;
    const rand = mulberry32(hashString(`${seed}/${level}`));
    for (;;) {
      const key = L.minor && rand() < 0.4 ? pick(rand, MINOR_KEYS) : pick(rand, KEYS);
      const p = {
        level, n: L.n, key, cadence: pick(rand, L.cadences),
        melody: new Array(L.n).fill(0), clues: new Array(L.n).fill(null),
      };
      const solution = compose(rand, p);
      if (!solution) continue;
      p.solution = solution;

      // Start with every chord given, then weaken or drop each clue while
      // the answer stays unique.
      const clues = solution.map((code) => ({ type: "chord", code }));
      for (const i of shuffle(rand, [...Array(L.n).keys()])) {
        const keep = clues[i];
        clues[i] = null;
        if (countSolutions(p, clues) === 1) continue;
        clues[i] = keep;
        for (const t of shuffle(rand, L.clues.slice())) {
          const code = solution[i];
          let weak = null;
          if (t === "func" && !(chordOf(code) === 0 && invOf(code) === 2)) weak = { type: "func", f: func(chordOf(code)) };
          if (t === "bass") { const b = bassOf(key, code); weak = { type: "bass", deg: b.deg, pc: b.pc }; }
          if (!weak) continue;
          clues[i] = weak;
          if (countSolutions(p, clues) === 1) break;
          clues[i] = keep;
        }
      }
      p.clues = clues;
      return p;
    }
  }

  // ----- staff and audio helpers -----

  // Bass positions (diatonic steps above the tonic an octave below the
  // melody's) for display and sound, moving to the nearest octave each time.
  function bassLine(p, entries) {
    const [lo, hi] = bassRange(p.key);
    let prev = Math.round((lo + hi) / 2);
    return entries.map((code, i) => {
      let m = null;
      if (code != null) m = bassOf(p.key, code);
      else if (p.clues[i] && p.clues[i].type === "bass") m = p.clues[i];
      else if (p.clues[i] && p.clues[i].type === "chord") m = bassOf(p.key, p.clues[i].code);
      if (!m) return null;
      let bestPos = null;
      for (let pos = lo; pos <= hi; pos++) {
        if (mod7(pos) !== m.deg) continue;
        if (bestPos === null || Math.abs(pos - prev) < Math.abs(bestPos - prev)) bestPos = pos;
      }
      prev = bestPos;
      return { pos: bestPos, deg: m.deg, pc: m.pc };
    });
  }

  const octaveOf = (pos) => Math.floor(pos / 7);
  function melodyMidi(key, pos) { return 60 + key.tonicPc + 12 * octaveOf(pos) + melodyPc(key, pos); }
  function bassMidi(key, pos, pc) { return 48 + key.tonicPc + 12 * octaveOf(pos) + pc; }

  // Inner voices: the chord's notes placed above the bass, around middle C.
  function innerMidi(key, code, bass) {
    return members(key, chordOf(code)).map((m) => {
      let x = 48 + key.tonicPc + m.pc;
      while (x <= Math.max(bass + 2, 54)) x += 12;
      while (x > 67) x -= 12;
      return x;
    });
  }

  return {
    LEVELS, CADENCES, MEMBER, FUNC_NAME, ROOT, NEXT, INV_NAME,
    mod7, chordOf, invOf, isSeventh, size, func, members, role, bassOf,
    noteName, accidental, roman, figures, label, chordName, codesFor,
    unaryReason, pairReason, check, countSolutions, hint, generate,
    bassLine, melodyMidi, bassMidi, innerMidi, melodyRange, bassRange,
  };
})();

if (typeof module !== "undefined") module.exports = HarmonyGen;
