import type { HttpFetcher, HttpResponse } from "../types/openalex";

export const ARXIV_API_URL = "https://export.arxiv.org/api/query";

export interface ArxivMetadata {
  arxivId: string;
  comment?: string;
  journalRef?: string;
  title?: string;
}

export interface ParsedArxivVenue {
  venueName: string;
  rawText: string;
  venueType: "conference" | "journal";
  sourceField: "journal_ref" | "comment";
  isWorkshop: boolean;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_m, dec) =>
      String.fromCodePoint(parseInt(dec, 10)),
    );
}

function cleanXmlText(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = decodeXmlEntities(raw).replace(/\s+/g, " ").trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

export function normalizeArxivId(raw?: string | null): string | null {
  if (!raw) return null;
  const match = String(raw)
    .trim()
    .match(/([a-z\-]+\/\d{7}|\d{4}\.\d{4,5})(?:v\d+)?$/i);
  return match ? match[1].toLowerCase() : null;
}

export function parseArxivAtomXml(xml: string): Map<string, ArxivMetadata> {
  const map = new Map<string, ArxivMetadata>();
  if (!xml) return map;

  const entryRegex = /<entry>([\s\S]*?)<\/entry>/gi;
  let entryMatch: RegExpExecArray | null;
  while ((entryMatch = entryRegex.exec(xml)) !== null) {
    const block = entryMatch[1];
    const idMatch = block.match(/<id[^>]*>([\s\S]*?)<\/id>/i);
    const idUrl = cleanXmlText(idMatch?.[1]);
    const absMatch = idUrl?.match(
      /arxiv\.org\/abs\/([a-z\-]+\/\d{7}|\d{4}\.\d{4,5})(?:v\d+)?/i,
    );
    const arxivId = absMatch ? absMatch[1].toLowerCase() : null;
    if (!arxivId) continue;

    const commentMatch = block.match(
      /<arxiv:comment[^>]*>([\s\S]*?)<\/arxiv:comment>/i,
    );
    const journalRefMatch = block.match(
      /<arxiv:journal_ref[^>]*>([\s\S]*?)<\/arxiv:journal_ref>/i,
    );
    const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);

    map.set(arxivId, {
      arxivId,
      comment: cleanXmlText(commentMatch?.[1]),
      journalRef: cleanXmlText(journalRefMatch?.[1]),
      title: cleanXmlText(titleMatch?.[1]),
    });
  }

  return map;
}

const NEGATIVE_STATUS_RE =
  /\b(submitted|under\s+review|in\s+review|under\s+submission|in\s+submission|rejected|withdrawn|work\s+in\s+progress|not\s+accepted|preprint\s+only|manuscript\s+submitted)\b/i;

const ACCEPTANCE_PATTERNS: RegExp[] = [
  /(?:accepted|to\s+appear|will\s+appear|appears|appearing|published(?:\s+as\s+a\s+(?:conference|journal)\s+paper)?|presented|camera[- ]ready(?:\s+version)?|oral(?:\s+presentation)?|spotlight(?:\s+presentation)?|poster(?:\s+presentation)?|best\s+paper(?:\s+award)?)\s+(?:at|to|by|in|for(?:\s+publication\s+in|\s+presentation\s+at)?|into|of)\s+([^;.\n]+)/i,
  /(?:in\s+)?(proceedings\s+of\s+(?:the\s+)?[^;.\n]+)/i,
  /(?:^|[,;.\s])([A-Za-z][A-Za-z0-9/&+\-\s]{1,40}\s+(?:19|20)\d{2})\s+(?:camera[- ]ready|oral|spotlight|poster|highlight|accepted|paper|main\s+track|findings)\b/i,
  /^([A-Z][A-Za-z0-9&+\-]{1,18}(?:\s+[A-Z][A-Za-z0-9&+\-]{1,18}){0,3}\s+(?:19|20)\d{2})(?:\s*(?:\([^)]+\)|oral|spotlight|poster|highlight|findings|main\s+track))?$/,
];

function inferVenueType(
  venueName: string,
  sourceField: "journal_ref" | "comment",
): "conference" | "journal" {
  const lower = venueName.toLowerCase();
  if (
    /\b(conference|symposium|workshop|proceedings|proc\.?|colloquium)\b/i.test(
      lower,
    )
  ) {
    return "conference";
  }
  if (
    /\b(transactions|trans\.?|journal|letters|magazine|review|computing|tpami|jmlr|tmlr|ijcv|tacl|tkde|tocs|tifs|tdsc)\b/i.test(
      lower,
    )
  ) {
    return "journal";
  }
  return sourceField === "journal_ref" ? "journal" : "conference";
}

function cleanExtractedVenue(raw: string): string {
  let out = raw.trim();
  // Strip trailing page/figure counts and presentation annotations
  out = out
    .replace(
      /,?\s+\b\d+\s+pages?\b.*$/i,
      "",
    )
    .replace(
      /,?\s+\b\d+\s+figures?\b.*$/i,
      "",
    )
    .replace(
      /\s*,?\s*\bas\s+(?:an?\s+)?(?:oral|spotlight|poster|highlight|full\s+paper|short\s+paper).*$/i,
      "",
    )
    .replace(/\s*,?\s*\bwith\s+code\b.*$/i, "")
    .replace(
      /\s*\((?:oral|spotlight|poster|highlight|findings|main\s+track|camera[- ]ready|to\s+appear|accepted(?:\s+paper)?)(?:\s+presentation)?\)\s*$/i,
      "",
    )
    .replace(/\s+(?:camera[- ]ready|oral|spotlight|poster|highlight)\s*$/i, "")
    .replace(/^the\s+(?=[A-Z0-9]{2,}\b)/, "")
    .replace(/[.,;:\s]+$/, "")
    .trim();
  return out;
}

function cleanJournalRefVenue(raw: string): string {
  let out = raw.trim();
  out = out
    .replace(/,?\s*\b(?:vol\.?|volume)\s*\d+.*$/i, "")
    .replace(/,?\s*\b(?:pp\.?|pages?)\s*\d+.*$/i, "")
    .replace(/\s+\d+(?:\(\d+\))?:\s*\d+.*$/, "")
    .replace(/[.,;:\s]+$/, "")
    .trim();
  return out;
}

function isGarbageVenue(candidate: string): boolean {
  if (!candidate || candidate.length < 3) return true;
  if (/^\d+$/.test(candidate)) return true;
  if (/^(arxiv|corr|preprint|github|code|project)$/i.test(candidate)) {
    return true;
  }
  if (/^\d+\s+(pages?|figures?|tables?)\b/i.test(candidate)) return true;
  return false;
}

export function parseArxivVenueFromMetadata(meta: {
  comment?: string;
  journalRef?: string;
}): ParsedArxivVenue | null {
  if (meta.journalRef) {
    const jref = meta.journalRef.trim();
    if (jref && !/^(arxiv|corr)\b/i.test(jref)) {
      const cleaned = cleanJournalRefVenue(jref);
      if (!isGarbageVenue(cleaned)) {
        const isWorkshop = /\bworkshop\b/i.test(jref);
        return {
          venueName: cleaned,
          rawText: jref,
          venueType: inferVenueType(cleaned, "journal_ref"),
          sourceField: "journal_ref",
          isWorkshop,
        };
      }
    }
  }

  if (!meta.comment) return null;

  // Mask URLs without deleting delimiters like `;` or `,`
  const sanitizedComment = meta.comment
    .replace(/https?:\/\/[^\s;,)>\]]+/gi, " ")
    .replace(
      /\b(?:code|project(?:\s+page)?|website|homepage|github|demo|dataset|weights|video)\s*:\s*(?:available\s+at\s+)?/gi,
      " ",
    );

  const clauses = sanitizedComment
    .split(/(?:\.\s+|;\s*|\s*\|\s*|[\r\n]+)/)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);

  for (const clause of clauses) {
    if (NEGATIVE_STATUS_RE.test(clause)) continue;

    for (const pattern of ACCEPTANCE_PATTERNS) {
      const match = clause.match(pattern);
      if (!match || !match[1]) continue;

      const candidate = cleanExtractedVenue(match[1]);
      if (isGarbageVenue(candidate)) continue;

      const isWorkshop =
        /\bworkshop\b/i.test(candidate) || /\bworkshop\b/i.test(clause);

      return {
        venueName: candidate,
        rawText: meta.comment.trim(),
        venueType: inferVenueType(candidate, "comment"),
        sourceField: "comment",
        isWorkshop,
      };
    }
  }

  return null;
}

export interface ArxivClientOptions {
  fetcher: HttpFetcher;
  userAgent?: string;
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
}

export class ArxivClient {
  private readonly fetcher: HttpFetcher;
  private readonly userAgent: string;
  private readonly maxRetries: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: ArxivClientOptions) {
    this.fetcher = options.fetcher;
    this.userAgent =
      options.userAgent ||
      "Zotero-OpenAlex-CCF/1.1.0 (https://github.com/Sycml/zotero-ccf)";
    this.maxRetries = options.maxRetries ?? 2;
    this.sleep =
      options.sleep ||
      ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  private async fetchAtom(url: string): Promise<HttpResponse> {
    let lastErr: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const res = await this.fetcher(url, {
          headers: {
            Accept: "application/atom+xml, application/xml, text/xml",
            "User-Agent": this.userAgent,
          },
          timeoutMs: 15000,
        });
        if (
          (res.status === 429 || res.status >= 500) &&
          attempt < this.maxRetries
        ) {
          await this.sleep(600 * Math.pow(2, attempt));
          continue;
        }
        return res;
      } catch (err) {
        lastErr = err;
        if (attempt < this.maxRetries) {
          await this.sleep(600 * Math.pow(2, attempt));
          continue;
        }
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  async fetchByArxivIds(
    arxivIds: string[],
  ): Promise<Map<string, ArxivMetadata>> {
    const results = new Map<string, ArxivMetadata>();
    const normalized = Array.from(
      new Set(
        arxivIds
          .map((id) => normalizeArxivId(id))
          .filter((id): id is string => Boolean(id)),
      ),
    );
    if (normalized.length === 0) return results;

    const CHUNK_SIZE = 25;
    for (let i = 0; i < normalized.length; i += CHUNK_SIZE) {
      const chunk = normalized.slice(i, i + CHUNK_SIZE);
      const url = `${ARXIV_API_URL}?id_list=${chunk
        .map((id) => encodeURIComponent(id))
        .join(",")}&max_results=${chunk.length}`;
      const res = await this.fetchAtom(url);
      if (res.status >= 400) continue;

      const parsed = parseArxivAtomXml(res.body);
      for (const [k, v] of parsed.entries()) {
        results.set(k, v);
      }
    }

    return results;
  }
}
