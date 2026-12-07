import test from "node:test";
import assert from "node:assert/strict";
import { parsePurchases, SAMPLE, purchaseFootprint } from "../site/engine.mjs";

test("sample purchase list reads to the same numbers as typed input", () => {
  const r = parsePurchases(SAMPLE.csv);
  assert.equal(r.desflurane, 300); assert.equal(r.sevoflurane, 720); assert.equal(r.isoflurane, 24); assert.equal(r.n2oLitres, 304200);
  assert.equal(r.lines.length, 5); assert.equal(r.skipped.length, 3); // header, soda lime, Entonox
});

test("bottle sizes are converted to standard bottles", () => {
  const r = parsePurchases("Isoflurane 100 mL, 10\nForane 250ml 2");
  assert.equal(r.isoflurane, 6); // 10 × 100 + 2 × 250 = 1500 mL = 6 × 250 mL
});

test("brand names, kg cylinders and thousands separators", () => {
  const r = parsePurchases("Suprane\t1,200\nNitrous oxide 3.0 kg cylinder\t10\nSevorane 250 mL\t4");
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

test("a price column never becomes the quantity", () => {
  const withHead = parsePurchases("Description,Qty,Unit price\nSevoflurane 250 mL,720,85.50");
  assert.equal(withHead.sevoflurane, 720);
  const noHead = parsePurchases("Sevoflurane 250 mL,720,85.50");
  assert.equal(noHead.sevoflurane, 0);
  assert.match(noHead.skipped[0].why, /several numbers/);
});

test("Qty column found in any position, quoted thousands, semicolon CSV with decimal comma", () => {
  assert.equal(parsePurchases('Qty,Item\n"1,200",Suprane 240 mL').desflurane, 1200);
  assert.equal(parsePurchases("Artikel;Menge\nSevofluran 250 ml;12,5").sevoflurane, 12.5); // German spelling and header
  assert.equal(parsePurchases("Item;Quantity\nSevoflurane 250 ml;12,5").sevoflurane, 12.5);
  assert.equal(parsePurchases("Artikel;Menge\nSevofluran 250 ml;1.000").sevoflurane, 1000);
});

test("packs: 'case of 6' and '6 x 250 mL' multiply", () => {
  assert.equal(parsePurchases("Sevoflurane 250 mL case of 6, 10").sevoflurane, 60);
  assert.equal(parsePurchases("Item\tQty\nUltane 6 x 250 mL\t2").sevoflurane, 12);
});

test("unquoted thousands in a comma CSV, 'mL x 6' packs, litre-sized liquid", () => {
  assert.equal(parsePurchases("Item,Qty\nsevoflurane 250 mL,1,000").sevoflurane, 1000);
  assert.equal(parsePurchases("sevoflurane 250 mL 1,000").sevoflurane, 1000);
  assert.equal(parsePurchases("Isoflurane 100 mL x 6, 2").isoflurane, 4.8); // 12 × 100 mL = 4.8 × 250 mL
  assert.equal(parsePurchases("sevo 0.5 L bottle\t10").sevoflurane, 20);
});

test("abbreviations are read but flagged for checking", () => {
  const r = parsePurchases("Des 240 mL\t10\nN2O 3.5 kg cylinder\t4");
  assert.equal(r.desflurane, 10); assert.equal(r.lines[0].abbrev, true);
  assert.ok(Math.abs(r.n2oLitres - 7651) < 2, String(r.n2oLitres));
});

test("ISO standard numbers are not isoflurane", () => {
  const r = parsePurchases("Breathing circuit ISO 13485 certified, 50\nIso 250 mL, 3");
  assert.equal(r.lines.length, 1); assert.equal(r.isoflurane, 3);
});

test("negative quantities (returns) are skipped", () => {
  const r = parsePurchases("Sevoflurane 250 mL, -5");
  assert.equal(r.sevoflurane, 0); assert.equal(r.skipped[0].why, "negative quantity (a return?): not counted");
});

test("empty and junk input do not throw", () => {
  for (const x of ["", null, undefined, "\n\n", "sevoflurane", "desflurane -5"]) parsePurchases(x);
});
