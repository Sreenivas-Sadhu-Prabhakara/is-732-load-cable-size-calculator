"use strict";
/* Tests for the IS 732 load & cable-size calculator engine.
   =========================================================================
   THE NUMBERS IN THE FIXTURES BELOW ARE INVENTED FOR THESE TESTS. They are
   deliberately round and implausible (11 A on 1.5 mm2, exactly 10.000
   mohm/m) so that nobody can mistake them for values read out of IS 732 or
   the National Electrical Code, and every fixture row names its source as
   "FIXTURE". Do not copy them into a real table. The shipped tool seeds no
   table at all; see assets/is732data.js.

   Expected results below were worked out independently of the code (by hand
   from the formulae stated in the README) and are asserted exactly.
   ========================================================================= */
const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../assets/is732.js");
const Data = require("../assets/is732data.js");

const SRC = { table: "FIXTURE TABLE — invented for tests, not a standard", edition: "FIXTURE" };
const cable = (size, amps, mohm, extra) =>
  Object.assign({ size, material: "copper", insulation: "PVC", method: "Method X", phase: "1ph", amps, mohmPerM: mohm }, SRC, extra || {});

const FIXTURE = {
  cables: [
    cable("1.5", "11", "20.000"),
    cable("2.5", "21", "10.000"),
    cable("4", "31", "5.000"),
    cable("6", "41", "2.500"),
    Object.assign(cable("2.5", "18", "10.000"), { phase: "3ph" }),
    Object.assign(cable("4", "28", "5.000"), { phase: "3ph" }),
    Object.assign(cable("6", "38", "2.500"), { phase: "3ph" }),
    Object.assign(cable("16", "88", "1.000"), { phase: "3ph" })
  ],
  derating: [
    Object.assign({ kind: "grouping", label: "FIXTURE grouping", factor: "0.80" }, SRC),
    Object.assign({ kind: "ambient", label: "FIXTURE ambient", factor: "0.94" }, SRC)
  ],
  diversity: [
    Object.assign({ category: "lighting", factor: "0.66" }, SRC),
    Object.assign({ category: "motor", factor: "0.80" }, SRC)
  ],
  limits: Object.assign({ dropPercent: "3" }, SRC),
  breakers: [
    Object.assign({ rating: "10", type: "FIXTURE" }, SRC),
    Object.assign({ rating: "16", type: "FIXTURE" }, SRC),
    Object.assign({ rating: "20", type: "FIXTURE" }, SRC),
    Object.assign({ rating: "32", type: "FIXTURE" }, SRC)
  ],
  earth: [Object.assign({ label: "FIXTURE k", k: "100", seconds: "0.4" }, SRC)]
};

const loaded = () => {
  const res = F.loadTables(JSON.parse(JSON.stringify(FIXTURE)));
  assert.deepEqual(res.errors, [], "fixture itself must load clean");
  return res.data;
};

const base = (over) => Object.assign({
  supply: "1ph", voltage: "230", pf: "0.85", lengthM: "10",
  material: "copper", insulation: "PVC", method: "Method X",
  deratingLabels: [],
  loads: [{ label: "Lights", watts: "500", qty: "2", category: "lighting", kind: "1ph", phase: "R" }]
}, over || {});

/* ---------------- the tool ships no table at all ---------------- */

test("the shipped data file seeds nothing — not one ampacity, factor or limit", () => {
  assert.deepEqual(Data.EMPTY.cables, []);
  assert.deepEqual(Data.EMPTY.derating, []);
  assert.deepEqual(Data.EMPTY.diversity, []);
  assert.deepEqual(Data.EMPTY.breakers, []);
  assert.deepEqual(Data.EMPTY.earth, []);
  assert.equal(Data.EMPTY.limits, null);
});

test("the blank template carries the shape and no example numbers", () => {
  const t = F.blankTemplate();
  const parsed = JSON.parse(t);
  assert.deepEqual(Object.keys(parsed).sort(), ["breakers", "cables", "derating", "diversity", "earth", "limits"]);
  assert.ok(parsed.cables[0].table.length > 0, "template must prompt for the table name");
  const numeric = ["size", "amps", "mohmPerM", "xmohmPerM", "factor", "dropPercent", "rating", "k", "seconds"];
  for (const group of Object.values(parsed)) {
    for (const row of Array.isArray(group) ? group : [group]) {
      for (const field of numeric) {
        if (row[field] === undefined) continue;
        assert.ok(!/[0-9]/.test(row[field]), field + " placeholder must contain no example digits: " + row[field]);
      }
    }
  }
});

test("with no table loaded, NO cable size is computed and nothing looks like a pass", () => {
  const r = F.sizeCircuit(base(), Data.EMPTY);
  assert.equal(r.ok, false);
  assert.equal(r.blocked, true);
  assert.equal(r.reason, "no-table");
  assert.equal(r.chosen, undefined, "a blocked result must carry no chosen size");
  assert.match(r.detail, /will not state a cable size/);
  assert.match(r.detail, /no default to fall back on/);
});

test("a table with rows but none matching the selection refuses rather than substituting", () => {
  const r = F.sizeCircuit(base({ insulation: "XLPE" }), loaded());
  assert.equal(r.reason, "no-rows");
  assert.equal(r.chosen, undefined);
  assert.match(r.detail, /will not substitute a different row/);
});

/* ---------------- the operator's table must attribute itself ---------------- */

test("a row without its table and edition is rejected, not loaded unattributed", () => {
  const r = F.loadTables({ cables: [{ size: "2.5", material: "copper", insulation: "PVC", method: "M", phase: "1ph", amps: "21", mohmPerM: "10" }] });
  assert.equal(r.data.cables.length, 0);
  assert.ok(r.errors.some((e) => /"table" is required/.test(e)));
  assert.ok(r.errors.some((e) => /"edition" is required/.test(e)));
});

test("a raw JSON number is rejected — a binary float must never reach a cable size", () => {
  const r = F.parseTables('{"cables":[{"size":2.5,"material":"copper","insulation":"PVC","method":"M","phase":"1ph","amps":21,"mohmPerM":"10","table":"t","edition":"e"}]}');
  assert.equal(r.data.cables.length, 0);
  assert.ok(r.errors.some((e) => /binary float/.test(e)), r.errors.join("|"));
});

test("a JSON parse error surfaces loudly instead of reading as an empty table", () => {
  const r = F.parseTables("{not json");
  assert.equal(r.empty, false);
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0], /Could not read the table file as JSON/);
});

test("exact decimal parsing: strings in, scaled integers out, typos refused", () => {
  assert.equal(F.parseScaled("7.41", 3), 7410n);
  assert.equal(F.parseScaled("0.8", 4), 8000n);
  assert.equal(F.parseScaled("2.5", 2), 250n);
  assert.equal(F.parseScaled("", 3), null);
  assert.equal(F.parseScaled("12a", 3), undefined);
  assert.equal(F.parseScaled(2.5, 2), undefined, "a JS number is refused at the parser");
  assert.equal(F.parseScaled("-5", 3), -5000n);
  assert.equal(F.parseScaled("1.2345", 3), 1235n, "half-up on the first dropped digit");
});

/* ---------------- load summation ---------------- */

test("load summation applies diversity per category and totals exactly", () => {
  const s = F.summariseLoads([
    { label: "Lights", watts: "500", qty: "2", category: "lighting", kind: "1ph", phase: "R" },
    { label: "Pump", watts: "7500", qty: "1", category: "motor", kind: "3ph" }
  ], loaded());
  assert.deepEqual(s.errors, []);
  assert.equal(s.connectedMW, 8500000n);                 // 1000 + 7500 W
  assert.equal(s.loads[0].designMW, 660000n);            // 1000 x 0.66
  assert.equal(s.loads[1].designMW, 6000000n);           // 7500 x 0.80
  assert.equal(s.designMW, 6660000n);
  assert.equal(s.missingDiversity, false);
  assert.equal(s.loads[0].diversitySource.edition, "FIXTURE");
});

test("mixed single and three-phase loads: each phase summed separately, worst phase sizes the cable", () => {
  const r = F.sizeCircuit(base({
    supply: "3ph", voltage: "415", pf: "0.9", lengthM: "20",
    loads: [
      { label: "Pump", watts: "7500", qty: "1", category: "motor", kind: "3ph" },
      { label: "Lights", watts: "2300", qty: "1", category: "lighting", kind: "1ph", phase: "R" }
    ]
  }), loaded());
  assert.equal(r.ok, true);
  // 3ph: 6000 / (sqrt3 x 415 x 0.9) = 9.2747 A in every phase
  // 1ph on R: 1518 / (239.600 x 0.9) = 7.0395 A in R only
  assert.equal(r.perPhase.Y, 9275n);
  assert.equal(r.perPhase.B, 9275n);
  assert.equal(r.perPhase.R, 9275n + 7040n);
  assert.equal(r.designCurrentMA, 16315n);
  assert.equal(F.fmtSize(r.chosen.cable.size), "4");
  assert.equal(r.lineToNeutralMV, 239600n);              // 415 / sqrt(3)
  assert.equal(r.designCurrentMA, r.perPhase.R, "the loaded phase, not the average, sizes the cable");
});

test("a three-phase load on a single-phase supply is refused", () => {
  const r = F.sizeCircuit(base({ loads: [{ watts: "7500", qty: "1", category: "motor", kind: "3ph" }] }), loaded());
  assert.equal(r.reason, "input");
  assert.ok(r.errors.some((e) => /three-phase load cannot sit on a single-phase supply/.test(e)));
});

/* ---------------- diversity not configured ---------------- */

test("a load whose category has no diversity factor says so and does NOT assume 1.0 quietly", () => {
  const r = F.sizeCircuit(base({
    loads: [{ label: "Sockets", watts: "2000", qty: "1", category: "sockets", kind: "1ph", phase: "R" }]
  }), loaded());
  assert.equal(r.missingDiversity, true);
  assert.equal(r.loads[0].diversity, null);
  assert.equal(r.loads[0].diversitySource, null);
  assert.equal(r.loads[0].designMW, r.loads[0].connectedMW, "full connected load carried through");
  assert.equal(r.designCurrentMA, 10230n);               // 2000 W / (230 x 0.85), no diversity applied
  assert.ok(r.warnings.some((w) => /did not assume 1\.0 on your behalf/.test(w)), r.warnings.join("|"));
});

/* ---------------- derating chain ---------------- */

test("derating chain applies grouping then ambient, reports each step in that order", () => {
  const d = loaded();
  const chain = F.deratingChain(21000n, d.derating);     // 21 A tabulated
  assert.deepEqual(chain.steps.map((s) => s.kind), ["grouping", "ambient"]);
  assert.equal(chain.steps[0].runningMA, 16800n);        // 21 x 0.80
  assert.equal(chain.steps[1].runningMA, 15792n);        // 21 x 0.80 x 0.94
  assert.equal(chain.capacityMA, 15792n);
  assert.equal(chain.steps[0].source.edition, "FIXTURE");
});

test("the chain order changes the reported steps but not the final capacity", () => {
  const d = loaded();
  const reversed = F.deratingChain(21000n, [d.derating[1], d.derating[0]]);
  assert.deepEqual(reversed.steps.map((s) => s.kind), ["ambient", "grouping"]);
  assert.equal(reversed.steps[0].runningMA, 19740n);     // 21 x 0.94
  assert.equal(reversed.capacityMA, 15792n);             // same final, no intermediate rounding
});

test("a derating label that is not in the loaded table is refused, not ignored", () => {
  const r = F.sizeCircuit(base({ deratingLabels: ["grouping:not in the table"] }), loaded());
  assert.equal(r.reason, "input");
  assert.ok(r.errors.some((e) => /is not in the loaded table/.test(e)));
});

/* ---------------- voltage drop ---------------- */

test("voltage drop uses R cos(phi) + X sin(phi) and the 2x / sqrt(3) form", () => {
  // 13.606 A, 80 m, R = 10 mohm/m, no reactance, pf 0.85
  // Vd = 2 x 13.606 x 80 x (10 x 0.85) mohm = 18.504 V
  const vd = F.voltageDrop(13606n, 80000n, 10000n, null, 8500n, "1ph", 230000n);
  assert.equal(vd.zUohmPerM, 8500n);
  assert.equal(vd.dropMV, 18504n);
  assert.equal(vd.dropBP, 805n);                         // 8.05 % of 230 V
  assert.equal(vd.resistanceOnly, true);
  const withX = F.voltageDrop(13606n, 80000n, 10000n, 1000n, 8500n, "1ph", 230000n);
  assert.equal(withX.sinPhi, 5267n);                     // sqrt(1 - 0.85^2)
  assert.equal(withX.zUohmPerM, 9027n);                  // 10 x 0.85 + 1 x 0.5267
  assert.equal(withX.resistanceOnly, false);
});

test("a long run whose drop exceeds the configured limit is flagged, never silently passed", () => {
  const d = loaded();
  // 6 kW of sockets: 30.69 A. At 10 m the drop is fine; at 80 m no size in the
  // table keeps it under the permitted 3 %, even though 6 mm2 carries the current.
  const far = (m) => base({ lengthM: m, loads: [{ label: "Sockets", watts: "6000", qty: "1", category: "sockets", kind: "1ph", phase: "R" }] });
  const short = F.sizeCircuit(far("10"), d);
  assert.equal(short.ok, true);
  assert.ok(short.chosen.drop.dropBP <= d.limits.dropPercent);

  const long = F.sizeCircuit(far("80"), d);
  // every size that carries the current still drops too much -> no size, loudly
  assert.equal(long.ok, false);
  assert.equal(long.reason, "no-size");
  assert.match(long.detail, /voltage drop 4\.54% exceeds the permitted 3\.00%/);
  assert.equal(long.chosen, undefined);
  // and the rejection of each size is recorded, so the electrician can see why
  assert.ok(long.tried.every((t) => t.fails.length > 0));
});

test("with no permitted drop loaded the drop is shown but nothing is checked against it", () => {
  const d = loaded();
  d.limits = null;
  const r = F.sizeCircuit(base({ lengthM: "80", loads: [{ label: "Sockets", watts: "6000", qty: "1", category: "sockets", kind: "1ph", phase: "R" }] }), d);
  assert.equal(r.ok, true);
  assert.ok(r.chosen.drop.dropBP > 300n, "the drop is still computed");
  assert.equal(r.limits, null);
  assert.ok(r.warnings.some((w) => /nothing is being checked against it/.test(w)), r.warnings.join("|"));
});

/* ---------------- breaker coordination ---------------- */

test("Ib <= In <= Iz holds on the chosen size and every number is reported", () => {
  const r = F.sizeCircuit(base(), loaded());
  assert.equal(r.ok, true);
  assert.equal(r.designCurrentMA, 3376n);                // 1000 W x 0.66 = 660 W / (230 x 0.85)
  assert.equal(r.breaker.rating, 10000n);                // smallest loaded rating >= Ib
  assert.equal(r.coordination.holds, true);
  assert.equal(r.coordination.ibMA, 3376n);
  assert.equal(r.coordination.inMA, 10000n);
  assert.equal(r.coordination.izMA, r.chosen.derating.capacityMA);
  assert.equal(r.coordination.izMA, 11000n);             // tabulated, nothing derated away
  assert.equal(F.fmtSize(r.chosen.cable.size), "1.5");
  assert.equal(r.chosen.cable.edition, "FIXTURE");
});

test("a breaker rating that cannot be coordinated with any available cable size blocks the result", () => {
  const d = loaded();
  d.cables = d.cables.filter((c) => c.phase === "1ph" && c.size <= 250n); // 1.5 and 2.5 only
  d.breakers = d.breakers.filter((b) => b.rating === 20000n);             // only a 20 A device
  const r = F.sizeCircuit(base(), d);
  // 2.5 mm2 carries 21 A >= Ib 13.6 A, but 21 A is NOT >= ... it is; so use derating to pull Iz under In
  const derated = F.sizeCircuit(base({ deratingLabels: ["grouping:FIXTURE grouping"] }), d);
  assert.equal(r.ok, true, "undercooked fixture sanity: without derating 2.5 mm2 is fine");
  assert.equal(derated.ok, false);
  assert.equal(derated.reason, "no-size");
  assert.match(derated.detail, /In ≤ Iz fails/);
  assert.equal(derated.chosen, undefined);
});

test("no loaded breaker rating reaches the design current: no size is offered at all", () => {
  const d = loaded();
  d.breakers = d.breakers.filter((b) => b.rating === 10000n);
  // 2000 W of sockets draws 10.23 A — above the only device in the list
  const r = F.sizeCircuit(base({ loads: [{ watts: "2000", qty: "1", category: "sockets", kind: "1ph", phase: "R" }] }), d);
  assert.equal(r.reason, "no-breaker");
  assert.equal(r.chosen, undefined);
  assert.match(r.detail, /cannot be protected by anything you can buy/);
});

/* ---------------- refusals ---------------- */

test("a zero or negative run length is refused", () => {
  for (const len of ["0", "-5", "0.000"]) {
    const r = F.sizeCircuit(base({ lengthM: len }), loaded());
    assert.equal(r.reason, "input", "length " + len);
    assert.ok(r.errors.some((e) => /Run length must be greater than zero/.test(e)), len);
  }
  const blank = F.sizeCircuit(base({ lengthM: "" }), loaded());
  assert.ok(blank.errors.some((e) => /Run length is required/.test(e)));
});

test("a zero or negative load, or a zero quantity, is refused", () => {
  for (const w of ["0", "-100"]) {
    const r = F.sizeCircuit(base({ loads: [{ watts: w, qty: "1", category: "lighting", kind: "1ph", phase: "R" }] }), loaded());
    assert.ok(r.errors.some((e) => /must be greater than zero watts/.test(e)), w);
  }
  const q = F.sizeCircuit(base({ loads: [{ watts: "500", qty: "0", category: "lighting", kind: "1ph", phase: "R" }] }), loaded());
  assert.ok(q.errors.some((e) => /quantity must be at least 1/.test(e)));
  const none = F.sizeCircuit(base({ loads: [] }), loaded());
  assert.ok(none.errors.some((e) => /Add at least one load/.test(e)));
});

test("a load with no category is refused — the category is what diversity is looked up by", () => {
  const r = F.sizeCircuit(base({ loads: [{ watts: "500", qty: "1", category: "  ", kind: "1ph", phase: "R" }] }), loaded());
  assert.ok(r.errors.some((e) => /load category is required/.test(e)));
});

test("a power factor of zero or above one is refused", () => {
  assert.ok(F.sizeCircuit(base({ pf: "0" }), loaded()).errors.some((e) => /Power factor must be greater than zero/.test(e)));
  assert.ok(F.sizeCircuit(base({ pf: "1.2" }), loaded()).errors.some((e) => /cannot be greater than 1/.test(e)));
});

/* ---------------- protective conductor ---------------- */

test("the adiabatic equation S = sqrt(I^2 t) / k is computed and matched to the operator's sizes", () => {
  const sizes = [{ size: 250n }, { size: 600n }, { size: 1600n }, { size: 2500n }];
  // 3000 A, 0.4 s, k = 100 -> sqrt(3000^2 x 0.4) / 100 = 18.9737 mm2
  const e = F.earthConductor(3000000n, 400n, 10000n, sizes);
  assert.equal(e.minimumX100, 1897n);
  assert.equal(e.pick.size, 2500n, "smallest size in THEIR table at or above the minimum");

  const none = F.earthConductor(3000000n, 400n, 10000n, [{ size: 250n }]);
  assert.equal(none.pick, null, "no size large enough must report null, not the biggest available");
});

test("an earth-conductor entry not in the loaded table is called out", () => {
  const r = F.sizeCircuit(base({ earthLabel: "not loaded", faultCurrent: "3000" }), loaded());
  assert.equal(r.ok, true);
  assert.equal(r.earth, null);
  assert.ok(r.warnings.some((w) => /is not in the loaded table/.test(w)));
});

test("the protective conductor reports its basis and warns when no size is big enough", () => {
  const r = F.sizeCircuit(base({ earthLabel: "FIXTURE k", faultCurrent: "3000" }), loaded());
  assert.equal(r.earth.minimumX100, 1897n);
  assert.equal(r.earth.source.edition, "FIXTURE");
  assert.equal(r.earth.pick, null);                       // 1ph fixture tops out at 6 mm2
  assert.ok(r.warnings.some((w) => /no size that large/.test(w)));
});

/* ---------------- the basis of every number ---------------- */

test("every result carries its basis: load, diversity, table row, derating chain, margin", () => {
  const r = F.sizeCircuit(base({ deratingLabels: ["grouping:FIXTURE grouping", "ambient:FIXTURE ambient"], lengthM: "25" }), loaded());
  assert.equal(r.ok, true);
  assert.equal(r.draft, true, "a result is DRAFT until the operator confirms the loaded figures");
  assert.equal(r.loads[0].diversity, 6600n);
  assert.equal(r.loads[0].diversitySource.table, SRC.table);
  assert.deepEqual(r.chain.map((s) => s.kind), ["grouping", "ambient"]);
  assert.equal(r.chain[0].source.table, SRC.table);
  assert.equal(r.chosen.cable.table, SRC.table);
  assert.equal(r.chosen.cable.amps, 21000n);              // tabulated, before derating
  assert.equal(r.chosen.derating.capacityMA, 15792n);     // 21 x 0.80 x 0.94
  assert.equal(r.designCurrentMA, 3376n);
  assert.equal(r.marginBP, 36777n);                       // (15.792 - 3.376) / 3.376 = 367.77 %
  assert.equal(r.limits.table, SRC.table);
  assert.equal(r.selection.method, "Method X");
});

/* ---------------- integer maths ---------------- */

test("integer square root, sqrt(3) and sin(phi) are exact to their stated scale", () => {
  assert.equal(F.isqrt(0n), 0n);
  assert.equal(F.isqrt(1n), 1n);
  assert.equal(F.isqrt(144n), 12n);
  assert.equal(F.isqrt(143n), 11n);
  assert.equal(F.SQRT3_E9, 1732050807n);
  assert.equal(F.sinFromCos(10000n), 0n);
  assert.equal(F.sinFromCos(8000n), 6000n);
  assert.throws(() => F.sinFromCos(10001n), RangeError);
  assert.throws(() => F.isqrt(-1n), RangeError);
});

test("division rounds half away from zero, both signs", () => {
  assert.equal(F.divRound(5n, 2n), 3n);
  assert.equal(F.divRound(-5n, 2n), -3n);
  assert.equal(F.divRound(4n, 2n), 2n);
  assert.throws(() => F.divRound(1n, 0n), RangeError);
});
