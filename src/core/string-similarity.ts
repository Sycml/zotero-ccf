export function stripDiacritics(raw: string): string {
  return String(raw || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  // Keep `short` as inner row for O(min(m, n)) space
  const [longStr, shortStr] = a.length >= b.length ? [a, b] : [b, a];
  const prev = new Array<number>(shortStr.length + 1);
  for (let j = 0; j <= shortStr.length; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= longStr.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    const chA = longStr.charCodeAt(i - 1);
    for (let j = 1; j <= shortStr.length; j++) {
      const top = prev[j];
      if (chA === shortStr.charCodeAt(j - 1)) {
        prev[j] = diag;
      } else {
        const left = prev[j - 1];
        prev[j] = 1 + (diag < top ? (diag < left ? diag : left) : top < left ? top : left);
      }
      diag = top;
    }
  }

  return prev[shortStr.length];
}

export function levenshteinSimilarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshteinDistance(a, b) / maxLen;
}
