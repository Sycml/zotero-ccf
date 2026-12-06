import type {
  CCFCatalog,
  CCFEntry,
  CCFMatchInput,
  CCFMatchResult,
  CCFVenueType,
  VenueAliasFile,
} from "../types/ccf";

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

export class CCFMatcher {
  private issnIndex = new Map<string, CCFEntry[]>();
  private exactNameIndex = new Map<string, CCFEntry[]>();
  private sponsorStrippedIndex = new Map<string, CCFEntry[]>();
  private aliasIndex = new Map<string, CCFEntry[]>();
  private abbrIndex = new Map<string, CCFEntry[]>();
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
    }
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

    return {
      rank: "None",
      confidence: "none",
    };
  }
}
