// Small building blocks in the HUD style (classes in src/ui/styles.css).

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { CheckedVerdict, Verdict } from '../../core/types.ts';

export const cn = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(' ');

/** A HUD panel: 1px frame with corner ticks. `key` = amber ticks, `cyan` = cyan ticks. */
export function Card({ className, children, accent, as = 'section', label }: { className?: string; children: ReactNode; accent?: 'key' | 'cyan'; as?: 'section' | 'div' | 'article' | 'aside'; label?: string }) {
  const Tag = as;
  return (
    <Tag aria-label={label} className={cn('hud', accent === 'key' && 'hud--key', accent === 'cyan' && 'hud--cyan', className)}>
      {children}
    </Tag>
  );
}

/** The amber, letter-spaced panel heading. `n` is the small index ("01"). */
export function CardHeader({ title, n, sub, right }: { title: ReactNode; n?: string; sub?: ReactNode; right?: ReactNode }) {
  return (
    <>
      <div className="hud__head">
        {n && <span className="n">{n}</span>}
        <h2>{title}</h2>
        {right && <span className="grow" />}
        {right}
      </div>
      {sub && <p className="hud__sub">{sub}</p>}
    </>
  );
}

export type Tone = 'dim' | 'amber' | 'cyan' | 'no' | 'solid';

export function Badge({ tone = 'dim', dashed, className, children, title }: { tone?: Tone; dashed?: boolean; className?: string; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={cn('tag', tone !== 'dim' && `tag--${tone}`, dashed && 'tag--dash', className)}>
      {children}
    </span>
  );
}

export function Button({ variant = 'amber', size, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'amber' | 'cyan'; size?: 'sm' }) {
  return <button {...props} className={cn('btn', variant === 'cyan' && 'btn--cyan', size === 'sm' && 'btn--sm', className)} />;
}

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
  title?: string;
}

export function Segmented<T extends string>({ options, value, onChange, label }: { options: SegmentOption<T>[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="seg">
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={o.value === value} disabled={o.disabled} title={o.title} onClick={() => onChange(o.value)} className="seg__opt">
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="tabs">
      {tabs.map((t, i) => (
        <button key={t.value} role="tab" aria-selected={t.value === value} onClick={() => onChange(t.value)} className="tab">
          <span className="n">{String(i + 1).padStart(2, '0')}</span>
          {t.label}
        </button>
      ))}
    </div>
  );
}

// ---------- verdicts ----------

/** met = cyan, not met = desaturated red, unclear = amber (dashed). `cls` is the CSS modifier. */
export const VERDICT_STYLE: Record<Verdict, { tone: Tone; icon: string; text: string; cls: Verdict }> = {
  met: { tone: 'cyan', icon: '✓', text: 'met', cls: 'met' },
  not_met: { tone: 'no', icon: '✕', text: 'not met', cls: 'not_met' },
  unclear: { tone: 'amber', icon: '?', text: 'unclear', cls: 'unclear' },
};

/** "unclear (no evidence)", "unclear (skills list only)" ... */
export function verdictText(v: CheckedVerdict): string {
  const base = VERDICT_STYLE[v.verdict].text;
  if (v.status === 'removed') return `${base} (no evidence: claim removed)`;
  if (v.status === 'listed_only') return `${base} (skills list only)`;
  if (v.status === 'no_evidence') return `${base} (not shown)`;
  return base;
}

/** A small verdict label for tables. */
export function V({ v }: { v: Verdict }) {
  return <span className={cn('v', v)}>{VERDICT_STYLE[v].text}</span>;
}
