import type { CachedVenueRecord } from "../types/openalex";

export type CCFBadgeVariant = "a" | "b" | "c" | "none" | "empty";

const MATCH_METHOD_LABELS_ZH: Record<string, string> = {
  issn: "ISSN 精确匹配",
  exact_name: "期刊/会议全称匹配",
  alias: "别名映射匹配",
  abbr: "简称匹配",
};

const MATCH_METHOD_LABELS_EN: Record<string, string> = {
  issn: "ISSN exact match",
  exact_name: "Exact venue name",
  alias: "Alias mapping",
  abbr: "Abbreviation match",
};

export function getCcfColumnSortValue(record?: CachedVenueRecord): string {
  if (!record || record.source === "not-found") {
    return "";
  }
  switch (record.ccfRank) {
    case "A":
      return "CCF-A";
    case "B":
      return "CCF-B";
    case "C":
      return "CCF-C";
    case "None":
      return "非CCF";
    default:
      return "";
  }
}

export function getCcfAbbrColumnValue(record?: CachedVenueRecord): string {
  if (!record || record.source === "not-found" || record.ccfRank === "None") {
    return "";
  }
  const abbr = (record.ccfAbbr || "").trim();
  if (abbr) {
    return abbr;
  }
  return (record.ccfName || "").trim();
}

export function getBadgeVariant(cellValue: string): CCFBadgeVariant {
  switch (cellValue) {
    case "CCF-A":
      return "a";
    case "CCF-B":
      return "b";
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
    lines.push(isZh ? `匹配方式: ${methodLabel}` : `Matched by: ${methodLabel}`);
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

  const tooltip = differs
    ? isZh
      ? `OpenAlex 正式来源: ${record.venueName}\nZotero 当前来源: ${localVenue || "(空)"}\n提示: 可右键“将识别的期刊/会议写回文献字段”`
      : `OpenAlex Venue: ${record.venueName}\nCurrent Zotero Venue: ${localVenue || "(empty)"}\nTip: Right-click to write back to item`
    : record.venueName;

  return { text, differs, tooltip };
}
