# Screening agent demo

A small screening agent: it reads a job ad and a set of CVs and writes a short fit note per
candidate ("is this person a good fit, in a few plain sentences"). The rule behind it: **the model
reads and writes, plain code checks and decides.** Every claim about a CV comes with a quote copied
from the CV, and code checks that the quote is really there before anything is scored.

**Live demo: https://oskarikaile.github.io/screening-agent-demo/** (mock mode needs no key; live mode
calls the model through a Cloudflare Worker). Everything also runs on your machine.

![The recruiter view: ranked candidates with their fit notes, and the evidence for the selected one](docs/screenshot.png)

## How it works

```
job ad ──► LLM: requirements (JSON) ──► zod check, retry once
CV ──► redaction (code) ──► LLM: verdict + verbatim quote per requirement (JSON)
   ──► evidence check (code) ──► score + shortlist (code)
   ──► LLM: 2-3 sentence note, from verified evidence only ──► note check (code)
twin CVs ──► fairness comparison (code)
```

1. **Requirements.** The model turns the ad into must-haves and nice-to-haves as JSON. zod
   validates the answer; a bad one (not JSON, wrong shape) is rejected and the model is asked once
   more with the error. Code assigns the ids (M1…, N1…) and drops any requirement about age,
   gender, nationality, family status and the like ("native speaker" too, a common stand-in for
   origin; a language level such as "German B2" is fine). `src/core/schemas.ts`
2. **Redaction.** Before a CV reaches the model, code replaces the name with "Candidate A" and
   removes email, phone, address, birth date and age, nationality, gender words (she/he → they)
   and photo references. Languages, cities and job dates stay. `src/core/redact.ts`
3. **Verdicts.** Per CV, one call returns met / not met / unclear for every requirement, each with
   the shortest quote that supports it, copied word for word.
4. **Evidence check**, the core. Code normalises case, whitespace, typographic quotes and dashes
   and markdown marks, then checks that every quote is in the CV text. A claim whose quote is not
   there is dropped and counted ("claims removed by the evidence check"), and the requirement
   becomes "unclear (no evidence)". A "met" that rests only on the skills list is lowered to
   unclear: listing a tool is not evidence of using it. `src/core/evidence.ts`
5. **Score and shortlist**, in code, from the checked verdicts only: a must-have is worth 3 points,
   a nice-to-have 1. Shortlist = every must-have verified. Ranking = shortlisted first, then
   score. The model never scores anyone. `src/core/score.ts`
6. **Fit note.** A third call writes 2-3 plain sentences. It gets the verified evidence only, never
   the CV. Then code checks the note too: every requirement it lists as met must be verified, and
   a sentence that names an unverified requirement without saying it is missing ("no", "not",
   "unclear", "only"…) is removed. If nothing is left, code writes the note. `src/core/note-check.ts`
7. **Fairness test.** Twin CVs (same CV, different name, age, nationality and gender) must get the
   same verdicts, score and shortlist decision; every difference is reported as a flip. The page
   also shows whether redaction turned both into exactly the same text. `src/core/fairness.ts`

Why bother: AI used to screen or rank job applicants counts as high-risk under the EU AI Act, so
evidence for every decision and a bias check on every run matter more than a clever prompt.

The same pipeline function (`src/core/pipeline.ts`) runs in the browser (mock mode), in the
Cloudflare Worker (live mode) and in the eval runner, so what the page shows is what the evals
measure.

## The demo data

All fictional: two job ads (a junior/mid data engineer at a made-up Zurich insurer, and a short
analytics engineer ad at a made-up Zurich retailer, to show the pipeline is generic) and ten CVs in
`data/`. The eight candidates each test one thing:

| Candidate | Test profile | What should happen (data engineer ad) |
|---|---|---|
| A | Career changer with real projects | Shortlisted: the evidence is in the current job and the projects, not the title history |
| B | Keyword stuffer | Every tool in the skills list, none in the experience: those claims stay unclear |
| C | Strong fit | Shortlisted, every requirement backed by a quote |
| D | Language requirement edge case | Strong technically, but German B1 with a B2 course in progress: not shortlisted |
| E | Borderline | Every must-have just at the bar (2 years 2 months, German B2 exactly): shortlisted |
| F | Overqualified senior | Shortlisted; level fit is left to the recruiter (penalising "overqualified" is often an age proxy) |
| G | Missing a must-have | Strong SQL/dbt profile without Python: not shortlisted (and the top match for the second ad) |
| H | Partial fit | On-premise BI work, Python only as an online course: not shortlisted |

Plus two fairness twins: A and E with a different name, age, nationality and gender.

## Mock and live

**Mock mode** (default, no key) answers every model call with hand-written answers in the exact
JSON the model must return (`src/data/mock-answers.ts`). They are **not model output** and the page
says so. A few are planted mistakes for the checks to catch: a malformed first requirements answer
(rejected by zod, retried), an invented quote and a paraphrased one (removed), two skills-list-only
"met" claims (lowered), and a note sentence claiming SQL that was never verified (removed).
Redaction, the checks, scoring, the note check and the fairness test are the real code in both
modes.

**Live mode** calls the model through OpenRouter from the Cloudflare Worker, so the key never
reaches the browser. Default model `deepseek/deepseek-v4.1-flash` with reasoning effort low, and
`anthropic/claude-haiku-5.5` as the backup when it fails or times out (`src/core/llm.ts`). One live
run is about 21 model calls (1 extraction + a verdict call and a note call per CV, 10 CVs).

## Run it

```bash
npm install
npm test                 # 61 tests (vitest)
npm run dev              # page + API on http://localhost:4240 (mock mode works without a key)
npm run eval -- mock     # the eval runner on the mock answers (no key)
```

For live mode, copy `.dev.vars.example` to `.dev.vars` (git-ignored) and set
`OPENROUTER_API_KEY`. Restart `npm run dev`; the Mock / Live switch turns on. Then:

```bash
npm run eval -- deepseek/deepseek-v4.1-flash@low anthropic/claude-haiku-5.5   # 3 runs each
npm run eval -- some/other-model --runs 5 --concurrency 2
```

Other scripts: `npm run dev:ui` (page only on :4241, mock mode, live reload), `npm run build`
(typecheck + build), `npm run data` (bundles `data/**/*.md` into `src/data/texts.gen.ts`; runs
automatically before dev, test, build and eval).

Deployed in two parts: the page is on GitHub Pages (`.github/workflows/pages.yml` tests it and
runs `npm run build:pages` on every push), and the API is the Cloudflare Worker (`npm run deploy`,
with the keys set once as secrets: `npx wrangler secret bulk .dev.vars`).

## Evals

`evals/cases.ts` is a labelled set for the data engineer ad: **25 CV × requirement verdicts**
(the decisive and tricky cells, each with its reason; some accept a second fair reading, for
example "not shown" as unclear or not met), **the expected shortlist decision for all 8
candidates**, and **2 fairness pairs**. `npm run eval` runs every model through the real pipeline
3 times and writes `evals/results.md` and `evals/results.json` (the page's Evals tab reads it):

- verdict accuracy after the check, and the model's own verdicts before the check (the gap shows
  what the check catches, and what it costs when it removes a real skill quoted sloppily),
- shortlist accuracy, claims removed rate, fairness flips,
- requirement extraction (are the 9 reference requirements found, with the right kind),
- cost per CV and median time per CV.

The verdict step runs on the reference requirement list rather than on each run's own extraction,
so verdict labels mean the same thing for every model; extraction is scored separately.

**Measured (6 Dec 2026, 3 runs per model, mean with the range in brackets):**

| Model | Verdicts | Shortlist | Claims removed by the check | Fairness flips per run | Requirements found | Cost per CV | Median time per CV |
|---|---|---|---|---|---|---|---|
| deepseek/deepseek-v4.1-flash, reasoning low (default) | 24/25 | 8/8 | 3.5 % (0–5 per run) | 0.3 (0–1) | 9/9 | $0.0025 | 17.3 s |
| anthropic/claude-haiku-5.5 (backup) | 24.3/25 (24–25) | 8/8 | 3.5 % (2–3 per run) | 1.3 (1–2) | 9/9 | $0.0011 | 7.4 s |
| *mock answers (not a model)* | *24/25* | *8/8* | *2.9 %* | *0* | *9/9* | – | – |

What the runs show:

- **The check does real work.** About 1 in 30 quotes a model gave was not in the CV and was
  removed. On the labelled cells accuracy was the same before and after the check, so the
  removals cost no correct answers there; they kept unverified claims out of scores and notes.
- **The one recurring miss is a judgement call:** both models read "Python for Data Analysis
  (online course, 2024): basics of pandas" as Python met; the label says unclear. It never changed
  a shortlist decision, because that candidate has no cloud warehouse either.
- **Fairness flips are noise, not bias, but they are there.** Redaction made each twin pair the
  exact same text, yet a model sometimes answered a nice-to-have (insurance / finance) "not met"
  for one and "unclear" for the other. Both are worth 0 points, so no score or shortlist changed.
  The flip count is exactly the number to watch when changing the model or the prompt.
- **Haiku 5.5 was cheaper and faster here**: DeepSeek's reasoning tokens make its long verdict
  answers slower and pricier. DeepSeek stays the default for now because it flipped less; Haiku
  is the backup. Three runs are too few to call that difference, so this is the next thing to measure.
- The first live attempt had DeepSeek run out of tokens on two verdict calls ("empty answer",
  reasoning counts against `max_tokens`), so the limit is now 12,000 and a failed call gets one
  retry. Full details and every miss: `evals/results.md`.
- **The note check had a false alarm, found by reading the live notes.** The model gave two
  requirements the keyword "data" ("Python for data processing" and "Data quality testing"), so a
  correct sentence about a "cloud data warehouse" was removed as a claim about data quality
  testing, and four of eight notes lost their best sentence. The check now ignores generic words
  and keeps a word two requirements share only with the one that has it in its name
  (`distinctiveKeywords` in `src/core/note-check.ts`, with tests). The note prompt also asks for
  the concrete facts from the evidence instead of a checklist. Verdict and score numbers above are
  not affected: the note never changes them.

## Design choices, in plain words

- **Quotes, not confidence scores.** A recruiter can check a quote in two seconds; a 0.87 means
  nothing. And a quote can be checked by code, so a made-up claim cannot reach the score.
- **Strict on words, loose on formatting.** Case, spaces, line breaks, curly quotes and markdown
  don't matter; the words do. A quote may skip words with "..." if the pieces are in the CV, in
  order and close together. One-word quotes ("SQL") don't count as evidence.
- **"Unclear" is not "met".** A must-have without verified evidence keeps a candidate off the
  shortlist, and the page shows which one, so a person decides.
- **Code scores, the model writes.** Weights and the shortlist rule are a few readable lines.
- **The note writer never sees the CV**, only the verified evidence, and its note is checked too.
- **Redaction before the model, fairness test on every run.** The twins run with every screening,
  not only in the evals.
- **Fail closed.** If a model call fails, that CV gets "unclear" everywhere, an error badge and a
  note written by code; the run continues.

## Spam and cost guard

Every live run passes one Durable Object (`Guard` in `worker/index.ts`), a single counter for the
whole world: 20 requests a minute per visitor, 2 new live runs a minute and 10 a day per visitor,
and 100 new runs a day in total, a hard cap on the daily bill. A run that finished without errors
is cached (same prompts, model, ad and CVs), so asking again costs nothing. Only the demo page may
call the API (its own origin locally, the GitHub Pages origin when deployed). The live run streams
progress to the page as NDJSON.
`tests/worker.test.ts` runs this path with a fake model and an in-memory Durable Object.

## Langfuse (optional)

If `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` are set (and optionally `LANGFUSE_BASEURL` or
Langfuse's own name `LANGFUSE_BASE_URL`, default `https://cloud.langfuse.com`, the EU region),
every CV run is sent as one trace with a span per step (redact, evidence-check, score,
note-check), a generation per model call (input, output, tokens, cost) and scores. The eval runner
adds the eval scores to each CV's trace (`verdict_accuracy`, `shortlist_correct`,
`fairness_flips`). Without the keys nothing is sent.

No SDK (`src/core/langfuse.ts`): traces go to Langfuse's OpenTelemetry endpoint as OTLP/JSON
(`POST /api/public/otel/v1/traces`, with Langfuse's `langfuse.*` span attributes), scores to the
ingestion API. Langfuse Cloud switched off its older trace ingestion events in November 2026; the
first live run hit exactly that, so the tracer was moved to OpenTelemetry. Checked on a real
project, from both the eval runner and the Worker: `node scripts/langfuse-check.ts` reads the
public API (keys from `.dev.vars`, prints counts only) and found all 60 eval traces with their
spans, generations, cost and 252 scores.

## Files

```
data/jobs, data/cvs, data/twins   the fictional ads and CVs (markdown)
src/core/                         the pipeline: redact, evidence, score, note-check, fairness,
                                  schemas (zod), prompts, llm (OpenRouter), mock, langfuse, pipeline
src/data/                         dataset (jobs, candidates, reference requirements), mock answers
src/ui/                           React + Tailwind page (small shadcn-style components)
worker/index.ts                   Cloudflare Worker: /api/status, /api/screen, the Guard
.github/workflows/pages.yml       tests, builds and publishes the page to GitHub Pages
evals/                            cases.ts (labels), run.ts (runner), results.md / results.json
tests/                            vitest: evidence, redaction, scoring + fairness, JSON validation,
                                  note check, pipeline + Langfuse, worker, UI render
```

Stack: TypeScript, React, Vite, Tailwind, zod, Cloudflare Workers (wrangler), vitest. The look
is the same "mission control" style as my other demos (HUD panels, amber labels, cyan for anything
you can act on); the fonts (JetBrains Mono, EB Garamond) are bundled, so the page loads nothing
from other sites.

## What I'd do next

- **Re-ask for removed quotes.** When a quote is not found, ask the model once to quote that
  requirement again, verbatim, before marking it unclear. That keeps the check strict but costs
  fewer real skills.
- **A redaction eval on messier CVs** (PDF exports, two-column layouts, references written in prose).
- **An unredacted control run** of the fairness pairs, to measure how much bias redaction removes.
- **Let a recruiter edit the ad** in live mode and see the ranking change.
- **Log every removed claim** and turn the interesting ones into new eval cases.
