// Cut the Pizza: puzzle generator, slice scoring and the chef's solver.
// Usable in the browser (global PizzaGen) and in Node (require).
//
// Geometry is in pizza units: the pizza is the unit disk centred on (0, 0).
// A cut is a straight line across the whole pizza, stored as the two angles
// where it meets the crust: { a, b } in radians.
var PizzaGen = (() => {
  // Value per topping type. Index = topping type. The first four are on every
  // pizza; pineapple and chicken only on some; the fly and the cockroach
  // (negative: nobody wants that slice) only on a rare few.
  const TOPPINGS = [
    { name: "Pepperoni", value: 5, r: 0.075 },
    { name: "Mushroom", value: 3, r: 0.06 },
    { name: "Olive", value: 2, r: 0.04 },
    { name: "Basil", value: 1, r: 0.05 },
    { name: "Pineapple", value: 6, r: 0.06 },
    { name: "Chicken", value: 4, r: 0.065 },
    { name: "Fly", value: -2, r: 0.055 },
    { name: "Cockroach", value: -5, r: 0.07 },
  ];
  const PINEAPPLE = 4, CHICKEN = 5, FLY = 6, COCKROACH = 7;

  // Easy: always 2 cuts into 4 slices, fewer toppings, only the four basics.
  // Hard: more cuts, pineapple and chicken most of the time, bugs often.
  const LEVELS = {
    easy: {
      setups: [[2, 4]],
      counts: (rnd) => [4 + Math.floor(rnd() * 3), 4 + Math.floor(rnd() * 3), 6 + Math.floor(rnd() * 3), 5 + Math.floor(rnd() * 3)],
      optional: 0, bugs: 0,
    },
    hard: {
      setups: [[3, 4], [3, 5], [3, 6], [3, 6], [4, 5], [4, 6]],
      counts: (rnd) => [7 + Math.floor(rnd() * 5), 7 + Math.floor(rnd() * 5), 10 + Math.floor(rnd() * 7), 8 + Math.floor(rnd() * 6)],
      optional: 0.7, // each of pineapple and chicken
      bugs: 0.5,     // fly and/or cockroach
    },
  };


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

  function gauss(rnd) {
    return Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  }

  function inDisk(rnd, maxR) {
    const r = maxR * Math.sqrt(rnd()), t = 2 * Math.PI * rnd();
    return [r * Math.cos(t), r * Math.sin(t)];
  }

  // Put count toppings of one type on the pizza, clumped around one or two
  // centres, without overlapping what is already there.
  function place(rnd, items, type, count) {
    const { r } = TOPPINGS[type];
    const centres = [];
    const nc = 1 + Math.floor(rnd() * 2);
    for (let c = 0; c < nc; c++) centres.push({ p: inDisk(rnd, 0.65), s: 0.12 + rnd() * 0.18 });
    let placed = 0, tries = 0;
    while (placed < count && tries++ < 4000) {
      let x, y;
      if (rnd() < 0.2) [x, y] = inDisk(rnd, 0.86 - r);
      else {
        const c = centres[Math.floor(rnd() * centres.length)];
        x = c.p[0] + gauss(rnd) * c.s;
        y = c.p[1] + gauss(rnd) * c.s;
      }
      if (Math.hypot(x, y) > 0.86 - r) continue;
      const gap = tries > 3000 ? 0.75 : 0.95; // loosen if the pizza is crowded
      if (items.some((o) => Math.hypot(o.x - x, o.y - y) < (r + TOPPINGS[o.type].r) * gap)) continue;
      items.push({ type, x, y, rot: rnd() * Math.PI * 2 });
      placed++;
    }
  }

  // Toppings come in clumps: each type gets one or two cluster centres and
  // most of its pieces land near them, so the pizza is never evenly covered.
  function generate(seed, level = "hard") {
    const L = LEVELS[level] || LEVELS.hard;
    const rnd = mulberry32(hashString(seed));
    const [cuts, slices] = L.setups[Math.floor(rnd() * L.setups.length)];
    const counts = L.counts(rnd);
    const items = [];

    counts.forEach((count, type) => place(rnd, items, type, count));

    // Extras draw from their own stream, so the base toppings (and every
    // pizza made before extras existed) stay exactly where they were.
    const xr = mulberry32(hashString(seed + "/extras"));
    if (xr() < L.optional) place(xr, items, PINEAPPLE, 5 + Math.floor(xr() * 4));
    if (xr() < L.optional) place(xr, items, CHICKEN, 5 + Math.floor(xr() * 4));
    if (xr() < L.bugs) {
      const roll = xr(); // flies, a cockroach, or both
      if (roll < 0.7) place(xr, items, FLY, 1 + Math.floor(xr() * 3));
      if (roll >= 0.4) place(xr, items, COCKROACH, 1 + Math.floor(xr() * 2));
    }

    // Melted-cheese blotches, purely decorative.
    const cheese = [];
    for (let i = 0; i < 26; i++) {
      const [x, y] = inDisk(rnd, 0.8);
      cheese.push({ x, y, r: 0.05 + rnd() * 0.09 });
    }

    const total = items.reduce((s, it) => s + TOPPINGS[it.type].value, 0);
    const types = [...new Set(items.map((it) => it.type))].sort((a, b) => a - b);
    return { seed, level, cuts, slices, items, cheese, total, types };
  }

  function endpoints(cut) {
    return [Math.cos(cut.a), Math.sin(cut.a), Math.cos(cut.b), Math.sin(cut.b)];
  }

  // Returns f(x, y) -> slice id: bit i is set when the point is on the left
  // of cut i (going from a to b). Points with the same id share a slice.
  function masker(cuts) {
    const lines = cuts.map((cut) => {
      const [px, py, qx, qy] = endpoints(cut);
      const nx = -(qy - py), ny = qx - px;
      return [nx, ny, nx * px + ny * py];
    });
    return (x, y) => {
      let m = 0;
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (l[0] * x + l[1] * y - l[2] > 0) m |= 1 << i;
      }
      return m;
    };
  }

  // Two chords cross inside the pizza iff their endpoints alternate on the crust.
  function crosses(c, d) {
    const TAU = 2 * Math.PI;
    const norm = (t) => ((t % TAU) + TAU) % TAU;
    const lo = Math.min(norm(c.a), norm(c.b)), hi = Math.max(norm(c.a), norm(c.b));
    const inside = (t) => norm(t) > lo && norm(t) < hi;
    return inside(d.a) !== inside(d.b);
  }

  // Fast count for the solver. Lines in general position cut a disk into
  // 1 + cuts + crossings pieces; pieces with no topping are worth 0. It counts
  // near-invisible slivers too, which only ever hurts the solver's score.
  function quickEvaluate(puzzle, cuts) {
    let crossings = 0;
    for (let i = 0; i < cuts.length; i++)
      for (let j = i + 1; j < cuts.length; j++) if (crosses(cuts[i], cuts[j])) crossings++;
    const pieces = 1 + cuts.length + crossings;

    const mask = masker(cuts);
    const byMask = new Map();
    for (const it of puzzle.items) {
      const m = mask(it.x, it.y);
      byMask.set(m, (byMask.get(m) || 0) + TOPPINGS[it.type].value);
    }
    const values = [...byMask.values()];
    while (values.length < pieces) values.push(0);
    const min = Math.min(...values), max = Math.max(...values);
    return {
      pieces, byMask, values,
      min, max,
      fairness: max > 0 ? min / max : 0,
    };
  }

  // An empty piece smaller than this (in pizza radii squared; the whole pizza
  // is pi) is a sliver where cuts nearly meet, not a slice anyone would eat.
  const MIN_AREA = 0.012;
  const DISK = Array.from({ length: 180 }, (_, i) => [Math.cos(i * Math.PI / 90), Math.sin(i * Math.PI / 90)]);

  // Area of every region the cuts make, by clipping the disk to each side
  // of each cut. Keyed by the same mask as masker().
  function regionAreas(cuts) {
    const lines = cuts.map((cut) => {
      const [px, py, qx, qy] = endpoints(cut);
      const nx = -(qy - py), ny = qx - px;
      return [nx, ny, nx * px + ny * py];
    });
    const out = new Map();
    for (let m = 0; m < 1 << cuts.length; m++) {
      let poly = DISK;
      for (let i = 0; i < lines.length && poly.length; i++) {
        const [nx, ny, k] = lines[i], sgn = (m >> i) & 1 ? 1 : -1;
        const f = (p) => sgn * (nx * p[0] + ny * p[1] - k);
        const next = [];
        for (let j = 0; j < poly.length; j++) {
          const a = poly[j], b = poly[(j + 1) % poly.length], fa = f(a), fb = f(b);
          if (fa >= 0) next.push(a);
          if ((fa >= 0) !== (fb >= 0)) {
            const t = fa / (fa - fb);
            next.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
          }
        }
        poly = next;
      }
      let area = 0;
      for (let j = 0; j < poly.length; j++) {
        const a = poly[j], b = poly[(j + 1) % poly.length];
        area += a[0] * b[1] - b[0] * a[1];
      }
      if (poly.length >= 3 && Math.abs(area) / 2 > 1e-9) out.set(m, Math.abs(area) / 2);
    }
    return out;
  }

  // Slices are the regions the cuts make. A topping belongs to the slice its
  // centre is in. A region counts as a slice if it has a topping or is big
  // enough to see; an empty slice is worth 0. counted = the masks that count.
  function evaluate(puzzle, cuts) {
    const mask = masker(cuts);
    const byMask = new Map();
    for (const it of puzzle.items) {
      const m = mask(it.x, it.y);
      byMask.set(m, (byMask.get(m) || 0) + TOPPINGS[it.type].value);
    }
    const counted = new Set(byMask.keys());
    for (const [m, area] of regionAreas(cuts)) if (area >= MIN_AREA) counted.add(m);
    const values = [...counted].map((m) => byMask.get(m) || 0);
    const min = Math.min(...values), max = Math.max(...values);
    return {
      pieces: counted.size, byMask, counted, values,
      min, max,
      fairness: max > 0 ? min / max : 0,
    };
  }

  // Fairness as a whole percent; only a truly even split shows 100.
  function percent(r) {
    if (r.min === r.max && r.max > 0) return 100;
    return Math.max(0, Math.min(99, Math.floor(r.fairness * 100)));
  }

  // Objective for the solver: right number of slices first, then fairness,
  // with spread as a tie-breaker so the search has a slope to follow.
  function objective(puzzle, cuts) {
    const r = quickEvaluate(puzzle, cuts);
    if (r.pieces !== puzzle.slices) return { score: -1 - Math.abs(r.pieces - puzzle.slices), r };
    const fair = puzzle.total / puzzle.slices;
    let dev = 0;
    for (const v of r.values) dev += (v - fair) * (v - fair);
    return { score: r.fairness - 0.3 * Math.sqrt(dev / r.values.length) / fair, r };
  }

  function randomCut(rnd) {
    const a = rnd() * 2 * Math.PI;
    return { a, b: a + 0.6 + rnd() * (2 * Math.PI - 1.2) };
  }

  // Simulated annealing with restarts. Seeded, so everyone gets the same chef.
  function solve(puzzle, rnd, restarts = 80, steps = 2000) {
    let best = null, bestScore = -Infinity;
    for (let r = 0; r < restarts; r++) {
      let cur = Array.from({ length: puzzle.cuts }, () => randomCut(rnd));
      let curScore = objective(puzzle, cur).score;
      for (let s = 0; s < steps; s++) {
        const temp = 0.04 * (1 - s / steps);
        const step = 0.5 * (1 - s / steps) + 0.01;
        const next = cur.map((c) => ({ ...c }));
        const c = next[Math.floor(rnd() * next.length)];
        const mode = rnd();
        if (mode < 0.4) { const d = gauss(rnd) * step; c.a += d; c.b += d; } // rotate
        else if (mode < 0.7) { const d = gauss(rnd) * step * 0.5; c.a += d; c.b -= d; } // slide
        else if (mode < 0.85) c.a += gauss(rnd) * step;
        else c.b += gauss(rnd) * step;
        const sc = objective(puzzle, next).score;
        if (sc >= curScore + temp * Math.log(1 - rnd())) { cur = next; curScore = sc; }
        if (curScore > bestScore) { best = cur; bestScore = curScore; }
      }
    }
    const r = evaluate(puzzle, best);
    return { cuts: best, percent: r.pieces === puzzle.slices ? percent(r) : 0 };
  }

  // The chef's best cut for a puzzle (a few hundred ms; call it after paint).
  function chef(puzzle) {
    return solve(puzzle, mulberry32(hashString(puzzle.seed + "/chef")));
  }

  return { TOPPINGS, generate, chef, evaluate, percent, masker, endpoints, crosses };
})();

if (typeof module !== "undefined") module.exports = PizzaGen;
