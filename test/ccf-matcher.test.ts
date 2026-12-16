import { describe, expect, it } from "vitest";
import ccfCatalogRaw from "../src/data/ccf-2026.json";
import venueAliasesRaw from "../src/data/venue-aliases.json";
import { CCFMatcher, normalizeIssn } from "../src/core/ccf-matcher";
import type { CCFCatalog, VenueAliasFile } from "../src/types/ccf";

const matcher = new CCFMatcher(
  ccfCatalogRaw as unknown as CCFCatalog,
  venueAliasesRaw as unknown as VenueAliasFile,
);

describe("CCFMatcher", () => {
  it("normalizes ISSNs reliably", () => {
    expect(normalizeIssn("1386145x")).toBe("1386-145X");
    expect(normalizeIssn("0162-8828")).toBe("0162-8828");
    expect(normalizeIssn("invalid")).toBeNull();
  });

  it("L1: matches journals accurately by ISSN", () => {
    const tpami = matcher.match({ issns: ["0162-8828"] });
    expect(tpami.rank).toBe("A");
    expect(tpami.entry?.abbr).toBe("TPAMI");
    expect(tpami.matchedBy).toBe("issn");
    expect(tpami.confidence).toBe("high");

    const wwwJournal = matcher.match({ issns: ["1386145x"] });
    expect(wwwJournal.rank).toBe("B");
    expect(wwwJournal.entry?.name).toBe("World Wide Web");
    expect(wwwJournal.matchedBy).toBe("issn");

    const discover = matcher.match({ issns: ["2948-2992"] });
    expect(discover.rank).toBe("C");
    expect(discover.entry?.name).toBe("Discover Computing");
  });

  it("L2: matches full names with proceedings and edition boilerplate stripped", () => {
    const sosp = matcher.match({
      venueName:
        "Proceedings of the 29th Annual ACM Symposium on Operating Systems Principles",
      sourceType: "conference",
    });
    expect(sosp.rank).toBe("A");
    expect(sosp.entry?.abbr).toBe("SOSP");
    expect(sosp.matchedBy).toBe("exact_name");
  });

  it("L3: matches OpenAlex conference/journal aliases and 2026 renamed titles", () => {
    const neuripsRaw = matcher.match({
      venueName: "neural information processing systems",
      rawVenueName: "Advances in Neural Information Processing Systems 30",
      sourceType: "conference",
    });
    expect(neuripsRaw.rank).toBe("A");
    expect(neuripsRaw.entry?.abbr).toBe("NeurIPS");
    expect(neuripsRaw.matchedBy).toBe("alias");

    const pvldb = matcher.match({
      venueName: "Proceedings of the VLDB Endowment",
      sourceType: "journal",
    });
    expect(pvldb.rank).toBe("A");
    expect(pvldb.entry?.abbr).toBe("VLDB");

    const sigmod = matcher.match({
      venueName: "Proceedings of the ACM on Management of Data",
    });
    expect(sigmod.rank).toBe("A");
    expect(sigmod.entry?.abbr).toBe("SIGMOD");

    const cvprOpenAlex = matcher.match({
      venueName:
        "IEEE Computer Society Conference on Computer Vision and Pattern Recognition/Proceedings - IEEE Computer Society Conference on Computer Vision and Pattern Recognition/Proceedings",
      rawVenueName:
        "2016 IEEE Conference on Computer Vision and Pattern Recognition (CVPR)",
      sourceType: "conference",
    });
    expect(cvprOpenAlex.rank).toBe("A");
    expect(cvprOpenAlex.entry?.abbr).toBe("CVPR");

    const fiteeLegacy = matcher.match({
      venueName: "Frontiers of Information Technology & Electronic Engineering",
    });
    expect(fiteeLegacy.rank).toBe("C");
    expect(fiteeLegacy.entry?.abbr).toBe("EITEE");

    const irLegacy = matcher.match({
      venueName: "Information Retrieval Journal",
    });
    expect(irLegacy.rank).toBe("C");
    expect(irLegacy.entry?.name).toBe("Discover Computing");
  });

  it("L4: matches parenthetical 3+ char abbreviations while guarding against 2-char false positives", () => {
    const cvpr = matcher.match({
      venueName:
        "2025 IEEE/CVF Conference on Computer Vision and Pattern Recognition (CVPR)",
      sourceType: "conference",
    });
    expect(cvpr.rank).toBe("A");
    expect(cvpr.entry?.abbr).toBe("CVPR");

    const sigmod25 = matcher.match({
      venueName: "Unknown Special Volume (SIGMOD '25)",
      sourceType: "conference",
    });
    expect(sigmod25.rank).toBe("A");
    expect(sigmod25.entry?.abbr).toBe("SIGMOD");

    // 2-character parentheticals like (TC), (AI), (CC) must NOT false-match
    expect(
      matcher.match({ venueName: "Journal of Modern Studies (TC)" }).rank,
    ).toBe("None");
    expect(
      matcher.match({ venueName: "International Workshop on Edge (AI)" }).rank,
    ).toBe("None");
    expect(
      matcher.match({ venueName: "Proceedings of Cloud Computing (CC)" }).rank,
    ).toBe("None");
  });

  it("does not misclassify non-CCF venues", () => {
    expect(matcher.match({ venueName: "IEEE Access" }).rank).toBe("None");
    expect(matcher.match({ venueName: "arXiv" }).rank).toBe("None");
    expect(matcher.match({ venueName: "Nature" }).rank).toBe("None");
    expect(matcher.match({ venueName: "PLOS ONE" }).rank).toBe("None");
    expect(matcher.match({ venueName: "CoRL 2026" }).rank).toBe("None");
  });

  it("matches year-suffixed conference abbreviations and blocks workshops", () => {
    const cvpr2026 = matcher.match({ venueName: "CVPR 2026" });
    expect(cvpr2026.rank).toBe("A");
    expect(cvpr2026.entry?.abbr).toBe("CVPR");

    const neurips2024 = matcher.match({ venueName: "NeurIPS 2024" });
    expect(neurips2024.rank).toBe("A");
    expect(neurips2024.entry?.abbr).toBe("NeurIPS");

    const workshopExplicit = matcher.match({
      venueName: "CVPR 2026 Workshop on Embodied AI",
      isWorkshop: true,
    });
    expect(workshopExplicit.rank).toBe("None");

    const workshopImplicit = matcher.match({
      venueName: "NeurIPS 2025 Workshop on Agents",
    });
    expect(workshopImplicit.rank).toBe("None");
  });

  it("L5: fuzzy-matches noisy CCF venue names (typos, extra boilerplate, academic abbreviations, compound splits)", () => {
    const tpamiTypo = matcher.match({
      venueName:
        "IEEE Transactions on Patern Analysis and Machine Intelligence",
      sourceType: "journal",
    });
    expect(tpamiTypo.rank).toBe("A");
    expect(tpamiTypo.entry?.abbr).toBe("TPAMI");
    expect(tpamiTypo.matchedBy).toBe("fuzzy_name");
    expect(tpamiTypo.confidence).toBe("low");
    expect(tpamiTypo.similarity).toBeGreaterThanOrEqual(0.9);

    const tvcgSingular = matcher.match({
      venueName: "IEEE Transactions on Visualization and Computer Graphic",
      sourceType: "journal",
    });
    expect(tvcgSingular.rank).toBe("A");
    expect(tvcgSingular.entry?.abbr).toBe("TVCG");
    expect(tvcgSingular.matchedBy).toBe("fuzzy_name");

    const sospExtraBoilerplate = matcher.match({
      venueName:
        "ACM International Symposium on Operating Systems Principles",
      sourceType: "conference",
    });
    expect(sospExtraBoilerplate.rank).toBe("A");
    expect(sospExtraBoilerplate.entry?.abbr).toBe("SOSP");
    expect(sospExtraBoilerplate.matchedBy).toBe("fuzzy_name");

    const aamasCompound = matcher.match({
      venueName:
        "International Conference on Autonomous Agents and Multiagent Systems",
      sourceType: "conference",
    });
    expect(aamasCompound.rank).toBe("B");
    expect(aamasCompound.entry?.abbr).toBe("AAMAS");
    expect(aamasCompound.matchedBy).toBe("fuzzy_name");

    const tkdeAbbrev = matcher.match({
      venueName: "IEEE Trans. on Knowledge and Data Engineering",
      sourceType: "journal",
    });
    expect(tkdeAbbrev.rank).toBe("A");
    expect(tkdeAbbrev.entry?.abbr).toBe("TKDE");
    expect(tkdeAbbrev.matchedBy).toBe("fuzzy_name");

    const iccvAbbrev = matcher.match({
      venueName: "IEEE Int. Conf. on Computer Vision",
      sourceType: "conference",
    });
    expect(iccvAbbrev.rank).toBe("A");
    expect(iccvAbbrev.entry?.abbr).toBe("ICCV");
    expect(iccvAbbrev.matchedBy).toBe("fuzzy_name");

    const parallelTypo = matcher.match({
      venueName: "Parallel Computng",
      sourceType: "journal",
    });
    expect(parallelTypo.rank).toBe("B");
    expect(parallelTypo.entry?.name).toBe("Parallel Computing");
    expect(parallelTypo.matchedBy).toBe("fuzzy_name");

    const neuripsAliasTypo = matcher.match({
      venueName: "Advances in Neural Information Processing System",
      sourceType: "conference",
    });
    expect(neuripsAliasTypo.rank).toBe("A");
    expect(neuripsAliasTypo.entry?.abbr).toBe("NeurIPS");
    expect(neuripsAliasTypo.matchedBy).toBe("fuzzy_name");
  });

  it("L5: blocks fuzzy false positives on non-CCF venues, topical differences, and regional/form modifiers", () => {
    const nonCcfCases = [
      "International Conference on Computer Vision Systems",
      "International Conference on Machine Learning and Applications",
      "IEEE Transactions on Intelligent Vehicles",
      "IEEE Transactions on Artificial Intelligence",
      "IEEE Robotics and Automation Letters",
      "Conference on Robot Learning",
      "Transactions on Machine Learning Research",
      "IEEE/CVF Winter Conference on Applications of Computer Vision",
      "Findings of the Association for Computational Linguistics",
      "Companion Proceedings of the ACM Web Conference",
      "CVPR 2026 Workshop on Embodied AI",
      "Nature Machine Intelligence",
      "IEEE Conference on Decision and Control",
    ];
    for (const venueName of nonCcfCases) {
      expect(matcher.match({ venueName }).rank, venueName).toBe("None");
    }

    // Regional modifiers must never cross-match different CCF ranks
    const asiaCcs = matcher.match({
      venueName:
        "ACM Asia Conference on Computer and Communications Security",
      sourceType: "conference",
    });
    expect(asiaCcs.rank).toBe("C");

    const euroSp = matcher.match({
      venueName: "IEEE European Symposium on Security and Privacy",
      sourceType: "conference",
    });
    expect(euroSp.rank).toBe("C");
  });
});
