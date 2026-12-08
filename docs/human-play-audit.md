# Human-play audit

Scope: base 2–4-player games with the 106-card workbook deck. Leave goals, chosen starting hands, and Automa out of this pass. The local Pocket rulebook (`.local/wingspan-pocket.pdf`) is the rules reference; the workbook supplies the cards.

| Rulebook | Checked in the shared engine |
| --- | --- |
| pp. 2–3: setup | Six starter cards per person (two birds, four food), one Nest egg, four roughly equal decks and four face-up birds. |
| pp. 4–5, 7: play and payment | A double-food reverse pays for only one requirement. A legal assignment must remain available even if it requires moving a flexible card to a different requirement. Egg and food costs are separate; cancelling before committing leaves the Reserve and eggs unchanged. |
| pp. 6, 8: draw and lay | Food tops reveal immediately and the same deck can be drawn from twice. Bird slots refill at turn end. Matching food may be discarded during the Nest draw; laying uses different cards with available space. |
| pp. 9–11: powers | Brown powers run left to right after the Nest action. Newly played green powers take effect that turn. Targeted tests check alternatives, independent actions, tucking, hunts, copy targets, and all-player draws. A failed hunt enters the discard before the depleted deck checks for a refill. |
| p. 12: ending and scoring | Six birds or food exhaustion triggers the end of the round, not an instant win. Final turn counts match. No-goal scoring uses printed bird points, eggs and tucks, then Reserve size; a further tie is shared. |

`node tools/test_human_rules.cjs` runs focused checks and 30 seeded games across two, three, and four players. In those games it checks physical-card conservation, egg capacities, legal payment suggestions, and equal final turn counts. `node tools/test_workbook_deck.cjs` and `node tools/test_cancel.cjs` cover other power and cancellation cases. These are engine tests, not a browser or exhaustive card-by-card rules certification.

## Next playtest

- Start with a two-player pass-and-play game, without goals or chosen starting hands. Play a few turns on a phone and try the same decisions on a wide screen. The engine is shared; differences in tapping, confirmation, and visibility come from the layouts.
- Try drawing twice from one food deck, paying a bird with overlapping dual-food cards, and playing a bird whose power affects the same turn. Report the bird name, Reserve or Supply contents, expected action, and what the app did. Short games are enough to catch these interaction issues; use at least one full game to check ending and scoring.
- Keep both pages during this pass. Then consolidate into one responsive interface: a focused decision panel with access to the board on phones, and the same controls with Supply and Flocks alongside on wide screens. Prefer CSS layout changes over maintaining two sets of prompt handlers. Once parity is confirmed, keep `m.html` only as a redirect if existing links need it.
