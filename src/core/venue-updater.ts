import type { CachedVenueRecord } from "../types/openalex";

export interface ItemFieldSnapshot {
  itemKey: string;
  itemType: string;
  publicationTitle?: string;
  proceedingsTitle?: string;
  conferenceName?: string;
  issn?: string;
}

export interface VenueUpdatePlan {
  itemKey: string;
  action: "update" | "convert_and_update" | "unchanged" | "skip";
  reason?: string;
  needsTypeConversion: boolean;
  targetItemType?: "journalArticle" | "conferencePaper";
  fieldsToSet: Record<string, string>;
}

export function planVenueUpdate(
  snapshot: ItemFieldSnapshot,
  record?: CachedVenueRecord,
): VenueUpdatePlan {
  if (
    !record ||
    (record.source !== "openalex" && record.source !== "arxiv-comment") ||
    !record.venueName ||
    record.venueType === "repository"
  ) {
    return {
      itemKey: snapshot.itemKey,
      action: "skip",
      reason: "no-published-openalex-venue",
      needsTypeConversion: false,
      fieldsToSet: {},
    };
  }

  const venueName = record.venueName.trim();
  const isConference =
    record.venueType === "conference" || record.ccfType === "conference";

  if (snapshot.itemType === "journalArticle") {
    const fieldsToSet: Record<string, string> = {};
    if ((snapshot.publicationTitle || "").trim() !== venueName) {
      fieldsToSet.publicationTitle = venueName;
    }
    if (!(snapshot.issn || "").trim() && record.issnL) {
      fieldsToSet.ISSN = record.issnL;
    }
    if (Object.keys(fieldsToSet).length === 0) {
      return {
        itemKey: snapshot.itemKey,
        action: "unchanged",
        needsTypeConversion: false,
        fieldsToSet: {},
      };
    }
    return {
      itemKey: snapshot.itemKey,
      action: "update",
      needsTypeConversion: false,
      fieldsToSet,
    };
  }

  if (snapshot.itemType === "conferencePaper") {
    const fieldsToSet: Record<string, string> = {};
    if ((snapshot.proceedingsTitle || "").trim() !== venueName) {
      fieldsToSet.proceedingsTitle = venueName;
    }
    if (!(snapshot.conferenceName || "").trim() && record.ccfAbbr) {
      fieldsToSet.conferenceName = record.ccfAbbr;
    }
    if (Object.keys(fieldsToSet).length === 0) {
      return {
        itemKey: snapshot.itemKey,
        action: "unchanged",
        needsTypeConversion: false,
        fieldsToSet: {},
      };
    }
    return {
      itemKey: snapshot.itemKey,
      action: "update",
      needsTypeConversion: false,
      fieldsToSet,
    };
  }

  if (snapshot.itemType === "preprint") {
    const targetItemType = isConference ? "conferencePaper" : "journalArticle";
    const fieldsToSet: Record<string, string> = {};
    if (targetItemType === "journalArticle") {
      fieldsToSet.publicationTitle = venueName;
      if (!(snapshot.issn || "").trim() && record.issnL) {
        fieldsToSet.ISSN = record.issnL;
      }
    } else {
      fieldsToSet.proceedingsTitle = venueName;
      if (record.ccfAbbr) {
        fieldsToSet.conferenceName = record.ccfAbbr;
      }
    }
    return {
      itemKey: snapshot.itemKey,
      action: "convert_and_update",
      needsTypeConversion: true,
      targetItemType,
      fieldsToSet,
    };
  }

  return {
    itemKey: snapshot.itemKey,
    action: "skip",
    reason: `unsupported-item-type:${snapshot.itemType}`,
    needsTypeConversion: false,
    fieldsToSet: {},
  };
}
