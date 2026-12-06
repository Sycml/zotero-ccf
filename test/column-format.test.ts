import { describe, expect, it } from "vitest";
import {
  formatCcfTooltip,
  formatOpenAlexVenueCell,
  getBadgeVariant,
  getCcfColumnSortValue,
} from "../src/core/column-format";
import type { CachedVenueRecord } from "../src/types/openalex";

const recordA: CachedVenueRecord = {
  schemaVersion: 1,
  itemKey: "A1",
  libraryID: 1,
  updatedAt: 1000,
  source: "openalex",
  venueName: "IEEE Transactions on Pattern Analysis and Machine Intelligence",
  venueType: "journal",
  issnL: "0162-8828",
  ccfRank: "A",
  ccfAbbr: "TPAMI",
  ccfName: "IEEE Transactions on Pattern Analysis and Machine Intelligence",
  ccfType: "journal",
  ccfCategoryZh: "人工智能",
  ccfCategoryEn: "Artificial Intelligence",
  matchedBy: "issn",
};

describe("column-format", () => {
  it("produces naturally sortable rank strings A < B < C < 非CCF", () => {
    const vals = [
      getCcfColumnSortValue({ ...recordA, ccfRank: "None" }),
      getCcfColumnSortValue({ ...recordA, ccfRank: "C" }),
      getCcfColumnSortValue({ ...recordA, ccfRank: "A" }),
      getCcfColumnSortValue({ ...recordA, ccfRank: "B" }),
    ].sort((a, b) => a.localeCompare(b));

    expect(vals).toEqual(["CCF-A", "CCF-B", "CCF-C", "非CCF"]);
    expect(getCcfColumnSortValue(undefined)).toBe("");
    expect(
      getCcfColumnSortValue({ ...recordA, source: "not-found", ccfRank: "None" }),
    ).toBe("");
  });

  it("maps badge variants and formats detailed Chinese/English tooltips", () => {
    expect(getBadgeVariant("CCF-A")).toBe("a");
    expect(getBadgeVariant("CCF-B")).toBe("b");
    expect(getBadgeVariant("CCF-C")).toBe("c");
    expect(getBadgeVariant("非CCF")).toBe("none");
    expect(getBadgeVariant("")).toBe("empty");

    const zhTip = formatCcfTooltip(recordA, "zh-CN");
    expect(zhTip).toContain("CCF-A (人工智能 · 期刊)");
    expect(zhTip).toContain("ISSN-L: 0162-8828");
    expect(zhTip).toContain("ISSN 精确匹配");

    const enTip = formatCcfTooltip(recordA, "en-US");
    expect(enTip).toContain("CCF-A (Artificial Intelligence · Journal)");
    expect(enTip).toContain("ISSN exact match");
  });

  it("marks differing OpenAlex venues with ✦ prefix for easy write-back spotting", () => {
    const diff = formatOpenAlexVenueCell(recordA, "arXiv", "zh-CN");
    expect(diff.differs).toBe(true);
    expect(diff.text.startsWith("✦ ")).toBe(true);
    expect(diff.tooltip).toContain("将 OpenAlex 期刊写回文献字段");

    const same = formatOpenAlexVenueCell(
      recordA,
      "IEEE Transactions on Pattern Analysis and Machine Intelligence",
      "zh-CN",
    );
    expect(same.differs).toBe(false);
    expect(same.text).toBe(recordA.venueName);
  });
});
