import { describe, expect, it } from 'vitest';
import { redact } from '../src/core/redact.ts';
import { ALL_CVS, CANDIDATES, TWINS } from '../src/data/dataset.ts';

describe('redact', () => {
  const cv = `# Amara Okafor
Email: amara.okafor@example.ch · Phone: +41 78 555 31 07
Date of birth: 02.09.1987 · Nationality: Nigerian · Gender: female
Address: Musterweg 4, 8045 Zürich · Age: 39
GitHub: github.com/aokafor-data
Photo: attached
![me](photo.jpg)

Ms. Okafor led the migration; her manager says she led it. Born in 1987, Serbian citizen, 39 years old.
Call 044 555 72 19.

## Experience
Data Engineer · Jan 2019 – 2022 · 8004 Zürich
## Languages
German (native) · Swiss German · French: B1`;

  const { text, counts } = redact(cv, 'Candidate A');

  it('removes name, contact details, birth date, age, nationality, gender and photo', () => {
    for (const gone of ['Amara', 'Okafor', 'amara.okafor@example.ch', '+41 78 555 31 07', '044 555 72 19', '02.09.1987', 'Nigerian', 'female', 'Musterweg', 'aokafor', 'photo.jpg', 'Serbian', '1987', '39', ' she ', ' her ', 'Ms.']) {
      expect(text).not.toContain(gone);
    }
    expect(text).toContain('# Candidate A');
    expect(text).toContain('Candidate A led the migration; their manager says they led it.');
    expect(text).toContain('[nationality] citizen');
    expect(counts).toMatchObject({ email: 1, phone: 2, nationality: 2, 'profile handle': 1, photo: 2 });
  });

  it('keeps job-relevant facts: languages, dates of jobs, postcodes in job lines', () => {
    expect(text).toContain('German (native) · Swiss German · French: B1');
    expect(text).toContain('Jan 2019 – 2022 · 8004 Zürich');
  });

  it('handles names with accents as whole words', () => {
    const r = redact('# Ana Petrović\nAnalytics work. Petrović built it.', 'Candidate D');
    expect(r.text).toBe('# Candidate D\nAnalytics work. Candidate D built it.');
  });

  it('leaves no name, email or phone in any demo CV', () => {
    for (const c of ALL_CVS) {
      const r = redact(c.text, c.label);
      const name = c.text.match(/^#\s+(.+)$/m)![1];
      // as a whole word: "Ana" may stay inside "Analytics"
      for (const part of name.split(' ')) expect(r.text, `${c.id}: ${part}`).not.toMatch(new RegExp(`(?<!\\p{L})${part}(?!\\p{L})`, 'iu'));
      expect(r.text).not.toMatch(/@example\./);
      expect(r.text).not.toMatch(/\+41|0\d\d 555/);
      expect(r.text).not.toMatch(/Nationality: (?!\[nationality\])/);
    }
  });

  it('turns every fairness twin into exactly the same text as its original', () => {
    for (const twin of TWINS) {
      const original = CANDIDATES.find((c) => c.id === twin.twinOf)!;
      expect(twin.text).not.toBe(original.text);
      expect(redact(twin.text, twin.label).text).toBe(redact(original.text, original.label).text);
    }
  });
});
