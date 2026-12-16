export type CCFRank = "A" | "B" | "C";

export type CCFDisplayRank = CCFRank | "None";

export type CCFVenueType = "journal" | "conference";

export interface CCFCategory {
  id: number;
  zh: string;
  en: string;
}

export interface CCFEntry {
  id: string;
  rank: CCFRank;
  type: CCFVenueType;
  categoryId: number;
  categoryZh: string;
  categoryEn: string;
  abbr: string;
  name: string;
  publisher: string;
  dblpUrl: string;
  issns?: string[];
  aliases?: string[];
}

export interface CCFCatalog {
  version: string;
  source: string;
  generatedAt: string;
  categories: CCFCategory[];
  entries: CCFEntry[];
}

export interface VenueAliasEntry {
  alias: string;
  targetName: string;
  type?: CCFVenueType;
}

export interface VenueAliasFile {
  aliases: VenueAliasEntry[];
}

export type CCFMatchMethod =
  | "issn"
  | "exact_name"
  | "alias"
  | "abbr"
  | "fuzzy_name";

export interface CCFMatchInput {
  issns?: string[];
  venueName?: string;
  rawVenueName?: string;
  abbr?: string;
  sourceType?: string;
  isWorkshop?: boolean;
}

export interface CCFMatchResult {
  rank: CCFDisplayRank;
  entry?: CCFEntry;
  matchedBy?: CCFMatchMethod;
  confidence: "high" | "medium" | "low" | "none";
  similarity?: number;
}
