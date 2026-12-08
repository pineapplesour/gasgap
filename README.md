# GasGap

**Find and cut the climate cost of anaesthetic gases, from purchase records a hospital already has.**

Live: https://gasgap.pages.dev · Demo video: https://youtu.be/WAL_m-EdGfk · Built for Green Shift Hacks (Devpost, 2026) by Hyeongbin Park, Biomedical Engineering, Yonsei University.

## The problem

Inhaled anaesthetics are greenhouse gases that are barely metabolised, so nearly everything a hospital buys is released through the theatre scavenging system. Desflurane has a 100-year global warming potential of 2,590 (IPCC AR6). Nitrous oxide (GWP 273, 109-year lifetime) often leaks from hospital manifolds and pipes before it reaches a patient: in 18 London hospitals only an estimated 18% of purchased N₂O was used clinically (NoMoreGas, BJA 2024), and an Australian hospital measured 83.5% leaking by weighing cylinders (Gaff et al. 2024).

Hospitals that acted have cut these emissions hard: removing desflurane and limiting flow and N₂O lowered CO₂e per patient by 82.8% over 124,428 patients at one US centre (Seibold et al., BJA 2025). But a green team first has to answer three questions, usually in a spreadsheet: how big is our footprint, where is it coming from, and which change is worth doing first?

Good calculators exist (Yale's Gassing Greener app for cases and facility purchases; the Anaesthetic Impact Calculator for single cases). GasGap adds the N₂O gap (bought versus used) and a ranked plan that never double counts, from a pasted purchasing export, in a browser.

## What GasGap does

1. **Footprint** - type (or paste) one year of purchases: bottles of desflurane, sevoflurane and isoflurane, litres of nitrous oxide. GasGap converts them to kg and tonnes of CO₂e, with a breakdown by agent. A pasted purchasing export is read line by line, every line shown back as read or skipped with the reason (e.g. Entonox mixes are never guessed).
2. **N₂O gap** - compares N₂O bought with a rough estimate of clinical use (cases × minutes × flow), the same comparison as NoMoreGas, and shows how much never reached a patient.
3. **Plan** - applies four changes one after another so savings are never counted twice: close the leaking manifold, replace some clinical N₂O, move desflurane to sevoflurane at equal MAC, lower maintenance fresh gas flow. Sliders match what a department can actually do. Prints a one-page report for a green team or a manager.
4. **One case** - a teaching view: drag fresh gas flow, change agent and depth, and see one case's kg CO₂e and the driving equivalent.

Everything runs in the browser. No account, no server, no patient data: purchase totals only. The Content Security Policy sets `connect-src 'none'`, so the page cannot send what you type anywhere.

## Example (the built-in sample hospital, made up)

| | Bought a year | t CO₂e |
|---|---|---|
| Desflurane | 300 × 240 mL | 273.2 |
| Sevoflurane | 720 × 250 mL | 53.4 |
| Isoflurane | 24 × 250 mL | 4.8 |
| Nitrous oxide | 304,200 L (median NoMoreGas site) | 152.0 |
| **Total** | | **483.4** |

With 6 N₂O cases a week × 60 min × 2 L/min (37,440 L a year, close to the NoMoreGas median site's 36,573 L), 88% of the N₂O is not accounted for by clinical use (133.3 t). The default plan (90% of the gap removed, 25% of clinical N₂O replaced, 90% of desflurane moved, 2 → 1 L/min) cuts **395.8 t CO₂e a year (82%)**. This is a scenario, not a measurement (for comparison, a 2026 systematic review found reductions of 22-90% in the 16 studies reporting emissions, with very uncertain evidence). Ranked by saving on its own: desflurane to sevoflurane (240.2 t), the N₂O manifold (119.9 t), lower flow (112.7 t alone, 31.0 t after the switch), less clinical N₂O (4.7 t).

Without desflurane (restricted in the EU from 2026, phased out across NHS England), the same hospital emits 210.2 t and the plan cuts 144.4 t (69%); the N₂O manifold is the largest step (119.9 t).

## From the tool to real tonnes

Export last year's purchases → paste → if the N₂O gap is large, check unrecorded use and confirm with a five-day measurement or cylinder weighing → take the one-page report to the decision → paste next year's purchases to confirm. Measured clinical use (five-day count or cylinder weighing) can be typed in place of the estimate, and a button loads the published Gaff et al. 2024 hospital (236,966 L bought, 39,177 L used a year → 83%, 98.8 t). The leak saving is shown as a range (sample: 112-128 t if real clinical use is 50% higher or lower than typed). Across the 18 NoMoreGas hospitals, N₂O bought but not used was 5,311,852 L a year, about 2,650 t CO₂e (≈147 t per hospital, an upper bound for the leak share). Not yet used by a real green team.

## Checks against published measurements (automated tests)

| Study | Their result | GasGap |
|---|---|---|
| NoMoreGas (BJA 2024): 6,487,200 L bought, 1,175,348 L used | 18% used, 5,311,852 L lost | identical |
| Gaff et al. (AIC 2024): 11,686 L depleted, 1,932 L clinical in 18 days | 83.5% leaked, 101 t/yr | 83.5%, 98.8 t/yr (20 °C gas density) |
| Rule of thumb mL/h ≈ 3 × flow × % (sevo 2 L/min 2%) | 12 mL | 13.4 mL |

## How it counts

- Liquid agent: kg = bottles × mL × density. Nitrous oxide: kg = litres ÷ 24.05 L/mol × 44.013 g/mol (20 °C, 1 atm). CO₂e = kg × GWP.
- One case: vapour litres = flow × c ÷ (1 − c) × minutes (c = vaporiser setting); grams = vapour litres ÷ 24.05 × molar mass.
- Desflurane → sevoflurane: equal fraction of MAC at age 40 (6.6% vs 1.8%, Nickalls & Mapleson 2003) at the same flow: 1 kg desflurane → 0.309 kg sevoflurane.
- Lower flow: saving = maintenance share × (1 − target ÷ current × (1 + vaporiser rise)). Defaults 85% and 20% are **assumptions**, shown and editable.
- Car equivalent: US EPA 2023, 400 g CO₂ per mile.

Global warming potentials can be switched between IPCC AR6 100-year (default), AR6 20-year and Sulbaek Andersen 2012.

## Limitations

- Not clinical advice: agent and flow stay the anaesthetist's decision for each patient.
- Purchases ≠ use within a year (stock, expiry, spills). Clinical N₂O use is a typed estimate, so the gap is an estimate; a five-day measurement is better.
- Counts only the gases, not manufacture, transport, capture technology or intravenous alternatives.
- Not yet tested with a real hospital's purchasing data; the sample is synthetic.

## Run and test

```
python3 tools/serve.py 8080      # serves site/ with the same headers as production
npm test                         # node --test: 30 unit tests (physics, sources, parser, plan)
python e2e/smoke.py http://127.0.0.1:8080 shots   # Playwright, desktop + phone
```

No build step and no dependencies: plain HTML, CSS and ES modules in `site/`.

## Sources

IPCC AR6 WG1 Ch.7 SM Table 7.SM.7 · Sulbaek Andersen et al. J Phys Chem A 2012 · DailyMed labels for Suprane, Ultane, isoflurane · Nickalls & Mapleson BJA 2003 · Thomas et al. (NoMoreGas) BJA 2024 · Gaff et al. Anaesth Intensive Care 2024 · Chakera et al. Anaesthesia 2024 · Seibold et al. BJA 2025 · Verlis et al. Anaesth Intensive Care 2026 · US EPA EPA-420-F-23-014.

## Credits

All code was written during Green Shift Hacks (December 2026) by Hyeongbin Park, with AI coding assistance (Claude). No third-party libraries at runtime. Playwright is used only for tests. MIT licence.
