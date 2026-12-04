// Harmonize: music data, rule checks, solver and puzzle generator.
// Usable in the browser (global HarmonyGen) and in Node (require).
//
// A puzzle is a melody (one note per bar) in a major key. The player picks
// one diatonic triad per bar. Rules:
//   1. The chord must contain the melody note.
//   2. Chords follow the functional "flow" table NEXT (no chord repeats).
//   3. Start on I, end with the cadence V -> I.
//   4. No consecutive octaves or fifths between melody and bass (the bass
//      plays the chord root): neighbouring bars can't both have the melody
//      on the root, nor both on a perfect fifth.
// Some bars are given. The generator keeps just enough givens for exactly
// one solution.
var HarmonyGen = (() => {
  // Chords are scale degrees 0..6 in a major key.
  const ROMAN = ["I", "ii", "iii", "IV", "V", "vi", "vii°"];
  const FUNC = ["T", "PD", "T", "PD", "D", "T", "D"]; // tonic, pre-dominant, dominant
  // Where each chord may go next (after Kostka & Payne's chord-flow chart,
  // plus plagal IV -> I and deceptive V -> vi).
  const NEXT = [
    [1, 2, 3, 4, 5, 6], // I    -> anything
    [4, 6],             // ii   -> V, vii°
    [3, 5],             // iii  -> IV, vi
    [0, 1, 4, 6],       // IV   -> I, ii, V, vii°
    [0, 5],             // V    -> I, vi
    [1, 3],             // vi   -> ii, IV
    [0],                // vii° -> I
  ];
  const ROLE = ["root", "3rd", "5th"];

  // Keys up to three sharps / flats. Each lists the 7 scale-note names
  // and the tonic's letter index (C=0 ... B=6) for staff placement.
  const KEYS = [
    { name: "C", notes: ["C", "D", "E", "F", "G", "A", "B"], letter: 0, sig: [] },
    { name: "G", notes: ["G", "A", "B", "C", "D", "E", "F♯"], letter: 4, sig: ["♯F"] },
    { name: "D", notes: ["D", "E", "F♯", "G", "A", "B", "C♯"], letter: 1, sig: ["♯F", "♯C"] },
    { name: "A", notes: ["A", "B", "C♯", "D", "E", "F♯", "G♯"], letter: 5, sig: ["♯F", "♯C", "♯G"] },
    { name: "F", notes: ["F", "G", "A", "B♭", "C", "D", "E"], letter: 3, sig: ["♭B"] },
    { name: "B♭", notes: ["B♭", "C", "D", "E♭", "F", "G", "A"], letter: 6, sig: ["♭B", "♭E"] },
    { name: "E♭", notes: ["E♭", "F", "G", "A♭", "B♭", "C", "D"], letter: 2, sig: ["♭B", "♭E", "♭A"] },
  ];
  // Semitones of each major-scale degree above the tonic.
  const SCALE = [0, 2, 4, 5, 7, 9, 11];
  // Tonic pitch class (C=0) per key, for audio.
  const TONIC_PC = { C: 0, G: 7, D: 2, A: 9, F: 5, "B♭": 10, "E♭": 3 };

  const mod7 = (x) => ((x % 7) + 7) % 7;
  const tones = (chord) => [chord, mod7(chord + 2), mod7(chord + 4)];

  // Role of melody degree m in chord c: 0 root, 1 third, 2 fifth, -1 none.
  function role(c, m) { return tones(c).indexOf(mod7(m)); }

  // Interval melody->bass that counts for rule 4: "8ve", "5th" or null.
  function perfect(c, m) {
    const r = role(c, m);
    if (r === 0) return "8ve";
    if (r === 2 && c !== 6) return "5th"; // vii° has a diminished fifth
    return null;
  }

  // ----- rule checks -----

  // Problems with the chords chosen so far (null = empty bar).
  // Returns { bars: Set of bar indices, links: Set of i (between i and i+1),
  // messages: [] } using the puzzle's melody.
  function check(p, chords) {
    const n = p.melody.length, deg = p.melody.map(mod7);
    const bars = new Set(), links = new Set(), messages = [];
    const name = (c) => ROMAN[c];
    for (let i = 0; i < n; i++) {
      const c = chords[i];
      if (c === null || c === undefined) continue;
      if (role(c, deg[i]) < 0) {
        bars.add(i);
        messages.push(`Bar ${i + 1}: ${name(c)} (${chordName(p, c)}) doesn't contain the melody note ${p.key.notes[deg[i]]}.`);
      }
    }
    if (chords[0] != null && chords[0] !== 0) { bars.add(0); messages.push("The piece must start on I."); }
    if (chords[n - 1] != null && chords[n - 1] !== 0) { bars.add(n - 1); messages.push("The piece must end on I."); }
    if (chords[n - 2] != null && chords[n - 2] !== 4) { bars.add(n - 2); messages.push(`Bar ${n - 1} must be V: the cadence is V → I.`); }
    for (let i = 0; i + 1 < n; i++) {
      const a = chords[i], b = chords[i + 1];
      if (a == null || b == null) continue;
      if (!NEXT[a].includes(b)) {
        links.add(i);
        messages.push(a === b
          ? `Bars ${i + 1}–${i + 2}: ${name(a)} is repeated.`
          : `Bars ${i + 1}–${i + 2}: ${name(a)} can't move to ${name(b)} (${name(a)} → ${NEXT[a].map(name).join(", ")}).`);
        continue;
      }
      const pa = perfect(a, deg[i]), pb = perfect(b, deg[i + 1]);
      if (pa && pa === pb) {
        links.add(i);
        messages.push(`Bars ${i + 1}–${i + 2}: consecutive ${pa === "8ve" ? "octaves" : "fifths"} between melody and bass.`);
      }
    }
    return { bars, links, messages };
  }

  function chordName(p, c) {
    const root = p.key.notes[c];
    return root + (c === 1 || c === 2 || c === 5 ? "m" : c === 6 ? "°" : "");
  }

  // ----- solver -----

  // Count solutions (up to `limit`) for a melody with some bars fixed.
  // fixed[i] = chord or null.
  function countSolutions(melody, fixed, limit = 2) {
    const n = melody.length, deg = melody.map(mod7);
    const cand = deg.map((m, i) => {
      if (fixed[i] != null) return [fixed[i]];
      let cs = [m, mod7(m - 2), mod7(m - 4)];
      if (i === 0 || i === n - 1) cs = cs.filter((c) => c === 0);
      if (i === n - 2) cs = cs.filter((c) => c === 4);
      return cs;
    });
    let count = 0;
    const seq = new Array(n);
    (function go(i) {
      if (count >= limit) return;
      if (i === n) { count++; return; }
      for (const c of cand[i]) {
        if (role(c, deg[i]) < 0) continue;
        if (i > 0) {
          const a = seq[i - 1];
          if (!NEXT[a].includes(c)) continue;
          const pa = perfect(a, deg[i - 1]);
          if (pa && pa === perfect(c, deg[i])) continue;
        }
        seq[i] = c;
        go(i + 1);
      }
    })(0);
    return count;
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

  function pick(rand, arr) { return arr[Math.floor(rand() * arr.length)]; }

  function pickWeighted(rand, items, weight) {
    const w = items.map(weight), total = w.reduce((a, b) => a + b, 0);
    let r = rand() * total;
    for (let i = 0; i < items.length; i++) if ((r -= w[i]) < 0) return items[i];
    return items[items.length - 1];
  }

  function shuffle(rand, arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // Random walk on the flow chart: starts on I, ends V -> I.
  function progression(rand, n) {
    for (;;) {
      const seq = [0];
      let ok = true;
      for (let i = 1; i < n - 2 && ok; i++) {
        let opts = NEXT[seq[i - 1]];
        // Keep I rare in the middle so the music moves.
        opts = opts.filter((c) => c !== 0 || rand() < 0.25);
        if (!opts.length) { ok = false; break; }
        seq.push(pick(rand, opts));
      }
      if (!ok || !NEXT[seq[n - 3]].includes(4)) continue;
      seq.push(4, 0);
      return seq;
    }
  }

  // Melody: one chord tone per bar, mostly stepwise, obeying rule 4.
  // Positions are diatonic steps above the tonic (tonic = 0, octave = 7).
  function melodyFor(rand, chords, key) {
    const lo = 1 - key.letter, hi = 11 - key.letter; // D4 .. G5 on the staff
    const n = chords.length;
    for (let attempt = 0; attempt < 200; attempt++) {
      const mel = [];
      let ok = true;
      for (let i = 0; i < n && ok; i++) {
        let opts = [];
        for (let p = lo; p <= hi; p++) if (role(chords[i], p) >= 0) opts.push(p);
        if (i > 0) {
          const prev = perfect(chords[i - 1], mel[i - 1]);
          opts = opts.filter((p) => !prev || perfect(chords[i], p) !== prev);
        }
        if (i === n - 1) {
          const tonic = opts.filter((p) => mod7(p) === 0);
          if (tonic.length) opts = tonic;
        }
        if (!opts.length) { ok = false; break; }
        const from = i ? mel[i - 1] : (lo + hi) / 2;
        mel.push(pickWeighted(rand, opts, (p) => {
          const d = Math.abs(p - from);
          return i === 0 ? 1 / (1 + d) : [1, 6, 4, 2, 1, 0.5][Math.min(d, 5)];
        }));
      }
      if (ok) return mel;
    }
    return null;
  }

  function generate(seed, n = 8) {
    const rand = mulberry32(hashString(String(seed)));
    for (;;) {
      const key = pick(rand, KEYS);
      const solution = progression(rand, n);
      const melody = melodyFor(rand, solution, key);
      if (!melody) continue;
      // Start fully given, then remove givens while the answer stays unique.
      const given = solution.slice();
      for (const i of shuffle(rand, [...Array(n).keys()])) {
        const keep = given[i];
        given[i] = null;
        if (countSolutions(melody, given) !== 1) given[i] = keep;
      }
      return { n, key, melody, solution, given };
    }
  }

  // ----- audio helpers -----

  // MIDI note of a melody position (tonic in octave 4, as on the staff).
  function melodyMidi(key, p) {
    return 60 + TONIC_PC[key.name] + 12 * Math.floor(p / 7) + SCALE[mod7(p)];
  }

  // MIDI notes of a chord: bass root plus close triad around middle C.
  function chordMidi(key, c) {
    const base = 48 + TONIC_PC[key.name] - (TONIC_PC[key.name] > 6 ? 12 : 0);
    const at = (deg) => base + SCALE[mod7(deg)] + 12 * Math.floor(deg / 7);
    const root = at(c);
    return [root - 12, root, at(c + 2), at(c + 4)];
  }

  return {
    ROMAN, FUNC, NEXT, ROLE, KEYS, mod7, tones, role, perfect,
    check, chordName, countSolutions, generate, melodyMidi, chordMidi,
  };
})();

if (typeof module !== "undefined") module.exports = HarmonyGen;
