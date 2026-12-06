import { describe, expect, it } from "vitest";
import ccfCatalogRaw from "../src/data/ccf-2026.json";
import venueAliasesRaw from "../src/data/venue-aliases.json";
import { normalizeVenueName } from "../src/core/ccf-matcher";
import type { CCFCatalog, VenueAliasFile } from "../src/types/ccf";

const catalog = ccfCatalogRaw as unknown as CCFCatalog;
const aliases = venueAliasesRaw as unknown as VenueAliasFile;

describe("CCF 2026 (7th Edition) Dataset Integrity", () => {
  it("contains valid metadata, all 10 categories, and expected 681 entries", () => {
    expect(catalog.version).toBe("2026-7th");
    expect(catalog.categories).toHaveLength(10);
    expect(catalog.entries).toHaveLength(681);

    const journals = catalog.entries.filter((e) => e.type === "journal");
    const conferences = catalog.entries.filter((e) => e.type === "conference");
    expect(journals).toHaveLength(295);
    expect(conferences).toHaveLength(386);

    for (let catId = 0; catId < 10; catId++) {
      expect(
        catalog.entries.some((e) => e.categoryId === catId),
      ).toBe(true);
    }
  });

  it("has unique IDs, valid ranks, valid types, and valid ISSN formatting", () => {
    const ids = new Set<string>();
    let enrichedJournals = 0;

    for (const entry of catalog.entries) {
      expect(entry.id).toBeTruthy();
      expect(ids.has(entry.id)).toBe(false);
      ids.add(entry.id);

      expect(["A", "B", "C"]).toContain(entry.rank);
      expect(["journal", "conference"]).toContain(entry.type);
      expect(entry.name.trim().length).toBeGreaterThan(0);

      if (entry.issns && entry.issns.length > 0) {
        if (entry.type === "journal") enrichedJournals++;
        for (const issn of entry.issns) {
          expect(issn).toMatch(/^\d{4}-\d{3}[\dX]$/);
        }
      }
    }

    expect(enrichedJournals).toBeGreaterThanOrEqual(200);
  });

  it("includes representative CCF 2026 (7th edition) entries accurately", () => {
    const findByAbbr = (abbr: string, type?: "journal" | "conference") =>
      catalog.entries.find(
        (e) => e.abbr === abbr && (!type || e.type === type),
      );
    const findByName = (name: string, type?: "journal" | "conference") =>
      catalog.entries.find(
        (e) =>
          normalizeVenueName(e.name) === normalizeVenueName(name) &&
          (!type || e.type === type),
      );

    expect(findByAbbr("TOCS", "journal")?.rank).toBe("A");
    expect(findByAbbr("TPAMI", "journal")?.rank).toBe("A");
    expect(findByAbbr("TACO", "journal")?.rank).toBe("A");
    expect(findByAbbr("ICLR", "conference")?.rank).toBe("A");
    expect(findByAbbr("NeurIPS", "conference")?.rank).toBe("A");
    expect(findByAbbr("CVPR", "conference")?.rank).toBe("A");
    expect(findByAbbr("EITEE", "journal")?.rank).toBe("C");
    expect(findByName("Discover Computing", "journal")?.rank).toBe("C");
    expect(findByAbbr("CCF-THPC", "journal")?.rank).toBe("C");
    expect(findByName("World Wide Web", "journal")?.rank).toBe("B");
    expect(findByName("The Web Conference", "conference")?.rank).toBe("A");
  });

  it("resolves every curated alias targetName to a valid CCF 2026 entry", () => {
    for (const item of aliases.aliases) {
      const targetNorm = normalizeVenueName(item.targetName);
      const hit = catalog.entries.find(
        (e) =>
          normalizeVenueName(e.name) === targetNorm &&
          (!item.type || e.type === item.type),
      );
      expect(hit, `Unresolved alias target: ${item.targetName}`).toBeDefined();
    }
  });
});
