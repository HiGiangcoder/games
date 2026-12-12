/**
 * Small text helpers shared by the data files and the speech scorer.
 * Everything is intentionally dependency-free.
 */

const CONTRACTION_MAP: Record<string, string[]> = {
  "i'm": ['i', 'am'],
  "i've": ['i', 'have'],
  "i'll": ['i', 'will'],
  "i'd": ['i', 'would'],
  "you're": ['you', 'are'],
  "you've": ['you', 'have'],
  "you'll": ['you', 'will'],
  "you'd": ['you', 'would'],
  "he's": ['he', 'is'],
  "she's": ['she', 'is'],
  "it's": ['it', 'is'],
  "we're": ['we', 'are'],
  "we've": ['we', 'have'],
  "we'll": ['we', 'will'],
  "we'd": ['we', 'would'],
  "they're": ['they', 'are'],
  "they've": ['they', 'have'],
  "they'll": ['they', 'will'],
  "they'd": ['they', 'would'],
  "isn't": ['is', 'not'],
  "aren't": ['are', 'not'],
  "wasn't": ['was', 'not'],
  "weren't": ['were', 'not'],
  "don't": ['do', 'not'],
  "doesn't": ['does', 'not'],
  "didn't": ['did', 'not'],
  "can't": ['can', 'not'],
  "couldn't": ['could', 'not'],
  "won't": ['will', 'not'],
  "wouldn't": ['would', 'not'],
  "shouldn't": ['should', 'not'],
  "haven't": ['have', 'not'],
  "hasn't": ['has', 'not'],
  "hadn't": ['had', 'not'],
  "mustn't": ['must', 'not'],
  "there's": ['there', 'is'],
  "that's": ['that', 'is'],
  "what's": ['what', 'is'],
  "let's": ['let', 'us'],
  wanna: ['want', 'to'],
  gonna: ['going', 'to'],
  gotta: ['got', 'to'],
  kinda: ['kind', 'of'],
  sorta: ['sort', 'of'],
  coz: ['because'],
  cause: ['because'],
  ok: ['okay'],
  '2': ['two'],
  '3': ['three'],
  '4': ['four'],
  '5': ['five'],
  '6': ['six'],
  '7': ['seven'],
  '8': ['eight'],
  '9': ['nine'],
  '10': ['ten'],
};

export function stripPunctuation(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9'\-\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeWord(raw: string): string {
  return stripPunctuation(raw).replace(/'/g, '');
}

/** Expand contractions into the token sequence the recogniser is likely to emit. */
export function canonicalTokens(raw: string): string[] {
  const cleaned = stripPunctuation(raw);
  if (!cleaned) return [];
  const out: string[] = [];
  for (const token of cleaned.split(' ')) {
    const expanded = CONTRACTION_MAP[token];
    if (expanded) {
      out.push(...expanded);
    } else {
      out.push(token.replace(/'/g, ''));
    }
  }
  return out;
}

export function displayTokens(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

export function wordsFromText(text: string): string[] {
  return canonicalTokens(text);
}

/** Rough word count used for pace and freestyle length checks. */
export function spokenWordCount(text: string): number {
  return canonicalTokens(text).filter((token) => token.length > 0).length;
}
