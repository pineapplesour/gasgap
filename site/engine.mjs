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
export function n2oGap({ purchasedLitres, casesPerWeek, minutesPerCase, flowLmin, weeks = 52 }) {
  const purchased = num(purchasedLitres);
  const clinical = num(casesPerWeek) * num(weeks) * num(minutesPerCase) * num(flowLmin);
  const lost = Math.max(0, purchased - clinical);
  const lossShare = purchased > 0 ? lost / purchased : 0;
  const lostT = (n2oKgFromLitres(lost) * GWP_SETS.ar6_100.n2o) / 1000;
  let flag = null;
  if (purchased <= 0) flag = "no-purchase";
  else if (clinical > purchased) flag = "clinical-exceeds-purchase";
  return { purchased, clinical, lost, lossShare, lostT, lostCarKm: carKm(lostT * 1000), flag };
}

export const DEFAULT_LEVERS = {
  manifoldFix: 0.9, // assumption: share of the N2O gap removed by switching to point-of-care cylinders
  n2oClinicalCut: 0.25, // share of clinical N2O use replaced
  desSwitch: 0.9, // share of desflurane use moved to sevoflurane at equal MAC
  currentFgf: 2.0, // average maintenance fresh gas flow now, L/min
  targetFgf: 1.0, // target, L/min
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
  step("manifold", "Stop the nitrous oxide leaks",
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
      kg.sevoflurane += moved * sevoPerDesKg();
    });
  const f = lowFlowFactor(L);
  step("flow", "Lower the fresh gas flow",
    `Maintenance flow ${fmt(L.currentFgf)} → ${fmt(L.targetFgf)} L/min, vaporiser ${Math.round(num(L.dialRise) * 100)}% higher.`,
    () => { VOLATILES.forEach((k) => (kg[k] *= 1 - f)); });
  const end = t();
  return { start, end, saved: start - end, savedShare: start > 0 ? (start - end) / start : 0, steps, lowFlowSaving: f, carKmSaved: carKm((start - end) * 1000) };
}

/** Share of volatile use removed by a lower maintenance flow (never negative). */
export function lowFlowFactor(L) {
  const cur = num(L.currentFgf), tgt = num(L.targetFgf);
  if (cur <= 0 || tgt >= cur) return 0;
  const ratio = (tgt / cur) * (1 + num(L.dialRise));
  return clamp01(L.maintenanceShare) * Math.max(0, 1 - ratio);
}

function clamp01(x) { return Math.min(1, num(x)); }
function fmt(x) { return (Math.round(num(x) * 10) / 10).toString(); }

/**
 * Read a purchasing export pasted as text. One line per item: a product description and a quantity.
 * Returns recognised lines and the ones we could not read, so the user can check every line.
 */
export function parsePurchases(text) {
  const out = { desflurane: 0, sevoflurane: 0, isoflurane: 0, n2oLitres: 0, bottleMl: {}, lines: [], skipped: [] };
  const mlSeen = { desflurane: {}, sevoflurane: {}, isoflurane: {} };
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const low = line.toLowerCase();
    let agent = null;
    if (/entonox|nitronox|50\s*%\s*n2o|n2o\s*\/\s*o2|nitrous oxide\s*\/\s*oxygen|premix/.test(low)) {
      out.skipped.push({ line, why: "N2O/oxygen mix: enter the N2O share by hand" });
      continue;
    }
    if (/desflurane|suprane|\bdes\b/.test(low)) agent = "desflurane";
    else if (/sevoflurane|ultane|sevorane|sojourn|\bsevo\b/.test(low)) agent = "sevoflurane";
    else if (/isoflurane|forane|terrell|\biso\b/.test(low)) agent = "isoflurane";
    else if (/nitrous|\bn2o\b|n₂o/.test(low)) agent = "n2o";
    if (!agent) { out.skipped.push({ line, why: "not an anaesthetic gas" }); continue; }
    // quantity = the last number on the line that is not part of a size (ml, l, kg)
    const cleaned = low.replace(/(\d[\d,.]*)\s*(ml|millilit\w*|kg|l\b|litres?|liters?)/g, " ");
    const nums = cleaned.match(/-?\d[\d,]*(\.\d+)?/g);
    if (nums && /^-/.test(nums[nums.length - 1]) && /[\s,;:x×]-\d[\d,.]*\s*$/.test(" " + cleaned)) { out.skipped.push({ line, why: "negative quantity (a return?): not counted" }); continue; }
    if (nums) nums[nums.length - 1] = nums[nums.length - 1].replace(/^-/, "");
    const qty = nums ? parseFloat(nums[nums.length - 1].replace(/,/g, "")) : NaN;
    if (!Number.isFinite(qty) || qty < 0) { out.skipped.push({ line, why: "no quantity found" }); continue; }
    if (agent === "n2o") {
      const lit = low.match(/(\d[\d,.]*)\s*(l\b|litres?|liters?)/);
      const kgm = low.match(/(\d[\d,.]*)\s*kg/);
      let litres;
      if (lit) litres = parseFloat(lit[1].replace(/,/g, "")) * qty;
      else if (kgm) litres = n2oLitresFromKg(parseFloat(kgm[1].replace(/,/g, "")) * qty);
      else { out.skipped.push({ line, why: "N2O line needs a size in litres or kg per cylinder" }); continue; }
      out.n2oLitres += litres;
      out.lines.push({ line, agent, qty, litres });
    } else {
      const m = low.match(/(\d[\d,.]*)\s*(ml|millilit)/);
      const ml = m ? parseFloat(m[1].replace(/,/g, "")) : AGENTS[agent].bottleMl;
      // store everything as standard bottles so the sizes add up correctly
      const bottles = (qty * ml) / AGENTS[agent].bottleMl;
      out[agent] += bottles;
      mlSeen[agent][ml] = 1;
      out.lines.push({ line, agent, qty, ml, bottles, sizeGuessed: !m });
    }
  }
  for (const k of VOLATILES) out[k] = Math.round(out[k] * 100) / 100;
  out.n2oLitres = Math.round(out.n2oLitres);
  return out;
}

export const SAMPLE = {
  // A made-up mid-size hospital. The N2O purchase is the median site in NoMoreGas (304,200 L/yr).
  purchases: { desflurane: 300, sevoflurane: 720, isoflurane: 24, n2oLitres: 304200 },
  gap: { purchasedLitres: 304200, casesPerWeek: 10, minutesPerCase: 60, flowLmin: 2 },
  csv: [
    "Item,Description,Qty",
    "10019-644-64,SUPRANE (desflurane) 240 mL bottle,300",
    "0074-4456-04,ULTANE sevoflurane 250 mL,720",
    "66794-017-25,Isoflurane USP 250 mL,24",
    "N2O-G,Nitrous oxide cylinder size G 9000 L,33",
    "N2O-E,Nitrous oxide cylinder size E 1800 L,4",
    "SODA-5,Soda lime 5 kg,40",
  ].join("\n"),
};
