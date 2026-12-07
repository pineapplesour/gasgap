import test from "node:test";
import assert from "node:assert/strict";
import { parsePurchases, SAMPLE, purchaseFootprint } from "../site/engine.mjs";

test("sample purchase list reads to the same numbers as typed input", () => {
  const r = parsePurchases(SAMPLE.csv);
  assert.equal(r.desflurane, 300); assert.equal(r.sevoflurane, 720); assert.equal(r.isoflurane, 24); assert.equal(r.n2oLitres, 304200);
  assert.equal(r.lines.length, 5); assert.equal(r.skipped.length, 2);
});

test("bottle sizes are converted to standard bottles", () => {
  const r = parsePurchases("Isoflurane 100 mL, 10\nForane 250ml 2");
  assert.equal(r.isoflurane, 6); // 10 × 100 + 2 × 250 = 1500 mL = 6 × 250 mL
});

test("brand names, kg cylinders and thousands separators", () => {
  const r = parsePurchases("Suprane, 1,200\nNitrous oxide 3.0 kg cylinder, 10\nSevorane 250 mL x 4");
  assert.equal(r.desflurane, 1200);
  assert.equal(r.sevoflurane, 4);
  assert.ok(Math.abs(r.n2oLitres - 16393) < 2, String(r.n2oLitres));
});

test("Entonox and unknown lines are skipped with a reason, never guessed", () => {
  const r = parsePurchases("Entonox 50/50 cylinder, 4\nNitrous oxide cylinder, 3\nPropofol 20 mL, 100");
  assert.equal(r.lines.length, 0);
  assert.deepEqual(r.skipped.map((s) => s.why), ["N2O/oxygen mix: enter the N2O share by hand", "N2O line needs a size in litres or kg per cylinder", "not an anaesthetic gas"]);
  assert.equal(purchaseFootprint(r).total, 0);
});

test("negative quantities (returns) are skipped", () => {
  const r = parsePurchases("Sevoflurane 250 mL, -5");
  assert.equal(r.sevoflurane, 0); assert.equal(r.skipped[0].why, "negative quantity (a return?): not counted");
});

test("empty and junk input do not throw", () => {
  for (const x of ["", null, undefined, "\n\n", "sevoflurane", "desflurane -5"]) parsePurchases(x);
});
