import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { CallLog, Requirement, RunEvent, ScreeningRun } from '../core/types.ts';
import { JOBS, jobById } from '../data/dataset.ts';
import { type ApiStatus, getStatus, runLive, runMock } from './api.ts';
import { CandidateCard, CandidateDetail } from './components/Candidates.tsx';
import { Evals, headlineEval } from './components/Evals.tsx';
import { Fairness } from './components/Fairness.tsx';
import { HowItWorks } from './components/HowItWorks.tsx';
import { JobDetails } from './components/JobPanel.tsx';
import { Badge, Button, Card, CardHeader, Segmented, Tabs } from './components/ui.tsx';

type Mode = 'mock' | 'live';
type Tab = 'screening' | 'fairness' | 'evals' | 'how';

interface Progress {
  requirements: Requirement[];
  calls: CallLog[];
  done: number;
  total: number;
}

/** The cyan rounded-square "O" mark used across the portfolio. */
function BrandMark() {
  return (
    <svg className="brand__mark" viewBox="0 0 32 32" aria-hidden="true">
      <rect x="5" y="5" width="22" height="22" rx="4" fill="none" stroke="currentColor" strokeWidth="5" />
    </svg>
  );
}

/** Three short proof points, each a link to the tab that explains it. Numbers come from the run and evals/results.json. */
function TrustStrip({ run, onTab }: { run: ScreeningRun; onTab: (t: Tab) => void }) {
  const changed = run.fairness.filter((p) => p.scoreOriginal !== p.scoreTwin || p.shortlistOriginal !== p.shortlistTwin).length;
  const evalLine = headlineEval();
  return (
    <nav className="strip" aria-label="Checks">
      <button onClick={() => onTab('how')}>
        Every claim quote-checked <span className="strip__n">· {run.totals.removed} removed</span>
      </button>
      <button onClick={() => onTab('fairness')}>
        Fairness: <span className="strip__n">{changed === 0 ? 'twins scored the same' : `${changed} score change${changed === 1 ? '' : 's'}`}</span>
      </button>
      {evalLine && (
        <button onClick={() => onTab('evals')}>
          {evalLine.text} <span className="strip__n">({evalLine.detail})</span>
        </button>
      )}
    </nav>
  );
}

export function App() {
  const [mode, setMode] = useState<Mode>('mock');
  const [jobId, setJobId] = useState(JOBS[0].id);
  const [tab, setTab] = useState<Tab>('screening');
  const [status, setStatus] = useState<ApiStatus | null>(null);
  const [run, setRun] = useState<ScreeningRun | null>(null);
  const [cached, setCached] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedReq, setSelectedReq] = useState<string | null>(null);
  const runId = useRef(0);
  const detailRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getStatus().then(setStatus);
  }, []);

  const start = useCallback(async (m: Mode, job: string) => {
    const id = ++runId.current;
    setError(null);
    setCached(false);
    setProgress({ requirements: [], calls: [], done: 0, total: 0 });
    const onEvent = (e: RunEvent) => {
      if (id !== runId.current) return;
      if (e.type === 'start') setProgress((p) => p && { ...p, total: e.cvs });
      if (e.type === 'requirements') setProgress((p) => p && { ...p, requirements: e.requirements, calls: e.calls });
      if (e.type === 'candidate') setProgress((p) => p && { ...p, done: e.done, total: e.total });
      if (e.type === 'done' && e.cached) setCached(true);
    };
    try {
      const result = await (m === 'mock' ? runMock(job, onEvent) : runLive(job, onEvent));
      if (id !== runId.current) return;
      setRun(result);
      setSelected((s) => (result.candidates.some((c) => c.cvId === s) ? s : result.candidates[0]?.cvId ?? null));
      setSelectedReq(null);
    } catch (err) {
      if (id === runId.current) setError((err as Error).message);
    } finally {
      if (id === runId.current) setProgress(null);
    }
  }, []);

  useEffect(() => {
    // live runs cost money, so they only start from the button; mock runs start right away
    if (mode === 'mock') void start('mock', jobId);
    else setRun((r) => (r?.mode === 'live' && r.jobId === jobId ? r : null));
  }, [mode, jobId, start]);

  const select = (cvId: string) => {
    setSelected(cvId);
    setSelectedReq(null);
    // on a phone the detail sits below the list: bring it into view
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches) {
      setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
    }
  };

  const job = jobById(jobId)!;
  const liveAvailable = Boolean(status?.live);
  const liveHint = !status
    ? 'Checking the API…'
    : !status.reachable
      ? 'Live is not reachable right now (locally: npm run dev).'
      : !status.live
        ? 'Live needs OPENROUTER_API_KEY in .dev.vars.'
        : `Live: ${status.model}`;
  const busy = progress !== null;
  const shown = run && run.jobId === jobId && run.mode === mode ? run : null;
  const current = shown?.candidates.find((c) => c.cvId === selected) ?? null;
  const reqs = shown?.requirements ?? progress?.requirements ?? [];

  return (
    <>
      <div className="sky" aria-hidden="true" />

      <header className="wrap top">
        <div className="brand min-w-0">
          <BrandMark />
          <div className="min-w-0 flex-1">
            <p className="eyebrow">Recruiting AI demo</p>
            <h1 className="title">Screening agent demo</h1>
            <p className="byline">
              <a href="https://oskarikaile.github.io/" target="_blank" rel="noopener noreferrer">
                By Oskari Kaile
              </a>
            </p>
            <p className="tagline">Ranks CVs for a job ad, with a quote from the CV behind every claim.</p>
          </div>
        </div>
        <div className="mode">
          <span className="section-label">Answers</span>
          <Segmented<Mode>
            label="Mock or live"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'mock', label: 'Mock' },
              { value: 'live', label: 'Live', disabled: !liveAvailable, title: liveHint },
            ]}
          />
        </div>
      </header>

      <main className="wrap">
        <p className="modeline">
          {mode === 'mock' ? (
            <>
              <Badge tone="solid">MOCK</Badge> Hand-written answers, no model calls.{liveAvailable ? ' Switch to Live for real model output.' : ''}
            </>
          ) : (
            <>
              <Badge tone="cyan">LIVE</Badge> Real model output{status?.model ? ` from ${status.model}` : ''}.
            </>
          )}
        </p>

        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'screening', label: 'Screening' },
            { value: 'fairness', label: 'Fairness' },
            { value: 'evals', label: 'Evals' },
            { value: 'how', label: 'How it works' },
          ]}
        />

        {tab === 'screening' && (
          <div className="mt-6 space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="section-label">Job</span>
              <Segmented<string> label="Job ad" value={jobId} onChange={setJobId} options={JOBS.map((j) => ({ value: j.id, label: j.title.replace(/ \(.*?\)|, .*/g, '') }))} />
              <Button size="sm" variant="cyan" onClick={() => start(mode, jobId)} disabled={busy || (mode === 'live' && !liveAvailable)}>
                {busy ? 'Screening…' : mode === 'live' ? (shown ? 'Run again' : 'Run live') : 'Run again'}
              </Button>
              {mode === 'live' && !shown && !busy && <span className="small muted">About 21 model calls; cached afterwards.</span>}
            </div>

            <JobDetails job={job} requirements={reqs} calls={shown?.requirementCalls ?? progress?.calls ?? []} dropped={shown?.droppedRequirements ?? []} />

            {error && (
              <p className="box" style={{ color: 'var(--no)', borderColor: 'rgba(238,125,120,0.5)' }}>
                {error}
              </p>
            )}

            {busy && (
              <div>
                <p className="pulse">{progress!.requirements.length ? `Screening CVs · ${progress!.done} of ${progress!.total}` : 'Reading the job ad…'}</p>
                <div className="progress">
                  <i style={{ width: `${progress!.total ? (100 * progress!.done) / progress!.total : 5}%` }} />
                </div>
              </div>
            )}

            {shown && (
              <>
                <TrustStrip run={shown} onTab={setTab} />

                <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
                  <Card label="Ranking">
                    <CardHeader title="Ranking" right={shown.mode === 'live' && cached ? <span className="faint small">cached run</span> : undefined} />
                    <ol className="rank">
                      {shown.candidates.map((c, i) => (
                        <Fragment key={c.cvId}>
                          {/* ranking puts every shortlisted CV first, so a higher score can sit below this line */}
                          {!c.shortlist && i > 0 && shown.candidates[i - 1].shortlist && (
                            <li className="rank__divider">
                              Not shortlisted · a must-have has no proof
                            </li>
                          )}
                          <li>
                            <CandidateCard c={c} rank={i + 1} selected={selected === c.cvId} onSelect={() => select(c.cvId)} />
                          </li>
                        </Fragment>
                      ))}
                    </ol>
                  </Card>
                  <div ref={detailRef} className="scroll-mt-3 lg:sticky lg:top-3 lg:max-h-[calc(100vh-1.5rem)] lg:overflow-y-auto">
                    {current ? (
                      <CandidateDetail c={current} jobId={shown.jobId} requirements={shown.requirements} selectedReq={selectedReq} onSelectReq={setSelectedReq} />
                    ) : (
                      <Card>
                        <p className="muted">Pick a candidate to see why.</p>
                      </Card>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'fairness' && <div className="mt-6">{shown ? <Fairness run={shown} /> : <p className="muted">Run a screening first.</p>}</div>}
        {tab === 'evals' && (
          <div className="mt-6">
            <Evals />
          </div>
        )}
        {tab === 'how' && (
          <div className="mt-6">
            <HowItWorks status={status} />
          </div>
        )}
      </main>

      <footer className="wrap">
        <p className="foot">All companies, people and CVs are fictional.</p>
      </footer>
    </>
  );
}
