# Pocket workbook review — 20260729 snapshot

**Decision for the current playtest:** use the workbook to choose art subjects; do not silently replace the playable fan deck. A species match is an art match, not a match of its cost, power, or food reverse. The workbook has card reference data, not a turn sequence or the solo opponent's deck.

## Reproduce the extraction

From the repository root:

```sh
python3 tools/extract_workbook.py wingspan-pocket-20260729.xlsx
rg -i 'cardinal|barn owl|heron|spoonbill' .local/workbook/roster-crosswalk.csv
```

No pip installs, Excel, or LibreOffice. The script reads worksheet XML with Python's standard library and loads the repository's roster with Node. The source remains untouched. `--out DIR` changes the output directory. Neither the workbook nor its local exports are included in Pages or the single-file build.

| Local file | Contents |
| --- | --- |
| `bird-cards.csv`, `goals.csv` | All populated sheet rows and columns, including both header levels, the two statistics rows, notes, original strings and cached formula values. Trailing formatting-only rows aren't records. |
| `formulas.json` | Formula cell addresses, expressions and shared-formula metadata. A shared follower refers to its master by `si`. No recalculation or macro execution. |
| `reference.json` | Named fields: bird cost quantities **separate from** reverse foods, egg limit, points, wingspan, beak direction, raw power, flavor, cached goal columns, goal-side rows and percentages. Blank quantities normalize to zero here, not in the raw exports. |
| `roster-crosswalk.csv`, `game-unmatched.csv` | Every workbook bird with its source row and match status; current game birds without a scientific-name match. |
| `powers.csv` | Each distinct power string with count and species, for planning and testing parser coverage. |

## What is actually in it?

* **Bird cards:** rows 5–110 are 106 different scientific names. 90 brown and 16 green powers; **87 distinct raw power strings**. Every reverse has one (65 cards) or two (41 cards) foods. Column N totals include eggs, not just food; all 106 reconcile if a space in Indian Peafowl's egg-cost cell is treated as blank. The live game currently generates reverse foods from the row index: that must not be used for an imported deck.
* **Goals:** 18 goal-side descriptions, 14 marked `X` under Automa. The other four concern egg limit one, capacity not full, and the two comparisons to birds on the left. There are no explicit physical goal-card IDs or front/back pairings. Row order is not reliable evidence of pairing.
* **Statistics, not rules:** Bird cards W–AL include static per-bird indicators; for example AB uses egg limit ≥2 as a *statistical proxy*. Whether an actual bird has room depends on its eggs now. Printed and calculated proportions are separate; e.g. seed-or-any is listed as 36%, but the recalculated row caches ~40.6%. Preserve both rather than using either to decide eligibility. The invertebrate goal specifically excludes wild/any food.
* **Overlap:** 39 scientific-name matches with the 66-card game, including two common-name aliases (Common Starling/European Starling and Eurasian Hoopoe/Hoopoe); 67 workbook-only birds and 27 game-only birds. No fuzzy matching: *Ardea cinerea* (Grey Heron) isn't *Ardea herodias* (Great Blue Heron).

## Art pilot

| Species | Workbook row | Why this one |
| --- | ---: | --- |
| Barn Owl (*Tyto alba*) | 12 | Ivory heart-shaped disc at thumbnail size; slight left-facing beak. |
| Northern Cardinal (*Cardinalis cardinalis*) | 76 | Right-facing bill, crest, mask and long tail. |
| Roseate Spoonbill (*Platalea ajaja*) | 90 | Both rosters contain it; spatulate bill and long legs are recognizable at the same scale. |

Beak direction is recorded separately (53 left, 53 right). It should be explicit data on future cards, not inferred from illustrations, horizontal mirroring, or generated IDs. Compare old/new art at `portraits.html`; the next batch adds Atlantic Puffin (left), Blue Jay (right), and Rainbow Lorikeet (left), also scientific-name matches. Batch three adds Ruby-throated Hummingbird (right), Shoebill (left), and Eurasian Hoopoe (right; named Hoopoe in the game). Batch four adds Emperor Penguin (left), Pileated Woodpecker (right), and Resplendent Quetzal (right). The gallery now covers all 39 species shared by the workbook and playable deck, including the Common Starling (European Starling in the game). The 27 game-only species still use procedural portraits; the 67 workbook-only species have no playable cards.

## Rules migration: where the current engine fits and where it doesn't

| Area | Finding and next implementation step | Regression to require |
| --- | --- | --- |
| Identity, costs, payment | Keep stable species keys, exact food quantities, egg cost and reverse choices. Don't feed N into `effectiveCost()` as food count. Normalize to the existing `bird.food`, `bird.eggCost`, `card.food` shapes behind a separate opt-in deck loader. | One dual-food card pays **one** requirement; explicit and two-for-one alternatives; 0-point species retained. |
| Draw/lay/tuck conditions | The engine has supply targeting, egg space and card tucking, but workbook filters include largest/smallest wingspan, egg limit, host only/other bird, and blind draws. `tuck_any_card` must include both sides of the reserve. | Ties, empty supply, full host, and no legal target; only the affected public information revealed. |
| Choice and sequence | `parsePower` handles a limited fan DSL; `&` becomes “and/or”, and `runPower` loops gains. Don't turn printed `or` into two optional gains. Distinguish alternatives, sequences, payments, and per-player steps. Clarify `gain` vs `draw` before normalizing. | Cardinal's two alternative foods versus Spoonbill's ordered two draws; don't batch a later decision if an earlier reveal/cost can change it. |
| Copy powers | Existing brown copy selects another flock, green copy excludes one's own. Workbook distinguishes own, right, rightmost of left, and any flock. Encode owner and position filters and guard recursive copies. | Three-player left/right wrap, rightmost eligible bird, empty targets and copied cost. |
| Goals | Current `GOALS` includes ≥6 points and ≥100 cm. Workbook includes ≥4 points, parity, ≥66 and ≤50 cm, and beak direction. Four food goals count `any`; invertebrate doesn't. Evaluate runtime goals from current state, not spreadsheet flags. | Boundary birds at 50/66 cm, zero is even, wild-cost exception, current egg capacity and tuck count. Test human and Automa handling separately. |
| Solo and turn timing | Only the goal compatibility markers are in the workbook. No Automa cards, difficulty instructions, refill sequence, or player aid. Keep the current end-of-turn refill behavior during testing; don't claim it was verified from the spreadsheet. | Confirm all-player draws/eggs (including blind draws) and refills before changing them. |

**Order of work:** (1) confirm intended deck and permission to ship its text; (2) obtain rulebook/player aid and goal pairing, record page references against the open cases above; (3) add an opt-in import with a coverage report for every raw power and *fail* on unmapped tokens; (4) test the three pilot cards plus the edge cases above before testing a complete alternate deck. Don't blend unimplemented cards into a random game.

**What would help next:** the Pocket player aid/icon glossary (especially `gain`, `draw`, `or`, blind draws), the rulebook's supply/refill page, and the Automa sheet or goal fronts/backs. The publisher site was inaccessible from this environment; this is a workbook-to-code audit, not a rulebook verification. No need to transcribe the Excel file.
