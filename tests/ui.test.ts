// Renders the page's components to HTML with a real mock run, to catch rendering errors
// without a browser.

import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { mockLlm } from '../src/core/mock.ts';
import { runScreening } from '../src/core/pipeline.ts';
import { ALL_CVS, JOBS } from '../src/data/dataset.ts';
import { App } from '../src/ui/App.tsx';
import { CandidateCard, CandidateDetail } from '../src/ui/components/Candidates.tsx';
import { Evals, headlineEval } from '../src/ui/components/Evals.tsx';
import { Fairness } from '../src/ui/components/Fairness.tsx';
import { HowItWorks } from '../src/ui/components/HowItWorks.tsx';
import { JobDetails } from '../src/ui/components/JobPanel.tsx';

describe('UI components render', () => {
  it('renders the app shell', () => {
    const html = renderToString(h(App));
    expect(html).toContain('Screening agent demo');
    expect(html).toContain('MOCK');
  });

  it('takes the trust-strip eval number from evals/results.json', () => {
    const line = headlineEval();
    expect(line?.text).toMatch(/^Eval: \d+(\.\d)?\/25 verdicts right$/);
  });

  for (const job of JOBS) {
    it(`renders a full mock run for ${job.id}`, async () => {
      const run = await runScreening(job, ALL_CVS, { llm: mockLlm(), mode: 'mock', model: 'mock' });
      const parts = [
        h(JobDetails, { job, requirements: run.requirements, calls: run.requirementCalls, dropped: run.droppedRequirements }),
        ...run.candidates.map((c, i) => h(CandidateCard, { c, rank: i + 1, selected: i === 0, onSelect: () => {} })),
        ...run.candidates.flatMap((c) =>
          [null, ...run.requirements.map((r) => r.id)].map((selectedReq) => h(CandidateDetail, { c, jobId: run.jobId, requirements: run.requirements, selectedReq, onSelectReq: () => {} })),
        ),
        h(Fairness, { run }),
        h(Evals),
        h(HowItWorks, { status: null }),
      ];
      const html = parts.map((p) => renderToString(p)).join('').replace(/<!-- -->/g, '');
      expect(html).toContain('Candidate A');
      expect(html).toContain('claim');
      // every row carries its note, the detail lists what is missing
      for (const c of run.candidates) expect(html).toContain(c.note.text.replace(/"/g, '&quot;').replace(/'/g, '&#x27;'));
      if (job.id === 'data-engineer') {
        // the removed claim is shown with its reason when its chip is selected
        expect(html).toContain('Quote not found in the CV, so the claim was dropped.');
        expect(html).toContain('1 of ');
        expect(html).toContain('retried once');
        expect(html).toContain('redacted texts are identical');
        expect(html).toContain('Not shortlisted: missing German B2+.');
      }
    });
  }
});
