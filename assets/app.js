/* IS 732 load & cable-size calculator — DOM wiring only.
   All arithmetic is in is732.js; all table values come from the operator's own
   paste. Nothing here invents a number, and nothing leaves the browser. */
(function () {
  "use strict";

  var F = window.IS732;
  var SHAPE = window.IS732Data.SHAPE;
  var EMPTY = window.IS732Data.EMPTY;

  var LS_TABLE = "omsme-is732-table";
  var LS_CONFIRM = "omsme-is732-confirm";

  var state = { data: EMPTY, errors: [], loadedRaw: "", confirmed: false, supply: "1ph" };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s === undefined || s === null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function store(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  function recall(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }

  /* ---------------- the required shape, rendered instead of an example ---------------- */

  function renderShape() {
    var html = "";
    Object.keys(SHAPE).forEach(function (key) {
      var g = SHAPE[key];
      html += '<div class="shape"><h4>' + esc(key) + "</h4><p>" + esc(g.what) + "</p>" +
        '<table><thead><tr><th>field</th><th>what goes in it</th></tr></thead><tbody>';
      g.fields.forEach(function (f) {
        html += '<tr><td class="f">' + esc(f[0]) + "</td><td>" + esc(f[1]) + "</td></tr>";
      });
      html += "</tbody></table></div>";
    });
    $("shape-render").innerHTML = html;
  }

  /* ---------------- loading the operator's table ---------------- */

  function setTables(text, persist) {
    var res = F.parseTables(text);
    state.data = res.data;
    state.errors = res.errors;
    state.loadedRaw = res.errors.length ? "" : text;
    if (persist) store(LS_TABLE, res.errors.length ? "" : text);
    renderTableStatus();
    rebuildFromTable();
    compute();
  }

  function countBad(n) { return n === 0 ? ' class="n z"' : ' class="n"'; }

  function renderTableStatus() {
    var d = state.data;
    var box = $("table-status");
    var err = $("table-errors");

    err.innerHTML = state.errors.length
      ? "<b>The table was not loaded.</b><ul>" + state.errors.map(function (e) { return "<li>" + esc(e) + "</li>"; }).join("") + "</ul>"
      : "";

    var any = d.cables.length > 0;
    box.hidden = any;
    if (any) box.innerHTML = ""; // don't leave a stale "no table" heading in the DOM
    if (!any) {
      box.innerHTML = "<h3>No cable table loaded</h3>" +
        "<p>This tool has no current-carrying capacities of its own and will not produce a cable size without yours. " +
        "Paste your table below, or download the blank template, fill it from your copy of IS 732 and paste it back.</p>";
    }

    var sum = $("table-summary");
    if (!any && !d.derating.length && !d.diversity.length && !d.breakers.length) { sum.innerHTML = ""; $("confirm-wrap").hidden = true; return; }

    var eds = {};
    function note(rows) { rows.forEach(function (r) { eds[r.table + " — " + r.edition] = 1; }); }
    note(d.cables); note(d.derating); note(d.diversity); note(d.breakers); note(d.earth);
    if (d.limits) note([d.limits]);

    sum.innerHTML =
      '<div class="loaded">' +
      '<div><div' + countBad(d.cables.length) + ">" + d.cables.length + '</div><div class="l">cable rows</div></div>' +
      '<div><div' + countBad(d.derating.length) + ">" + d.derating.length + '</div><div class="l">derating factors</div></div>' +
      '<div><div' + countBad(d.diversity.length) + ">" + d.diversity.length + '</div><div class="l">diversity factors</div></div>' +
      '<div><div' + countBad(d.breakers.length) + ">" + d.breakers.length + '</div><div class="l">breaker ratings</div></div>' +
      '<div><div' + countBad(d.limits ? 1 : 0) + ">" + (d.limits ? F.fmtPct(d.limits.dropPercent) + "%" : "none") + '</div><div class="l">permitted voltage drop</div></div>' +
      '<div><div' + countBad(d.earth.length) + ">" + d.earth.length + '</div><div class="l">earth k values</div></div>' +
      "</div>" +
      '<div class="editions"><b>Every figure above is attributed to:</b><ul>' +
      Object.keys(eds).map(function (k) { return "<li>" + esc(k) + "</li>"; }).join("") +
      "</ul>These are the documents <b>you</b> named. This tool has not checked them and cannot.</div>";

    $("confirm-wrap").hidden = false;
  }

  /* ---------------- selects built from the loaded table ----------------
     Every <option> gets an explicit value. A placeholder is value="" so it can
     never submit its own label, and a selection is re-checked against the table
     inside sizeCircuit rather than trusted from the form. */

  function fill(sel, values, placeholder) {
    var keep = sel.value;
    sel.innerHTML = "";
    var ph = document.createElement("option");
    ph.value = "";
    ph.textContent = values.length ? placeholder : "— nothing in the loaded table —";
    sel.appendChild(ph);
    values.forEach(function (v) {
      var o = document.createElement("option");
      o.value = v;
      o.textContent = v;
      sel.appendChild(o);
    });
    sel.value = values.indexOf(keep) >= 0 ? keep : (values.length === 1 ? values[0] : "");
    sel.disabled = values.length === 0;
  }

  function uniq(rows, key) {
    var seen = {}, out = [];
    rows.forEach(function (r) { if (!seen[r[key]]) { seen[r[key]] = 1; out.push(r[key]); } });
    return out.sort();
  }

  function rebuildFromTable() {
    var d = state.data;
    var rows = d.cables.filter(function (c) { return c.phase === state.supply; });
    fill($("material"), uniq(rows, "material"), "— pick the conductor material —");
    var m = $("material").value;
    var r2 = rows.filter(function (c) { return !m || c.material === m; });
    fill($("insulation"), uniq(r2, "insulation"), "— pick the insulation —");
    var ins = $("insulation").value;
    var r3 = r2.filter(function (c) { return !ins || c.insulation === ins; });
    fill($("method"), uniq(r3, "method"), "— pick the installation method —");

    fill($("earth-k"), d.earth.map(function (e) { return e.label; }), "— not sizing an earth conductor —");

    // Derating: grouping first, then ambient — the order they are applied in.
    var order = { grouping: 0, ambient: 1 };
    var ds = d.derating.slice().sort(function (a, b) { return order[a.kind] - order[b.kind]; });
    var list = $("derating-list");
    if (!ds.length) {
      list.innerHTML = '<span class="none">No derating factors in the loaded table. Nothing is derated, and the result says the tabulated capacity was used as-is.</span>';
    } else {
      var prev = {};
      Array.prototype.forEach.call(document.querySelectorAll("#derating-list input:checked"), function (i) { prev[i.value] = 1; });
      list.innerHTML = ds.map(function (f) {
        var key = f.kind + ":" + f.label;
        return '<label><input type="checkbox" value="' + esc(key) + '"' + (prev[key] ? " checked" : "") + ">" +
          '<span><span class="k">' + esc(f.kind) + "</span> " + esc(f.label) +
          " ×" + esc(F.fmtFac(f.factor)) + '<span class="unver">' + esc(f.table + " · " + f.edition) + "</span></span></label>";
      }).join("");
      Array.prototype.forEach.call(list.querySelectorAll("input"), function (i) { i.addEventListener("change", compute); });
    }

    var dl = $("category-list");
    dl.innerHTML = d.diversity.map(function (v) { return '<option value="' + esc(v.category) + '"></option>'; }).join("");
  }

  /* ---------------- load rows ---------------- */

  var PHASE_LEGS = [["R", "R (L1)"], ["Y", "Y (L2)"], ["B", "B (L3)"]];

  function addLoadRow(preset) {
    var p = preset || {};
    var tr = document.createElement("tr");
    tr.innerHTML =
      '<td><input type="text" class="lbl" placeholder="e.g. ceiling fans" value="' + esc(p.label || "") + '"></td>' +
      '<td><input type="text" class="w" inputmode="decimal" value="' + esc(p.watts || "") + '"></td>' +
      '<td><input type="text" class="q" inputmode="numeric" value="' + esc(p.qty || "1") + '"></td>' +
      '<td><input type="text" class="cat" list="category-list" placeholder="your category" value="' + esc(p.category || "") + '"></td>' +
      '<td><select class="kind"></select></td>' +
      '<td><select class="leg"></select></td>' +
      '<td><button type="button" class="del" aria-label="Remove this load">Remove</button></td>';

    var kind = tr.querySelector(".kind");
    [["1ph", "Single"], ["3ph", "Three"]].forEach(function (o) {
      var e = document.createElement("option"); e.value = o[0]; e.textContent = o[1]; kind.appendChild(e);
    });
    kind.value = p.kind === "3ph" ? "3ph" : "1ph";

    var leg = tr.querySelector(".leg");
    PHASE_LEGS.forEach(function (o) {
      var e = document.createElement("option"); e.value = o[0]; e.textContent = o[1]; leg.appendChild(e);
    });
    leg.value = p.phase && "RYB".indexOf(p.phase) >= 0 ? p.phase : "R";

    tr.querySelector(".del").addEventListener("click", function () {
      tr.parentNode.removeChild(tr);
      if (!$("load-rows").children.length) addLoadRow();
      compute();
    });
    Array.prototype.forEach.call(tr.querySelectorAll("input,select"), function (n) {
      n.addEventListener("input", compute);
      n.addEventListener("change", compute);
    });
    $("load-rows").appendChild(tr);
    syncLegs();
  }

  // The phase leg only means something on a three-phase supply with a single-phase load.
  function syncLegs() {
    Array.prototype.forEach.call($("load-rows").children, function (tr) {
      var leg = tr.querySelector(".leg");
      var kind = tr.querySelector(".kind");
      var on = state.supply === "3ph" && kind.value === "1ph";
      leg.disabled = !on;
      leg.title = on ? "" : "Only a single-phase load on a three-phase supply sits on one leg";
      kind.disabled = state.supply !== "3ph";
      if (state.supply !== "3ph") kind.value = "1ph";
    });
  }

  function readLoads() {
    return Array.prototype.map.call($("load-rows").children, function (tr) {
      return {
        label: tr.querySelector(".lbl").value,
        watts: tr.querySelector(".w").value,
        qty: tr.querySelector(".q").value,
        category: tr.querySelector(".cat").value,
        kind: tr.querySelector(".kind").value,
        phase: tr.querySelector(".leg").value
      };
    });
  }

  /* ---------------- compute and render ---------------- */

  function readInput() {
    var chain = [];
    Array.prototype.forEach.call(document.querySelectorAll("#derating-list input:checked"), function (i) { chain.push(i.value); });
    return {
      supply: state.supply,
      voltage: $("voltage").value,
      pf: $("pf").value,
      lengthM: $("length").value,
      material: $("material").value,
      insulation: $("insulation").value,
      method: $("method").value,
      deratingLabels: chain,
      earthLabel: $("earth-k").value,
      faultCurrent: $("fault").value,
      loads: readLoads()
    };
  }

  var lastResult = null;

  function compute() {
    syncLegs();
    var r = F.sizeCircuit(readInput(), state.data);
    lastResult = r;
    $("result").innerHTML = r.blocked ? renderBlocked(r) : renderResult(r);
  }

  function warnList(ws) {
    if (!ws || !ws.length) return "";
    return '<ul class="warnings">' + ws.map(function (w) { return "<li>" + esc(w) + "</li>"; }).join("") + "</ul>";
  }

  function renderBlocked(r) {
    var head = {
      "no-table": "No cable size — no table loaded",
      "no-rows": "No cable size — your table has no matching rows",
      "input": "No cable size — the inputs are not usable yet",
      "no-breaker": "No cable size — this circuit cannot be protected",
      "no-size": "No cable size — nothing in your table satisfies this circuit"
    }[r.reason] || "No cable size";
    var html = '<div class="stamp draft">No result</div>' +
      '<div class="blocked" role="alert"><h3>' + esc(head) + "</h3><p>" + esc(r.detail) + "</p>";
    if (r.errors && r.errors.length) {
      html += "<ul>" + r.errors.map(function (e) { return "<li>" + esc(e) + "</li>"; }).join("") + "</ul>";
    }
    html += "</div>";
    if (r.designCurrentMA) {
      html += '<p class="fine">Design current worked out so far: <b>' + esc(F.fmtA(r.designCurrentMA)) + " A</b>. No size is being offered against it.</p>";
    }
    if (r.tried && r.tried.length) {
      html += '<h3 class="tried-h">Every size tried, and why it was rejected</h3>' + triedTable(r.tried);
    }
    html += warnList(r.warnings);
    return html;
  }

  function triedTable(tried) {
    return '<div class="tablewrap"><table class="qty"><thead><tr>' +
      '<th>Size</th><th class="num">Tabulated</th><th class="num">After derating</th><th class="num">Drop</th><th>Verdict</th>' +
      "</tr></thead><tbody>" +
      tried.map(function (t) {
        return "<tr><td>" + esc(F.fmtSize(t.cable.size)) + " mm²</td>" +
          '<td class="num">' + esc(F.fmtA(t.cable.amps)) + " A</td>" +
          '<td class="num">' + esc(F.fmtA(t.derating.capacityMA)) + " A</td>" +
          '<td class="num">' + esc(F.fmtPct(t.drop.dropBP)) + " %</td>" +
          "<td>" + (t.ok ? "accepted" : esc(t.fails.join("; "))) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
  }

  function srcTag(s) { return s ? '<span class="unver">' + esc(s.table + " · " + s.edition) + "</span>" : ""; }

  function renderResult(r) {
    var checked = state.confirmed && r.warnings.length === 0;
    var c = r.chosen;
    var three = r.supply === "3ph";

    var html = '<div class="stamp ' + (checked ? "checked" : "draft") + '">' +
      (checked ? "Checked against the operator's own copy" : "Draft — figures not confirmed") + "</div>";

    if (!checked) {
      html += '<p class="fine">' + (state.confirmed
        ? "Confirmed, but this result still carries the notes below — it stays a draft until they are resolved."
        : "Every table value here came from your paste and has not been confirmed. Tick the box in section 1 once you have checked each figure against your own copy.") + "</p>";
    }

    html += '<div class="sched">';
    html += '<div class="printonly printhead">IS 732 load &amp; cable-size calculator \u00b7 Open MSME \u00b7 ' +
      esc(new Date().toISOString().slice(0, 10)) + ' \u00b7 ' +
      (checked ? "figures confirmed by the operator" : "DRAFT \u2014 figures not confirmed") + "</div>";

    html += '<div class="headline">' +
      '<div><div class="k">Cable size</div><div class="v">' + esc(F.fmtSize(c.cable.size)) + " mm²</div>" +
      '<div class="s">' + esc(c.cable.material + " · " + c.cable.insulation + " · " + c.cable.method) + "</div></div>" +
      '<div><div class="k">Breaker</div><div class="v">' + (r.breaker ? esc(F.fmtA(r.breaker.rating)) + " A" : "—") + "</div>" +
      '<div class="s">' + (r.breaker ? esc(r.breaker.type) : "no ratings loaded") + "</div></div>" +
      '<div><div class="k">Design current</div><div class="v">' + esc(F.fmtA(r.designCurrentMA)) + " A</div>" +
      '<div class="s">worst-loaded phase</div></div>' +
      '<div><div class="k">Voltage drop</div><div class="v">' + esc(F.fmtPct(c.drop.dropBP)) + " %</div>" +
      '<div class="s">' + esc(F.fmtV(c.drop.dropMV)) + " V over " + esc(F.fmt(r.lengthMM, 3, 1)) + " m</div></div>" +
      "</div>";

    /* ---- the load schedule ---- */
    html += "<h3>Load schedule</h3>" +
      '<div class="tablewrap"><table class="qty"><caption>Every load, the diversity applied to it, and where that factor was read from.</caption><thead><tr>' +
      "<th>Description</th><th>Category</th><th>Phase</th><th class=\"num\">W each</th><th class=\"num\">Qty</th>" +
      '<th class="num">Connected W</th><th>Diversity</th><th class="num">Design W</th><th class="num">Current</th>' +
      "</tr></thead><tbody>";
    r.loads.forEach(function (ld) {
      html += "<tr><td>" + esc(ld.label) + "</td><td>" + esc(ld.category) + "</td>" +
        "<td>" + esc(ld.kind === "3ph" ? "3-ph" : (three ? ld.phase : "L-N")) + "</td>" +
        '<td class="num">' + esc(F.fmtW(ld.eachMW)) + '</td><td class="num">' + esc(ld.qty.toString()) + "</td>" +
        '<td class="num">' + esc(F.fmtW(ld.connectedMW)) + "</td>" +
        (ld.diversity
          ? "<td>×" + esc(F.fmtFac(ld.diversity)) + srcTag(ld.diversitySource) + "</td>"
          : '<td class="miss">none in your table — full load used</td>') +
        '<td class="num">' + esc(F.fmtW(ld.designMW)) + "</td>" +
        '<td class="num">' + esc(F.fmtA(ld.currentMA)) + " A</td></tr>";
    });
    html += '<tr class="total"><td colspan="5">Total</td>' +
      '<td class="num">' + esc(F.fmtW(r.connectedMW)) + " W</td><td></td>" +
      '<td class="num">' + esc(F.fmtW(r.designMW)) + " W</td>" +
      '<td class="num">' + esc(F.fmtA(r.designCurrentMA)) + " A</td></tr>";
    html += "</tbody></table></div>";

    if (three) {
      html += '<p class="fine">Per phase: ' + ["R", "Y", "B"].map(function (k) {
        return "<b>" + k + "</b> " + esc(F.fmtA(r.perPhase[k])) + " A";
      }).join(" · ") + ". The worst-loaded phase is what sizes the cable.</p>";
    }

    /* ---- the chosen size and its basis ---- */
    html += "<h3>The size, and what it rests on</h3>" +
      '<div class="tablewrap"><table class="qty"><tbody>' +
      row("Table row used", esc(F.fmtSize(c.cable.size)) + " mm² · " + esc(c.cable.material) + " · " + esc(c.cable.insulation) + " · " + esc(c.cable.method) + " · " + esc(c.cable.phase) + srcTag({ table: c.cable.table, edition: c.cable.edition })) +
      row("Tabulated capacity", esc(F.fmtA(c.cable.amps)) + " A <span class=\"hint\">as printed in your table, before derating</span>") +
      row("Derating chain", r.chain.length
        ? r.chain.map(function (s) {
            return "× " + esc(F.fmtFac(s.factor)) + " (" + esc(s.kind) + ": " + esc(s.label) + ") → " + esc(F.fmtA(s.runningMA)) + " A" + srcTag(s.source);
          }).join("<br>")
        : '<span class="miss">no derating applied — the tabulated capacity was used as it stands</span>') +
      row("Derated capacity I<sub>z</sub>", "<b>" + esc(F.fmtA(c.derating.capacityMA)) + " A</b>") +
      row("Design current I<sub>b</sub>", esc(F.fmtA(r.designCurrentMA)) + " A") +
      row("Margin over the design current", esc(F.fmtPct(r.marginBP)) + " %") +
      row("Conductor resistance", esc(F.fmt(c.cable.r, 3, 3)) + " m&Omega;/m · " +
        (c.cable.x === null ? '<span class="miss">no reactance in this row — the drop is resistance-only</span>' : "reactance " + esc(F.fmt(c.cable.x, 3, 3)) + " m&Omega;/m") +
        srcTag({ table: c.cable.table, edition: c.cable.edition })) +
      "</tbody></table></div>";

    /* ---- coordination verdict ---- */
    if (r.coordination) {
      html += '<div class="verdict ' + (r.coordination.holds ? "st-ok" : "st-bad") + '">' +
        "<b>Coordination:</b> I<sub>b</sub> " + esc(F.fmtA(r.coordination.ibMA)) + " A ≤ I<sub>n</sub> " +
        esc(F.fmtA(r.coordination.inMA)) + " A ≤ I<sub>z</sub> " + esc(F.fmtA(r.coordination.izMA)) + " A — " +
        (r.coordination.holds ? "holds" : "does not hold") +
        ". The device rating is from your list" + srcTag({ table: r.breaker.table, edition: r.breaker.edition }) + "</div>";
    } else {
      html += '<div class="verdict st-none"><b>Coordination not checked.</b> No breaker ratings are loaded, so I<sub>b</sub> ≤ I<sub>n</sub> ≤ I<sub>z</sub> could not be tested.</div>';
    }

    /* ---- voltage drop verdict ---- */
    if (r.limits) {
      var over = c.drop.dropBP > r.limits.dropPercent;
      html += '<div class="verdict ' + (over ? "st-bad" : "st-ok") + '">' +
        "<b>Voltage drop:</b> " + esc(F.fmtPct(c.drop.dropBP)) + " % against a permitted " +
        esc(F.fmtPct(r.limits.dropPercent)) + " %" + srcTag({ table: r.limits.table, edition: r.limits.edition }) +
        " — " + (over ? "over the limit" : "within the limit") + ".</div>";
    } else {
      html += '<div class="verdict st-none"><b>Voltage drop not checked.</b> ' +
        esc(F.fmtPct(c.drop.dropBP)) + " % was computed, but no permitted percentage is loaded, so nothing was compared against it. " +
        "The permitted drop is a code value — read it from your copy.</div>";
    }

    /* ---- earth conductor ---- */
    if (r.earth) {
      html += "<h3>Protective (earth) conductor</h3>" +
        '<div class="tablewrap"><table class="qty"><tbody>' +
        row("Adiabatic equation", "S = &radic;(I&sup2; &middot; t) &divide; k") +
        row("Fault current I", esc(F.fmtA(r.earth.faultMA)) + " A <span class=\"hint\">your figure, not a table value</span>") +
        row("k and t", "k = " + esc(F.fmt(r.earth.k, 2, 2)) + " · t = " + esc(F.fmt(r.earth.ms, 3, 2)) + " s · " + esc(r.earth.label) + srcTag(r.earth.source)) +
        row("Minimum cross-section", "<b>" + esc(F.fmtSize(r.earth.minimumX100)) + " mm²</b>") +
        row("Smallest size in your table at or above it", r.earth.pick
          ? esc(F.fmtSize(r.earth.pick.size)) + " mm²"
          : '<span class="miss">no size in your table is that large</span>') +
        "</tbody></table></div>";
    }

    /* ---- the working ---- */
    html += '<details class="working" open><summary>The working, step by step</summary><ol>' +
      derivation(r).map(function (s) { return "<li>" + s + "</li>"; }).join("") + "</ol></details>";

    /* ---- sizes rejected ---- */
    if (r.tried.length > 1) {
      html += "<h3>Sizes tried</h3>" + triedTable(r.tried);
    }

    html += warnList(r.warnings);

    html += '<div class="srcbox"><p><b>Where every table value in this schedule came from</b></p><ul>' +
      uniqSources(r).map(function (s) { return "<li>" + esc(s) + "</li>"; }).join("") +
      "</ul><p>Those documents are the ones <b>you</b> named when loading the table. This tool holds no copy of them and has verified nothing.</p></div>";

    html += '<div class="disclaim"><b>Scope.</b> This is a load-estimation and sizing aid for preparing a quote. It does not replace design and verification by a competent, licensed person under IS 732 and the National Electrical Code, and the installer remains responsible for the installation.</div>';

    html += "</div>";
    return html;
  }

  function row(k, v) { return "<tr><td>" + k + "</td><td>" + v + "</td></tr>"; }

  function uniqSources(r) {
    var seen = {}, out = [];
    function add(s) { if (s && s.table && !seen[s.table + s.edition]) { seen[s.table + s.edition] = 1; out.push(s.table + " — " + s.edition); } }
    r.loads.forEach(function (l) { add(l.diversitySource); });
    add({ table: r.chosen.cable.table, edition: r.chosen.cable.edition });
    r.chain.forEach(function (s) { add(s.source); });
    if (r.breaker) add({ table: r.breaker.table, edition: r.breaker.edition });
    if (r.limits) add({ table: r.limits.table, edition: r.limits.edition });
    if (r.earth) add(r.earth.source);
    return out;
  }

  // Every step an electrician can redo by hand. Derived values only.
  function derivation(r) {
    var c = r.chosen, three = r.supply === "3ph", steps = [];
    steps.push("Connected load = " + r.loads.map(function (l) {
      return F.fmtW(l.eachMW) + " W × " + l.qty;
    }).join(" + ") + " = " + F.fmtW(r.connectedMW) + " W");
    steps.push("Design load = " + r.loads.map(function (l) {
      return F.fmtW(l.connectedMW) + (l.diversity ? " × " + F.fmtFac(l.diversity) : " × 1 (no factor in your table)");
    }).join(" + ") + " = " + F.fmtW(r.designMW) + " W");
    if (three) {
      steps.push("V(line–neutral) = " + F.fmtV(r.voltageMV) + " / sqrt(3) = " + F.fmtV(r.lineToNeutralMV) + " V");
      r.loads.forEach(function (l) {
        steps.push("I(" + esc(l.label) + ") = " + F.fmtW(l.designMW) + " / (" +
          (l.kind === "3ph" ? "sqrt(3) × " + F.fmtV(r.voltageMV) : F.fmtV(r.lineToNeutralMV)) +
          " × " + F.fmtFac(r.pf) + ") = " + F.fmtA(l.currentMA) + " A" +
          (l.kind === "3ph" ? " in every phase" : " in phase " + esc(l.phase)));
      });
      steps.push("Phase totals: R " + F.fmtA(r.perPhase.R) + " A · Y " + F.fmtA(r.perPhase.Y) + " A · B " + F.fmtA(r.perPhase.B) + " A");
      steps.push("Ib = worst phase = " + F.fmtA(r.designCurrentMA) + " A");
    } else {
      steps.push("Ib = " + F.fmtW(r.designMW) + " / (" + F.fmtV(r.voltageMV) + " × " + F.fmtFac(r.pf) + ") = " + F.fmtA(r.designCurrentMA) + " A");
    }
    if (r.breaker) steps.push("In = smallest rating in your list >= Ib = " + F.fmtA(r.breaker.rating) + " A");
    steps.push("Tabulated capacity of " + F.fmtSize(c.cable.size) + " mm^2 = " + F.fmtA(c.cable.amps) + " A (your table)");
    r.chain.forEach(function (s) {
      steps.push("× " + F.fmtFac(s.factor) + " (" + esc(s.kind) + ") = " + F.fmtA(s.runningMA) + " A");
    });
    steps.push("Iz = " + F.fmtA(c.derating.capacityMA) + " A — margin over Ib = " + F.fmtPct(r.marginBP) + " %");
    steps.push("Z = R·cos(phi)" + (c.cable.x === null ? "" : " + X·sin(phi)") + " = " +
      F.fmt(c.cable.r, 3, 3) + " × " + F.fmtFac(r.pf) +
      (c.cable.x === null ? "" : " + " + F.fmt(c.cable.x, 3, 3) + " × " + F.fmt(c.drop.sinPhi, 4, 4)) +
      " = " + F.fmt(c.drop.zUohmPerM, 3, 3) + " mohm/m");
    steps.push("Vd = " + (three ? "sqrt(3)" : "2") + " × " + F.fmtA(r.designCurrentMA) + " × " +
      F.fmt(r.lengthMM, 3, 1) + " m × " + F.fmt(c.drop.zUohmPerM, 3, 3) + " mohm/m = " +
      F.fmtV(c.drop.dropMV) + " V = " + F.fmtPct(c.drop.dropBP) + " % of " + F.fmtV(r.voltageMV) + " V");
    if (r.earth) {
      steps.push("S(earth) = sqrt(" + F.fmtA(r.earth.faultMA) + "^2 × " + F.fmt(r.earth.ms, 3, 2) +
        ") / " + F.fmt(r.earth.k, 2, 2) + " = " + F.fmtSize(r.earth.minimumX100) + " mm^2");
    }
    return steps;
  }

  /* ---------------- wiring ---------------- */

  renderShape();

  Array.prototype.forEach.call(document.querySelectorAll("[data-supply]"), function (b) {
    b.addEventListener("click", function () {
      state.supply = b.getAttribute("data-supply");
      Array.prototype.forEach.call(document.querySelectorAll("[data-supply]"), function (o) {
        o.setAttribute("aria-pressed", o === b ? "true" : "false");
      });
      var three = state.supply === "3ph";
      $("voltage-hint").textContent = three ? "line to line" : "line to neutral";
      $("supply-note").textContent = three
        ? "Single-phase loads sit on one leg; three-phase loads draw line current in all three. The worst-loaded phase sizes the cable."
        : "All loads are line-to-neutral. The voltage you enter is the one the drop is a percentage of.";
      rebuildFromTable();
      compute();
    });
  });
  document.querySelector('[data-supply="1ph"]').click();

  ["material", "insulation", "method"].forEach(function (id) {
    $(id).addEventListener("change", function () { rebuildFromTable(); compute(); });
  });
  ["voltage", "pf", "length", "fault"].forEach(function (id) { $(id).addEventListener("input", compute); });
  $("earth-k").addEventListener("change", compute);

  $("add-load").addEventListener("click", function () { addLoadRow(); compute(); });

  $("load-tables").addEventListener("click", function () { setTables($("tablejson").value, true); });
  $("clear-tables").addEventListener("click", function () {
    $("tablejson").value = "";
    $("confirm-figures").checked = false;
    state.confirmed = false;
    store(LS_CONFIRM, "0");
    setTables("", true);
  });
  $("download-template").addEventListener("click", function () {
    var blob = new Blob([F.blankTemplate()], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "is732-table-template.json";
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 0);
  });
  $("export-tables").addEventListener("click", function () {
    if (!state.loadedRaw) { window.alert("Nothing is loaded to export."); return; }
    var blob = new Blob([state.loadedRaw], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "is732-table.json";
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 0);
  });

  $("confirm-figures").addEventListener("change", function () {
    state.confirmed = this.checked;
    store(LS_CONFIRM, this.checked ? "1" : "0");
    compute();
  });

  $("print").addEventListener("click", function () { window.print(); });
  $("copy-basis").addEventListener("click", function () {
    var r = lastResult;
    var text = r && !r.blocked
      ? ["IS 732 load & cable-size calculator — basis of the result", ""]
          .concat(derivation(r).map(function (s, i) { return (i + 1) + ". " + s.replace(/<[^>]+>/g, ""); }))
          .concat(["", "Table values read from: " + uniqSources(r).join(" | "),
                   "", "Draft unless confirmed against the operator's own copy of IS 732 / the National Electrical Code.",
                   "Not a substitute for design and verification by a competent, licensed person."])
          .join("\n")
      : "No result to copy: " + (r ? r.detail : "nothing computed yet.");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        $("copy-basis").textContent = "Copied";
        setTimeout(function () { $("copy-basis").textContent = "Copy the basis as text"; }, 1500);
      }, function () { window.prompt("Copy the basis:", text); });
    } else {
      window.prompt("Copy the basis:", text);
    }
  });

  // Restore what the operator loaded last time; nothing is seeded.
  var saved = recall(LS_TABLE);
  if (saved) $("tablejson").value = saved;
  state.confirmed = recall(LS_CONFIRM) === "1";
  $("confirm-figures").checked = state.confirmed;
  addLoadRow();
  setTables(saved || "", false);
})();
