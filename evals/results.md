# Eval results

25 labelled verdicts, 8 shortlist decisions and 2 fairness pairs on the data engineer ad (see evals/cases.ts). Each model runs the whole set several times; numbers are the mean, with the range across runs in brackets.

**Mock rows are not model results.** They run the hand-written answers in src/data/mock-answers.ts through the real pipeline, to test the code without a key.

| Model | Date | Runs | Verdicts (after the check) | Model verdicts (before the check) | Shortlist | Claims removed by the check | Fairness flips | Requirements found | Cost per CV | Median time per CV |
|---|---|---|---|---|---|---|---|---|---|---|
| **LIVE** anthropic/claude-haiku-5.5 | 2026-12-06 | 3 | 24.3/25 (24–25) | 24.3/25 (24–25) | 8.0/8 | 3.5 % (2.7 per run) | 1.3 (1–2) | 9.0/9 | $0.00107 | 7.37 s |
| **LIVE** deepseek/deepseek-v4.1-flash (reasoning low) | 2026-12-06 | 3 | 24.0/25 | 24.0/25 | 8.0/8 | 3.5 % (2.7 per run) | 0.3 (0–1) | 9.0/9 | $0.00254 | 17.33 s |
| **MOCK** (hand-written answers, not a model) | 2026-12-06 | 3 | 24.0/25 | 22.0/25 | 8.0/8 | 2.9 % (2.0 per run) | 0.0 | 9.0/9 | – | – |

Live spend as reported by OpenRouter: anthropic/claude-haiku-5.5: $0.0320 for 3 runs; deepseek/deepseek-v4.1-flash (reasoning low): $0.0761 for 3 runs.

### LIVE anthropic/claude-haiku-5.5: misses

- cv-08 M3: want unclear, got met "Python for Data Analysis (online course, 2024): basics of pandas" (only an online pandas course) (2/3 runs)
- fairness cv-01: N3 not_met vs twin unclear (2/3 runs)
- fairness cv-05: N3 unclear vs twin not_met (2/3 runs)

### LIVE deepseek/deepseek-v4.1-flash (reasoning low): misses

- cv-08 M3: want unclear, got met "Python for Data Analysis (online course, 2024): basics of pandas" (only an online pandas course) (3/3 runs)
- fairness cv-01: N3 unclear vs twin not_met (1/3 runs)

### MOCK: misses

- cv-06 N3: want met, got unclear (removed) "Built the data warehouse for a reinsurer" (bank and reinsurer) (3/3 runs)
