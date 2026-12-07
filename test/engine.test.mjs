import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../site/engine.mjs";

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test("GWP values match IPCC AR6 Table 7.SM.7", () => {
  assert.deepEqual([E.GWP_SETS.ar6_100.desflurane, E.GWP_SETS.ar6_100.sevoflurane, E.GWP_SETS.ar6_100.isoflurane, E.GWP_SETS.ar6_100.n2o], [2590, 195, 539, 273]);
  assert.deepEqual([E.GWP_SETS.ar6_20.desflurane, E.GWP_SETS.ar6_20.sevoflurane, E.GWP_SETS.ar6_20.isoflurane], [7020, 702, 1930]);
});

test("one bottle of each agent", () => {
  // 240 mL × 1.465 g/mL = 351.6 g desflurane → 910.6 kg CO2e
  near(E.purchaseFootprint({ desflurane: 1 }).total * 1000, 351.6 * 2.59, 0.01, "desflurane bottle");
  near(E.purchaseFootprint({ sevoflurane: 1 }).total * 1000, 380 * 0.195, 0.01, "sevoflurane bottle");
});

test("N2O litres to kg at 20 °C", () => {
  near(E.n2oKgFromLitres(1000), 1.830, 0.001, "1000 L");
  near(E.n2oLitresFromKg(E.n2oKgFromLitres(12345)), 12345, 1e-6, "round trip");
});

test("case emission agrees with the '3 × flow × %' rule of thumb within 15%", () => {
  for (const [agent, fgf, dial] of [["sevoflurane", 2, 2], ["desflurane", 1, 6], ["isoflurane", 3, 1.2]]) {
    const ml = E.caseEmission({ agent, fgf, dial, minutes: 60 }).liquidMl;
    near(ml, 3 * fgf * dial, 0.15 * 3 * fgf * dial, `${agent} mL/h`);
  }
});

test("emission scales linearly with flow and time, zero for zero", () => {
  const a = E.caseEmission({ agent: "sevoflurane", fgf: 2, dial: 2, minutes: 60 }).kgCO2e;
  near(E.caseEmission({ agent: "sevoflurane", fgf: 1, dial: 2, minutes: 60 }).kgCO2e, a / 2, 1e-9, "half flow");
  near(E.caseEmission({ agent: "sevoflurane", fgf: 2, dial: 2, minutes: 120 }).kgCO2e, a * 2, 1e-9, "double time");
  assert.equal(E.caseEmission({ agent: "sevoflurane", fgf: 0, dial: 2, minutes: 60 }).kgCO2e, 0);
  assert.equal(E.caseEmission({ agent: "sevoflurane", fgf: -3, dial: "x", minutes: 60 }).kgCO2e, 0);
});

test("desflurane at equal MAC emits ~40x sevoflurane (AR6 100-year)", () => {
  const d = E.caseEmission({ agent: "desflurane", fgf: 2, dial: 6.6, minutes: 60 }).kgCO2e;
  const s = E.caseEmission({ agent: "sevoflurane", fgf: 2, dial: 1.8, minutes: 60 }).kgCO2e;
  assert.ok(d / s > 35 && d / s < 50, `ratio ${d / s}`);
  near(E.sevoPerDesKg(), 0.309, 0.002, "sevo per des kg");
});

test("NoMoreGas totals reproduce their 18% use / 5,311,852 L loss", () => {
  // 6,487,200 L procured, 1,175,348 L used clinically (Thomas et al. 2024)
  const g = E.n2oGap({ purchasedLitres: 6487200, casesPerWeek: 1, minutesPerCase: 1175348 / 52, flowLmin: 1 });
  near(g.lost, 5311852, 1, "lost litres");
  near(1 - g.lossShare, 0.18, 0.005, "used share");
});

test("gap flags impossible inputs", () => {
  assert.equal(E.n2oGap({ purchasedLitres: 1000, casesPerWeek: 10, minutesPerCase: 60, flowLmin: 2 }).flag, "clinical-exceeds-purchase");
  assert.equal(E.n2oGap({ purchasedLitres: 1000, casesPerWeek: 10, minutesPerCase: 60, flowLmin: 2 }).lost, 0);
  assert.equal(E.n2oGap({ purchasedLitres: 0, casesPerWeek: 1, minutesPerCase: 1, flowLmin: 1 }).flag, "no-purchase");
});

test("plan never saves more than the footprint and never double counts", () => {
  const fp = E.purchaseFootprint(E.SAMPLE.purchases);
  const gap = E.n2oGap(E.SAMPLE.gap);
  const all = E.plan(fp, gap, { manifoldFix: 1, n2oClinicalCut: 1, desSwitch: 1, currentFgf: 6, targetFgf: 0.5, dialRise: 0, maintenanceShare: 1 });
  assert.ok(all.end >= 0 && all.saved <= all.start + 1e-9);
  near(all.steps.reduce((s, x) => s + x.saved, 0), all.saved, 1e-9, "steps add up");
  const none = E.plan(fp, gap, { manifoldFix: 0, n2oClinicalCut: 0, desSwitch: 0, currentFgf: 2, targetFgf: 2 });
  near(none.saved, 0, 1e-9, "no change, no saving");
});

test("lower-flow saving is zero when target ≥ current or the dial rise cancels it", () => {
  assert.equal(E.lowFlowFactor({ currentFgf: 1, targetFgf: 2, dialRise: 0, maintenanceShare: 1 }), 0);
  assert.equal(E.lowFlowFactor({ currentFgf: 2, targetFgf: 1, dialRise: 1, maintenanceShare: 1 }), 0);
  near(E.lowFlowFactor({ currentFgf: 2, targetFgf: 1, dialRise: 0.2, maintenanceShare: 0.85 }), 0.34, 1e-9, "default");
});

test("targets below 0.5 L/min are not counted", () => {
  assert.equal(E.lowFlowFactor({ currentFgf: 2, targetFgf: 0, dialRise: 0.2, maintenanceShare: 0.85 }), 0);
  assert.equal(E.lowFlowFactor({ currentFgf: 2, targetFgf: 0.4, dialRise: 0.2, maintenanceShare: 0.85 }), 0);
  assert.ok(E.lowFlowFactor({ currentFgf: 2, targetFgf: 0.5, dialRise: 0.2, maintenanceShare: 0.85 }) > 0);
});

test("Gaff et al. 2024 cylinder weighing: 83.5% leak, ~101 t a year (ours 98.8 t: 20 °C gas density)", () => {
  // 18 days: cylinders lost 11,686 L, clinical use 1,932 L
  const g = E.n2oGap({ purchasedLitres: 11686, casesPerWeek: 1, minutesPerCase: 1932, flowLmin: 1, weeks: 1 });
  near(g.lossShare, 0.835, 0.001, "leak share");
  assert.equal(g.lost, 9754);
  near((g.lostT * 365) / 18, 101, 101 * 0.03, "annual tonnes within 3% of the paper");
});

test("desflurane-free sample: the N2O manifold becomes the biggest lever", () => {
  const fp = E.purchaseFootprint({ ...E.SAMPLE.purchases, desflurane: 0 });
  const p = E.plan(fp, E.n2oGap(E.SAMPLE.gap));
  near(fp.total, 210.2, 0.1, "footprint");
  const top = [...p.steps].sort((a, b) => b.saved - a.saved)[0];
  assert.equal(top.id, "manifold");
});

test("leak range brackets the point estimate", () => {
  const fp = E.purchaseFootprint(E.SAMPLE.purchases);
  const [lo, hi] = E.leakRange(fp, E.SAMPLE.gap);
  const mid = E.plan(fp, E.n2oGap(E.SAMPLE.gap)).steps.find((s) => s.id === "manifold").saved;
  assert.ok(lo < mid && mid < hi, `${lo} ${mid} ${hi}`);
});

test("measured clinical litres override the estimate (Gaff hospital annualised)", () => {
  const g = E.n2oGap({ purchasedLitres: 11686 * 365 / 18, measuredLitres: 1932 * 365 / 18 });
  near(g.lossShare, 0.835, 0.001, "share"); assert.equal(g.measured, true);
});

test("desflurane step range: lower bound when desflurane already ran at half the flow", () => {
  const fp = E.purchaseFootprint(E.SAMPLE.purchases);
  const [lo, hi] = E.desRange(fp, E.n2oGap(E.SAMPLE.gap));
  assert.ok(lo < hi && lo > 0.9 * hi, `${lo} ${hi}`); // GWP gap dominates: still >90% of the saving
});

test("each step also reports what it saves alone; alone ≥ sequential for the later steps", () => {
  const fp = E.purchaseFootprint(E.SAMPLE.purchases);
  const p = E.plan(fp, E.n2oGap(E.SAMPLE.gap));
  for (const s of p.steps) assert.ok(s.alone >= s.saved - 1e-9, s.id);
  const flow = p.steps.find((s) => s.id === "flow");
  assert.ok(flow.alone > 3 * flow.saved, "lower flow alone is much bigger than after the desflurane switch");
});

test("sample hospital numbers shown in the demo", () => {
  const fp = E.purchaseFootprint(E.SAMPLE.purchases);
  near(fp.total, 483.4, 0.1, "footprint");
  const p = E.plan(fp, E.n2oGap(E.SAMPLE.gap));
  near(p.saved, 395.8, 0.2, "plan");
});
