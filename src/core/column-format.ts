import type { CachedVenueRecord } from "../types/openalex";

export type CCFBadgeVariant = "a" | "b" | "c" | "none" | "empty";

const MATCH_METHOD_LABELS_ZH: Record<string, string> = {
  issn: "ISSN 精确匹配",
  exact_name: "期刊/会议全称匹配",
  alias: "别名映射匹配",
  abbr: "简称匹配",
  fuzzy_name: "名称模糊匹配",
};

const MATCH_METHOD_LABELS_EN: Record<string, string> = {
  issn: "ISSN exact match",
  exact_name: "Exact venue name",
  alias: "Alias mapping",
  abbr: "Abbreviation match",
  fuzzy_name: "Fuzzy venue name match",
};

export interface CcfRankFormatOptions {
  showNonCcfLabel?: boolean;
}

export function getCcfColumnSortValue(
  record?: CachedVenueRecord,
  options: CcfRankFormatOptions = {},
): string {
  if (!record || record.source === "not-found") {
    return "";
  }
  switch (record.ccfRank) {
    case "A":
      return "A";
    case "B":
      return "B";
    case "C":
      return "C";
    case "None":
      return options.showNonCcfLabel ? "非CCF" : "";
    default:
      return "";
  }
}

const NON_CCF_KNOWN_ABBRS: Record<string, string> = {
  "conference on robot learning": "CoRL",
  "robotics science and systems": "RSS",
  "ieee robotics and automation letters": "RA-L",
  "ieee robotics automation letters": "RA-L",
  "ieee robotics and automation magazine": "RAM",
  "ieee robotics automation magazine": "RAM",
  "ieee asme transactions on mechatronics": "TMECH",
  "transactions on machine learning research": "TMLR",
  "international conference on learning representations": "ICLR",
  "international conference on artificial intelligence and statistics": "AISTATS",
  "ieee cvf winter conference on applications of computer vision": "WACV",
  "winter conference on applications of computer vision": "WACV",
  "british machine vision conference": "BMVC",
  "international conference on 3d vision": "3DV",
  "conference on machine learning and systems": "MLSys",
  "conference on language modeling": "COLM",
  "learning for dynamics and control": "L4DC",
  "conference on parsimony and learning": "CPAL",
  "international conference on automated machine learning": "AutoML",
  "autonomous robots": "AURO",
  "journal of field robotics": "JFR",
  "proceedings of the national academy of sciences": "PNAS",
  "proceedings of the national academy of sciences of the united states of america":
    "PNAS",
  "nature communications": "Nat. Commun.",
  "nature machine intelligence": "Nat. Mach. Intell.",
  "nature methods": "Nat. Methods",
  "nature biotechnology": "Nat. Biotechnol.",
  "nature electronics": "Nat. Electron.",
  "nature computational science": "Nat. Comput. Sci.",
  "science robotics": "Sci. Robot.",
  "science advances": "Sci. Adv.",
  "scientific reports": "Sci. Rep.",
  "journal of open source software": "JOSS",
  "ieee signal processing letters": "SPL",
  "ieee journal of selected topics in signal processing": "JSTSP",
  "ieee access": "IEEE Access",
  "plos one": "PLOS ONE",
  nature: "Nature",
  science: "Science",
  cell: "Cell",
  arxiv: "arXiv",
  "arxiv cornell university": "arXiv",
  corr: "arXiv",
  biorxiv: "bioRxiv",
  "biorxiv cold spring harbor laboratory": "bioRxiv",
  medrxiv: "medRxiv",
  chemrxiv: "ChemRxiv",
  "ssrn electronic journal": "SSRN",
  ssrn: "SSRN",
  openreview: "OpenReview",
  zenodo: "Zenodo",
};

const IGNORED_PAREN_TOKENS = new Set([
  "online",
  "print",
  "usa",
  "uk",
  "oral",
  "poster",
  "spotlight",
  "highlight",
  "findings",
  "demo",
  "short",
  "full",
  "paper",
  "preprint",
  "ieee",
  "acm",
  "springer",
  "elsevier",
  "wiley",
  "mdpi",
  "frontiers",
  "nature",
  "mit",
  "new york",
  "london",
  "berlin",
  "basel",
]);

const ISO4_WORD_MAP: Record<string, string> = {
  international: "Int.",
  journal: "J.",
  conference: "Conf.",
  proceedings: "Proc.",
  transactions: "Trans.",
  symposium: "Symp.",
  letters: "Lett.",
  workshop: "Worksh.",
  communications: "Commun.",
  communication: "Commun.",
  computing: "Comput.",
  computer: "Comput.",
  computers: "Comput.",
  computational: "Comput.",
  engineering: "Eng.",
  intelligence: "Intell.",
  intelligent: "Intell.",
  machine: "Mach.",
  learning: "Learn.",
  robotics: "Robot.",
  robot: "Robot.",
  automation: "Autom.",
  autonomous: "Auton.",
  systems: "Syst.",
  system: "Syst.",
  information: "Inf.",
  informatics: "Inform.",
  science: "Sci.",
  sciences: "Sci.",
  scientific: "Sci.",
  technology: "Technol.",
  technologies: "Technol.",
  processing: "Process.",
  recognition: "Recognit.",
  vision: "Vis.",
  networks: "Netw.",
  network: "Netw.",
  networking: "Netw.",
  security: "Secur.",
  software: "Softw.",
  management: "Manag.",
  research: "Res.",
  applications: "Appl.",
  application: "Appl.",
  applied: "Appl.",
  analysis: "Anal.",
  design: "Des.",
  review: "Rev.",
  reviews: "Rev.",
  society: "Soc.",
  association: "Assoc.",
  artificial: "Artif.",
  natural: "Nat.",
  language: "Lang.",
  medical: "Med.",
  biomedical: "Biomed.",
  imaging: "Imag.",
  electronic: "Electron.",
  electronics: "Electron.",
  magazine: "Mag.",
  annual: "Annu.",
  meeting: "Meet.",
  european: "Eur.",
  american: "Am.",
  national: "Natl.",
  academy: "Acad.",
  vehicles: "Veh.",
  vehicular: "Veh.",
  multimedia: "Multimed.",
  graphics: "Graph.",
  distributed: "Distrib.",
  knowledge: "Knowl.",
  mining: "Min.",
  statistical: "Stat.",
  statistics: "Stat.",
  optimization: "Optim.",
  theoretical: "Theor.",
  foundations: "Found.",
  digital: "Digit.",
  wireless: "Wirel.",
  mobile: "Mob.",
  embedded: "Embed.",
  hardware: "Hardw.",
  architecture: "Archit.",
};

const STOP_WORDS = new Set([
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

function normalizeLookupKey(raw: string): string {
  return raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function stripProceedingsNoise(raw: string): string {
  return raw
    .replace(/\s*\/\s*proceedings\b.*$/i, "")
    .replace(/^proceedings\s+of\s+(?:the\s+)?/i, "")
    .replace(/^(?:19|20)\d{2}\s+/, "")
    .replace(/^\d+(?:st|nd|rd|th)\s+/i, "")
    .replace(/\s+\((?:19|20)\d{2}\)\s*$/, "")
    .trim();
}

function extractParenthesizedAbbr(raw: string): string | null {
  const regex = /\(([A-Za-z0-9][A-Za-z0-9&+\-/]{1,14})(?:\s*(?:'\d{2}|(?:19|20)\d{2}))?\)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    const token = match[1].trim();
    const lower = token.toLowerCase();
    if (IGNORED_PAREN_TOKENS.has(lower)) continue;
    if (/^\d+$/.test(token)) continue;
    const upperCount = (token.match(/[A-Z]/g) || []).length;
    if (upperCount >= 2 || (upperCount >= 1 && /\d/.test(token))) {
      return token;
    }
  }
  return null;
}

export function deriveVenueAbbr(
  venueName?: string,
  rawVenueName?: string,
): string {
  const trimmed = (venueName || "").trim();
  if (!trimmed) return "";

  const directKey = normalizeLookupKey(trimmed);
  if (NON_CCF_KNOWN_ABBRS[directKey]) {
    return NON_CCF_KNOWN_ABBRS[directKey];
  }

  if (/^arxiv\b/i.test(trimmed)) return "arXiv";
  if (/^biorxiv\b/i.test(trimmed)) return "bioRxiv";
  if (/^medrxiv\b/i.test(trimmed)) return "medRxiv";
  if (/^chemrxiv\b/i.test(trimmed)) return "ChemRxiv";
  if (/^ssrn\b/i.test(trimmed)) return "SSRN";

  // Leading conference/acronym workshop form, e.g. "CVPR 2026 Workshop on Embodied AI" -> "CVPR Workshop"
  const workshopMatch = trimmed.match(
    /^([A-Za-z0-9][A-Za-z0-9&+\-]{1,14})(?:\s+(?:19|20)\d{2})?\s+Workshop\b/i,
  );
  if (workshopMatch && /[A-Z]/.test(workshopMatch[1])) {
    return `${workshopMatch[1]} Workshop`;
  }

  // Explicit abbreviation in parentheses, e.g. "Conference on Robot Learning (CoRL)"
  const parenAbbr =
    extractParenthesizedAbbr(trimmed) ||
    (rawVenueName ? extractParenthesizedAbbr(rawVenueName) : null);
  if (parenAbbr) {
    return parenAbbr;
  }

  // Year-suffixed short venue/acronym, e.g. "CoRL 2026" -> "CoRL", "IEEE S&P 2026" -> "IEEE S&P"
  const yearSuffixed = trimmed.match(
    /^([A-Za-z0-9][A-Za-z0-9&+\-]{1,14}(?:\s+[A-Za-z0-9&+\-]{1,10})?)\s*(?:'\d{2}|(?:19|20)\d{2})$/,
  );
  if (
    yearSuffixed &&
    /[A-Z]/.test(yearSuffixed[1]) &&
    yearSuffixed[1].length <= 16
  ) {
    return yearSuffixed[1].trim();
  }

  // Clean proceedings/year/ordinal noise and re-check curated map
  const cleaned = stripProceedingsNoise(trimmed);
  const cleanedKey = normalizeLookupKey(cleaned);
  if (NON_CCF_KNOWN_ABBRS[cleanedKey]) {
    return NON_CCF_KNOWN_ABBRS[cleanedKey];
  }

  const withoutTrailingParen = cleaned.replace(/\s*\([^)]*\)\s*$/, "").trim();
  const baseName = withoutTrailingParen || cleaned;
  if (baseName.length <= 18) {
    return baseName;
  }

  // ISO-4 style word shortening for arbitrary long non-CCF titles
  const mainTitle = baseName.split(/\s*[:—–-]\s+/)[0].trim() || baseName;
  const words = mainTitle.split(/\s+/).filter(Boolean);
  const abbreviatedWords: string[] = [];
  for (const word of words) {
    const bare = word.replace(/^[("'[]+|[)"'\],.;:]+$/g, "");
    if (!bare) continue;
    const lower = bare.toLowerCase();
    if (STOP_WORDS.has(lower) || bare === "&") continue;
    if (/^(19|20)\d{2}$/.test(bare)) continue;
    abbreviatedWords.push(ISO4_WORD_MAP[lower] || bare);
  }

  const shortened = abbreviatedWords.join(" ").trim();
  if (!shortened) return baseName;
  return shortened.length <= 28
    ? shortened
    : `${shortened.slice(0, 27).trimEnd()}…`;
}

export function getCcfAbbrColumnValue(record?: CachedVenueRecord): string {
  if (!record || record.source === "not-found") {
    return "";
  }
  if (record.ccfRank !== "None") {
    const abbr = (record.ccfAbbr || "").trim();
    if (abbr) {
      return abbr;
    }
    return (record.ccfName || "").trim();
  }
  return deriveVenueAbbr(record.venueName, record.rawVenueName);
}

export function getBadgeVariant(cellValue: string): CCFBadgeVariant {
  switch (cellValue) {
    case "A":
    case "CCF-A":
      return "a";
    case "B":
    case "CCF-B":
      return "b";
    case "C":
    case "CCF-C":
      return "c";
    case "非CCF":
      return "none";
    default:
      return "empty";
  }
}

export function formatCcfTooltip(
  record?: CachedVenueRecord,
  locale = "zh-CN",
): string {
  if (!record) return "";
  const isZh = locale.toLowerCase().startsWith("zh");

  if (record.source === "not-found") {
    return isZh
      ? "OpenAlex 未检索到该文献的发表来源"
      : "No publication venue found in OpenAlex";
  }

  const lines: string[] = [];

  if (record.ccfRank !== "None") {
    const typeLabel = isZh
      ? record.ccfType === "conference"
        ? "会议"
        : "期刊"
      : record.ccfType === "conference"
        ? "Conference"
        : "Journal";
    const category = isZh ? record.ccfCategoryZh : record.ccfCategoryEn;
    const rankLine = category
      ? `CCF-${record.ccfRank} (${category} · ${typeLabel})`
      : `CCF-${record.ccfRank} (${typeLabel})`;
    lines.push(rankLine);
    if (record.ccfAbbr || record.ccfName) {
      const ccfTitle = record.ccfAbbr
        ? `${record.ccfAbbr} — ${record.ccfName || ""}`
        : record.ccfName || "";
      if (ccfTitle) {
        lines.push(isZh ? `CCF 目录条目: ${ccfTitle}` : `CCF Entry: ${ccfTitle}`);
      }
    }
  } else {
    lines.push(
      isZh
        ? "非 CCF 2026 目录收录刊物"
        : "Not listed in CCF 2026 catalog",
    );
  }

  if (record.venueName) {
    const prefix =
      record.source === "local-fallback"
        ? isZh
          ? "本地元数据来源"
          : "Local Metadata Venue"
        : record.source === "arxiv-comment"
          ? isZh
            ? "arXiv 备注来源"
            : "arXiv Comment Venue"
          : isZh
            ? "OpenAlex 来源"
            : "OpenAlex Venue";
    lines.push(`${prefix}: ${record.venueName}`);
  }

  if (record.issnL) {
    lines.push(`ISSN-L: ${record.issnL}`);
  }

  if (record.matchedBy) {
    const methodLabel = isZh
      ? MATCH_METHOD_LABELS_ZH[record.matchedBy] || record.matchedBy
      : MATCH_METHOD_LABELS_EN[record.matchedBy] || record.matchedBy;
    const simSuffix =
      record.matchedBy === "fuzzy_name" &&
      typeof record.ccfMatchSimilarity === "number"
        ? isZh
          ? ` (相似度 ${Math.round(record.ccfMatchSimilarity * 100)}%)`
          : ` (${Math.round(record.ccfMatchSimilarity * 100)}% similarity)`
        : "";
    lines.push(
      isZh
        ? `匹配方式: ${methodLabel}${simSuffix}`
        : `Matched by: ${methodLabel}${simSuffix}`,
    );
  }

  if (record.searchMatchMode === "title-fuzzy") {
    const scoreSuffix =
      typeof record.titleMatchScore === "number"
        ? isZh
          ? ` (相似度 ${Math.round(record.titleMatchScore * 100)}%)`
          : ` (${Math.round(record.titleMatchScore * 100)}% similarity)`
        : "";
    lines.push(
      isZh
        ? `OpenAlex 检索方式: 标题模糊匹配${scoreSuffix}`
        : `OpenAlex Retrieval: Fuzzy title match${scoreSuffix}`,
    );
  }

  if (record.arxivComment) {
    const commentPreview =
      record.arxivComment.length > 160
        ? `${record.arxivComment.slice(0, 157)}...`
        : record.arxivComment;
    lines.push(`arXiv Comments: ${commentPreview}`);
  }

  if (record.arxivJournalRef) {
    lines.push(`arXiv Journal-ref: ${record.arxivJournalRef}`);
  }

  return lines.join("\n");
}

function normalizeCompare(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function formatOpenAlexVenueCell(
  record: CachedVenueRecord | undefined,
  localVenue: string,
  locale = "zh-CN",
): { text: string; differs: boolean; tooltip: string } {
  if (
    !record ||
    (record.source !== "openalex" && record.source !== "arxiv-comment") ||
    !record.venueName
  ) {
    return { text: "", differs: false, tooltip: "" };
  }
  const isZh = locale.toLowerCase().startsWith("zh");
  const normOa = normalizeCompare(record.venueName);
  const normLocal = normalizeCompare(localVenue);
  const differs =
    record.venueType !== "repository" &&
    Boolean(normOa) &&
    normOa !== normLocal;

  const text = differs ? `✦ ${record.venueName}` : record.venueName;
  if (record.source === "arxiv-comment") {
    const commentLine = record.arxivComment
      ? `\n${isZh ? "原备注" : "Comment"}: ${record.arxivComment}`
      : "";
    const diffHint = differs
      ? isZh
        ? `\nZotero 当前来源: ${localVenue || "(空)"}\n提示: 可右键“将识别的期刊/会议写回文献字段”`
        : `\nCurrent Zotero Venue: ${localVenue || "(empty)"}\nTip: Right-click to write back to item`
      : "";
    return {
      text,
      differs,
      tooltip: `${
        isZh ? "arXiv 备注来源" : "arXiv Comment Venue"
      }: ${record.venueName}${commentLine}${diffHint}`,
    };
  }

  const fuzzyRetrievalLine =
    record.searchMatchMode === "title-fuzzy"
      ? `\n${
          isZh ? "检索方式: 标题模糊匹配" : "Retrieval: Fuzzy title match"
        }${
          typeof record.titleMatchScore === "number"
            ? isZh
              ? ` (相似度 ${Math.round(record.titleMatchScore * 100)}%)`
              : ` (${Math.round(record.titleMatchScore * 100)}%)`
            : ""
        }`
      : "";

  const tooltip = differs
    ? isZh
      ? `OpenAlex 正式来源: ${record.venueName}${fuzzyRetrievalLine}\nZotero 当前来源: ${localVenue || "(空)"}\n提示: 可右键“将识别的期刊/会议写回文献字段”`
      : `OpenAlex Venue: ${record.venueName}${fuzzyRetrievalLine}\nCurrent Zotero Venue: ${localVenue || "(empty)"}\nTip: Right-click to write back to item`
    : `${record.venueName}${fuzzyRetrievalLine}`;

  return { text, differs, tooltip };
}
