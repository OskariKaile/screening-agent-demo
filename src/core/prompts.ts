// The three prompts. The model only ever sees: the job ad, a REDACTED CV, and (for the note)
// the verified evidence. Its answers are always JSON, validated in schemas.ts.

import type { CheckedVerdict, Job, Msg, Requirement, ScoreResult } from './types.ts';

export const REQUIREMENTS_SYSTEM = `You read a job ad and list what the employer requires.
Return JSON only, in this shape:
{"must_have":[{"label":"...","text":"...","keywords":["..."]}],"nice_to_have":[{"label":"...","text":"...","keywords":["..."]}]}
Rules:
- must_have: what the ad says is required (must-have, required, "you bring", "at least"). nice_to_have: what it calls a plus, nice to have or optional.
- One item per separate requirement, in the ad's order. Skip duties, benefits and facts about the company.
- text: the requirement in the ad's own words, one line.
- label: 2 to 4 words for a recruiter's screen, for example "German B2+".
- keywords: 1 to 5 lowercase words a sentence about this requirement would use, for example ["german"].
- Never list anything about age, gender, nationality, origin, family status, religion or health, even if the ad mentions it.`;

export function requirementsMessages(job: Job): Msg[] {
  return [
    { role: 'system', content: REQUIREMENTS_SYSTEM },
    { role: 'user', content: `Job ad:\n<<<\n${job.text}\n>>>` },
  ];
}

export const VERDICTS_SYSTEM = `You check one CV against a list of job requirements.
The CV is anonymised: the name is replaced with a label like "Candidate A", and contact details, age, nationality and gender with placeholders like [email]. Ignore them and never guess them.
For each requirement decide:
- "met": the CV shows it, through work, projects, education or a certificate.
- "not_met": the CV shows it is not met, for example a lower language level or less experience than asked.
- "unclear": the CV does not say, or the skill appears only in a skills or keyword list with nothing that shows it was used.
For every verdict give "quote": the shortest passage (at most 30 words) copied character for character from the CV that supports the verdict. Do not paraphrase, shorten words, fix typos or join text from different lines. If nothing in the CV relates to the requirement, answer "unclear" with quote "".
Return JSON only: {"verdicts":[{"id":"M1","verdict":"met","quote":"..."}]}, one entry per requirement id, in the given order.`;

export function verdictsMessages(job: Job, requirements: Requirement[], redactedCv: string): Msg[] {
  const list = requirements.map((r) => `${r.id} (${r.kind === 'must' ? 'must-have' : 'nice to have'}): ${r.text}`).join('\n');
  return [
    { role: 'system', content: VERDICTS_SYSTEM },
    {
      role: 'user',
      content: `The CV is read in ${job.asOf}; "present" means ${job.asOf}.\n\nRequirements:\n${list}\n\nCV:\n<<<\n${redactedCv}\n>>>`,
    },
  ];
}

export const NOTE_SYSTEM = `You write a short screening note for a recruiter. You get the job's requirements with the evidence that plain code has verified in the candidate's CV. You do not see the CV.
Rules:
- 2 to 3 sentences, at most 70 words, plain words, calm recruiter tone, no hype.
- Only say a requirement is met if its status is "met". For "not_met" or "unclear" you may only say it is not met, not shown or unclear.
- Start with the strongest verified must-haves, then name every must-have that is not met or not shown.
- Use the concrete facts from the evidence (years, tools, numbers, what they built) instead of repeating the requirement names. Do not list the requirements as a checklist.
- Do not start with "The candidate meets", and do not mention the shortlist decision: code makes it.
- Write "the candidate" or "they" when you need a subject. Never mention or guess age, gender, origin or personality.
Return JSON only: {"note":"...","claims_met":["M1"]}, where claims_met lists every requirement id your note says is met.`;

const STATUS_TEXT = { met: 'met', not_met: 'not_met', unclear: 'unclear' } as const;

export function noteMessages(label: string, requirements: Requirement[], verdicts: CheckedVerdict[], score: ScoreResult): Msg[] {
  const evidence = requirements.map((r) => {
    const v = verdicts.find((x) => x.id === r.id)!;
    return {
      id: r.id,
      kind: r.kind === 'must' ? 'must-have' : 'nice to have',
      requirement: r.label,
      status: STATUS_TEXT[v.verdict],
      evidence: v.status === 'verified' || v.status === 'listed_only' ? v.quote : '',
      ...(v.status === 'listed_only' ? { remark: 'only listed in the skills section' } : {}),
      ...(v.status === 'removed' ? { remark: 'no evidence found in the CV' } : {}),
    };
  });
  const shortlist = score.shortlist ? 'yes: every must-have is verified' : `no: ${score.mustTotal - score.mustMet} must-have(s) not met or not shown`;
  return [
    { role: 'system', content: NOTE_SYSTEM },
    { role: 'user', content: JSON.stringify({ candidate: label, shortlist, requirements: evidence }, null, 1) },
  ];
}
