// The redacted CV exactly as the model saw it, with every verified quote marked. The selected
// requirement's quote is highlighted strongly (in its verdict colour) and scrolled into view.

import { useEffect, useMemo, useRef } from 'react';
import type { CheckedVerdict } from '../../core/types.ts';
import { cn } from './ui.tsx';

const PLACEHOLDER = /(\[(?:email|phone|address|birth date|age|nationality|gender|photo removed|handle)\]|Candidate [A-Z]\b)/g;

function withPlaceholders(text: string, key: string) {
  return text.split(PLACEHOLDER).map((part, i) =>
    i % 2 === 1 ? (
      <span key={`${key}-${i}`} className="ph" title="Redacted before the model saw the CV">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

interface Segment {
  start: number;
  end: number;
  ids: string[];
}

function segments(text: string, verdicts: CheckedVerdict[]): Segment[] {
  const spans = verdicts.flatMap((v) => (v.status === 'verified' || v.status === 'listed_only' ? v.spans.map(([a, b]) => ({ a, b, id: v.id })) : []));
  const cuts = [...new Set([0, text.length, ...spans.flatMap((s) => [s.a, s.b])])].sort((x, y) => x - y);
  const out: Segment[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const [start, end] = [cuts[i], cuts[i + 1]];
    if (start === end) continue;
    out.push({ start, end, ids: spans.filter((s) => s.a <= start && s.b >= end).map((s) => s.id) });
  }
  return out;
}

export function CvText({ text, verdicts, selected, onSelect }: { text: string; verdicts: CheckedVerdict[]; selected: string | null; onSelect: (id: string) => void }) {
  const box = useRef<HTMLPreElement>(null);
  const segs = useMemo(() => segments(text, verdicts), [text, verdicts]);
  const selectedVerdict = verdicts.find((v) => v.id === selected)?.verdict;

  useEffect(() => {
    if (!selected || !box.current) return;
    const mark = box.current.querySelector<HTMLElement>('mark[data-selected="true"]');
    if (mark) box.current.scrollTo({ top: Math.max(0, mark.offsetTop - box.current.clientHeight / 3), behavior: 'smooth' });
  }, [selected, text]);

  return (
    <pre ref={box} className="cv">
      {segs.map((s) => {
        const part = text.slice(s.start, s.end);
        if (!s.ids.length) return <span key={s.start}>{withPlaceholders(part, String(s.start))}</span>;
        const isSelected = selected !== null && s.ids.includes(selected);
        return (
          <mark
            key={s.start}
            data-selected={isSelected}
            onClick={() => onSelect(isSelected ? s.ids[0] : s.ids.find((id) => id !== selected) ?? s.ids[0])}
            title={`Evidence for ${s.ids.join(', ')}`}
            className={cn(isSelected && `sel-${selectedVerdict ?? 'unclear'}`)}
          >
            {withPlaceholders(part, String(s.start))}
          </mark>
        );
      })}
    </pre>
  );
}
