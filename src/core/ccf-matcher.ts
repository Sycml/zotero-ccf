import type {
  CCFCatalog,
  CCFEntry,
  CCFMatchInput,
  CCFMatchResult,
  CCFVenueType,
  VenueAliasFile,
} from "../types/ccf";
import {
  levenshteinDistance,
  levenshteinSimilarity,
  stripDiacritics,
} from "./string-similarity";

const IGNORED_PARENS = new Set([
  "ONLINE",
  "PRINT",
  "ELECTRONIC",
  "USA",
  "UK",
  "CHINA",
  "WORKSHOP",
  "PART",
  "VOL",
  "VOLUME",
  "ISSUE",
  "SUPPLEMENT",
  "ABSTRACT",
  "PROCEEDINGS",
]);

const FUZZY_STOP_WORDS = new Set([
  "of",
  "on",
  "the",
  "in",
  "for",
  "and",
  "to",
  "a",
  "an",
  "at",
  "by",
  "with",
]);

const FUZZY_OPTIONAL_BOILERPLATE = new Set([
  "international",
  "annual",
  "joint",
  "ieee",
  "acm",
  "cvf",
  "usenix",
  "ifip",
  "springer",
  "elsevier",
  "society",
]);

const FUZZY_EXCLUSIVE_MODIFIERS = new Set([
  "asia",
  "asian",
  "european",
  "euro",
  "pacific",
  "latin",
  "british",
  "chinese",
  "china",
  "winter",
  "summer",
  "spring",
  "autumn",
  "australian",
  "australasian",
  "indian",
  "japanese",
  "letters",
  "magazine",
  "review",
  "open",
  "access",
  "companion",
  "findings",
  "adjunct",
  "workshop",
  "workshops",
  "doctoral",
  "consortium",
  "demo",
  "demonstrations",
  "poster",
  "posters",
]);

const FUZZY_ABBR_EXPANSIONS: Record<string, string> = {
  trans: "transactions",
  int: "international",
  intl: "international",
  conf: "conference",
  symp: "symposium",
  proc: "proceedings",
  j: "journal",
  annu: "annual",
};

const FUZZY_SKIP_REPOSITORY_RE =
  /^(arxiv|biorxiv|medrxiv|chemrxiv|ssrn|openreview|zenodo|corr)\b/i;

interface FuzzyCorpusEntry {
  entry: CCFEntry;
  norm: string;
  compact: string;
  stripped: string;
  strippedCompact: string;
  tokens: string[];
  strippedTokens: string[];
  tokenSet: Set<string>;
}

export function normalizeIssn(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = String(raw)
    .toUpperCase()
    .replace(/[^0-9X]/g, "");
  if (cleaned.length !== 8) return null;
  const formatted = `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
  return /^\d{4}-\d{3}[\dX]$/.test(formatted) ? formatted : null;
}

export function extractParentheticalAbbrs(raw?: string | null): string[] {
  if (!raw) return [];
  const results: string[] = [];
  const seen = new Set<string>();
  const regex = /\(([^()]{2,32})\)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    let inner = match[1].trim();
    // Strip trailing year/edition tokens like "CVPR 2025", "SIGMOD '24", "ICLR-2026"
    inner = inner
      .replace(/['’\-/]?\s*(19|20)\d{2}$/i, "")
      .replace(/['’]\s*\d{2}$/i, "")
      .trim();
    if (!inner) continue;
    const upper = inner.toUpperCase();
    if (IGNORED_PARENS.has(upper)) continue;
    // Allow letters, digits, &, -, + in abbrs (e.g. S&P, CODES+ISSS, USENIX Security)
    if (inner.length >= 3 && /^[A-Za-z0-9&+\-\s]{3,24}$/.test(inner)) {
      if (!seen.has(upper)) {
        seen.add(upper);
        results.push(inner);
      }
    }
  }
  return results;
}

export function normalizeVenueName(
  raw?: string | null,
  options: { stripSponsor?: boolean; stripTrailingNumber?: boolean } = {},
): string {
  if (!raw) return "";
  let text = String(raw)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[&＆]/g, " and ");

  // Remove parenthetical acronyms/years e.g. "(CVPR 2016)" or "(online)"
  text = text.replace(/\([^()]{1,40}\)/g, " ");
  // Normalize punctuation into spaces
  text = text
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Iteratively strip proceedings/edition boilerplate prefixes only if a meaningful title remains
  let prev = "";
  while (text !== prev) {
    prev = text;
    const strippedProc = text
      .replace(/^(in\s+)?(proceedings|proc)\s+of\s+(the\s+)?/, "")
      .replace(/^(proceedings|proc)\s+on\s+/, "")
      .trim();
    if (
      strippedProc !== text &&
      strippedProc.split(" ").length >= 2 &&
      strippedProc.length >= 10
    ) {
      text = strippedProc;
    }
    text = text
      .replace(/^(the\s+)?(19|20)\d{2}\s+/, "")
      .replace(/^\d+(st|nd|rd|th)\s+(annual\s+)?/, "")
      .replace(/^annual\s+/, "")
      .trim();
    const withoutThe = text.replace(/^the\s+/, "").trim();
    if (withoutThe.split(" ").length >= 2 || withoutThe.length >= 10) {
      text = withoutThe;
    }
  }

  // Remove standalone 4-digit years
  text = text
    .replace(/\b(19|20)\d{2}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (options.stripTrailingNumber) {
    text = text.replace(/\s+\d{1,3}$/, "").trim();
  }

  if (options.stripSponsor) {
    const sponsorStripped = text
      .replace(
        /^(ieee\s+cvf|ieee\s+acm|acm\s+ieee|ieee\s+computer\s+society|ieee|acm|usenix|ifip|springer)\s+/,
        "",
      )
      .replace(/^the\s+/, "")
      .trim();
    if (sponsorStripped.split(" ").length >= 2 && sponsorStripped.length >= 10) {
      text = sponsorStripped;
    }
  }

  return text;
}

function splitVenueCandidates(raw?: string | null): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const candidates = [trimmed];
  // Only split OpenAlex-style concatenated titles (e.g. ".../Proceedings - .../Proceedings")
  // Do NOT split sponsor slashes like IEEE/CVF, IEEE/ACM, ACM/IEEE, IFIP/IEEE
  if (trimmed.includes("/Proceedings") || trimmed.includes(" - ")) {
    const protectedText = trimmed.replace(
      /\b(IEEE|ACM|CVF|IFIP|SIGPLAN|SIGBED)\/(CVF|ACM|IEEE|IFIP|SIGACT|SIGAI)\b/gi,
      "$1__SLASH__$2",
    );
    const parts = protectedText
      .split(/\s*(?:\/|\s+-\s+)\s*/)
      .map((s) => s.replace(/__SLASH__/g, "/").trim())
      .filter(
        (s) =>
          s.length >= 12 &&
          s.split(/\s+/).length >= 2 &&
          !/^proceedings$/i.test(s),
      );
    for (const part of parts) {
      if (!candidates.includes(part)) {
        candidates.push(part);
      }
    }
  }
  return candidates;
}

function mapSourceType(sourceType?: string | null): CCFVenueType | undefined {
  if (!sourceType) return undefined;
  const lower = sourceType.toLowerCase();
  if (lower === "journal") return "journal";
  if (lower === "conference") return "conference";
  return undefined;
}

function pickBestEntry(
  entries: CCFEntry[] | undefined,
  preferredType?: CCFVenueType,
  isWorkshop = false,
): CCFEntry | undefined {
  if (!entries || entries.length === 0) return undefined;
  const filtered = isWorkshop
    ? entries.filter((e) => /\bworkshop\b/i.test(e.name))
    : entries;
  if (filtered.length === 0) return undefined;
  if (preferredType) {
    const typed = filtered.find((e) => e.type === preferredType);
    if (typed) return typed;
  }
  return filtered[0];
}

function normalizeForFuzzy(
  raw?: string | null,
  options: { stripSponsor?: boolean; stripTrailingNumber?: boolean } = {},
): string {
  if (!raw) return "";
  const expanded = stripDiacritics(raw)
    .toLowerCase()
    .replace(/[&＆]/g, " and ")
    .replace(/\([^()]{1,40}\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .map((w) => FUZZY_ABBR_EXPANSIONS[w] || w)
    .join(" ");

  return normalizeVenueName(expanded, options);
}

function getFuzzyTokens(normalized: string): string[] {
  if (!normalized) return [];
  return normalized
    .split(" ")
    .filter((w) => w.length > 0 && !FUZZY_STOP_WORDS.has(w));
}

function hasModifierConflict(
  setA: Set<string>,
  setB: Set<string>,
): boolean {
  for (const mod of FUZZY_EXCLUSIVE_MODIFIERS) {
    if (setA.has(mod) !== setB.has(mod)) {
      return true;
    }
  }
  return false;
}

function analyzeFuzzyTokens(
  toksA: string[],
  toksB: string[],
  getIdf: (token: string) => number,
): { weightedDice: number; unmatchedTopical: string[] } {
  const usedA = new Set<number>();
  const usedB = new Set<number>();
  let matchedWeight = 0;
  let totalWeightA = 0;
  let totalWeightB = 0;

  for (const w of toksA) totalWeightA += getIdf(w);
  for (const w of toksB) totalWeightB += getIdf(w);

  // Pass 1: exact token matches
  for (let i = 0; i < toksA.length; i++) {
    const wa = toksA[i];
    for (let j = 0; j < toksB.length; j++) {
      if (usedB.has(j)) continue;
      if (wa === toksB[j]) {
        usedA.add(i);
        usedB.add(j);
        matchedWeight += getIdf(wa) + getIdf(toksB[j]);
        break;
      }
    }
  }

  // Pass 2: adjacent compound-word merges (e.g., "multi" + "agent" <-> "multiagent")
  for (let i = 0; i < toksA.length; i++) {
    if (usedA.has(i)) continue;
    const wa = toksA[i];
    for (let j = 0; j < toksB.length - 1; j++) {
      if (usedB.has(j) || usedB.has(j + 1)) continue;
      if (toksB[j] + toksB[j + 1] === wa) {
        usedA.add(i);
        usedB.add(j);
        usedB.add(j + 1);
        matchedWeight +=
          0.98 * (getIdf(wa) + getIdf(toksB[j]) + getIdf(toksB[j + 1]));
        break;
      }
    }
  }
  for (let i = 0; i < toksA.length - 1; i++) {
    if (usedA.has(i) || usedA.has(i + 1)) continue;
    const combinedA = toksA[i] + toksA[i + 1];
    for (let j = 0; j < toksB.length; j++) {
      if (usedB.has(j)) continue;
      if (combinedA === toksB[j]) {
        usedA.add(i);
        usedA.add(i + 1);
        usedB.add(j);
        matchedWeight +=
          0.98 * (getIdf(toksA[i]) + getIdf(toksA[i + 1]) + getIdf(toksB[j]));
        break;
      }
    }
  }

  // Pass 3: close typo / plural matches on remaining tokens (len >= 5)
  for (let i = 0; i < toksA.length; i++) {
    if (usedA.has(i)) continue;
    const wa = toksA[i];
    let bestIdx = -1;
    let bestCredit = 0;
    for (let j = 0; j < toksB.length; j++) {
      if (usedB.has(j)) continue;
      const wb = toksB[j];
      const minLen = Math.min(wa.length, wb.length);
      if (minLen < 5) continue;
      const dist = levenshteinDistance(wa, wb);
      if ((dist === 1 && minLen >= 5) || (dist === 2 && minLen >= 8)) {
        const credit = 1 - dist / Math.max(wa.length, wb.length);
        if (credit > bestCredit) {
          bestCredit = credit;
          bestIdx = j;
        }
      }
    }
    if (bestIdx !== -1) {
      usedA.add(i);
      usedB.add(bestIdx);
      matchedWeight += bestCredit * (getIdf(wa) + getIdf(toksB[bestIdx]));
    }
  }

  const unmatchedTopical: string[] = [];
  for (let i = 0; i < toksA.length; i++) {
    if (!usedA.has(i) && !FUZZY_OPTIONAL_BOILERPLATE.has(toksA[i])) {
      unmatchedTopical.push(toksA[i]);
    }
  }
  for (let j = 0; j < toksB.length; j++) {
    if (!usedB.has(j) && !FUZZY_OPTIONAL_BOILERPLATE.has(toksB[j])) {
      unmatchedTopical.push(toksB[j]);
    }
  }

  const denom = totalWeightA + totalWeightB;
  const weightedDice = denom > 0 ? matchedWeight / denom : 0;
  return { weightedDice, unmatchedTopical };
}

export class CCFMatcher {
  private issnIndex = new Map<string, CCFEntry[]>();
  private exactNameIndex = new Map<string, CCFEntry[]>();
  private sponsorStrippedIndex = new Map<string, CCFEntry[]>();
  private aliasIndex = new Map<string, CCFEntry[]>();
  private abbrIndex = new Map<string, CCFEntry[]>();
  private fuzzyCorpus: FuzzyCorpusEntry[] = [];
  private tokenIdf = new Map<string, number>();
  private defaultIdf = 1;
  private readonly catalog: CCFCatalog;

  constructor(catalog: CCFCatalog, aliasFile?: VenueAliasFile) {
    this.catalog = catalog;
    this.buildIndexes(catalog, aliasFile);
  }

  getCatalogStats(): {
    version: string;
    total: number;
    journals: number;
    conferences: number;
  } {
    let journals = 0;
    let conferences = 0;
    for (const entry of this.catalog.entries) {
      if (entry.type === "journal") journals++;
      else conferences++;
    }
    return {
      version: this.catalog.version,
      total: this.catalog.entries.length,
      journals,
      conferences,
    };
  }

  private pushIndex(
    map: Map<string, CCFEntry[]>,
    key: string,
    entry: CCFEntry,
  ): void {
    if (!key) return;
    const arr = map.get(key);
    if (arr) {
      if (!arr.some((e) => e.id === entry.id)) {
        arr.push(entry);
      }
    } else {
      map.set(key, [entry]);
    }
  }

  private buildIndexes(
    catalog: CCFCatalog,
    aliasFile?: VenueAliasFile,
  ): void {
    const byNameAndType = new Map<string, CCFEntry[]>();
    const seenFuzzyKeys = new Set<string>();
    const docFreq = new Map<string, number>();
    const entryTokenSets = new Map<string, Set<string>>();

    const addFuzzyDoc = (rawName: string, entry: CCFEntry): void => {
      const norm = normalizeForFuzzy(rawName);
      if (norm.length < 14) return;
      const tokens = getFuzzyTokens(norm);
      if (tokens.length < 2) return;

      const dedupeKey = `${entry.id}|${norm}`;
      if (seenFuzzyKeys.has(dedupeKey)) return;
      seenFuzzyKeys.add(dedupeKey);

      const stripped = normalizeForFuzzy(rawName, { stripSponsor: true });
      const strippedTokens = getFuzzyTokens(stripped);
      this.fuzzyCorpus.push({
        entry,
        norm,
        compact: norm.replace(/\s+/g, ""),
        stripped,
        strippedCompact: stripped.replace(/\s+/g, ""),
        tokens,
        strippedTokens,
        tokenSet: new Set(tokens),
      });

      let entryTokens = entryTokenSets.get(entry.id);
      if (!entryTokens) {
        entryTokens = new Set<string>();
        entryTokenSets.set(entry.id, entryTokens);
      }
      for (const tok of tokens) {
        entryTokens.add(tok);
      }
    };

    for (const entry of catalog.entries) {
      for (const rawIssn of entry.issns || []) {
        const norm = normalizeIssn(rawIssn);
        if (norm) {
          this.pushIndex(this.issnIndex, norm, entry);
        }
      }

      const normName = normalizeVenueName(entry.name);
      this.pushIndex(this.exactNameIndex, normName, entry);
      this.pushIndex(byNameAndType, normName, entry);
      addFuzzyDoc(entry.name, entry);

      const stripped = normalizeVenueName(entry.name, { stripSponsor: true });
      if (stripped && stripped.length >= 12 && stripped !== normName) {
        this.pushIndex(this.sponsorStrippedIndex, stripped, entry);
      }

      if (entry.abbr) {
        const abbrKey = entry.abbr.trim().toUpperCase();
        this.pushIndex(this.abbrIndex, abbrKey, entry);
      }

      for (const inlineAlias of entry.aliases || []) {
        const aliasKey = normalizeVenueName(inlineAlias);
        this.pushIndex(this.aliasIndex, aliasKey, entry);
        addFuzzyDoc(inlineAlias, entry);
      }
    }

    for (const aliasDef of aliasFile?.aliases || []) {
      const targetNorm = normalizeVenueName(aliasDef.targetName);
      const candidates = byNameAndType.get(targetNorm);
      if (!candidates || candidates.length === 0) continue;
      const target = aliasDef.type
        ? candidates.find((c) => c.type === aliasDef.type) || candidates[0]
        : candidates[0];

      const aliasKey = normalizeVenueName(aliasDef.alias);
      if (aliasKey) {
        this.pushIndex(this.aliasIndex, aliasKey, target);
      }
      const strippedAliasKey = normalizeVenueName(aliasDef.alias, {
        stripSponsor: true,
      });
      if (strippedAliasKey && strippedAliasKey.length >= 12) {
        this.pushIndex(this.aliasIndex, strippedAliasKey, target);
      }
      addFuzzyDoc(aliasDef.alias, target);
    }

    const totalDocs = Math.max(1, entryTokenSets.size);
    for (const tokSet of entryTokenSets.values()) {
      for (const tok of tokSet) {
        docFreq.set(tok, (docFreq.get(tok) || 0) + 1);
      }
    }
    this.defaultIdf = Math.log(totalDocs + 1) + 1;
    for (const [tok, df] of docFreq.entries()) {
      this.tokenIdf.set(tok, Math.log((totalDocs + 1) / (df + 1)) + 1);
    }
  }

  private getTokenIdf(token: string): number {
    return this.tokenIdf.get(token) ?? this.defaultIdf;
  }

  private matchFuzzyVenue(
    rawStrings: string[],
    preferredType: CCFVenueType | undefined,
    isWorkshop: boolean,
  ): CCFMatchResult | null {
    const bestByIdentity = new Map<string, { entry: CCFEntry; score: number }>();
    const getIdf = (tok: string) => this.getTokenIdf(tok);

    for (const candidate of rawStrings) {
      const trimmed = candidate.trim();
      if (!trimmed || FUZZY_SKIP_REPOSITORY_RE.test(trimmed)) continue;

      const triedNorms = new Set<string>();
      for (const stripTrailingNumber of [false, true]) {
        const norm = normalizeForFuzzy(trimmed, { stripTrailingNumber });
        if (norm.length < 14 || triedNorms.has(norm)) continue;
        triedNorms.add(norm);

        const tokens = getFuzzyTokens(norm);
        if (tokens.length < 2) continue;

        const tokenSet = new Set(tokens);
        const compact = norm.replace(/\s+/g, "");
        const stripped = normalizeForFuzzy(trimmed, {
          stripSponsor: true,
          stripTrailingNumber,
        });
        const strippedCompact = stripped.replace(/\s+/g, "");
        const strippedTokens = getFuzzyTokens(stripped);

        for (const doc of this.fuzzyCorpus) {
          if (preferredType && doc.entry.type !== preferredType) continue;
          if (isWorkshop && !/\bworkshop\b/i.test(doc.entry.name)) continue;
          if (hasModifierConflict(tokenSet, doc.tokenSet)) continue;

          // O(1) lower-bound length-ratio prune: levSim <= minLen / maxLen
          const fullMaxLen = Math.max(compact.length, doc.compact.length);
          const fullMinLen = Math.min(compact.length, doc.compact.length);
          const canPassFull = fullMaxLen > 0 && fullMinLen / fullMaxLen >= 0.7;

          const hasDistinctStripped =
            (stripped !== norm || doc.stripped !== doc.norm) &&
            stripped.length >= 12 &&
            doc.stripped.length >= 12;
          const stripMaxLen = hasDistinctStripped
            ? Math.max(strippedCompact.length, doc.strippedCompact.length)
            : 0;
          const stripMinLen = hasDistinctStripped
            ? Math.min(strippedCompact.length, doc.strippedCompact.length)
            : 0;
          const canPassStrip =
            hasDistinctStripped &&
            stripMaxLen > 0 &&
            stripMinLen / stripMaxLen >= 0.7;

          if (!canPassFull && !canPassStrip) continue;

          const compactSim = canPassFull
            ? levenshteinSimilarity(compact, doc.compact)
            : 0;
          const fullLev = canPassFull
            ? Math.max(levenshteinSimilarity(norm, doc.norm), compactSim * 0.99)
            : 0;
          const stripLev = canPassStrip
            ? Math.max(
                levenshteinSimilarity(stripped, doc.stripped),
                levenshteinSimilarity(strippedCompact, doc.strippedCompact) *
                  0.99,
              )
            : 0;
          const bestLev = Math.max(fullLev, stripLev * 0.98);
          if (bestLev < 0.72) continue;

          const fullAna = analyzeFuzzyTokens(tokens, doc.tokens, getIdf);
          const stripAna =
            hasDistinctStripped &&
            strippedTokens.length >= 2 &&
            doc.strippedTokens.length >= 2
              ? analyzeFuzzyTokens(strippedTokens, doc.strippedTokens, getIdf)
              : { weightedDice: 0, unmatchedTopical: ["_"] };

          const wDice = Math.max(
            fullAna.weightedDice,
            stripAna.weightedDice * 0.98,
          );
          const unmatchedTopical =
            fullAna.unmatchedTopical.length <= stripAna.unmatchedTopical.length
              ? fullAna.unmatchedTopical
              : stripAna.unmatchedTopical;

          const topicalClean =
            unmatchedTopical.length === 0 &&
            ((wDice >= 0.88 && bestLev >= 0.72) ||
              (wDice >= 0.85 && bestLev >= 0.8));
          const compactDist = levenshteinDistance(compact, doc.compact);
          const compactClean =
            (compact === doc.compact ||
              (compactDist <= 2 &&
                compactSim >= 0.93 &&
                tokens.length === doc.tokens.length)) &&
            wDice >= 0.72;

          if (!topicalClean && !compactClean) continue;

          const score = 0.55 * wDice + 0.45 * bestLev;
          const identityKey = `${doc.entry.name.toLowerCase()}|${doc.entry.type}|${doc.entry.rank}`;
          const prev = bestByIdentity.get(identityKey);
          if (!prev || score > prev.score) {
            bestByIdentity.set(identityKey, { entry: doc.entry, score });
          }
        }
      }
    }

    if (bestByIdentity.size === 0) return null;

    const ranked = Array.from(bestByIdentity.values()).sort(
      (a, b) => b.score - a.score,
    );
    if (ranked.length >= 2 && ranked[0].score - ranked[1].score < 0.03) {
      // Reject ambiguous near-ties across distinct CCF venues
      return null;
    }

    const best = ranked[0];
    return {
      rank: best.entry.rank,
      entry: best.entry,
      matchedBy: "fuzzy_name",
      confidence: "low",
      similarity: Number(Math.min(1, best.score).toFixed(2)),
    };
  }

  match(input: CCFMatchInput): CCFMatchResult {
    const preferredType = mapSourceType(input.sourceType);
    const isWorkshop =
      Boolean(input.isWorkshop) ||
      /\bworkshop\b/i.test(input.venueName || "") ||
      /\bworkshop\b/i.test(input.rawVenueName || "");

    // L1: ISSN exact match (highest confidence)
    for (const rawIssn of input.issns || []) {
      const norm = normalizeIssn(rawIssn);
      if (!norm) continue;
      const entry = pickBestEntry(this.issnIndex.get(norm), preferredType);
      if (entry) {
        return {
          rank: entry.rank,
          entry,
          matchedBy: "issn",
          confidence: "high",
        };
      }
    }

    const rawStrings = [
      ...splitVenueCandidates(input.venueName),
      ...splitVenueCandidates(input.rawVenueName),
    ];

    // L2: Normalized full name exact match
    for (const candidate of rawStrings) {
      for (const stripTrailingNumber of [false, true]) {
        const norm = normalizeVenueName(candidate, { stripTrailingNumber });
        if (!norm) continue;
        const entry = pickBestEntry(
          this.exactNameIndex.get(norm),
          preferredType,
          isWorkshop,
        );
        if (entry) {
          return {
            rank: entry.rank,
            entry,
            matchedBy: "exact_name",
            confidence: "high",
          };
        }
      }
    }

    // L3: Curated alias exact match (and unambiguous sponsor-stripped full name)
    for (const candidate of rawStrings) {
      for (const stripTrailingNumber of [false, true]) {
        const norm = normalizeVenueName(candidate, { stripTrailingNumber });
        if (norm) {
          const aliasHit = pickBestEntry(
            this.aliasIndex.get(norm),
            preferredType,
            isWorkshop,
          );
          if (aliasHit) {
            return {
              rank: aliasHit.rank,
              entry: aliasHit,
              matchedBy: "alias",
              confidence: "high",
            };
          }
        }

        const sponsorStripped = normalizeVenueName(candidate, {
          stripSponsor: true,
          stripTrailingNumber,
        });
        if (sponsorStripped && sponsorStripped.length >= 12) {
          const aliasStrippedHit = pickBestEntry(
            this.aliasIndex.get(sponsorStripped),
            preferredType,
            isWorkshop,
          );
          if (aliasStrippedHit) {
            return {
              rank: aliasStrippedHit.rank,
              entry: aliasStrippedHit,
              matchedBy: "alias",
              confidence: "medium",
            };
          }

          const strippedEntries = this.sponsorStrippedIndex.get(sponsorStripped);
          if (strippedEntries && strippedEntries.length === 1) {
            const picked = pickBestEntry(
              strippedEntries,
              preferredType,
              isWorkshop,
            );
            if (picked) {
              return {
                rank: picked.rank,
                entry: picked,
                matchedBy: "exact_name",
                confidence: "medium",
              };
            }
          }
        }
      }
    }

    // L4: Parenthetical, year-suffixed, or explicit abbreviation match (with short-abbr guard)
    const abbrCandidates: Array<{ abbr: string; fromExplicit: boolean }> = [];
    if (input.abbr && input.abbr.trim()) {
      abbrCandidates.push({ abbr: input.abbr.trim(), fromExplicit: true });
    }
    for (const raw of [input.rawVenueName, input.venueName]) {
      for (const abbr of extractParentheticalAbbrs(raw)) {
        abbrCandidates.push({ abbr, fromExplicit: false });
      }
    }
    // Support standalone short or year-suffixed venue strings like "NeurIPS", "CVPR 2026", "IEEE S&P 2026"
    for (const raw of [input.venueName, input.rawVenueName]) {
      const trimmed = raw?.trim() || "";
      if (!trimmed) continue;

      const yearStripped = trimmed
        .replace(/^(?:19|20)\d{2}\s+/, "")
        .replace(/(?:\s+|['’\-/]+)(?:(?:19|20)\d{2}|\d{2})$/, "")
        .trim();

      for (const cand of [trimmed, yearStripped]) {
        if (
          cand.length >= 3 &&
          cand.length <= 20 &&
          /^[A-Za-z0-9&+\-\s]+$/.test(cand)
        ) {
          abbrCandidates.push({ abbr: cand, fromExplicit: false });
        }
        const withoutSponsor = cand
          .replace(/^(?:IEEE\/CVF|IEEE\/ACM|ACM\/IEEE|IEEE|ACM|USENIX)\s+/i, "")
          .trim();
        if (
          withoutSponsor !== cand &&
          withoutSponsor.length >= 3 &&
          withoutSponsor.length <= 16 &&
          /^[A-Za-z0-9&+\-\s]+$/.test(withoutSponsor)
        ) {
          abbrCandidates.push({ abbr: withoutSponsor, fromExplicit: false });
        }
      }
    }

    for (const { abbr, fromExplicit } of abbrCandidates) {
      const upper = abbr.toUpperCase();
      // Guard: never match <=2 char abbrs from heuristic extraction (e.g. TC, CC, AI)
      if (!fromExplicit && upper.length < 3) continue;
      if (upper.length < 2) continue;
      const hits = this.abbrIndex.get(upper);
      if (!hits || hits.length === 0) continue;
      const entry = pickBestEntry(hits, preferredType, isWorkshop);
      if (entry) {
        return {
          rank: entry.rank,
          entry,
          matchedBy: "abbr",
          confidence: "medium",
        };
      }
    }

    // L5: Fuzzy venue name match fallback (strictly guarded against false positives)
    const fuzzyHit = this.matchFuzzyVenue(rawStrings, preferredType, isWorkshop);
    if (fuzzyHit) {
      return fuzzyHit;
    }

    return {
      rank: "None",
      confidence: "none",
    };
  }
}
