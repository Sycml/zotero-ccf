import { describe, expect, it } from "vitest";
import {
  deriveVenueAbbr,
  formatCcfTooltip,
  formatOpenAlexVenueCell,
  getBadgeVariant,
  getCcfAbbrColumnValue,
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
  it("produces naturally sortable rank strings A < B < C < 非CCF and hides non-CCF by default", () => {
    expect(getCcfColumnSortValue({ ...recordA, ccfRank: "None" })).toBe("");

    const vals = [
      getCcfColumnSortValue(
        { ...recordA, ccfRank: "None" },
        { showNonCcfLabel: true },
      ),
      getCcfColumnSortValue({ ...recordA, ccfRank: "C" }),
      getCcfColumnSortValue({ ...recordA, ccfRank: "A" }),
      getCcfColumnSortValue({ ...recordA, ccfRank: "B" }),
    ].sort((a, b) => a.localeCompare(b));

    expect(vals).toEqual(["A", "B", "C", "非CCF"]);
    expect(getCcfColumnSortValue(undefined)).toBe("");
    expect(
      getCcfColumnSortValue(
        { ...recordA, source: "not-found", ccfRank: "None" },
        { showNonCcfLabel: true },
      ),
    ).toBe("");
  });

  it("maps badge variants and formats detailed Chinese/English tooltips", () => {
    expect(getBadgeVariant("A")).toBe("a");
    expect(getBadgeVariant("B")).toBe("b");
    expect(getBadgeVariant("C")).toBe("c");
    expect(getBadgeVariant("CCF-A")).toBe("a");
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
    expect(diff.tooltip).toContain("将识别的期刊/会议写回文献字段");

    const same = formatOpenAlexVenueCell(
      recordA,
      "IEEE Transactions on Pattern Analysis and Machine Intelligence",
      "zh-CN",
    );
    expect(same.differs).toBe(false);
    expect(same.text).toBe(recordA.venueName);
  });

  it("formats arxiv-comment venues with ✦ prefix and raw comment/journal-ref tooltips", () => {
    const arxivRecord: CachedVenueRecord = {
      schemaVersion: 1,
      itemKey: "X9",
      libraryID: 1,
      updatedAt: 2000,
      source: "arxiv-comment",
      arxivId: "2601.00001",
      arxivComment: "Accepted at CoRL 2026.",
      arxivJournalRef: "CoRL 2026",
      venueName: "CoRL 2026",
      venueType: "conference",
      ccfRank: "None",
    };

    const cell = formatOpenAlexVenueCell(arxivRecord, "arXiv", "zh-CN");
    expect(cell.differs).toBe(true);
    expect(cell.text).toBe("✦ CoRL 2026");
    expect(cell.tooltip).toContain("arXiv 备注来源: CoRL 2026");
    expect(cell.tooltip).toContain("原备注: Accepted at CoRL 2026.");
    expect(cell.tooltip).toContain("将识别的期刊/会议写回文献字段");

    const tipEn = formatCcfTooltip(arxivRecord, "en-US");
    expect(tipEn).toContain("arXiv Comment Venue: CoRL 2026");
    expect(tipEn).toContain("arXiv Comments: Accepted at CoRL 2026.");
    expect(tipEn).toContain("arXiv Journal-ref: CoRL 2026");
  });

  it("formats CCF abbreviation column for both CCF and non-CCF venues", () => {
    expect(getCcfAbbrColumnValue(recordA)).toBe("TPAMI");
    expect(
      getCcfAbbrColumnValue({
        ...recordA,
        ccfRank: "B",
        ccfAbbr: "",
        ccfName: "World Wide Web",
      }),
    ).toBe("World Wide Web");
    expect(
      getCcfAbbrColumnValue({
        ...recordA,
        source: "arxiv-comment",
        venueName: "CoRL 2026",
        ccfRank: "None",
        ccfAbbr: undefined,
        ccfName: undefined,
      }),
    ).toBe("CoRL");
    expect(
      getCcfAbbrColumnValue({
        ...recordA,
        source: "openalex",
        venueName: "Nature",
        ccfRank: "None",
        ccfAbbr: undefined,
        ccfName: undefined,
      }),
    ).toBe("Nature");
    expect(
      getCcfAbbrColumnValue({
        ...recordA,
        source: "openalex",
        venueName: "arXiv (Cornell University)",
        venueType: "repository",
        ccfRank: "None",
        ccfAbbr: undefined,
        ccfName: undefined,
      }),
    ).toBe("arXiv");
    expect(
      getCcfAbbrColumnValue({
        ...recordA,
        source: "not-found",
        ccfRank: "None",
      }),
    ).toBe("");
    expect(getCcfAbbrColumnValue(undefined)).toBe("");
  });

  it("derives concise abbreviations for non-CCF venues, workshops, and long titles", () => {
    expect(deriveVenueAbbr("Conference on Robot Learning")).toBe("CoRL");
    expect(
      deriveVenueAbbr("Proceedings of the 7th Conference on Robot Learning"),
    ).toBe("CoRL");
    expect(deriveVenueAbbr("IEEE Robotics and Automation Letters")).toBe("RA-L");
    expect(deriveVenueAbbr("Transactions on Machine Learning Research")).toBe(
      "TMLR",
    );
    expect(deriveVenueAbbr("Nature Communications")).toBe("Nat. Commun.");
    expect(deriveVenueAbbr("CVPR 2026 Workshop on Embodied AI")).toBe(
      "CVPR Workshop",
    );
    expect(deriveVenueAbbr("Symposium on Embodied Agents (SEA 2026)")).toBe(
      "SEA",
    );
    expect(deriveVenueAbbr("IEEE Transactions on Intelligent Vehicles")).toBe(
      "IEEE Trans. Intell. Veh.",
    );
    expect(deriveVenueAbbr("IEEE Access")).toBe("IEEE Access");
    expect(deriveVenueAbbr("")).toBe("");
  });

  it("annotates fuzzy CCF matching and fuzzy OpenAlex title retrieval in Chinese and English tooltips", () => {
    const fuzzyRecord: CachedVenueRecord = {
      ...recordA,
      matchedBy: "fuzzy_name",
      ccfMatchSimilarity: 0.94,
      searchMatchMode: "title-fuzzy",
      titleMatchScore: 0.82,
    };

    const zhTip = formatCcfTooltip(fuzzyRecord, "zh-CN");
    expect(zhTip).toContain("匹配方式: 名称模糊匹配 (相似度 94%)");
    expect(zhTip).toContain("OpenAlex 检索方式: 标题模糊匹配 (相似度 82%)");

    const enTip = formatCcfTooltip(fuzzyRecord, "en-US");
    expect(enTip).toContain(
      "Matched by: Fuzzy venue name match (94% similarity)",
    );
    expect(enTip).toContain(
      "OpenAlex Retrieval: Fuzzy title match (82% similarity)",
    );

    const venueCellZh = formatOpenAlexVenueCell(fuzzyRecord, "arXiv", "zh-CN");
    expect(venueCellZh.tooltip).toContain("检索方式: 标题模糊匹配 (相似度 82%)");

    const venueCellEn = formatOpenAlexVenueCell(
      fuzzyRecord,
      fuzzyRecord.venueName || "",
      "en-US",
    );
    expect(venueCellEn.tooltip).toContain("Retrieval: Fuzzy title match (82%)");
  });
});
