import type { CCFDisplayRank, CCFMatchMethod, CCFVenueType } from "./ccf";

export interface OpenAlexSource {
  id?: string | null;
  display_name?: string | null;
  issn_l?: string | null;
  issn?: string[] | null;
  type?: string | null;
  host_organization_name?: string | null;
}

export interface OpenAlexLocation {
  is_oa?: boolean;
  is_published?: boolean | null;
  version?: string | null;
  landing_page_url?: string | null;
  pdf_url?: string | null;
  raw_source_name?: string | null;
  source?: OpenAlexSource | null;
}

export interface OpenAlexAuthorship {
  author_position?: string;
  author?: {
    id?: string;
    display_name?: string;
  } | null;
  raw_author_name?: string | null;
}

export interface OpenAlexWork {
  id: string;
  doi?: string | null;
  title?: string | null;
  display_name?: string | null;
  publication_year?: number | null;
  type?: string | null;
  ids?: {
    openalex?: string;
    doi?: string;
    pmid?: string;
    pmcid?: string;
    arxiv?: string;
  } | null;
  primary_location?: OpenAlexLocation | null;
  locations?: OpenAlexLocation[] | null;
  authorships?: OpenAlexAuthorship[] | null;
}

export type VenueCategoryType = "journal" | "conference" | "repository" | "other";

export type OpenAlexSearchMatchMode = "doi" | "title-exact" | "title-fuzzy";

export interface OpenAlexVenueResult {
  workId: string;
  workDoi?: string;
  workTitle?: string;
  publicationYear?: number;
  workType?: string;
  venueName?: string;
  rawVenueName?: string;
  venueType: VenueCategoryType;
  issnL?: string;
  issns: string[];
  isPublishedVersion: boolean;
  isPreprintOnly: boolean;
  searchMatchMode?: OpenAlexSearchMatchMode;
  titleMatchScore?: number;
}

export interface CachedVenueRecord {
  schemaVersion: 1;
  itemKey: string;
  libraryID: number;
  updatedAt: number;
  source: "openalex" | "arxiv-comment" | "local-fallback" | "not-found";
  openalexWorkId?: string;
  arxivId?: string;
  arxivComment?: string;
  arxivJournalRef?: string;
  isWorkshop?: boolean;
  venueName?: string;
  rawVenueName?: string;
  venueType?: VenueCategoryType;
  issnL?: string;
  issns?: string[];
  isPublishedVersion?: boolean;
  ccfRank: CCFDisplayRank;
  ccfAbbr?: string;
  ccfName?: string;
  ccfType?: CCFVenueType;
  ccfCategoryZh?: string;
  ccfCategoryEn?: string;
  matchedBy?: CCFMatchMethod;
  ccfMatchSimilarity?: number;
  searchMatchMode?: OpenAlexSearchMatchMode;
  titleMatchScore?: number;
}

export interface HttpResponse {
  status: number;
  body: string;
  headers: Record<string, string>;
}

export type HttpFetcher = (
  url: string,
  options?: {
    headers?: Record<string, string>;
    timeoutMs?: number;
  },
) => Promise<HttpResponse>;

export interface ItemQueryInput {
  itemKey: string;
  libraryID: number;
  title?: string;
  doi?: string;
  arxivId?: string;
  archiveID?: string;
  year?: number;
  firstAuthorLastName?: string;
  url?: string;
  extra?: string;
}

export interface RateLimitStatus {
  authenticated: boolean;
  dailyBudgetUsd?: number;
  dailyUsedUsd?: number;
  dailyRemainingUsd?: number;
  resetsAt?: string;
  resetsInSeconds?: number;
  perSecondLimit?: number;
}
