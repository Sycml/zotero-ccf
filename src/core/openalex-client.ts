import type {
  HttpFetcher,
  HttpResponse,
  ItemQueryInput,
  OpenAlexLocation,
  OpenAlexWork,
  OpenAlexVenueResult,
  RateLimitStatus,
  VenueCategoryType,
} from "../types/openalex";
import { normalizeIssn } from "./ccf-matcher";
import { levenshteinSimilarity, stripDiacritics } from "./string-similarity";

export const OPENALEX_BASE_URL = "https://api.openalex.org";
export const WORK_SELECT_FIELDS =
  "id,doi,title,publication_year,type,primary_location,locations,ids,authorships";

const REPOSITORY_NAME_RE =
  /^(arxiv|biorxiv|medrxiv|chemrxiv|ssrn|hal|zenodo|research square|osf preprints|techrxiv|preprints\.org|authorea|philpapers)/i;

export class OpenAlexQuotaError extends Error {
  readonly status = 429;
  readonly reason: string;

  constructor(message: string, reason = "daily_budget") {
    super(message);
    this.name = "OpenAlexQuotaError";
    this.reason = reason;
  }
}

export class OpenAlexHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "OpenAlexHttpError";
    this.status = status;
  }
}

export function normalizeDoi(raw?: string | null): string | null {
  if (!raw) return null;
  let cleaned = String(raw).trim();
  cleaned = cleaned
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .replace(/^doi:\s*/i, "")
    .replace(/[\s.,;>\]]+$/, "")
    .trim();
  const match = cleaned.match(/^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/);
  return match ? match[0].toLowerCase() : null;
}

export function extractArxivId(input: {
  doi?: string;
  url?: string;
  extra?: string;
  archiveID?: string;
}): string | null {
  const doi = normalizeDoi(input.doi);
  if (doi) {
    const arxivDoiMatch = doi.match(
      /^10\.48550\/arxiv\.([a-z\-]+\/\d{7}|\d{4}\.\d{4,5})(v\d+)?$/i,
    );
    if (arxivDoiMatch) {
      return arxivDoiMatch[1].toLowerCase();
    }
  }

  for (const field of [input.archiveID, input.url, input.extra]) {
    if (!field) continue;
    const urlMatch = field.match(
      /arxiv\.org\/(?:abs|pdf|html)\/([a-z\-]+\/\d{7}|\d{4}\.\d{4,5})(?:v\d+)?/i,
    );
    if (urlMatch) return urlMatch[1].toLowerCase();

    const extraMatch = field.match(
      /\barxiv:\s*([a-z\-]+\/\d{7}|\d{4}\.\d{4,5})(?:v\d+)?/i,
    );
    if (extraMatch) return extraMatch[1].toLowerCase();
  }

  if (input.archiveID) {
    const bareMatch = input.archiveID
      .trim()
      .match(/^([a-z\-]+\/\d{7}|\d{4}\.\d{4,5})(?:v\d+)?$/i);
    if (bareMatch) return bareMatch[1].toLowerCase();
  }

  return null;
}

function tokenizeTitle(raw?: string | null): string[] {
  if (!raw) return [];
  return stripDiacritics(raw)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);
}

export function titleSimilarity(a?: string | null, b?: string | null): number {
  const tokensA = tokenizeTitle(a);
  const tokensB = tokenizeTitle(b);
  if (tokensA.length === 0 || tokensB.length === 0) return 0;

  const normA = tokensA.join(" ");
  const normB = tokensB.join(" ");
  if (normA === normB) return 1;

  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let overlap = 0;
  for (const token of setA) {
    if (setB.has(token)) overlap++;
  }
  // Dice coefficient works reliably across short & long titles
  return (2 * overlap) / (setA.size + setB.size);
}

export function extractMainTitle(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  const match = trimmed.match(/^(.+?)\s*(?::|—|–|\s+-\s+)\s+.+$/);
  if (!match) return null;
  const mainPart = match[1].trim();
  const tokens = tokenizeTitle(mainPart);
  const compactLen = tokens.join("").length;
  if (tokens.length >= 3 || compactLen >= 15) {
    return mainPart;
  }
  return null;
}

export function buildFuzzySearchQuery(rawTitle?: string | null): string {
  if (!rawTitle) return "";
  const cleaned = stripDiacritics(rawTitle)
    // Strip trailing/inline bracketed annotations like "[Extended Abstract]" or "(Preprint)"
    .replace(
      /\s*\[(?:extended\s+abstract|preprint|technical\s+report|arxiv|short\s+paper|full\s+paper|poster|demo|oral|spotlight|workshop)[^\]]*\]/gi,
      " ",
    )
    .replace(
      /\s*\((?:extended\s+abstract|preprint|technical\s+report|arxiv|short\s+paper|full\s+paper|poster|demo)\)/gi,
      " ",
    )
    .replace(/[$\\{}[\](),"'“”‘’:;|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length < 6) return "";
  const words = cleaned.split(/\s+/).slice(0, 20);
  const query = words.join(" ").trim();
  return query.length >= 6 ? query : "";
}

function classifySourceType(
  rawType?: string | null,
  displayName?: string | null,
): VenueCategoryType {
  const t = (rawType || "").toLowerCase();
  if (displayName && REPOSITORY_NAME_RE.test(displayName.trim())) {
    return "repository";
  }
  if (t === "journal") return "journal";
  if (t === "conference") return "conference";
  if (t === "repository") return "repository";
  return "other";
}

function scoreLocation(
  loc: OpenAlexLocation,
  isPrimary: boolean,
): number {
  const src = loc.source;
  const displayName = src?.display_name || loc.raw_source_name || "";
  if (!displayName) return -100;

  const category = classifySourceType(src?.type, displayName);
  let score = 0;

  if (category === "journal" || category === "conference") {
    score += 100;
  } else if (category === "other") {
    score += 40;
  } else {
    // repository
    score -= 80;
  }

  if (loc.is_published === true) score += 30;
  if (loc.version === "publishedVersion") score += 25;
  else if (loc.version === "acceptedVersion") score += 10;
  else if (loc.version === "submittedVersion") score -= 10;

  if (src?.issn_l || (src?.issn && src.issn.length > 0)) score += 10;
  if (isPrimary) score += 15;

  return score;
}

export function selectBestVenue(work: OpenAlexWork): OpenAlexVenueResult | null {
  const candidates: Array<{ loc: OpenAlexLocation; isPrimary: boolean }> = [];
  if (work.primary_location) {
    candidates.push({ loc: work.primary_location, isPrimary: true });
  }
  for (const loc of work.locations || []) {
    if (loc && loc !== work.primary_location) {
      candidates.push({ loc, isPrimary: false });
    }
  }

  let best: { loc: OpenAlexLocation; score: number } | null = null;
  for (const cand of candidates) {
    const score = scoreLocation(cand.loc, cand.isPrimary);
    if (!best || score > best.score) {
      best = { loc: cand.loc, score };
    }
  }

  const workDoi = normalizeDoi(work.doi || work.ids?.doi) || undefined;
  const workTitle = work.title || work.display_name || undefined;
  const publicationYear = work.publication_year ?? undefined;

  if (!best || best.score < -50) {
    return {
      workId: work.id,
      workDoi,
      workTitle,
      publicationYear,
      workType: work.type || undefined,
      venueType: work.type === "preprint" ? "repository" : "other",
      issns: [],
      isPublishedVersion: false,
      isPreprintOnly: work.type === "preprint",
    };
  }

  const chosen = best.loc;
  const src = chosen.source;
  const venueName =
    src?.display_name?.trim() || chosen.raw_source_name?.trim() || undefined;
  const rawVenueName = chosen.raw_source_name?.trim() || undefined;
  const venueType = classifySourceType(src?.type, venueName);

  const issnSet = new Set<string>();
  const issnL = normalizeIssn(src?.issn_l) || undefined;
  if (issnL) issnSet.add(issnL);
  for (const raw of src?.issn || []) {
    const norm = normalizeIssn(raw);
    if (norm) issnSet.add(norm);
  }

  const isPublishedVersion =
    venueType !== "repository" &&
    (chosen.is_published === true ||
      chosen.version === "publishedVersion" ||
      work.type === "article" ||
      work.type === "conference-paper");

  const isPreprintOnly =
    venueType === "repository" ||
    (work.type === "preprint" && venueType === "other");

  return {
    workId: work.id,
    workDoi,
    workTitle,
    publicationYear,
    workType: work.type || undefined,
    venueName,
    rawVenueName,
    venueType,
    issnL,
    issns: Array.from(issnSet),
    isPublishedVersion,
    isPreprintOnly,
  };
}

function matchesFirstAuthor(
  firstAuthorLastName: string | undefined,
  authorships: OpenAlexWork["authorships"],
): boolean {
  if (!firstAuthorLastName || !authorships?.length) return false;
  const targetLast = stripDiacritics(firstAuthorLastName)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (targetLast.length < 2) return false;

  return authorships.some((a) => {
    const rawName = a.author?.display_name || a.raw_author_name || "";
    if (!rawName) return false;
    const normName = stripDiacritics(rawName)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    if (!normName) return false;

    if (targetLast.includes(" ")) {
      return ` ${normName} `.includes(` ${targetLast} `);
    }
    const tokens = normName.split(/\s+/);
    if (targetLast.length <= 3) {
      return tokens.includes(targetLast);
    }
    return tokens.includes(targetLast) || normName.includes(targetLast);
  });
}

function pickBestMatchingWork(
  works: OpenAlexWork[],
  item: ItemQueryInput,
  options: {
    requirePublishedVenue?: boolean;
    allowForwardYears?: boolean;
    fuzzy?: boolean;
  } = {},
): OpenAlexVenueResult | null {
  const isFuzzy = Boolean(options.fuzzy);
  const queryTokens = tokenizeTitle(item.title);
  const compactQuery = queryTokens.join("");
  if (queryTokens.length === 0) return null;

  // Guard: never fuzzy-match very short titles (e.g. "Transformers", "Diffusion")
  if (isFuzzy && queryTokens.length < 3 && compactQuery.length < 12) {
    return null;
  }

  const mainQueryTitle = isFuzzy ? extractMainTitle(item.title) : null;

  let bestScore = -1;
  let bestVenue: OpenAlexVenueResult | null = null;

  for (const work of works) {
    const candidateTitle = work.title || work.display_name;
    if (!candidateTitle) continue;

    if (item.year && work.publication_year) {
      const diff = work.publication_year - item.year;
      if (options.allowForwardYears) {
        if (diff < -1 || diff > 5) continue;
      } else {
        if (Math.abs(diff) > 2) continue;
      }
    }

    const tokenDice = titleSimilarity(item.title, candidateTitle);
    const hasAuthorInfo = Boolean(
      item.firstAuthorLastName &&
        item.firstAuthorLastName.trim().length >= 2 &&
        work.authorships?.length,
    );
    const authorMatched = matchesFirstAuthor(
      item.firstAuthorLastName,
      work.authorships,
    );

    let matchSim = tokenDice;

    if (!isFuzzy) {
      if (tokenDice < 0.88) continue;
    } else {
      const candTokens = tokenizeTitle(candidateTitle);
      const compactCand = candTokens.join("");
      const compactLevSim =
        compactQuery.length >= 15 && compactCand.length >= 15
          ? levenshteinSimilarity(compactQuery, compactCand)
          : 0;

      const mainCandTitle = extractMainTitle(candidateTitle);
      let mainTitleDice = 0;
      if (mainQueryTitle) {
        mainTitleDice = Math.max(
          mainTitleDice,
          titleSimilarity(mainQueryTitle, candidateTitle),
        );
      }
      if (mainCandTitle) {
        mainTitleDice = Math.max(
          mainTitleDice,
          titleSimilarity(item.title, mainCandTitle),
        );
      }
      if (mainQueryTitle && mainCandTitle) {
        mainTitleDice = Math.max(
          mainTitleDice,
          titleSimilarity(mainQueryTitle, mainCandTitle),
        );
      }

      const effectiveSim = Math.max(tokenDice, compactLevSim * 0.98);
      const passesTierF1 =
        effectiveSim >= 0.8 &&
        (!hasAuthorInfo ||
          authorMatched ||
          (effectiveSim >= 0.85 && queryTokens.length >= 4));
      const passesTierF2 =
        authorMatched &&
        (effectiveSim >= 0.68 ||
          (mainTitleDice >= 0.85 && tokenDice >= 0.55));

      if (!passesTierF1 && !passesTierF2) continue;

      matchSim = Math.min(
        1,
        Math.max(
          effectiveSim,
          mainTitleDice >= 0.85 && authorMatched
            ? (tokenDice + mainTitleDice) / 2
            : 0,
        ),
      );
    }

    const venue = selectBestVenue(work);
    if (!venue) continue;
    if (options.requirePublishedVenue && venue.isPreprintOnly) continue;

    let score = matchSim * 100;
    if (!venue.isPreprintOnly) score += 20;
    if (venue.venueType === "journal" || venue.venueType === "conference") {
      score += 15;
    }
    if (venue.isPublishedVersion) score += 10;

    if (authorMatched) {
      score += isFuzzy ? 20 : 12;
    } else if (isFuzzy && hasAuthorInfo) {
      score -= 15;
    }

    if (score > bestScore) {
      bestScore = score;
      bestVenue = {
        ...venue,
        searchMatchMode: isFuzzy ? "title-fuzzy" : "title-exact",
        titleMatchScore: Number(matchSim.toFixed(2)),
      };
    }
  }

  return bestVenue;
}

export interface OpenAlexClientOptions {
  fetcher: HttpFetcher;
  apiKey?: string;
  userAgent?: string;
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
  onProgress?: (completed: number, total: number) => void;
}

export class OpenAlexClient {
  private readonly fetcher: HttpFetcher;
  private apiKey: string;
  private readonly userAgent: string;
  private readonly maxRetries: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: OpenAlexClientOptions) {
    this.fetcher = options.fetcher;
    this.apiKey = (options.apiKey || "").trim();
    this.userAgent =
      options.userAgent ||
      "Zotero-OpenAlex-CCF/1.0.0 (https://github.com/user/zotero-openalex-ccf)";
    this.maxRetries = options.maxRetries ?? 3;
    this.sleep =
      options.sleep ||
      ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  setApiKey(apiKey: string): void {
    this.apiKey = (apiKey || "").trim();
  }

  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": this.userAgent,
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }
    return headers;
  }

  private parseHeaderLower(
    headers: Record<string, string>,
    name: string,
  ): string | undefined {
    const lower = name.toLowerCase();
    for (const [k, v] of Object.entries(headers || {})) {
      if (k.toLowerCase() === lower) return v;
    }
    return undefined;
  }

  private async requestJson(url: string): Promise<HttpResponse> {
    let lastErr: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const res = await this.fetcher(url, {
          headers: this.buildHeaders(),
          timeoutMs: 15000,
        });

        if (res.status === 429) {
          let reason = "";
          let message = "OpenAlex rate limit exceeded";
          try {
            const errJson = JSON.parse(res.body || "{}");
            reason = String(errJson.reason || "");
            if (errJson.message) message = String(errJson.message);
          } catch {
            // ignore JSON parse errors
          }

          if (
            reason === "daily_budget" ||
            /budget|used up/i.test(message)
          ) {
            throw new OpenAlexQuotaError(message, reason || "daily_budget");
          }

          if (attempt < this.maxRetries) {
            const retryAfterRaw = this.parseHeaderLower(
              res.headers,
              "Retry-After",
            );
            const retrySeconds = retryAfterRaw ? Number(retryAfterRaw) : NaN;
            const waitMs =
              Number.isFinite(retrySeconds) && retrySeconds > 0
                ? retrySeconds * 1000
                : 500 * Math.pow(2, attempt);
            await this.sleep(waitMs);
            continue;
          }
          throw new OpenAlexHttpError(429, message);
        }

        if (res.status >= 500 && attempt < this.maxRetries) {
          await this.sleep(500 * Math.pow(2, attempt));
          continue;
        }

        return res;
      } catch (err) {
        if (err instanceof OpenAlexQuotaError) {
          throw err;
        }
        lastErr = err;
        if (attempt < this.maxRetries) {
          await this.sleep(500 * Math.pow(2, attempt));
          continue;
        }
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  async checkRateLimit(): Promise<RateLimitStatus> {
    const res = await this.requestJson(`${OPENALEX_BASE_URL}/rate-limit`);
    if (res.status >= 400) {
      throw new OpenAlexHttpError(
        res.status,
        `OpenAlex /rate-limit returned HTTP ${res.status}`,
      );
    }
    const data = JSON.parse(res.body || "{}");
    const rl = data.rate_limit || data || {};
    return {
      authenticated: Boolean(this.apiKey),
      dailyBudgetUsd:
        typeof rl.daily_budget_usd === "number" ? rl.daily_budget_usd : undefined,
      dailyUsedUsd:
        typeof rl.daily_used_usd === "number" ? rl.daily_used_usd : undefined,
      dailyRemainingUsd:
        typeof rl.daily_remaining_usd === "number"
          ? rl.daily_remaining_usd
          : undefined,
      resetsAt: typeof rl.resets_at === "string" ? rl.resets_at : undefined,
      resetsInSeconds:
        typeof rl.resets_in_seconds === "number"
          ? rl.resets_in_seconds
          : undefined,
      perSecondLimit:
        typeof rl.per_second_limits?.all_requests === "number"
          ? rl.per_second_limits.all_requests
          : undefined,
    };
  }

  async fetchBySingletonDoi(doi: string): Promise<OpenAlexVenueResult | null> {
    const clean = normalizeDoi(doi);
    if (!clean) return null;
    const url = `${OPENALEX_BASE_URL}/works/https://doi.org/${encodeURIComponent(
      clean,
    )}?select=${WORK_SELECT_FIELDS}`;
    const res = await this.requestJson(url);
    if (res.status === 404) return null;
    if (res.status >= 400) {
      throw new OpenAlexHttpError(
        res.status,
        `OpenAlex singleton lookup failed with HTTP ${res.status}`,
      );
    }
    const work = JSON.parse(res.body) as OpenAlexWork;
    const venue = selectBestVenue(work);
    return venue ? { ...venue, searchMatchMode: "doi" } : null;
  }

  async fetchByBatchDois(
    dois: string[],
  ): Promise<Map<string, OpenAlexVenueResult>> {
    const resultMap = new Map<string, OpenAlexVenueResult>();
    const normalized = Array.from(
      new Set(dois.map((d) => normalizeDoi(d)).filter((d): d is string => !!d)),
    );
    if (normalized.length === 0) return resultMap;

    const CHUNK_SIZE = 50;
    for (let i = 0; i < normalized.length; i += CHUNK_SIZE) {
      const chunk = normalized.slice(i, i + CHUNK_SIZE);
      const filterExpr = chunk
        .map((d) => `https://doi.org/${encodeURIComponent(d)}`)
        .join("|");
      const url = `${OPENALEX_BASE_URL}/works?filter=doi:${filterExpr}&per_page=50&select=${WORK_SELECT_FIELDS}`;
      const res = await this.requestJson(url);
      if (res.status >= 400) {
        throw new OpenAlexHttpError(
          res.status,
          `OpenAlex batch DOI lookup failed with HTTP ${res.status}`,
        );
      }
      const data = JSON.parse(res.body) as { results?: OpenAlexWork[] };
      for (const work of data.results || []) {
        const workDoi = normalizeDoi(work.doi || work.ids?.doi);
        const venue = selectBestVenue(work);
        if (workDoi && venue) {
          resultMap.set(workDoi, { ...venue, searchMatchMode: "doi" });
        }
      }
    }
    return resultMap;
  }

  private async fetchTitleSearchWorks(
    rawTitle: string | undefined,
    excludePreprints?: boolean,
  ): Promise<OpenAlexWork[]> {
    const cleanTitle = (rawTitle || "")
      .replace(/[,:;|]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (cleanTitle.length < 6) return [];

    const filters = [`title.search:${encodeURIComponent(cleanTitle)}`];
    if (excludePreprints) {
      filters.push("type:!preprint");
    }

    const url = `${OPENALEX_BASE_URL}/works?filter=${filters.join(
      ",",
    )}&per_page=5&select=${WORK_SELECT_FIELDS}`;
    const res = await this.requestJson(url);
    if (res.status === 404) return [];
    if (res.status >= 400) {
      throw new OpenAlexHttpError(
        res.status,
        `OpenAlex title search failed with HTTP ${res.status}`,
      );
    }
    const data = JSON.parse(res.body) as { results?: OpenAlexWork[] };
    return data.results || [];
  }

  async searchByTitle(
    item: ItemQueryInput,
    options: { excludePreprints?: boolean; allowForwardYears?: boolean } = {},
  ): Promise<OpenAlexVenueResult | null> {
    const works = await this.fetchTitleSearchWorks(
      item.title,
      options.excludePreprints,
    );
    if (works.length === 0) return null;

    return pickBestMatchingWork(works, item, {
      requirePublishedVenue: options.excludePreprints,
      allowForwardYears: options.allowForwardYears,
      fuzzy: false,
    });
  }

  async searchByTitleFuzzy(
    item: ItemQueryInput,
    options: { excludePreprints?: boolean; allowForwardYears?: boolean } = {},
  ): Promise<OpenAlexVenueResult | null> {
    const fuzzyQuery = buildFuzzySearchQuery(item.title);
    if (!fuzzyQuery) return null;

    const params = [`search=${encodeURIComponent(fuzzyQuery)}`];
    if (options.excludePreprints) {
      params.push("filter=type:!preprint");
    }
    params.push("per_page=10");
    params.push(`select=${WORK_SELECT_FIELDS}`);

    const url = `${OPENALEX_BASE_URL}/works?${params.join("&")}`;
    const res = await this.requestJson(url);
    if (res.status === 404) return null;
    if (res.status >= 400) {
      throw new OpenAlexHttpError(
        res.status,
        `OpenAlex fuzzy search failed with HTTP ${res.status}`,
      );
    }
    const data = JSON.parse(res.body) as { results?: OpenAlexWork[] };
    const works = data.results || [];
    if (works.length === 0) return null;

    return pickBestMatchingWork(works, item, {
      requirePublishedVenue: options.excludePreprints,
      allowForwardYears: options.allowForwardYears,
      fuzzy: true,
    });
  }

  async searchByTitleWithFallback(
    item: ItemQueryInput,
    options: { excludePreprints?: boolean; allowForwardYears?: boolean } = {},
  ): Promise<OpenAlexVenueResult | null> {
    const exactWorks = await this.fetchTitleSearchWorks(
      item.title,
      options.excludePreprints,
    );

    if (exactWorks.length > 0) {
      const exactHit = pickBestMatchingWork(exactWorks, item, {
        requirePublishedVenue: options.excludePreprints,
        allowForwardYears: options.allowForwardYears,
        fuzzy: false,
      });
      if (exactHit) return exactHit;

      // Reuse already-fetched candidates with fuzzy scoring before issuing another HTTP request
      const reusedFuzzyHit = pickBestMatchingWork(exactWorks, item, {
        requirePublishedVenue: options.excludePreprints,
        allowForwardYears: options.allowForwardYears,
        fuzzy: true,
      });
      if (reusedFuzzyHit) return reusedFuzzyHit;
    }

    return this.searchByTitleFuzzy(item, options);
  }

  async queryItems(
    items: ItemQueryInput[],
    onProgress?: (completed: number, total: number) => void,
  ): Promise<Map<string, OpenAlexVenueResult | null>> {
    const results = new Map<string, OpenAlexVenueResult | null>();
    if (items.length === 0) return results;

    // Derive effective DOI (prefer explicit DOI, fallback to virtual arXiv DOI)
    const itemDoiMap = new Map<string, string>();
    const distinctDois: string[] = [];
    const seenDois = new Set<string>();

    for (const item of items) {
      const explicitDoi = normalizeDoi(item.doi);
      const arxivId =
        item.arxivId ||
        extractArxivId({
          doi: item.doi,
          url: item.url,
          extra: item.extra,
          archiveID: item.archiveID,
        });
      const effectiveDoi =
        explicitDoi || (arxivId ? `10.48550/arxiv.${arxivId.toLowerCase()}` : null);
      if (effectiveDoi) {
        itemDoiMap.set(item.itemKey, effectiveDoi);
        if (!seenDois.has(effectiveDoi)) {
          seenDois.add(effectiveDoi);
          distinctDois.push(effectiveDoi);
        }
      }
    }

    // Stage A: DOI lookup (singleton for 1 DOI -> $0 cost; batched OR filter for 2+)
    const doiResults = new Map<string, OpenAlexVenueResult>();
    if (distinctDois.length === 1) {
      const single = await this.fetchBySingletonDoi(distinctDois[0]);
      if (single) doiResults.set(distinctDois[0], single);
    } else if (distinctDois.length > 1) {
      const batchMap = await this.fetchByBatchDois(distinctDois);
      for (const [k, v] of batchMap.entries()) {
        doiResults.set(k, v);
      }
    }

    // Stage B & C: Resolve preprint-only works or items without DOI hits via exact -> fuzzy title search
    let completed = 0;
    for (const item of items) {
      const doi = itemDoiMap.get(item.itemKey);
      let venue = doi ? doiResults.get(doi) || null : null;

      if (!venue && item.title) {
        venue = await this.searchByTitleWithFallback(item, {
          excludePreprints: false,
        });
      }

      if (venue && venue.isPreprintOnly && item.title) {
        const published = await this.searchByTitleWithFallback(item, {
          excludePreprints: true,
          allowForwardYears: true,
        });
        if (published) {
          venue = published;
        }
      }

      results.set(item.itemKey, venue);
      completed++;
      if (onProgress) onProgress(completed, items.length);
    }

    return results;
  }
}
