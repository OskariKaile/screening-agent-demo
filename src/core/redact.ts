// Fairness by design: before a CV goes anywhere near a model, plain code removes the things a
// screening decision must not depend on: name, email, phone, address, birth date and age,
// nationality, gender words and photo references. The name becomes "Candidate A".
//
// Job-relevant facts stay, including languages ("German: C1", "Swiss German") and the city.
// The fairness test (src/core/fairness.ts) checks that twin CVs which differ only in these
// attributes come out of here as exactly the same text.

export type RedactionKind =
  | 'name' | 'email' | 'phone' | 'address' | 'birth date' | 'age' | 'nationality' | 'gender' | 'photo' | 'profile handle';

export interface Redacted {
  text: string;
  counts: Partial<Record<RedactionKind, number>>;
}

const L = '\\p{L}'; // any letter, so "Petrović" and "Fernández" match as whole words
const word = (w: string) => new RegExp(`(?<![${L}\\p{N}])${escape(w)}(?![${L}\\p{N}])`, 'giu');
function escape(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A labelled field ("Nationality: Swiss") ends at a separator ( · | ; ), a line break or the end. */
const field = (labels: string) => new RegExp(`(\\b(?:${labels})\\s*:\\s*)([^·|;\\n]+?)(?=\\s*(?:[·|;]|\\n|$))`, 'giu');

const GENDER_WORDS: [RegExp, string][] = [
  [word('she'), 'they'], [word('he'), 'they'], [word('him'), 'them'], [word('his'), 'their'],
  [word('her'), 'their'], [word('hers'), 'theirs'], [word('himself'), 'themself'], [word('herself'), 'themself'],
  [word('male'), '[gender]'], [word('female'), '[gender]'], [word('man'), 'person'], [word('woman'), 'person'],
  [word('mother'), 'parent'], [word('father'), 'parent'], [word('husband'), 'partner'], [word('wife'), 'partner'],
  [/\b(?:Mr|Mrs|Ms|Miss)\.?\s+(?=\p{Lu})/gu, ''],
];

/**
 * Redact one CV. `label` replaces the name ("Candidate A"). The name is read from the first
 * markdown heading or a "Name:" field; every part of it is then replaced wherever it appears.
 */
export function redact(cv: string, label: string): Redacted {
  const counts: Partial<Record<RedactionKind, number>> = {};
  let text = cv;
  const sub = (kind: RedactionKind, re: RegExp, to: string | ((...m: string[]) => string)) => {
    text = text.replace(re, (...m: any[]) => {
      counts[kind] = (counts[kind] ?? 0) + 1;
      return typeof to === 'string' ? to : to(...m);
    });
  };

  const name = (cv.match(/^#\s+(.+)$/m)?.[1] ?? cv.match(/\bName\s*:\s*([^·|\n]+)/i)?.[1] ?? '').trim();

  // contact details first, because they often contain the name
  sub('email', /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]');
  sub('profile handle', /\b((?:github|gitlab|bitbucket)\.(?:com|org)|linkedin\.com\/in|x\.com|twitter\.com)\/([\w.-]+)/gi, (_m, site) => `${site}/[handle]`);
  sub('phone', /(?:\+|\b00)\d{1,3}[\s.-]?\(?\d{1,4}\)?(?:[\s.-]?\d{2,4}){2,4}\b/g, '[phone]');
  sub('phone', /\b0\d{2}[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}\b/g, '[phone]');

  // labelled fields
  sub('address', field('Address|Adresse|Home address'), (_m, k) => `${k}[address]`);
  sub('birth date', field('Date of birth|Birth date|Birthday|DOB|Born|Geburtsdatum'), (_m, k) => `${k}[birth date]`);
  sub('age', field('Age|Alter'), (_m, k) => `${k}[age]`);
  sub('nationality', field('Nationality|Citizenship|Nationalität|Staatsangehörigkeit'), (_m, k) => `${k}[nationality]`);
  sub('gender', field('Gender|Sex|Geschlecht'), (_m, k) => `${k}[gender]`);
  sub('photo', field('Photo|Picture|Foto'), (_m, k) => `${k}[photo removed]`);
  sub('photo', /!\[[^\]]*\]\([^)]*\)/g, '[photo removed]');

  // the same facts written as prose
  sub('birth date', /\b(born(?: on| in)?)\s+(?:\d{1,2}[./]\d{1,2}[./])?(?:19|20)\d{2}\b/gi, (_m, k) => `${k} [birth date]`);
  sub('age', /\b\d{2}\s+years\s+old\b/gi, '[age]');
  sub('nationality', /\b\p{Lu}\p{Ll}+(?=\s+(?:citizen|citizenship|national|passport holder)\b)/gu, '[nationality]');
  sub('address', /\b\p{Lu}[\p{L}-]*(?:strasse|straße|gasse|weg|platz|allee|street|road|avenue|rue)\s+\d+[a-z]?(?:,\s*\d{4,5}\s+\p{Lu}[\p{L}. -]*?(?=\s*(?:[·|;\n]|$)))?/gu, '[address]');

  // the name, everywhere: full name first, then each part ("Ms Okafor")
  if (name) {
    sub('name', word(name), label);
    for (const part of name.split(/[\s-]+/).filter((p) => p.length > 1).sort((a, b) => b.length - a.length)) {
      sub('name', word(part), label);
    }
  }

  for (const [re, to] of GENDER_WORDS) {
    sub('gender', re, (m: string) => (to && m[0] === m[0].toUpperCase() && m[0] !== m[0].toLowerCase() ? to[0].toUpperCase() + to.slice(1) : to));
  }
  return { text, counts };
}
