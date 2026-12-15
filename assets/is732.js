/* IS 732 load & cable-size calculator — pure logic. No DOM, no network, no floats.
   =========================================================================
   WHAT THIS FILE IS ALLOWED TO CONTAIN

     Arithmetic only. Not one current-carrying capacity, derating factor,
     diversity factor, permitted voltage drop or breaker rating appears
     here or anywhere else in the tool — they all come from the operator's
     own copy of IS 732 and the National Electrical Code, loaded through
     assets/is732data.js. There is no default and no fallback: with no
     cable table loaded this file returns a blocked result and no size.

   UNITS IN THE DATA MODEL (every stored number is a BigInt of a named unit)

     power ............. mW        milliwatts (W x 1000)
     apparent power .... mVA       millivolt-amperes (VA x 1000)
     current ........... mA        milliamperes
     voltage ........... mV        millivolts
     length ............ mm        millimetres
     resistance ........ uohm/m    microohm per metre (mohm/m x 1000)
     cross-section ..... mm2x100   hundredths of mm2 (2.5 -> 250n)
     factor / cos phi .. f10000    ten-thousandths (0.87 -> 8700n)
     percent ........... bp        hundredths of a percent (3% -> 300n)
     time .............. ms        milliseconds

   ROUNDING

     Every division rounds half away from zero (divRound); BigInt
     multiplication is exact, so nothing is lost in between. sqrt(3) and
     sin(phi) are integer square roots taken at 1e9 and 1e4 and are floored
     (error below one part in 1e9 and 1e4 respectively). A derating chain
     reports each step from the exact product of the factors so far, so the
     displayed steps are ordered but the final capacity does not depend on
     the order they were applied in. Cable size is never rounded: it is
     chosen from the sizes in the operator's own table.

   Works as a browser global (window.IS732) and as a CommonJS module.
   ========================================================================= */
(function (root) {
  "use strict";

  var Data = (typeof module === "object" && module.exports)
    ? require("./is732data.js")
    : root.IS732Data;

  /* ---------------- integer maths ---------------- */

  function divRound(n, d) { // half away from zero, d > 0
    if (d <= 0n) throw new RangeError("divRound: divisor must be positive");
    if (n < 0n) return -divRound(-n, d);
    return (n * 2n + d) / (2n * d);
  }

  // floor(sqrt(n)) for BigInt n >= 0 (Newton's method)
  function isqrt(n) {
    if (n < 0n) throw new RangeError("isqrt: negative");
    if (n < 2n) return n;
    var x = n, y = (x + 1n) / 2n;
    while (y < x) { x = y; y = (x + n / x) / 2n; }
    return x;
  }

  var S3 = isqrt(3n * 10n ** 18n);          // sqrt(3) x 1e9, floored
  var E9 = 10n ** 9n;

  // sin(phi) in f10000 from cos(phi) in f10000, via sin = sqrt(1 - cos^2)
  function sinFromCos(cos) {
    if (cos < 0n || cos > 10000n) throw new RangeError("power factor out of range");
    return isqrt(100000000n - cos * cos);
  }

  /* ---------------- exact parsing ----------------
     Decimal STRING -> BigInt scaled by 10^dp.
       ""        -> null       (blank; the caller decides whether that is an error)
       malformed -> undefined  (a typo must never become a quantity)
     A raw JSON number is rejected on purpose: JSON numbers are binary
     floats and 7.41 is not representable as one. */

  function parseScaled(text, dp) {
    if (typeof text === "number") return undefined; // see above
    var t = String(text == null ? "" : text).trim().replace(/,/g, "");
    if (t === "") return null;
    var m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(t);
    if (!m || (m[2] === "" && !m[3])) return undefined;
    var frac = m[3] || "";
    var v = BigInt((m[2] || "0") + (frac + "0".repeat(dp)).slice(0, dp));
    if (frac.length > dp && frac.charCodeAt(dp) >= 53) v += 1n; // half-up on first dropped digit
    return m[1] === "-" ? -v : v;
  }

  function parseCount(text) {
    if (typeof text === "number") return undefined;
    var s = String(text == null ? "" : text).trim();
    if (s === "") return null;
    return /^-?\d+$/.test(s) ? BigInt(s) : undefined;
  }

  /* ---------------- formatting ---------------- */

  function fmt(scaled, dp, outDp) {
    if (scaled === null || scaled === undefined) return "—";
    var neg = scaled < 0n; if (neg) scaled = -scaled;
    if (outDp === undefined) outDp = dp;
    if (outDp < dp) scaled = divRound(scaled, 10n ** BigInt(dp - outDp));
    else if (outDp > dp) scaled = scaled * 10n ** BigInt(outDp - dp);
    var s = scaled.toString().padStart(outDp + 1, "0");
    var whole = s.slice(0, s.length - outDp) || "0";
    var frac = outDp ? "." + s.slice(s.length - outDp) : "";
    return (neg ? "-" : "") + whole + frac;
  }

  var fmtA    = function (mA) { return fmt(mA, 3, 2); };          // amperes, 2 dp
  var fmtV    = function (mV) { return fmt(mV, 3, 2); };          // volts, 2 dp
  var fmtPct  = function (bp) { return fmt(bp, 2, 2); };          // percent, 2 dp
  var fmtSize = function (x100) { return fmt(x100, 2, 2).replace(/\.?0+$/, ""); };
  var fmtFac  = function (f) { return fmt(f, 4, 4).replace(/0+$/, "").replace(/\.$/, ""); };
  var fmtW    = function (mW) { return fmt(mW, 3, 0); };          // watts, whole

  /* ================= 1. loading the operator's tables =================
     A row is accepted only if every number parses exactly AND the row
     names the table and the edition it was read from. A figure can never
     appear in a result with nothing behind it. */

  function reqStr(row, key, where, errors) {
    var v = row && row[key];
    if (typeof v !== "string" || v.trim() === "") {
      errors.push(where + ": \"" + key + "\" is required and must be a non-empty string");
      return null;
    }
    return v.trim();
  }

  function reqNum(row, key, dp, where, errors, opts) {
    var raw = row ? row[key] : undefined;
    if (opts && opts.optional && (raw === undefined || raw === null || raw === "")) return null;
    var v = parseScaled(raw, dp);
    if (v === undefined) {
      errors.push(where + ": \"" + key + "\" must be a decimal STRING, e.g. \"2.5\" — a JSON number is a binary float and is rejected");
      return undefined;
    }
    if (v === null) { errors.push(where + ": \"" + key + "\" is required"); return undefined; }
    if (v <= 0n) { errors.push(where + ": \"" + key + "\" must be greater than zero"); return undefined; }
    return v;
  }

  function src(row, where, errors) {
    return { table: reqStr(row, "table", where, errors), edition: reqStr(row, "edition", where, errors) };
  }

  var PHASES = { "1ph": 1, "3ph": 1 };

  // Returns { data, errors }. data.cables etc. are [] when absent — never a default row.
  function loadTables(raw) {
    var errors = [];
    var out = { cables: [], derating: [], diversity: [], limits: null, breakers: [], earth: [] };
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      return { data: out, errors: ["The table file must be a JSON object with cables / derating / diversity / limits / breakers / earth keys."] };
    }

    function list(key) {
      var v = raw[key];
      if (v === undefined || v === null) return [];
      if (!Array.isArray(v)) { errors.push("\"" + key + "\" must be a list"); return []; }
      return v;
    }

    list("cables").forEach(function (r, i) {
      var w = "cables[" + i + "]";
      var e = [];
      var row = {
        size: reqNum(r, "size", 2, w, e),
        material: reqStr(r, "material", w, e),
        insulation: reqStr(r, "insulation", w, e),
        method: reqStr(r, "method", w, e),
        phase: reqStr(r, "phase", w, e),
        amps: reqNum(r, "amps", 3, w, e),
        r: reqNum(r, "mohmPerM", 3, w, e),
        x: reqNum(r, "xmohmPerM", 3, w, e, { optional: true })
      };
      if (row.phase && !PHASES[row.phase]) e.push(w + ": \"phase\" must be \"1ph\" or \"3ph\"");
      var s = src(r, w, e);
      if (e.length) { errors.push.apply(errors, e); return; }
      row.table = s.table; row.edition = s.edition;
      out.cables.push(row);
    });

    list("derating").forEach(function (r, i) {
      var w = "derating[" + i + "]";
      var e = [];
      var kind = reqStr(r, "kind", w, e);
      if (kind && kind !== "grouping" && kind !== "ambient") e.push(w + ": \"kind\" must be \"grouping\" or \"ambient\"");
      var row = { kind: kind, label: reqStr(r, "label", w, e), factor: reqNum(r, "factor", 4, w, e) };
      var s = src(r, w, e);
      if (e.length) { errors.push.apply(errors, e); return; }
      row.table = s.table; row.edition = s.edition;
      out.derating.push(row);
    });

    list("diversity").forEach(function (r, i) {
      var w = "diversity[" + i + "]";
      var e = [];
      var row = { category: reqStr(r, "category", w, e), factor: reqNum(r, "factor", 4, w, e) };
      var s = src(r, w, e);
      if (e.length) { errors.push.apply(errors, e); return; }
      row.table = s.table; row.edition = s.edition;
      out.diversity.push(row);
    });

    list("breakers").forEach(function (r, i) {
      var w = "breakers[" + i + "]";
      var e = [];
      var row = { rating: reqNum(r, "rating", 3, w, e), type: reqStr(r, "type", w, e) };
      var s = src(r, w, e);
      if (e.length) { errors.push.apply(errors, e); return; }
      row.table = s.table; row.edition = s.edition;
      out.breakers.push(row);
    });

    list("earth").forEach(function (r, i) {
      var w = "earth[" + i + "]";
      var e = [];
      var row = { label: reqStr(r, "label", w, e), k: reqNum(r, "k", 2, w, e), ms: reqNum(r, "seconds", 3, w, e) };
      var s = src(r, w, e);
      if (e.length) { errors.push.apply(errors, e); return; }
      row.table = s.table; row.edition = s.edition;
      out.earth.push(row);
    });

    if (raw.limits !== undefined && raw.limits !== null) {
      var w = "limits";
      var e = [];
      var dp = reqNum(raw.limits, "dropPercent", 2, w, e);
      var s = src(raw.limits, w, e);
      if (e.length) errors.push.apply(errors, e);
      else out.limits = { dropPercent: dp, table: s.table, edition: s.edition };
    }

    out.cables.sort(function (a, b) { return a.size < b.size ? -1 : a.size > b.size ? 1 : 0; });
    out.breakers.sort(function (a, b) { return a.rating < b.rating ? -1 : a.rating > b.rating ? 1 : 0; });
    return { data: out, errors: errors };
  }

  // Parse text the operator pasted. A parse error surfaces as an error, never as an empty table.
  function parseTables(text) {
    var t = String(text == null ? "" : text).trim();
    if (t === "") return { data: Data.EMPTY, errors: [], empty: true };
    var raw;
    try { raw = JSON.parse(t); }
    catch (err) { return { data: Data.EMPTY, errors: ["Could not read the table file as JSON: " + err.message], empty: false }; }
    var res = loadTables(raw);
    res.empty = false;
    return res;
  }

  // The blank template, generated from the published shape. No values, by design.
  function blankTemplate() {
    var out = {};
    Object.keys(Data.SHAPE).forEach(function (key) {
      var spec = Data.SHAPE[key];
      var row = { "_what": spec.what };
      spec.fields.forEach(function (f) { row[f[0]] = "<" + f[1] + ">"; });
      out[key] = key === "limits" ? row : [row];
    });
    return JSON.stringify(out, null, 2) + "\n";
  }

  /* ================= 2. derived: load summation and diversity =================
     This is arithmetic, not a table. The diversity FACTOR is a table value;
     multiplying by it is not. A category with no factor in the loaded table
     gets none applied — the row says so and the result is flagged. Silently
     assuming 1.0 would hide the fact that nobody chose it. */

  function diversityFor(category, data) {
    for (var i = 0; i < data.diversity.length; i++) {
      if (data.diversity[i].category === category) return data.diversity[i];
    }
    return null;
  }

  // rows: [{ label, watts, qty, category, kind }] -> per-load connected and design power
  function summariseLoads(rows, data) {
    var errors = [], out = [], connected = 0n, design = 0n, anyMissing = false;
    (rows || []).forEach(function (r, i) {
      var w = "Load " + (i + 1) + (r && r.label ? " (" + r.label + ")" : "");
      var watts = parseScaled(r ? r.watts : "", 3);
      var qty = parseCount(r ? (r.qty === undefined || r.qty === "" ? "1" : r.qty) : "1");
      if (watts === undefined) { errors.push(w + ": the load must be a number in watts"); return; }
      if (watts === null) { errors.push(w + ": the load in watts is required"); return; }
      if (watts <= 0n) { errors.push(w + ": the load must be greater than zero watts"); return; }
      if (qty === undefined) { errors.push(w + ": quantity must be a whole number"); return; }
      if (qty <= 0n) { errors.push(w + ": quantity must be at least 1"); return; }
      if (r.kind !== "1ph" && r.kind !== "3ph") { errors.push(w + ": phase must be \"1ph\" or \"3ph\""); return; }
      var cat = typeof r.category === "string" ? r.category.trim() : "";
      if (cat === "") { errors.push(w + ": a load category is required — it is what the diversity factor is looked up by"); return; }

      var conn = watts * qty;
      var div = diversityFor(cat, data);
      var des = div ? divRound(conn * div.factor, 10000n) : conn;
      if (!div) anyMissing = true;
      connected += conn; design += des;
      out.push({
        label: (r.label || "").trim() || ("Load " + (i + 1)),
        category: cat, kind: r.kind, phase: r.kind === "3ph" ? "RYB" : (r.phase || "R"),
        qty: qty, eachMW: watts, connectedMW: conn, designMW: des,
        diversity: div ? div.factor : null,
        diversitySource: div ? { table: div.table, edition: div.edition } : null
      });
    });
    return { loads: out, connectedMW: connected, designMW: design, missingDiversity: anyMissing, errors: errors };
  }

  /* ================= 3. derived: design current =================
     single phase  I = P / (V_LN * pf)
     three phase   I = P / (sqrt(3) * V_LL * pf)
     A single-phase load on a three-phase supply draws its current in ONE
     phase; a three-phase load draws line current in all three. The worst
     loaded phase is what sizes the cable, so the phases are summed
     separately and the maximum is taken. */

  function currentMA(designMW, vMV, pf, threePhase) {
    if (vMV <= 0n || pf <= 0n) throw new RangeError("currentMA: voltage and power factor must be positive");
    return threePhase
      ? divRound(designMW * 10n ** 16n, S3 * vMV * pf)
      : divRound(designMW * 10n ** 7n, vMV * pf);
  }

  function lineToNeutralMV(vllMV) { return divRound(vllMV * E9, S3); }

  var PHASE_KEYS = ["R", "Y", "B"];

  function phaseCurrents(loads, supply, vMV, pf) {
    var three = supply === "3ph";
    var vln = three ? lineToNeutralMV(vMV) : vMV;
    var tot = three ? { R: 0n, Y: 0n, B: 0n } : { L: 0n };
    loads.forEach(function (ld) {
      if (ld.kind === "3ph") {
        var i3 = currentMA(ld.designMW, vMV, pf, true);
        ld.currentMA = i3;
        if (three) { tot.R += i3; tot.Y += i3; tot.B += i3; }
        else tot.L += i3;
      } else {
        var i1 = currentMA(ld.designMW, vln, pf, false);
        ld.currentMA = i1;
        if (three) tot[PHASE_KEYS.indexOf(ld.phase) >= 0 ? ld.phase : "R"] += i1;
        else tot.L += i1;
      }
    });
    var keys = Object.keys(tot), max = 0n;
    keys.forEach(function (k) { if (tot[k] > max) max = tot[k]; });
    return { perPhase: tot, designCurrentMA: max, lineToNeutralMV: vln };
  }

  /* ================= 4. derived: the derating chain =================
     Each step is reported from the exact product of the factors applied so
     far, so the chain reads in the order the operator applied it (grouping,
     then ambient) while the final capacity is independent of that order. */

  function deratingChain(tabulatedMA, factors) {
    var steps = [], prod = 1n, scale = 1n;
    factors.forEach(function (f) {
      prod *= f.factor; scale *= 10000n;
      steps.push({
        kind: f.kind, label: f.label, factor: f.factor,
        source: { table: f.table, edition: f.edition },
        runningMA: divRound(tabulatedMA * prod, scale)
      });
    });
    return { steps: steps, capacityMA: divRound(tabulatedMA * prod, scale) };
  }

  /* ================= 5. derived: voltage drop =================
     single phase  Vd = 2 * I * L * (R cos(phi) + X sin(phi))
     three phase   Vd = sqrt(3) * I * L * (R cos(phi) + X sin(phi))
     R and X per metre are table values from the operator's cable row. With
     no reactance in the row the drop is resistance-only and says so. */

  function voltageDrop(currentMA_, lengthMM, rUohm, xUohm, pf, supply, refMV) {
    var sin = sinFromCos(pf);
    var zUohm = divRound(rUohm * pf + (xUohm === null ? 0n : xUohm) * sin, 10000n);
    var dropMV = supply === "3ph"
      ? divRound(S3 * currentMA_ * lengthMM * zUohm, E9 * E9)
      : divRound(2n * currentMA_ * lengthMM * zUohm, E9);
    return {
      dropMV: dropMV,
      dropBP: divRound(dropMV * 10000n, refMV),
      zUohmPerM: zUohm, sinPhi: sin,
      resistanceOnly: xUohm === null
    };
  }

  /* ================= 6. derived: protective conductor =================
     The adiabatic equation S = sqrt(I^2 * t) / k. The equation is the
     tool's; k and t are read from the operator's table. The resulting
     minimum is then matched to the smallest size in THEIR cable table —
     the tool has no size series of its own. */

  function earthConductor(faultMA, msec, kX100, cables) {
    var a = faultMA * faultMA * msec;              // (mA)^2 * ms
    var minX100 = divRound(10000n * isqrt(a * E9), E9 * kX100);
    var pick = null;
    for (var i = 0; i < cables.length; i++) {
      if (cables[i].size >= minX100) { pick = cables[i]; break; }
    }
    return { minimumX100: minX100, pick: pick };
  }

  /* ================= 7. the whole sizing run ================= */

  function pickBreaker(ibMA, breakers) {
    for (var i = 0; i < breakers.length; i++) {
      if (breakers[i].rating >= ibMA) return breakers[i];
    }
    return null;
  }

  function blocked(reason, detail, extra) {
    var r = { ok: false, blocked: true, reason: reason, detail: detail, errors: [], warnings: [] };
    if (extra) Object.keys(extra).forEach(function (k) { r[k] = extra[k]; });
    return r;
  }

  /* input: see README. Returns either a blocked result (no size at all) or a
     full result carrying the basis of every number in it. */
  function sizeCircuit(input, data) {
    input = input || {};
    var errors = [], warnings = [];

    var supply = input.supply;
    if (supply !== "1ph" && supply !== "3ph") errors.push("Supply must be single phase (1ph) or three phase (3ph).");

    var vMV = parseScaled(input.voltage, 3);
    if (vMV === undefined) errors.push("Nominal voltage must be a number.");
    else if (vMV === null) errors.push("Nominal voltage is required.");
    else if (vMV <= 0n) errors.push("Nominal voltage must be greater than zero.");

    var pf = parseScaled(input.pf, 4);
    if (pf === undefined) errors.push("Power factor must be a number.");
    else if (pf === null) errors.push("Power factor is required.");
    else if (pf <= 0n) errors.push("Power factor must be greater than zero.");
    else if (pf > 10000n) errors.push("Power factor cannot be greater than 1.");

    var lenMM = parseScaled(input.lengthM, 3);
    if (lenMM === undefined) errors.push("Run length must be a number in metres.");
    else if (lenMM === null) errors.push("Run length is required.");
    else if (lenMM <= 0n) errors.push("Run length must be greater than zero metres.");
    // metres parsed at 3 dp is the same integer as millimetres, so lenMM needs no conversion.

    var sum = summariseLoads(input.loads, data);
    errors = errors.concat(sum.errors);
    if (!sum.loads.length && !sum.errors.length) errors.push("Add at least one load.");

    if (supply === "1ph" && sum.loads.some(function (l) { return l.kind === "3ph"; })) {
      errors.push("A three-phase load cannot sit on a single-phase supply.");
    }

    // Unknown selections are rejected against the loaded table, never trusted from the form.
    var chain = [];
    (input.deratingLabels || []).forEach(function (key) {
      var hit = null;
      data.derating.forEach(function (d) { if (d.kind + ":" + d.label === key) hit = d; });
      if (!hit) errors.push("Derating factor \"" + key + "\" is not in the loaded table.");
      else chain.push(hit);
    });

    // The missing table outranks an input typo: it is the reason the tool can
    // produce nothing at all, and on a fresh page it is what must be read first.
    if (!data.cables.length) {
      return blocked("no-table",
        "No cable table is loaded, so this tool will not state a cable size. Current-carrying capacity is a table value read from IS 732 — this tool ships none and has no default to fall back on.",
        { loads: sum.loads, errors: errors });
    }

    if (errors.length) return blocked("input", "Fix the inputs before a size can be worked out.", { errors: errors, loads: sum.loads });

    var candidates = data.cables.filter(function (c) {
      return c.phase === supply
        && c.material === input.material
        && c.insulation === input.insulation
        && c.method === input.method;
    });
    if (!candidates.length) {
      return blocked("no-rows",
        "Your table has no rows for " + (input.material || "?") + " / " + (input.insulation || "?") +
        " / " + (input.method || "?") + " on a " + (supply === "3ph" ? "three-phase" : "single-phase") +
        " supply. Add those rows from your copy of the table — the tool will not substitute a different row.",
        { loads: sum.loads });
    }

    var ph = phaseCurrents(sum.loads, supply, vMV, pf);
    var ib = ph.designCurrentMA;
    // The entered voltage is what the drop is a percentage of: line-to-neutral
    // on a single-phase supply, line-to-line on a three-phase one.
    var refMV = vMV;

    var breaker = data.breakers.length ? pickBreaker(ib, data.breakers) : null;
    if (!data.breakers.length) {
      warnings.push("No breaker ratings are loaded, so the cable is sized against the design current alone. Load the ratings you can buy to check Ib ≤ In ≤ Iz.");
    } else if (!breaker) {
      // Ib <= In cannot hold, so there is no device that can protect this
      // circuit. A cable size on its own would leave it unprotected.
      return blocked("no-breaker",
        "No breaker rating in your list is at or above the design current of " + fmtA(ib) +
        " A, so this circuit cannot be protected by anything you can buy. Ib ≤ In cannot hold, and a cable size on its own would leave the circuit unprotected.",
        { loads: sum.loads, designCurrentMA: ib, perPhase: ph.perPhase, warnings: warnings });
    }
    var inMA = breaker ? breaker.rating : null;

    if (!data.limits) {
      warnings.push("No permitted voltage drop is loaded. The drop is still worked out and shown, but nothing is being checked against it — the permitted percentage is a code value, not one this tool will guess.");
    }
    if (sum.missingDiversity) {
      warnings.push("One or more load categories have no diversity factor in the loaded table. No diversity was applied to them — the full connected load is carried through. The tool did not assume 1.0 on your behalf.");
    }

    // Walk the sizes smallest-first, recording why each one was rejected.
    var tried = [];
    var chosen = null;
    candidates.forEach(function (c) {
      var dr = deratingChain(c.amps, chain);
      var vd = voltageDrop(ib, lenMM, c.r, c.x, pf, supply, refMV); // mohm/m parsed at 3 dp IS uohm/m
      var fails = [];
      if (dr.capacityMA < ib) fails.push("derated capacity " + fmtA(dr.capacityMA) + " A is below the design current " + fmtA(ib) + " A");
      if (inMA !== null && dr.capacityMA < inMA) fails.push("derated capacity " + fmtA(dr.capacityMA) + " A is below the breaker rating " + fmtA(inMA) + " A (In ≤ Iz fails)");
      if (data.limits && vd.dropBP > data.limits.dropPercent) fails.push("voltage drop " + fmtPct(vd.dropBP) + "% exceeds the permitted " + fmtPct(data.limits.dropPercent) + "%");
      var row = { cable: c, derating: dr, drop: vd, fails: fails, ok: fails.length === 0 };
      tried.push(row);
      if (!chosen && row.ok) chosen = row;
    });

    if (!chosen) {
      var why = tried.length ? tried[tried.length - 1].fails.join("; ") : "";
      return blocked("no-size",
        "No size in your table satisfies this circuit. The largest size tried (" + fmtSize(tried[tried.length - 1].cable.size) +
        " mm²) still fails: " + why + ". Add larger sizes from your table, shorten the run, split the load, or reconsider the derating conditions.",
        { loads: sum.loads, tried: tried, designCurrentMA: ib, perPhase: ph.perPhase, breaker: breaker, warnings: warnings });
    }

    // Earth conductor is optional: with no k / t it is simply not reported.
    var earth = null;
    var earthRow = null;
    data.earth.forEach(function (e) { if (e.label === input.earthLabel) earthRow = e; });
    var faultMA = parseScaled(input.faultCurrent, 3);
    if (input.earthLabel && !earthRow) warnings.push("Earth-conductor entry \"" + input.earthLabel + "\" is not in the loaded table.");
    if (faultMA === undefined) warnings.push("Prospective fault current is not a number, so the protective conductor was not worked out.");
    if (earthRow && faultMA !== null && faultMA !== undefined && faultMA > 0n) {
      var ec = earthConductor(faultMA, earthRow.ms, earthRow.k, data.cables);
      earth = {
        faultMA: faultMA, k: earthRow.k, ms: earthRow.ms, label: earthRow.label,
        source: { table: earthRow.table, edition: earthRow.edition },
        minimumX100: ec.minimumX100, pick: ec.pick
      };
      if (!ec.pick) warnings.push("The protective conductor needs at least " + fmtSize(ec.minimumX100) + " mm² and your table has no size that large.");
    } else if (earthRow && faultMA !== null && faultMA !== undefined && faultMA <= 0n) {
      warnings.push("Prospective fault current must be greater than zero for the protective conductor to be worked out.");
    }

    var marginBP = divRound((chosen.derating.capacityMA - ib) * 10000n, ib);

    return {
      ok: true, blocked: false, errors: [], warnings: warnings,
      supply: supply, voltageMV: vMV, lineToNeutralMV: ph.lineToNeutralMV, pf: pf, lengthMM: lenMM,
      loads: sum.loads, connectedMW: sum.connectedMW, designMW: sum.designMW,
      missingDiversity: sum.missingDiversity,
      perPhase: ph.perPhase, designCurrentMA: ib,
      breaker: breaker, coordination: inMA === null ? null : {
        ibMA: ib, inMA: inMA, izMA: chosen.derating.capacityMA,
        holds: ib <= inMA && inMA <= chosen.derating.capacityMA
      },
      chosen: chosen, tried: tried, chain: chosen.derating.steps,
      limits: data.limits, earth: earth,
      selection: { material: input.material, insulation: input.insulation, method: input.method },
      marginBP: marginBP,
      draft: true // lifted only when the operator confirms every loaded figure
    };
  }

  var api = {
    divRound: divRound, isqrt: isqrt, sinFromCos: sinFromCos, SQRT3_E9: S3,
    currentMA: currentMA, lineToNeutralMV: lineToNeutralMV, phaseCurrents: phaseCurrents,
    summariseLoads: summariseLoads, diversityFor: diversityFor,
    deratingChain: deratingChain, voltageDrop: voltageDrop, earthConductor: earthConductor,
    pickBreaker: pickBreaker, sizeCircuit: sizeCircuit,
    parseScaled: parseScaled, parseCount: parseCount,
    fmt: fmt, fmtA: fmtA, fmtV: fmtV, fmtPct: fmtPct, fmtSize: fmtSize, fmtFac: fmtFac, fmtW: fmtW,
    loadTables: loadTables, parseTables: parseTables, blankTemplate: blankTemplate,
    SHAPE: Data.SHAPE
  };
  root.IS732 = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
