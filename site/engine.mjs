// GasGap engine: pure functions, no DOM, no network. Every constant has a source in SOURCES below.

export const MOLAR_VOLUME_L = 24.05; // ideal gas, 20 °C and 101.325 kPa: 8.314 × 293.15 / 101325 m³/mol
export const CAR_G_PER_KM = 400 / 1.609344; // EPA-420-F-23-014: typical US passenger vehicle ≈ 400 g CO2 per mile

// GWP sets. N2O is 273 in every set so only the fluorinated agents change between them.
export const GWP_SETS = {
  ar6_100: { label: "IPCC AR6, 100-year (default)", desflurane: 2590, sevoflurane: 195, isoflurane: 539, n2o: 273 },
  ar6_20: { label: "IPCC AR6, 20-year", desflurane: 7020, sevoflurane: 702, isoflurane: 1930, n2o: 273 },
  sa2012: { label: "Sulbaek Andersen 2012, 100-year", desflurane: 2540, sevoflurane: 130, isoflurane: 510, n2o: 273 },
};

// Physical data from the US prescribing labels (DailyMed) and Nickalls & Mapleson 2003 (MAC at age 40).
export const AGENTS = {
  desflurane: { name: "Desflurane", mw: 168.04, density: 1.465, bottleMl: 240, mac40: 6.6 },
  sevoflurane: { name: "Sevoflurane", mw: 200.05, density: 1.52, bottleMl: 250, mac40: 1.8 },
  isoflurane: { name: "Isoflurane", mw: 184.49, density: 1.496, bottleMl: 250, mac40: 1.17 },
};
export const N2O_MW = 44.013;
export const VOLATILES = ["desflurane", "sevoflurane", "isoflurane"];

const num = (x) => (Number.isFinite(+x) && +x >= 0 ? +x : 0);
const gwp = (set, key) => (GWP_SETS[set] || GWP_SETS.ar6_100)[key];

/** kg of liquid agent in `ml` millilitres */
export function liquidKg(agent, ml) {
  return (num(ml) * AGENTS[agent].density) / 1000;
}

/** kg of N2O in `litres` of gas at 20 °C, 1 atm */
export function n2oKgFromLitres(litres) {
  return ((num(litres) / MOLAR_VOLUME_L) * N2O_MW) / 1000;
}
export function n2oLitresFromKg(kg) {
  return ((num(kg) * 1000) / N2O_MW) * MOLAR_VOLUME_L;
}

/** km a typical petrol car drives to emit the same CO2 */
export function carKm(kgCO2e) {
  return (num(kgCO2e) * 1000) / CAR_G_PER_KM;
}

/**
 * Vapour delivered by a vaporiser: the dial sets the agent's share of the gas leaving it,
 * so vapour flow = FGF × c / (1 − c). In a circle system, everything delivered ends up
 * in the scavenging system or is breathed out later; metabolism is a few percent at most,
 * so this is an upper estimate of what reaches the atmosphere.
 */
export function caseEmission({ agent, fgf, dial, minutes, gwpSet = "ar6_100" }) {
  const c = Math.min(num(dial), 99) / 100;
  const vapourL = c >= 1 ? 0 : (num(fgf) * c * num(minutes)) / (1 - c);
  const a = AGENTS[agent];
  const grams = (vapourL / MOLAR_VOLUME_L) * a.mw;
  const kgCO2e = (grams / 1000) * gwp(gwpSet, agent);
  return { grams, liquidMl: grams / a.density, kgCO2e, carKm: carKm(kgCO2e) };
}

/** Same depth (same fraction of MAC at age 40) with a different agent. */
export function equivalentDial(fromAgent, toAgent, dial) {
  return (num(dial) / AGENTS[fromAgent].mac40) * AGENTS[toAgent].mac40;
}

/**
 * Annual footprint from purchases. `p` = { desflurane: bottles, sevoflurane: bottles, isoflurane: bottles,
 * bottleMl: {agent: ml}, n2oLitres } (all per year).
 */
export function purchaseFootprint(p, gwpSet = "ar6_100") {
  const rows = VOLATILES.map((k) => {
    const ml = num(p[k]) * num((p.bottleMl && p.bottleMl[k]) || AGENTS[k].bottleMl);
    const kg = liquidKg(k, ml);
    return { key: k, name: AGENTS[k].name, amount: num(p[k]), unit: "bottles", kg, tCO2e: (kg * gwp(gwpSet, k)) / 1000 };
  });
  const n2oKg = n2oKgFromLitres(p.n2oLitres);
  rows.push({ key: "n2o", name: "Nitrous oxide", amount: num(p.n2oLitres), unit: "litres", kg: n2oKg, tCO2e: (n2oKg * gwp(gwpSet, "n2o")) / 1000 });
  const total = rows.reduce((s, r) => s + r.tCO2e, 0);
  rows.forEach((r) => (r.share = total > 0 ? r.tCO2e / total : 0));
  return { rows, total, carKm: carKm(total * 1000) };
}

/**
 * The N2O gap (method of the NoMoreGas study, Thomas et al. 2024): purchased minus clinically used.
 * Clinical use is estimated from cases × minutes × N2O flow.
 */
export function n2oGap({ purchasedLitres, casesPerWeek, minutesPerCase, flowLmin, weeks = 52, measuredLitres = null }) {
  const purchased = num(purchasedLitres);
  const measured = measuredLitres !== null && measuredLitres !== undefined && measuredLitres !== "";
  const clinical = measured ? num(measuredLitres) : num(casesPerWeek) * num(weeks) * num(minutesPerCase) * num(flowLmin);
  const lost = Math.max(0, purchased - clinical);
  const lossShare = purchased > 0 ? lost / purchased : 0;
  const lostT = (n2oKgFromLitres(lost) * GWP_SETS.ar6_100.n2o) / 1000;
  let flag = null;
  if (purchased <= 0) flag = "no-purchase";
  else if (clinical > purchased) flag = "clinical-exceeds-purchase";
  return { purchased, clinical, lost, lossShare, lostT, lostCarKm: carKm(lostT * 1000), flag, measured };
}

export const DEFAULT_LEVERS = {
  manifoldFix: 0.9, // assumption: share of the N2O gap removed by switching to point-of-care cylinders
  n2oClinicalCut: 0.25, // share of clinical N2O use replaced
  desSwitch: 0.9, // share of desflurane use moved to sevoflurane at equal MAC
  currentFgf: 2.0, // average maintenance fresh gas flow now, L/min
  targetFgf: 1.0, // target, L/min
  desFlowRatio: 1, // desflurane's maintenance flow relative to the flow sevoflurane would need (1 = same)
  dialRise: 0.2, // assumption: the vaporiser setting rises 20% at the lower flow to hold the same depth
  maintenanceShare: 0.85, // assumption: share of volatile delivered during maintenance (rest = induction/emergence)
};

/** Mass of sevoflurane that gives the same MAC-time as 1 kg of desflurane at the same fresh gas flow. */
export function sevoPerDesKg() {
  const d = AGENTS.desflurane, s = AGENTS.sevoflurane;
  const cd = d.mac40 / 100, cs = s.mac40 / 100;
  return ((cs / (1 - cs)) * s.mw) / ((cd / (1 - cd)) * d.mw);
}

/**
 * Apply the levers one after another (so savings never double count) and report each step.
 * `fp` = purchaseFootprint result, `gap` = n2oGap result (or null).
 */
export function plan(fp, gap, levers = DEFAULT_LEVERS, gwpSet = "ar6_100") {
  const L = { ...DEFAULT_LEVERS, ...levers };
  const kg = Object.fromEntries(fp.rows.map((r) => [r.key, r.kg]));
  const t = () =>
    (VOLATILES.reduce((s, k) => s + kg[k] * gwp(gwpSet, k), 0) + kg.n2o * gwp(gwpSet, "n2o")) / 1000;
  const start = t();
  const steps = [];
  const step = (id, title, detail, fn) => {
    const before = t();
    fn();
    const saved = before - t();
    steps.push({ id, title, detail, saved, share: start > 0 ? saved / start : 0 });
  };
  // 1. N2O leaks. Only the gap can be removed; clinical use stays.
  let lostKg = 0, clinicalKg = kg.n2o;
  if (gap && gap.purchased > 0) {
    lostKg = Math.min(kg.n2o, n2oKgFromLitres(gap.lost));
    clinicalKg = kg.n2o - lostKg;
  }
  step("manifold", "Close the nitrous oxide leaks",
    "Decommission the N2O manifold and pipeline; use small cylinders at the point of care.",
    () => { kg.n2o -= lostKg * clamp01(L.manifoldFix); });
  step("n2o", "Use less nitrous oxide in theatre",
    "Replace part of the clinical N2O use (for example with more volatile or intravenous technique).",
    () => { kg.n2o -= clinicalKg * clamp01(L.n2oClinicalCut); });
  step("des", "Switch desflurane to sevoflurane",
    "Same depth (MAC), same fresh gas flow; remove desflurane from the default setup.",
    () => {
      const moved = kg.desflurane * clamp01(L.desSwitch);
      kg.desflurane -= moved;
      kg.sevoflurane += (moved * sevoPerDesKg()) / Math.max(0.1, num(L.desFlowRatio) || 1);
    });
  const f = lowFlowFactor(L);
  step("flow", "Lower the fresh gas flow",
    `Maintenance flow ${fmt(L.currentFgf)} → ${fmt(L.targetFgf)} L/min, vaporiser ${Math.round(num(L.dialRise) * 100)}% higher.`,
    () => { VOLATILES.forEach((k) => (kg[k] *= 1 - f)); });
  const end = t();
  if (!L._noAlone) {
    const off = { manifoldFix: 0, n2oClinicalCut: 0, desSwitch: 0, targetFgf: L.currentFgf, _noAlone: true };
    const only = {
      manifold: { manifoldFix: L.manifoldFix }, n2o: { n2oClinicalCut: L.n2oClinicalCut },
      des: { desSwitch: L.desSwitch, desFlowRatio: L.desFlowRatio }, flow: { targetFgf: L.targetFgf },
    };
    for (const st of steps) {
      const p = plan(fp, gap, { ...L, ...off, ...only[st.id] }, gwpSet);
      st.alone = p.saved;
    }
  }
  return { start, end, saved: start - end, savedShare: start > 0 ? (start - end) / start : 0, steps, lowFlowSaving: f, carKmSaved: carKm((start - end) * 1000) };
}

/**
 * How much the leak step depends on the typed clinical N2O estimate: rerun the plan with
 * clinical use × 0.5 and × 1.5. Returns [low, high] tonnes saved by the leak step.
 */
export function leakRange(fp, gapIn, levers = DEFAULT_LEVERS, gwpSet = "ar6_100") {
  const vals = [0.5, 1.5].map((f) => {
    const g = gapIn.measuredLitres != null && gapIn.measuredLitres !== ""
      ? n2oGap({ ...gapIn, measuredLitres: num(gapIn.measuredLitres) * f })
      : n2oGap({ ...gapIn, flowLmin: num(gapIn.flowLmin) * f });
    return plan(fp, g.flag ? null : g, levers, gwpSet).steps.find((s) => s.id === "manifold").saved;
  });
  return [Math.min(...vals), Math.max(...vals)];
}

/** Desflurane step if desflurane already ran at half the flow sevoflurane would need (a lower bound). */
export function desRange(fp, gap, levers = DEFAULT_LEVERS, gwpSet = "ar6_100") {
  const at = (r) => plan(fp, gap, { ...levers, desFlowRatio: r }, gwpSet).steps.find((s) => s.id === "des").saved;
  return [at(0.5), at(1)];
}

/** Values far above any single hospital: probably a unit mistake. */
export const LIMITS = { pct: 100, rise: 200, bottles: 20000, n2oLitres: 20000000, casesPerWeek: 2000, minutesPerCase: 1440, flowLmin: 15, fgf: 15 };

/** Share of volatile use removed by a lower maintenance flow (never negative). */
export const MIN_FGF = 0.5; // below this a circle system cannot reliably replace oxygen uptake; the tool refuses to count it
export function lowFlowFactor(L) {
  const cur = num(L.currentFgf), tgt = num(L.targetFgf);
  if (tgt < MIN_FGF) return 0;
  if (cur <= 0 || tgt >= cur) return 0;
  const ratio = (tgt / cur) * (1 + num(L.dialRise));
  return clamp01(L.maintenanceShare) * Math.max(0, 1 - ratio);
}

function clamp01(x) { return Math.min(1, num(x)); }
function fmt(x) { return (Math.round(num(x) * 10) / 10).toString(); }

/**
 * Read a purchasing export pasted as text (CSV, TSV, semicolon CSV, or plain lines).
 * The quantity comes from a "Qty"/"Quantity" header column when there is one. Without a header,
 * a line is read only when exactly one plain number is left after removing sizes; otherwise it is
 * skipped as ambiguous. Every line is returned as read or skipped, so the user can check it.
 */
const QTY_HEAD = /^(qty|quantity|menge|anzahl|quantité|qté|qty\.? ?ordered|quantity ordered|units|no\.? of units|count|ordered|issued|qty issued)$/i;
const SIZE_RE = /(\d[\d.,]*)\s*(ml|millilit\w*|kg|l|litres?|liters?)\b/gi;

export function splitRow(line, delim) {
  if (!delim) return [line];
  const cells = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (ch === delim && !q) { cells.push(cur.trim()); cur = ""; }
    else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

/** "1,000" written without quotes in a comma CSV splits into "…1" and "000": join them back. */
function mergeThousands(cells, delim, headerLen) {
  if (delim !== "," || (headerLen > 0 && cells.length <= headerLen)) return cells;
  const out = [];
  for (const c of cells) {
    if (/^\d{3}$/.test(c) && out.length && /(^|\s)\d{1,3}$/.test(out[out.length - 1])) out[out.length - 1] += c;
    else out.push(c);
  }
  return out;
}

function toNum(cell, delim) {
  let c = String(cell).trim().replace(/^[$€£₩¥]/, "");
  if (delim === ";" && /^\d{1,3}(\.\d{3})+$/.test(c)) c = c.replace(/\./g, ""); // 1.000 = one thousand in semicolon CSV
  if (delim === ";" && /^\d+,\d+$/.test(c)) c = c.replace(",", "."); // decimal comma in semicolon CSV
  c = c.replace(/(?<=\d)[,\s](?=\d{3}\b)/g, ""); // thousands separators
  return /^-?\d+(\.\d+)?$/.test(c) ? parseFloat(c) : NaN;
}

function detectAgent(low) {
  if (/entonox|nitronox|equanox|50\s*%\s*n2o|n2o\s*\/\s*o2|nitrous oxide\s*(\/|and|&)\s*oxygen|premix/.test(low)) return "mix";
  if (/desfluran|suprane|\bdes\b(?![\s-]*\d{4,})/.test(low)) return "desflurane";
  if (/sevofluran|ultane|sevorane|sojourn|\bsevo\b/.test(low)) return "sevoflurane";
  if (/isofluran|forane|terrell|aerrane|\biso\b(?![\s-]*\d{4,})/.test(low)) return "isoflurane";
  if (/nitrous|\bn2o\b|n₂o|lachgas|distickstoffmonoxid|protoxyde d.azote/.test(low)) return "n2o";
  return null;
}

export function parsePurchases(text) {
  const out = { desflurane: 0, sevoflurane: 0, isoflurane: 0, n2oLitres: 0, bottleMl: {}, lines: [], skipped: [] };
  const rows = String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const sample = rows.slice(0, 5).join("\n");
  const delim = sample.includes("\t") ? "\t" : sample.includes(";") ? ";" : sample.includes(",") ? "," : null;
  let qtyCol = -1, headerLen = 0;
  for (const line of rows) {
    const cells = mergeThousands(splitRow(line, delim), delim, headerLen);
    const low = line.toLowerCase();
    // header row?
    const qi = cells.findIndex((c) => QTY_HEAD.test(c.replace(/[*:]/g, "").trim()));
    if (qi >= 0 && cells.every((c) => Number.isNaN(toNum(c, delim)))) { qtyCol = qi; headerLen = cells.length; out.skipped.push({ line, why: `header: quantity is the "${cells[qi]}" column` }); continue; }
    const agent = detectAgent(low);
    if (agent === "mix") { out.skipped.push({ line, why: "N2O/oxygen mix: enter the N2O share by hand" }); continue; }
    if (!agent) { out.skipped.push({ line, why: "not an anaesthetic gas" }); continue; }
    // quantity
    let qty = NaN, why = "no quantity found";
    if (qtyCol >= 0 && cells.length > qtyCol) {
      qty = toNum(cells[qtyCol], delim);
      if (Number.isNaN(qty)) why = `no number in the quantity column ("${cells[qtyCol]}")`;
    } else {
      // cells that are plain numbers (sizes and codes removed)
      let cands;
      if (delim && cells.length > 1) cands = cells.map((c) => toNum(c, delim)).filter((v) => !Number.isNaN(v));
      else {
        const rest = low.replace(/(\d[\d.]*)\s*ml\s*[x×]\s*\d+/g, " ").replace(/\d+\s*[x×]\s*\d[\d.]*\s*ml/g, " ").replace(SIZE_RE, " ").replace(/\b\d{3,}-\d+(-\d+)?\b/g, " ").replace(/(case|pack|box|carton) of \d+/g, " ");
        cands = (rest.match(/-?\d[\d,]*(\.\d+)?/g) || []).map((x) => parseFloat(x.replace(/,/g, "")));
      }
      if (cands.length === 1) qty = cands[0];
      else if (cands.length > 1) why = "several numbers on the line (quantity, price?): add a header row with a Qty column";
    }
    if (Number.isNaN(qty)) { out.skipped.push({ line, why }); continue; }
    if (qty < 0) { out.skipped.push({ line, why: "negative quantity (a return?): not counted" }); continue; }
    const pack = low.match(/(?:case|pack|box|carton) of (\d+)|(\d+)\s*[x×]\s*\d[\d.]*\s*ml|\d[\d.]*\s*ml\s*[x×]\s*(\d+)/);
    const per = pack ? parseInt(pack[1] || pack[2] || pack[3], 10) : 1;
    if (agent === "n2o") {
      const lit = low.match(/(\d[\d,.]*)\s*(l|litres?|liters?)\b/);
      const kgm = low.match(/(\d[\d,.]*)\s*kg\b/);
      let litres;
      if (lit) litres = parseFloat(lit[1].replace(/,/g, "")) * qty * per;
      else if (kgm) litres = n2oLitresFromKg(parseFloat(kgm[1].replace(/,/g, "")) * qty * per);
      else { out.skipped.push({ line, why: "N2O line needs a size in litres or kg per cylinder" }); continue; }
      out.n2oLitres += litres;
      out.lines.push({ line, agent, qty: qty * per, litres });
    } else {
      const m = low.match(/(\d[\d.]*)\s*(ml|millilit)/);
      const lm = !m && low.match(/(\d*\.?\d+)\s*(l|litres?|liters?)\b/);
      const ml = m ? parseFloat(m[1]) : lm ? parseFloat(lm[1]) * 1000 : AGENTS[agent].bottleMl;
      const bottles = (qty * per * ml) / AGENTS[agent].bottleMl; // stored as standard bottles so sizes add up
      out[agent] += bottles;
      const sepCheck = delim === "," && /(^|,)\s*\d{1,3}\.\d{3}\s*(,|$)/.test(line);
      out.lines.push({ line, agent, qty: qty * per, ml, bottles, sizeGuessed: !m && !lm, sepCheck, abbrev: !/fluran|suprane|ultane|sevorane|sojourn|forane|terrell|aerrane/.test(low) });
    }
  }
  for (const k of VOLATILES) out[k] = Math.round(out[k] * 100) / 100;
  out.n2oLitres = Math.round(out.n2oLitres);
  return out;
}

export const SAMPLE = {
  // A made-up mid-size hospital. The N2O purchase is the median site in NoMoreGas (304,200 L/yr).
  purchases: { desflurane: 300, sevoflurane: 720, isoflurane: 24, n2oLitres: 304200 },
  // clinical use 6 × 52 × 60 min × 2 L/min = 37,440 L a year, close to the NoMoreGas median site (36,573 L)
  gap: { purchasedLitres: 304200, casesPerWeek: 6, minutesPerCase: 60, flowLmin: 2 },
  csv: [
    "Item,Description,Qty,Unit price",
    '10019-644-64,SUPRANE (desflurane) 240 mL bottle,300,"1,035.00"',
    "0074-4456-04,ULTANE sevoflurane 250 mL,720,185.50",
    "66794-017-25,Isoflurane USP 250 mL,24,42.00",
    "N2O-G,Nitrous oxide cylinder size G 9000 L,33,96.00",
    "N2O-E,Nitrous oxide cylinder size E 1800 L,4,28.00",
    "SODA-5,Soda lime 5 kg,40,31.00",
    "ENT-G,Entonox 50/50 cylinder,6,88.00",
  ].join("\n"),
};
