import * as E from "./engine.mjs";

const $ = (id) => document.getElementById(id);
const KEY = "gasgap.v1";
const DEF = {
  p: { des: "", sevo: "", iso: "", n2o: "" },
  g: { buy: "", cases: "", min: "", flow: "", used: "", buyTouched: false },
  l: { manifold: 90, n2o: 25, des: 90, cur: 2, tgt: 1, rise: 20, maint: 85 },
  gwp: "ar6_100",
  c: { agent: "desflurane", fgf: 2, mac: 1, min: 60 },
  mode: "num",
};
let S = load();

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (s && typeof s === "object") return { ...structuredClone(DEF), ...s, p: { ...DEF.p, ...s.p }, g: { ...DEF.g, ...s.g }, l: { ...DEF.l, ...s.l }, c: { ...DEF.c, ...s.c } };
  } catch (e) { /* storage blocked or corrupt: start fresh */ }
  return structuredClone(DEF);
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* private mode */ } }

// ---------- number helpers ----------
/** parse a typed number; returns {v, ok}. Empty = 0 and ok. */
function parse(str) {
  let s = String(str ?? "").trim().replace(/[\s_]/g, "");
  if (s === "") return { v: 0, ok: true, empty: true };
  if (s.includes(",")) {
    if (!/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return { v: 0, ok: false, why: "Use a dot for decimals (2.5) and commas only for thousands (1,200)." };
    s = s.replace(/,/g, "");
  }
  if (!/^\d*\.?\d+$|^\d+\.$/.test(s)) return { v: 0, ok: false, why: "Numbers only, for example 250 or 2.5." };
  return { v: parseFloat(s), ok: true };
}
const nf = (x, d = 0) => (Number.isFinite(x) ? x.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d }) : "0");
const t1 = (t) => (t >= 100 ? nf(t, 0) : t >= 10 ? nf(t, 1) : nf(t, 2));
const pct = (x) => `${Math.round(x * 100)}%`;
function km(k) {
  if (k >= 40075 * 2) return `${nf(k, 0)} km of driving: ${nf(k / 40075, 0)} times around the Earth`;
  if (k >= 40075) return `${nf(k, 0)} km of driving: once around the Earth`;
  return `${nf(k, 0)} km of driving in a typical petrol car`;
}

const LIMIT_OF = { "l-rise": "rise", "l-maint": "pct", "c-min": "minutesPerCase", "g-used": "n2oLitres", "in-des": "bottles", "in-sevo": "bottles", "in-iso": "bottles", "in-n2o": "n2oLitres", "g-buy": "n2oLitres", "g-cases": "casesPerWeek", "g-min": "minutesPerCase", "g-flow": "flowLmin", "l-cur": "fgf", "l-tgt": "fgf" };
/** show a message under a field: an error (bad number) or a warning (implausibly large) */
function fieldMsg(el) {
  const r = parse(el.value);
  const lim = E.LIMITS[LIMIT_OF[el.id]];
  let msg = "", bad = !r.ok;
  if (!r.ok) msg = r.why;
  else if (lim && r.v > lim && (el.id === "l-rise" || el.id === "l-maint")) { msg = `Enter 0 to ${lim}%.`; bad = true; }
  else if (lim && r.v > lim) { msg = `That is far above any single hospital (over ${nf(lim)}). Check the unit.`; bad = true; }
  el.setAttribute("aria-invalid", bad ? "true" : "false");
  let m = el.parentElement.querySelector(".fmsg");
  if (!m) { m = document.createElement("p"); m.className = "hint err fmsg"; m.setAttribute("role", "status"); el.insertAdjacentElement("afterend", m); }
  m.textContent = msg; m.hidden = !msg;
}
function bindNum(id, get, set) {
  const el = $(id);
  el.value = get();
  el.addEventListener("input", () => {
    fieldMsg(el);
    set(el.value);
    save();
    render();
  });
}

// ---------- model from state ----------
function model() {
  const p = { desflurane: parse(S.p.des).v, sevoflurane: parse(S.p.sevo).v, isoflurane: parse(S.p.iso).v, n2oLitres: parse(S.p.n2o).v };
  const has = p.desflurane + p.sevoflurane + p.isoflurane + p.n2oLitres > 0;
  const fp = E.purchaseFootprint(p, S.gwp);
  const buy = S.g.buyTouched ? parse(S.g.buy).v : p.n2oLitres;
  const measured = String(S.g.used || "").trim() !== "" && parse(S.g.used).ok && parse(S.g.used).v > 0;
  const measuredZero = String(S.g.used || "").trim() !== "" && parse(S.g.used).ok && parse(S.g.used).v === 0;
  const gin = { purchasedLitres: buy, casesPerWeek: parse(S.g.cases).v, minutesPerCase: parse(S.g.min).v, flowLmin: parse(S.g.flow).v, measuredLitres: measured ? parse(S.g.used).v : null };
  const estOk = gin.casesPerWeek > 0 && gin.minutesPerCase > 0 && gin.flowLmin > 0;
  const gapReady = buy > 0 && !measuredZero && (measured || estOk);
  const gapWhy = buy <= 0 ? "" : measuredZero ? "A measured use of 0 L would count every litre as lost. Enter the litres you measured, or clear the field." : (S.g.cases !== "" && S.g.min !== "" && S.g.flow !== "" && !estOk) ? "Enter a clinical-use estimate above zero, or the litres you measured. A zero would count every litre bought as unaccounted for." : "";
  const gap = gapReady ? E.n2oGap(gin) : null;
  const L = {
    manifoldFix: S.l.manifold / 100, n2oClinicalCut: S.l.n2o / 100, desSwitch: S.l.des / 100,
    currentFgf: parse(S.l.cur).v, targetFgf: parse(S.l.tgt).v, dialRise: parse(S.l.rise).v / 100, maintenanceShare: Math.min(100, parse(S.l.maint).v) / 100,
  };
  const pl = has ? E.plan(fp, gap && !gap.flag ? gap : null, L, S.gwp) : null;
  return { p, has, fp, gap, gin, buy, pl, L, gapWhy };
}

// ---------- render ----------
const COLORS = { desflurane: "#f04452", sevoflurane: "#3182f6", isoflurane: "#8b95a1", n2o: "#fe9800" };
function render() {
  const m = model();
  // never show a big number computed from a value we just warned about
  for (const [scr, out] of [["footprint", "fp-out"], ["gap", "gap-out"], ["plan", "plan-out"]]) {
    const bad = [...document.querySelectorAll("#footprint input[aria-invalid=true]" + (scr !== "footprint" ? `, #gap input[aria-invalid=true]` : "") + (scr === "plan" ? ", #plan input[aria-invalid=true]" : ""))];
    $(out).classList.toggle("stale", bad.length > 0);
    let b = $(out).querySelector(".stale-msg");
    if (!b) { b = document.createElement("p"); b.className = "stale-msg"; b.setAttribute("role", "alert"); $(out).prepend(b); }
    b.textContent = bad.length ? `Check the highlighted ${bad.length > 1 ? "fields" : "field"} first: this result uses a value that looks wrong.` : "";
    b.hidden = !bad.length;
  }
  renderFootprint(m);
  renderGap(m);
  renderPlan(m);
  renderCase();
}

function renderFootprint({ has, fp }) {
  $("fp-empty").hidden = has;
  $("fp-out").hidden = !has;
  if (!has) return;
  $("fp-total").textContent = t1(fp.total);
  $("fp-car").textContent = `About the same as ${km(fp.carKm)}.`;
  const max = Math.max(...fp.rows.map((r) => r.tCO2e), 1e-9);
  const top = fp.rows.reduce((a, b) => (b.tCO2e > a.tCO2e ? b : a));
  $("fp-bars").innerHTML = fp.rows
    .filter((r) => r.amount > 0)
    .map((r) => `<div class="bar-row"><div class="bar-top"><span>${r.name}<span class="sh">${nf(r.kg, r.kg < 10 ? 1 : 0)} kg</span></span><b>${t1(r.tCO2e)} t <span class="sh">${pct(r.share)}</span></b></div>
      <div class="bar-track"><div class="bar-fill" data-w="${(100 * r.tCO2e) / max}%" data-bg="${COLORS[r.key]}"></div></div></div>`)
    .join("");
  const totKg = fp.rows.reduce((s, r) => s + r.kg, 0);
  const kgShare = totKg > 0 ? top.kg / totKg : 0;
  let note = `<b>${top.name}</b> makes up <b>${pct(top.share)}</b> of the warming`;
  note += kgShare < top.share - 0.1 ? ` but only ${pct(kgShare)} of the gas by weight.` : ".";
  if (top.key === "n2o") note += " Part of it may never reach a patient: check step 2.";
  else if (top.key === "desflurane") note += " Desflurane traps heat about 13 times more than sevoflurane per kg (AR6, 100 years).";
  $("fp-note").innerHTML = note;
  fixInlineStyles($("fp-bars"));
}

/** CSP blocks inline style attributes; move them to the CSSOM, which CSP allows. */
function fixInlineStyles(root) {
  root.querySelectorAll("[data-w],[data-bg]").forEach((el) => {
    if (el.dataset.w) el.style.width = el.dataset.w;
    if (el.dataset.bg) el.style.background = el.dataset.bg;
  });
}

function renderGap({ gap, buy, fp, gapWhy }) {
  $("gap-why").textContent = gapWhy;
  const bh = $("g-buy-hint");
  if (!S.g.buyTouched) {
    $("g-buy").value = buy ? String(buy) : "";
    bh.textContent = buy ? "Filled in from step 1. Type to change it." : "Or fill in step 1 first.";
  } else bh.textContent = "Typed here (step 1 not used).";
  $("gap-empty").hidden = !!gap;
  $("gap-out").hidden = !gap;
  if (!gap) return;
  const usedShare = gap.purchased > 0 ? Math.min(1, gap.clinical / gap.purchased) : 0;
  $("tank-used").style.width = pct(usedShare);
  $("tank-lost").style.width = pct(1 - usedShare);
  $("gap-used").textContent = `${nf(Math.min(gap.clinical, gap.purchased))} L`;
  $("gap-lost").textContent = `${nf(gap.lost)} L (${pct(gap.lossShare)})`;
  $("gap-t").textContent = t1(gap.lostT);
  $("gap-car").textContent = gap.lostT > 0 ? `About the same as ${km(gap.lostCarKm)}.` : "";
  let note;
  if (gap.flag === "clinical-exceeds-purchase") note = `<span class="err">Your estimate of clinical use (${nf(gap.clinical)} L) is more than you bought.</span> Check the numbers: a cylinder bought the year before, or a too-high flow or case count.`;
  else if (gap.lossShare >= 0.5) note = `<b>${pct(gap.lossShare)}</b> of the nitrous oxide you buy is not accounted for by the clinical use you ${gap.measured ? "measured (the estimate above is not used)" : "entered"}. NoMoreGas found 82% across 18 London hospitals, mostly leaks in the manifold and pipes. First check for unrecorded use (labour ward, dental, emergency) and stock, then leak-test the pipeline, or close the manifold and use small cylinders at the point of care.`;
  else if (gap.lossShare >= 0.15) note = `<b>${pct(gap.lossShare)}</b> is unaccounted for. Some of that may be stock or cylinders returned part-full; a five-day measurement would tell you.`;
  else note = `Your gap is small (${pct(gap.lossShare)}). Your use is close to what you buy.`;
  $("gap-note").innerHTML = note;
}

function renderPlan(m) {
  const { has, pl, gap, L } = m;
  $("plan-empty").hidden = has;
  $("plan-out").hidden = !has;
  for (const [k, id] of [["manifold", "o-manifold"], ["n2o", "o-n2o"], ["des", "o-des"]]) $(id).textContent = `${S.l[k]}%`;
  $("o-fgf").textContent = `${nf(L.currentFgf, 1)} → ${nf(L.targetFgf, 1)}`;
  const low = L.targetFgf > 0 && L.targetFgf < E.MIN_FGF, zero = S.l.tgt !== "" && L.targetFgf === 0;
  if (low || zero) $("l-tgt").setAttribute("aria-invalid", "true");
  $("fgf-hint").className = "hint" + (low || zero || (L.targetFgf < 1 && L.targetFgf >= E.MIN_FGF) ? " err" : "");
  const notLower = !low && !zero && S.l.tgt !== "" && L.currentFgf > 0 && L.targetFgf >= L.currentFgf;
  $("fgf-hint").textContent = low || zero
    ? "Targets below 0.5 L/min are not counted: the flow must at least replace the oxygen the patient uses."
    : notLower ? "The target is not lower than now, so no saving is counted for this step."
    : "Lowest counted: 0.5 L/min. US sevoflurane label: flows below 1 L/min are not recommended, and at 1 to under 2 L/min exposure should not exceed 2 MAC-hours.";
  if (!has) return;
  $("plan-saved").textContent = t1(pl.saved);
  $("plan-sub").textContent = `${pct(pl.savedShare)} of ${t1(pl.start)} t, about ${km(pl.carKmSaved)}, every year.`;
  const sorted = [...pl.steps].sort((a, b) => b.alone - a.alone || b.saved - a.saved);
  const max = Math.max(...sorted.map((s) => s.alone), 1e-9);
  $("plan-steps").innerHTML = sorted
    .map((s, i) => {
      let d = s.detail;
      if (s.id === "manifold" && gap && !gap.flag && s.saved > 0.005) {
        const [lo, hi] = E.leakRange(m.fp, m.gin, m.L, S.gwp);
        if (!gap.measured) d += ` Depends on your clinical N₂O estimate: ${t1(hi)} t if real use is half what you typed, ${t1(lo)} t if it is 50% more. Check for unrecorded use first.`;
      }
      if (s.id === "manifold" && gap && gap.measured && s.saved > 0.005) d += " Based on the clinical use you measured.";
      if (s.id === "manifold" && !gap) d = "Fill in step 2 to count the leaks.";
      if (s.id === "des" && s.saved > 0.005) {
        const [lo] = E.desRange(m.fp, gap && !gap.flag ? gap : null, m.L, S.gwp);
        d += ` If your desflurane already runs at half the flow sevoflurane would need: ${t1(lo)} t.`;
      }
      if (s.id === "manifold" && gap && gap.flag) d = "Step 2 needs checking: clinical use is more than purchases.";
      if (s.id === "flow" && s.alone < 0.005 && m.L.targetFgf >= E.MIN_FGF && m.L.targetFgf < m.L.currentFgf) d = "With this vaporiser rise, the lower flow saves nothing.";
      const both = Math.abs(s.alone - s.saved) > 0.05 ? ` Alone it would save ${t1(s.alone)} t; after the changes above it saves ${t1(s.saved)} t.` : "";
      return `<li class="${s.alone < 0.005 ? "zero" : ""}"><span class="n">${i + 1}</span><span class="t">${s.title}</span>
        <span class="v">−${t1(s.alone)} t<small>alone</small></span><span class="d">${d}${both}</span>
        <span class="mini"><i data-w="${(100 * s.alone) / max}%"></i></span></li>`;
    })
    .join("");
  fixInlineStyles($("plan-steps"));
  report(pl, gap);
}

let caseAgent = S.c.agent;
function renderCase() {
  const fgf = +$("c-fgf").value, mac = +$("c-mac").value, min = parse($("c-min").value).v;
  const a = E.AGENTS[caseAgent];
  const dial = mac * a.mac40;
  const r = E.caseEmission({ agent: caseAgent, fgf, dial, minutes: min, gwpSet: S.gwp });
  $("o-cfgf").textContent = `${nf(fgf, 1)} L/min`;
  $("o-cmac").textContent = `${nf(mac, 1)} MAC`;
  $("c-dial").textContent = `${a.name} at ${nf(dial, 1)}% on the vaporiser (MAC at age 40: ${a.mac40}%).`;
  $("c-lbl").textContent = `${a.name}, ${nf(min, 0)} minutes, emitted (upper estimate)`;
  $("c-kg").textContent = nf(r.kgCO2e, r.kgCO2e < 10 ? 1 : 0);
  $("c-car").textContent = `About the same as ${nf(r.carKm, 0)} km of driving.`;
  const worst = E.caseEmission({ agent: "desflurane", fgf: 6, dial: 1.5 * 6.6, minutes: min, gwpSet: S.gwp }).carKm || 1;
  $("c-road").style.width = `${Math.min(100, (100 * r.carKm) / worst)}%`;
  const opts = [];
  for (const k of E.VOLATILES) if (k !== caseAgent) opts.push({ label: `${E.AGENTS[k].name} at ${nf(fgf, 1)} L/min`, r: E.caseEmission({ agent: k, fgf, dial: mac * E.AGENTS[k].mac40, minutes: min, gwpSet: S.gwp }) });
  for (const f of [1, 0.5]) if (fgf > f + 0.05) opts.push({ label: `${a.name} at ${f} L/min*`, r: E.caseEmission({ agent: caseAgent, fgf: f, dial: dial * 1.2, minutes: min, gwpSet: S.gwp }) });
  const lo = Math.min(...opts.map((o) => o.r.kgCO2e), r.kgCO2e);
  $("c-cmp").innerHTML = opts
    .map((o) => `<li class="${o.r.kgCO2e === lo ? "lowest" : ""}"><span>${o.label}</span><b>${nf(o.r.kgCO2e, o.r.kgCO2e < 10 ? 1 : 0)} kg</b></li>`)
    .join("");
  $("c-liq").textContent = `This case uses about ${nf(r.liquidMl, 0)} mL of liquid ${a.name.toLowerCase()}. Upper estimate: it counts all vapour delivered as emitted; early uptake by the patient makes the real figure a little lower. *At lower flow the vaporiser is set 20% higher to keep the same depth (an assumption).`;
  $("c-label").hidden = !(caseAgent === "sevoflurane" && fgf < 1);
  S.c = { agent: caseAgent, fgf, mac, min };
  save();
}

// ---------- report ----------
let lastText = "";
function report(pl, gap) {
  const m = model();
  const date = new Date().toISOString().slice(0, 10);
  const gw = E.GWP_SETS[S.gwp].label;
  const rows = m.fp.rows.filter((r) => r.amount > 0);
  const gapLine = gap && !gap.flag ? `${nf(gap.purchased)} L bought, about ${nf(gap.clinical)} L used clinically: ${pct(gap.lossShare)} (${t1(gap.lostT)} t CO2e) not accounted for by clinical use.` : "Not assessed.";
  const steps = [...pl.steps].sort((a, b) => b.alone - a.alone || b.saved - a.saved);
  lastText = [
    `GasGap report (${date})`,
    `Annual footprint from purchases: ${t1(pl.start)} t CO2e (${gw}).`,
    ...rows.map((r) => `- ${r.name}: ${nf(r.amount)} ${r.unit}, ${nf(r.kg, 1)} kg, ${t1(r.tCO2e)} t CO2e (${pct(r.share)})`),
    `Nitrous oxide gap: ${gapLine}`,
    `Plan: cut ${t1(pl.saved)} t CO2e a year (${pct(pl.savedShare)}).`,
    ...steps.map((s, i) => `${i + 1}. ${s.title}: -${t1(s.alone)} t alone, -${t1(s.saved)} t in this plan`),
    `Assumptions: leaks removed ${S.l.manifold}%, clinical N2O replaced ${S.l.n2o}%, desflurane moved ${S.l.des}%, flow ${nf(m.L.currentFgf, 1)} -> ${nf(m.L.targetFgf, 1)} L/min, vaporiser +${S.l.rise}%, maintenance share ${S.l.maint}%.`,
    `Not clinical advice. Method and sources: GasGap, Method page.`,
  ].join("\n");
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
  $("report").innerHTML = `<h1>Anaesthetic gas emissions: one-page report</h1>
    <p class="small">Made with GasGap on ${date}. ${esc(gw)}. Numbers are estimates from purchase records; see the Method page for formulas and sources.</p>
    <h2>Footprint: ${t1(pl.start)} t CO₂e a year</h2>
    <table><tr><th>Item</th><th class="r">Bought</th><th class="r">kg</th><th class="r">t CO₂e</th><th class="r">Share</th></tr>
    ${rows.map((r) => `<tr><td>${r.name}</td><td class="r">${nf(r.amount)} ${r.unit}</td><td class="r">${nf(r.kg, 1)}</td><td class="r">${t1(r.tCO2e)}</td><td class="r">${pct(r.share)}</td></tr>`).join("")}</table>
    <h2>Nitrous oxide gap</h2><p>${esc(gapLine)}</p>
    <h2>Plan: −${t1(pl.saved)} t CO₂e a year (${pct(pl.savedShare)})</h2>
    <table><tr><th>#</th><th>Change</th><th class="r">Alone, t CO₂e</th><th class="r">In this plan</th></tr>
    ${steps.map((s, i) => `<tr><td>${i + 1}</td><td>${s.title}<br><span class="small">${esc(s.detail)}</span></td><td class="r">${t1(s.alone)}</td><td class="r">${t1(s.saved)}</td></tr>`).join("")}</table>
    <p class="small">${esc(lastText.split("\n").slice(-2, -1)[0])}</p>
    <p class="small">Not clinical advice: agent and flow remain the anaesthetist's decision for each patient.</p>`;
}

// ---------- routing ----------
const TABS = ["footprint", "gap", "plan", "case", "method"];
function route() {
  const h = (location.hash || "#footprint").slice(1);
  const cur = TABS.includes(h) ? h : "footprint";
  for (const t of TABS) $(t).hidden = t !== cur;
  document.querySelectorAll(".tabs a").forEach((a) => (a.dataset.tab === cur ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  window.scrollTo(0, 0);
  const h1 = $(cur).querySelector("h1");
  if (h1 && document.activeElement && document.activeElement !== document.body) { h1.tabIndex = -1; h1.focus({ preventScroll: true }); }
}

// ---------- wiring ----------
function setMode(mode) {
  S.mode = mode;
  $("mode-num").setAttribute("aria-selected", mode === "num");
  $("mode-paste").setAttribute("aria-selected", mode === "paste");
  $("pane-num").hidden = mode !== "num";
  $("pane-paste").hidden = mode !== "paste";
  save();
}

function fillInputs() {
  $("in-des").value = S.p.des; $("in-sevo").value = S.p.sevo; $("in-iso").value = S.p.iso; $("in-n2o").value = S.p.n2o;
  $("g-cases").value = S.g.cases; $("g-min").value = S.g.min; $("g-flow").value = S.g.flow; $("g-used").value = S.g.used || "";
  if (S.g.buyTouched) $("g-buy").value = S.g.buy;
  for (const k of ["manifold", "n2o", "des"]) $("l-" + k).value = S.l[k];
  $("l-cur").value = S.l.cur; $("l-tgt").value = S.l.tgt; $("l-rise").value = S.l.rise; $("l-maint").value = S.l.maint;
  $("gwp").value = S.gwp;
  document.querySelectorAll("input[inputmode]").forEach(fieldMsg);
}

function init() {
  $("gwp").innerHTML = Object.entries(E.GWP_SETS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join("");
  bindNum("in-des", () => S.p.des, (v) => (S.p.des = v));
  bindNum("in-sevo", () => S.p.sevo, (v) => (S.p.sevo = v));
  bindNum("in-iso", () => S.p.iso, (v) => (S.p.iso = v));
  bindNum("in-n2o", () => S.p.n2o, (v) => (S.p.n2o = v));
  bindNum("g-buy", () => S.g.buy, (v) => { S.g.buy = v; S.g.buyTouched = v.trim() !== ""; });
  bindNum("g-cases", () => S.g.cases, (v) => (S.g.cases = v));
  bindNum("g-min", () => S.g.min, (v) => (S.g.min = v));
  bindNum("g-flow", () => S.g.flow, (v) => (S.g.flow = v));
  bindNum("g-used", () => S.g.used || "", (v) => (S.g.used = v));
  $("btn-published").addEventListener("click", () => {
    S.g = { ...S.g, buy: "236966", buyTouched: true, used: "39177" };
    $("g-buy").value = "236966"; $("g-used").value = "39177";
    document.querySelectorAll("#gap input[inputmode]").forEach(fieldMsg); save(); render();
  });
  for (const k of ["cur", "tgt", "rise", "maint"]) bindNum("l-" + k, () => S.l[k], (v) => (S.l[k] = v));
  for (const k of ["manifold", "n2o", "des"]) $("l-" + k).addEventListener("input", (e) => { S.l[k] = +e.target.value; save(); render(); });
  $("gwp").addEventListener("change", (e) => { S.gwp = e.target.value; save(); render(); });

  $("mode-num").addEventListener("click", () => setMode("num"));
  $("mode-paste").addEventListener("click", () => setMode("paste"));
  $("btn-parse").addEventListener("click", () => {
    const r = E.parsePurchases($("in-csv").value);
    const rows = r.lines.map((l) => `<tr><td>${esc(l.line)}</td><td><span class="tag ok">${l.agent === "n2o" ? "N₂O" : E.AGENTS[l.agent].name}</span></td><td>${l.agent === "n2o" ? nf(l.litres) + " L" : nf(l.qty) + " × " + l.ml + " mL" + (l.sizeGuessed ? " (size assumed)" : "") + (l.abbrev ? " (abbreviation: check)" : "") + (l.sepCheck ? " (is 1.000 one or a thousand? check)" : "")}</td></tr>`)
      .concat(r.skipped.map((s) => `<tr class="skip"><td>${esc(s.line)}</td><td><span class="tag">skipped</span></td><td>${esc(s.why)}</td></tr>`));
    $("parse-out").innerHTML = r.lines.length
      ? `<p class="hint">Read ${r.lines.length} line${r.lines.length > 1 ? "s" : ""}, skipped ${r.skipped.length}. Check every line, then see the result.</p><table class="parse-tbl">${rows.join("")}</table>`
      : `<p class="hint err">No anaesthetic gas lines found, so the numbers above were not changed. Each line needs a name (for example sevoflurane, Suprane, nitrous oxide) and a quantity.</p>${rows.length ? `<table class="parse-tbl">${rows.join("")}</table>` : ""}`;
    if (!r.lines.length) return;
    S.p = { des: fmtIn(r.desflurane), sevo: fmtIn(r.sevoflurane), iso: fmtIn(r.isoflurane), n2o: fmtIn(r.n2oLitres) };
    S.csv = $("in-csv").value;
    fillInputs(); save(); render();
  });
  $("btn-sample").addEventListener("click", () => {
    const s = E.SAMPLE;
    S.p = { des: String(s.purchases.desflurane), sevo: String(s.purchases.sevoflurane), iso: String(s.purchases.isoflurane), n2o: String(s.purchases.n2oLitres) };
    S.g = { buy: "", cases: String(s.gap.casesPerWeek), min: String(s.gap.minutesPerCase), flow: String(s.gap.flowLmin), used: "", buyTouched: false };
    $("in-csv").value = s.csv;
    fillInputs(); save(); render();
  });
  $("btn-clear").addEventListener("click", () => {
    S.p = { ...DEF.p }; S.g = { ...DEF.g }; $("in-csv").value = ""; $("parse-out").innerHTML = "";
    fillInputs(); save(); render();
  });
  $("btn-print").addEventListener("click", () => window.print());
  $("btn-copy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(lastText); $("copy-msg").textContent = "Copied."; }
    catch (e) { $("copy-msg").textContent = "Copy is blocked in this browser. Use Print instead."; }
  });

  document.querySelectorAll("#c-agent button").forEach((b) => b.addEventListener("click", () => {
    caseAgent = b.dataset.agent;
    document.querySelectorAll("#c-agent button").forEach((x) => x.setAttribute("aria-checked", x === b));
    renderCase();
  }));
  $("c-fgf").value = S.c.fgf; $("c-mac").value = S.c.mac; $("c-min").value = S.c.min;
  document.querySelectorAll("#c-agent button").forEach((x) => x.setAttribute("aria-checked", x.dataset.agent === caseAgent));
  for (const id of ["c-fgf", "c-mac"]) $(id).addEventListener("input", renderCase);
  $("c-min").addEventListener("input", () => { fieldMsg($("c-min")); renderCase(); });

  if (S.csv) $("in-csv").value = S.csv;
  setMode(S.mode || "num");
  fillInputs();
  window.addEventListener("hashchange", route);
  route();
  render();
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
}
const fmtIn = (x) => (x ? String(Math.round(x * 100) / 100) : "");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
init();
