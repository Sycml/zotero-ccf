import { describe, expect, it } from "vitest";
import { planVenueUpdate } from "../src/core/venue-updater";
import type { CachedVenueRecord } from "../src/types/openalex";

const baseJournalRecord: CachedVenueRecord = {
  schemaVersion: 1,
  itemKey: "J1",
  libraryID: 1,
  updatedAt: 1000,
  source: "openalex",
  venueName: "IEEE Transactions on Pattern Analysis and Machine Intelligence",
  venueType: "journal",
  issnL: "0162-8828",
  ccfRank: "A",
  ccfAbbr: "TPAMI",
  ccfType: "journal",
};

const baseConfRecord: CachedVenueRecord = {
  schemaVersion: 1,
  itemKey: "C1",
  libraryID: 1,
  updatedAt: 1000,
  source: "openalex",
  venueName: "IEEE/CVF Computer Vision and Pattern Recognition Conference",
  venueType: "conference",
  ccfRank: "A",
  ccfAbbr: "CVPR",
  ccfType: "conference",
};

describe("planVenueUpdate", () => {
  it("updates journalArticle publicationTitle and fills missing ISSN", () => {
    const plan = planVenueUpdate(
      {
        itemKey: "J1",
        itemType: "journalArticle",
        publicationTitle: "TPAMI",
        issn: "",
      },
      baseJournalRecord,
    );
    expect(plan.action).toBe("update");
    expect(plan.needsTypeConversion).toBe(false);
    expect(plan.fieldsToSet).toEqual({
      publicationTitle:
        "IEEE Transactions on Pattern Analysis and Machine Intelligence",
      ISSN: "0162-8828",
    });
  });

  it("preserves existing ISSN and marks unchanged when publicationTitle matches", () => {
    const plan = planVenueUpdate(
      {
        itemKey: "J1",
        itemType: "journalArticle",
        publicationTitle:
          "IEEE Transactions on Pattern Analysis and Machine Intelligence",
        issn: "1939-3539",
      },
      baseJournalRecord,
    );
    expect(plan.action).toBe("unchanged");
    expect(plan.fieldsToSet).toEqual({});
  });

  it("updates conferencePaper proceedingsTitle and conferenceName", () => {
    const plan = planVenueUpdate(
      {
        itemKey: "C1",
        itemType: "conferencePaper",
        proceedingsTitle: "",
        conferenceName: "",
      },
      baseConfRecord,
    );
    expect(plan.action).toBe("update");
    expect(plan.fieldsToSet).toEqual({
      proceedingsTitle:
        "IEEE/CVF Computer Vision and Pattern Recognition Conference",
      conferenceName: "CVPR",
    });
  });

  it("flags preprint conversion to conferencePaper or journalArticle", () => {
    const preConf = planVenueUpdate(
      { itemKey: "P1", itemType: "preprint" },
      baseConfRecord,
    );
    expect(preConf.action).toBe("convert_and_update");
    expect(preConf.needsTypeConversion).toBe(true);
    expect(preConf.targetItemType).toBe("conferencePaper");
    expect(preConf.fieldsToSet.proceedingsTitle).toBe(
      "IEEE/CVF Computer Vision and Pattern Recognition Conference",
    );

    const preJournal = planVenueUpdate(
      { itemKey: "P2", itemType: "preprint" },
      baseJournalRecord,
    );
    expect(preJournal.action).toBe("convert_and_update");
    expect(preJournal.needsTypeConversion).toBe(true);
    expect(preJournal.targetItemType).toBe("journalArticle");
    expect(preJournal.fieldsToSet.publicationTitle).toBe(
      "IEEE Transactions on Pattern Analysis and Machine Intelligence",
    );
    expect(preJournal.fieldsToSet.ISSN).toBe("0162-8828");
  });

  it("skips repository, local-fallback, not-found, and unsupported item types", () => {
    expect(
      planVenueUpdate(
        { itemKey: "X1", itemType: "journalArticle" },
        { ...baseJournalRecord, source: "local-fallback" },
      ).action,
    ).toBe("skip");

    expect(
      planVenueUpdate(
        { itemKey: "X2", itemType: "journalArticle" },
        { ...baseJournalRecord, venueType: "repository" },
      ).action,
    ).toBe("skip");

    expect(
      planVenueUpdate(
        { itemKey: "X3", itemType: "book" },
        baseJournalRecord,
      ).action,
    ).toBe("skip");
  });

  it("converts preprint to conferencePaper when arxiv-comment provides a conference venue", () => {
    const arxivConfRecord: CachedVenueRecord = {
      schemaVersion: 1,
      itemKey: "A9",
      libraryID: 1,
      updatedAt: 2000,
      source: "arxiv-comment",
      arxivId: "2601.00001",
      arxivComment: "Accepted at CoRL 2026.",
      venueName: "CoRL 2026",
      venueType: "conference",
      ccfRank: "None",
    };

    const plan = planVenueUpdate(
      {
        itemKey: "A9",
        itemType: "preprint",
      },
      arxivConfRecord,
    );

    expect(plan.action).toBe("convert_and_update");
    expect(plan.needsTypeConversion).toBe(true);
    expect(plan.targetItemType).toBe("conferencePaper");
    expect(plan.fieldsToSet).toEqual({
      proceedingsTitle: "CoRL 2026",
    });
  });
});
