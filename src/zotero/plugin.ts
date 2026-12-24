import ccfCatalogRaw from "../data/ccf-2026.json";
import venueAliasesRaw from "../data/venue-aliases.json";
import {
  ArxivClient,
  type ArxivMetadata,
  parseArxivVenueFromMetadata,
} from "../core/arxiv-client";
import { CacheStore } from "../core/cache-store";
import { CCFMatcher, normalizeIssn } from "../core/ccf-matcher";
import {
  extractArxivId,
  normalizeDoi,
  OpenAlexClient,
  OpenAlexQuotaError,
} from "../core/openalex-client";
import { buildGoogleScholarUrl } from "../core/scholar-url";
import {
  type ItemFieldSnapshot,
  planVenueUpdate,
  type VenueUpdatePlan,
} from "../core/venue-updater";
import type { CCFCatalog, VenueAliasFile } from "../types/ccf";
import type {
  CachedVenueRecord,
  HttpResponse,
  ItemQueryInput,
  OpenAlexVenueResult,
  RateLimitStatus,
} from "../types/openalex";
import {
  ColumnManager,
  PLUGIN_ID,
  PREF_SHOW_NON_CCF_LABEL,
  PREF_USE_PILL_BADGE,
} from "./columns";
import {
  type CollectionMenuTarget,
  MenuController,
  resolveCollectionMenuTarget,
} from "./menus";
import { AutoQueryNotifier } from "./notifier";
import { ZoteroStorageAdapter } from "./storage-adapter";
import { ToolbarController } from "./toolbar";

const PREF_API_KEY = "extensions.openalex-ccf.apiKey";
const PREF_LOCAL_FALLBACK = "extensions.openalex-ccf.fallbackToLocalMetadata";
const PREF_ARXIV_COMMENTS = "extensions.openalex-ccf.fetchArxivComments";
const STYLE_ELEMENT_ID = "openalex-ccf-style";
const FTL_FILENAME = "openalex-ccf.ftl";
const BULK_CONFIRM_THRESHOLD = 100;

async function zoteroHttpFetcher(
  url: string,
  options?: { headers?: Record<string, string>; timeoutMs?: number },
): Promise<HttpResponse> {
  const xhr = await Zotero.HTTP.request("GET", url, {
    headers: options?.headers,
    timeout: options?.timeoutMs ?? 15000,
    successCodes: false,
  });

  const headers: Record<string, string> = {};
  const rawHeaders =
    typeof (xhr as any).getAllResponseHeaders === "function"
      ? String((xhr as any).getAllResponseHeaders())
      : "";
  for (const line of rawHeaders.split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx > 0) {
      const k = line.slice(0, idx).trim().toLowerCase();
      const v = line.slice(idx + 1).trim();
      headers[k] = v;
    }
  }

  return {
    status: xhr.status,
    body: xhr.responseText || "",
    headers,
  };
}

function safeGetField(item: Zotero.Item, field: string): string {
  try {
    return item.getField(field, false, true) || "";
  } catch {
    return "";
  }
}

function parseYear(rawDate: string): number | undefined {
  const match = rawDate.match(/\b(19|20)\d{2}\b/);
  return match ? Number(match[0]) : undefined;
}

function extractFirstAuthorLastName(item: Zotero.Item): string | undefined {
  try {
    const creators = item.getCreators() || [];
    if (creators.length === 0) return undefined;
    const first = creators[0];
    return (first.lastName || first.name || "").trim() || undefined;
  } catch {
    return undefined;
  }
}

function extractQueryInput(item: Zotero.Item): ItemQueryInput {
  const doi = safeGetField(item, "DOI");
  const url = safeGetField(item, "url");
  const extra = safeGetField(item, "extra");
  const archiveID = safeGetField(item, "archiveID");
  const title = safeGetField(item, "title");
  const year = parseYear(safeGetField(item, "date"));
  const arxivId =
    extractArxivId({ doi, url, extra, archiveID }) || undefined;

  return {
    itemKey: item.key,
    libraryID: item.libraryID,
    title: title || undefined,
    doi: normalizeDoi(doi) || undefined,
    arxivId,
    archiveID: archiveID || undefined,
    year,
    firstAuthorLastName: extractFirstAuthorLastName(item),
    url: url || undefined,
    extra: extra || undefined,
  };
}

function getBoolPref(key: string, defaultValue: boolean): boolean {
  try {
    const raw = Zotero.Prefs.get(key, true);
    return raw === undefined ? defaultValue : Boolean(raw);
  } catch {
    return defaultValue;
  }
}

function hasQueryableMetadata(q: ItemQueryInput): boolean {
  return Boolean(q.doi || q.arxivId || (q.title || "").trim());
}

function getQueryFingerprint(q: ItemQueryInput): string {
  return [
    q.doi || "",
    q.arxivId || "",
    (q.title || "").trim().toLowerCase(),
  ].join("|");
}

function extractItemSnapshot(item: Zotero.Item): ItemFieldSnapshot {
  return {
    itemKey: item.key,
    itemType: item.itemType,
    publicationTitle: safeGetField(item, "publicationTitle"),
    proceedingsTitle: safeGetField(item, "proceedingsTitle"),
    conferenceName: safeGetField(item, "conferenceName"),
    issn: safeGetField(item, "ISSN"),
  };
}

export function collectCollectionItems(
  collections: Zotero.Collection[],
  recursive: boolean,
): Zotero.Item[] {
  const visitedCollections = new Set<number>();
  const itemMap = new Map<string, Zotero.Item>();

  const visit = (col: Zotero.Collection) => {
    if (!col || visitedCollections.has(col.id)) return;
    visitedCollections.add(col.id);

    const children = col.getChildItems?.(false, false) || [];
    for (const item of children) {
      if (!item || !item.isRegularItem() || item.deleted || item.isFeedItem) {
        continue;
      }
      itemMap.set(`${item.libraryID}:${item.key}`, item);
    }

    if (recursive && typeof col.getChildCollections === "function") {
      const subCols = col.getChildCollections(false, false) || [];
      for (const sub of subCols) {
        visit(sub);
      }
    }
  };

  for (const col of collections) {
    visit(col);
  }

  return Array.from(itemMap.values());
}

export class OpenAlexCCFPlugin {
  private id = PLUGIN_ID;
  private version = "1.3.0";
  private rootURI = "";
  private initialized = false;
  private prefPaneID: string | null = null;
  private prefObserverIDs: symbol[] = [];
  private isQuerying = false;
  private autoQueryQueue = new Map<string, Zotero.Item>();
  private lastAutoNotFoundFingerprint = new Map<string, string>();

  private readonly matcher: CCFMatcher;
  private readonly cacheStore: CacheStore;
  private readonly client: OpenAlexClient;
  private readonly arxivClient: ArxivClient;
  private readonly columnManager = new ColumnManager();
  private readonly menuController = new MenuController();
  private readonly toolbarController = new ToolbarController();
  private readonly notifier: AutoQueryNotifier;

  constructor() {
    this.matcher = new CCFMatcher(
      ccfCatalogRaw as unknown as CCFCatalog,
      venueAliasesRaw as unknown as VenueAliasFile,
    );
    this.cacheStore = new CacheStore(new ZoteroStorageAdapter());
    this.client = new OpenAlexClient({
      fetcher: zoteroHttpFetcher,
      apiKey: "",
    });
    this.arxivClient = new ArxivClient({
      fetcher: zoteroHttpFetcher,
    });
    this.notifier = new AutoQueryNotifier(async (items) => {
      await this.queryItems(items, { force: false, silent: true });
    });
  }

  async startup(params: {
    id: string;
    version: string;
    rootURI: string;
  }): Promise<void> {
    if (this.initialized) return;
    this.id = params.id || PLUGIN_ID;
    this.version = params.version || "1.3.0";
    this.rootURI = params.rootURI;
    this.initialized = true;

    this.syncApiKeyFromPrefs();
    await this.cacheStore.load();

    for (const win of Zotero.getMainWindows()) {
      this.onMainWindowLoad(win);
    }

    try {
      this.prefPaneID = await Zotero.PreferencePanes.register({
        pluginID: this.id,
        id: "openalex-ccf-prefpane",
        src: `${this.rootURI}content/preferences.xhtml`,
        scripts: [`${this.rootURI}content/scripts/preferences.js`],
        stylesheets: [`${this.rootURI}content/style.css`],
      });
    } catch (err) {
      Zotero.logError(err);
    }

    await this.columnManager.register(this.cacheStore);

    this.menuController.register(this.rootURI, this.cacheStore, {
      queryItems: (items, opts) => this.queryItems(items, opts),
      queryCollectionOrLibrary: (target, opts) =>
        this.queryCollectionOrLibrary(target, opts),
      queryCurrentLibrary: (opts) => this.queryCurrentLibrary(opts),
      searchGoogleScholar: (items) => this.searchGoogleScholar(items),
      writeBackVenue: (items) => this.writeBackVenue(items),
      clearItemsCache: (items) => this.clearItemsCache(items),
    });

    this.toolbarController.register(this.rootURI, () =>
      this.queryCurrentView({ force: false }),
    );

    this.notifier.register();
    for (const prefKey of [PREF_SHOW_NON_CCF_LABEL, PREF_USE_PILL_BADGE]) {
      try {
        const obsId = Zotero.Prefs.registerObserver(
          prefKey,
          () => {
            Zotero.ItemTreeManager.refreshColumns();
          },
          true,
        );
        this.prefObserverIDs.push(obsId);
      } catch (err) {
        Zotero.logError(err);
      }
    }
    Zotero.ItemTreeManager.refreshColumns();
  }

  async shutdown(): Promise<void> {
    if (!this.initialized) return;
    this.initialized = false;

    for (const obsId of this.prefObserverIDs) {
      try {
        Zotero.Prefs.unregisterObserver(obsId);
      } catch (err) {
        Zotero.logError(err);
      }
    }
    this.prefObserverIDs = [];

    this.notifier.unregister();
    this.autoQueryQueue.clear();
    this.lastAutoNotFoundFingerprint.clear();
    this.toolbarController.unregister();
    this.menuController.unregister();
    await this.columnManager.unregister();

    if (this.prefPaneID) {
      try {
        Zotero.PreferencePanes.unregister(this.prefPaneID);
      } catch (err) {
        Zotero.logError(err);
      }
      this.prefPaneID = null;
    }

    for (const win of Zotero.getMainWindows()) {
      this.onMainWindowUnload(win);
    }

    await this.cacheStore.flushNow();
  }

  onMainWindowLoad(win: Window & Record<string, any>): void {
    const doc = win?.document;
    if (!doc || !this.rootURI) return;

    try {
      win.MozXULElement?.insertFTLIfNeeded?.(FTL_FILENAME);
    } catch (err) {
      Zotero.logError(err);
    }

    if (!doc.getElementById(STYLE_ELEMENT_ID)) {
      const link = doc.createElement("link");
      link.id = STYLE_ELEMENT_ID;
      link.setAttribute("rel", "stylesheet");
      link.setAttribute("type", "text/css");
      link.setAttribute("href", `${this.rootURI}content/style.css`);
      doc.documentElement?.appendChild(link);
    }

    this.toolbarController.attachToWindow(win);
  }

  onMainWindowUnload(win: Window & Record<string, any>): void {
    const doc = win?.document;
    if (!doc) return;

    this.toolbarController.detachFromWindow(win);
    doc.getElementById(STYLE_ELEMENT_ID)?.remove();
    doc.querySelector(`link[href="${FTL_FILENAME}"]`)?.remove();
  }

  private syncApiKeyFromPrefs(): void {
    try {
      const key = String(Zotero.Prefs.get(PREF_API_KEY, true) || "").trim();
      this.client.setApiKey(key);
    } catch {
      this.client.setApiKey("");
    }
  }

  private matchLocalItem(item: Zotero.Item): CachedVenueRecord | null {
    const issnRaw = safeGetField(item, "ISSN");
    const issn = normalizeIssn(issnRaw);
    const pubTitle = safeGetField(item, "publicationTitle");
    const procTitle = safeGetField(item, "proceedingsTitle");
    const confName = safeGetField(item, "conferenceName");
    const venueName =
      item.itemType === "conferencePaper"
        ? procTitle || confName || pubTitle
        : pubTitle || procTitle || confName;

    if (!issn && !venueName) return null;

    const match = this.matcher.match({
      issns: issn ? [issn] : [],
      venueName: venueName || undefined,
      abbr: confName || undefined,
      sourceType:
        item.itemType === "conferencePaper"
          ? "conference"
          : item.itemType === "journalArticle"
            ? "journal"
            : undefined,
    });

    if (match.rank === "None" || !match.entry) return null;

    return {
      schemaVersion: 1,
      itemKey: item.key,
      libraryID: item.libraryID,
      updatedAt: Date.now(),
      source: "local-fallback",
      venueName: venueName || match.entry.name,
      venueType: match.entry.type,
      issnL: issn || undefined,
      issns: issn ? [issn] : undefined,
      ccfRank: match.rank,
      ccfAbbr: match.entry.abbr,
      ccfName: match.entry.name,
      ccfType: match.entry.type,
      ccfCategoryZh: match.entry.categoryZh,
      ccfCategoryEn: match.entry.categoryEn,
      matchedBy: match.matchedBy,
      ccfMatchSimilarity: match.similarity,
    };
  }

  async queryItems(
    items: Zotero.Item[],
    options: { force?: boolean; silent?: boolean } = {},
  ): Promise<void> {
    if (this.isQuerying) {
      if (options.silent) {
        for (const item of items) {
          if (
            !item ||
            !item.isRegularItem() ||
            item.deleted ||
            item.isFeedItem
          ) {
            continue;
          }
          this.autoQueryQueue.set(`${item.libraryID}:${item.key}`, item);
        }
        return;
      }
      const pw = new Zotero.ProgressWindow({ closeOnClick: true });
      pw.changeHeadline("OpenAlex CCF 评级");
      pw.addDescription("已有查询任务正在运行，请稍候。");
      pw.show();
      pw.startCloseTimer(3000);
      return;
    }

    const dedupedMap = new Map<string, Zotero.Item>();
    for (const item of items) {
      if (!item || !item.isRegularItem() || item.deleted || item.isFeedItem) {
        continue;
      }
      dedupedMap.set(`${item.libraryID}:${item.key}`, item);
    }

    const queryInputs: ItemQueryInput[] = [];
    const targets: Zotero.Item[] = [];

    for (const item of dedupedMap.values()) {
      const cacheKey = `${item.libraryID}:${item.key}`;
      const existing = this.cacheStore.get(item.libraryID, item.key);
      if (!options.force && existing && existing.source !== "not-found") {
        continue;
      }

      const q = extractQueryInput(item);
      if (options.silent && !options.force) {
        if (!hasQueryableMetadata(q)) {
          continue;
        }
        if (
          existing?.source === "not-found" &&
          this.lastAutoNotFoundFingerprint.get(cacheKey) ===
            getQueryFingerprint(q)
        ) {
          continue;
        }
      }

      targets.push(item);
      queryInputs.push(q);
    }

    if (targets.length === 0) {
      if (!options.silent) {
        const pw = new Zotero.ProgressWindow({ closeOnClick: true });
        pw.changeHeadline("OpenAlex CCF 评级");
        pw.addDescription("所选文献均已有缓存结果（可使用“强制重新查询”刷新）。");
        pw.show();
        pw.startCloseTimer(3000);
      }
      return;
    }

    this.isQuerying = true;
    this.syncApiKeyFromPrefs();
    const useFallback = getBoolPref(PREF_LOCAL_FALLBACK, true);
    const useArxivComments = getBoolPref(PREF_ARXIV_COMMENTS, true);

    let pw: Zotero.ProgressWindow | null = null;
    let progressItem: InstanceType<Zotero.ProgressWindow["ItemProgress"]> | null =
      null;

    if (!options.silent) {
      pw = new Zotero.ProgressWindow({ closeOnClick: true });
      pw.changeHeadline("OpenAlex CCF 评级查询");
      pw.show();
      progressItem = new pw.ItemProgress(
        null,
        `正在查询 ${targets.length} 篇文献...`,
      );
      progressItem.setProgress(5);
    }

    const refreshedIds: number[] = [];
    let matchedCcfCount = 0;
    let openAlexFoundCount = 0;
    let arxivCommentCount = 0;
    let fallbackCount = 0;
    let stopDrainingQueue = false;

    try {
      const inputByKey = new Map<string, ItemQueryInput>(
        queryInputs.map((q) => [q.itemKey, q]),
      );

      let oaResults = new Map<string, OpenAlexVenueResult | null>();
      let oaQuotaExceeded = false;
      try {
        oaResults = await this.client.queryItems(
          queryInputs,
          (completed, total) => {
            if (progressItem) {
              const pct = Math.max(10, Math.round((completed / total) * 80));
              progressItem.setProgress(pct);
              progressItem.setText(`正在检索 OpenAlex (${completed}/${total})...`);
            }
          },
        );
      } catch (oaErr) {
        if (
          oaErr instanceof OpenAlexQuotaError &&
          useArxivComments &&
          queryInputs.some((q) => Boolean(q.arxivId))
        ) {
          oaQuotaExceeded = true;
        } else {
          throw oaErr;
        }
      }

      // Fetch arXiv Comments / Journal-ref for arXiv items whose OpenAlex result is absent or preprint-only
      let arxivMetaMap = new Map<string, ArxivMetadata>();
      if (useArxivComments) {
        const arxivIdsToFetch: string[] = [];
        for (const item of targets) {
          const q = inputByKey.get(item.key);
          const oaVenue = oaResults.get(item.key) || null;
          const isUnpublishedInOa =
            !oaVenue ||
            oaVenue.isPreprintOnly ||
            oaVenue.venueType === "repository" ||
            !oaVenue.venueName;
          if (q?.arxivId && isUnpublishedInOa) {
            arxivIdsToFetch.push(q.arxivId);
          }
        }

        if (arxivIdsToFetch.length > 0) {
          if (progressItem) {
            progressItem.setProgress(85);
            progressItem.setText(
              `正在读取 ${arxivIdsToFetch.length} 篇 arXiv 备注信息...`,
            );
          }
          try {
            arxivMetaMap =
              await this.arxivClient.fetchByArxivIds(arxivIdsToFetch);
          } catch (arxivErr) {
            Zotero.logError(arxivErr);
          }
        }
      }

      for (const item of targets) {
        const q = inputByKey.get(item.key);
        const arxivId = q?.arxivId;
        const arxivMeta = arxivId ? arxivMetaMap.get(arxivId) : undefined;
        const parsedArxiv = arxivMeta
          ? parseArxivVenueFromMetadata(arxivMeta)
          : null;
        const oaVenue = oaResults.get(item.key) || null;
        const oaHasPublishedVenue = Boolean(
          oaVenue &&
            (oaVenue.venueName || oaVenue.issns.length > 0) &&
            !oaVenue.isPreprintOnly &&
            oaVenue.venueType !== "repository",
        );

        let record: CachedVenueRecord;

        if (oaHasPublishedVenue && oaVenue) {
          openAlexFoundCount++;
          const match = this.matcher.match({
            issns: oaVenue.issns,
            venueName: oaVenue.venueName,
            rawVenueName: oaVenue.rawVenueName,
            sourceType: oaVenue.venueType,
          });

          if (match.rank !== "None" && match.entry) {
            matchedCcfCount++;
            record = {
              schemaVersion: 1,
              itemKey: item.key,
              libraryID: item.libraryID,
              updatedAt: Date.now(),
              source: "openalex",
              openalexWorkId: oaVenue.workId,
              arxivId,
              arxivComment: arxivMeta?.comment,
              arxivJournalRef: arxivMeta?.journalRef,
              venueName: oaVenue.venueName,
              rawVenueName: oaVenue.rawVenueName,
              venueType: oaVenue.venueType,
              issnL: oaVenue.issnL,
              issns: oaVenue.issns,
              isPublishedVersion: oaVenue.isPublishedVersion,
              ccfRank: match.rank,
              ccfAbbr: match.entry.abbr,
              ccfName: match.entry.name,
              ccfType: match.entry.type,
              ccfCategoryZh: match.entry.categoryZh,
              ccfCategoryEn: match.entry.categoryEn,
              matchedBy: match.matchedBy,
              ccfMatchSimilarity: match.similarity,
              searchMatchMode: oaVenue.searchMatchMode,
              titleMatchScore: oaVenue.titleMatchScore,
            };
          } else {
            record = {
              schemaVersion: 1,
              itemKey: item.key,
              libraryID: item.libraryID,
              updatedAt: Date.now(),
              source: "openalex",
              openalexWorkId: oaVenue.workId,
              arxivId,
              arxivComment: arxivMeta?.comment,
              arxivJournalRef: arxivMeta?.journalRef,
              venueName: oaVenue.venueName,
              rawVenueName: oaVenue.rawVenueName,
              venueType: oaVenue.venueType,
              issnL: oaVenue.issnL,
              issns: oaVenue.issns,
              isPublishedVersion: oaVenue.isPublishedVersion,
              ccfRank: "None",
              searchMatchMode: oaVenue.searchMatchMode,
              titleMatchScore: oaVenue.titleMatchScore,
            };
          }
        } else if (parsedArxiv) {
          arxivCommentCount++;
          const match = this.matcher.match({
            venueName: parsedArxiv.venueName,
            rawVenueName: parsedArxiv.rawText,
            sourceType: parsedArxiv.venueType,
            isWorkshop: parsedArxiv.isWorkshop,
          });

          if (match.rank !== "None" && match.entry) {
            matchedCcfCount++;
          }

          record = {
            schemaVersion: 1,
            itemKey: item.key,
            libraryID: item.libraryID,
            updatedAt: Date.now(),
            source: "arxiv-comment",
            openalexWorkId: oaVenue?.workId,
            arxivId,
            arxivComment: arxivMeta?.comment,
            arxivJournalRef: arxivMeta?.journalRef,
            isWorkshop: parsedArxiv.isWorkshop,
            venueName: parsedArxiv.venueName,
            rawVenueName: parsedArxiv.rawText,
            venueType: parsedArxiv.venueType,
            isPublishedVersion: false,
            ccfRank: match.rank,
            ccfAbbr: match.entry?.abbr,
            ccfName: match.entry?.name,
            ccfType: match.entry?.type,
            ccfCategoryZh: match.entry?.categoryZh,
            ccfCategoryEn: match.entry?.categoryEn,
            matchedBy: match.matchedBy,
            ccfMatchSimilarity: match.similarity,
          };
        } else if (oaVenue && (oaVenue.venueName || oaVenue.issns.length > 0)) {
          openAlexFoundCount++;
          const match = this.matcher.match({
            issns: oaVenue.issns,
            venueName: oaVenue.venueName,
            rawVenueName: oaVenue.rawVenueName,
            sourceType: oaVenue.venueType,
          });
          if (match.rank !== "None" && match.entry) {
            matchedCcfCount++;
          }
          record = {
            schemaVersion: 1,
            itemKey: item.key,
            libraryID: item.libraryID,
            updatedAt: Date.now(),
            source: "openalex",
            openalexWorkId: oaVenue.workId,
            arxivId,
            arxivComment: arxivMeta?.comment,
            arxivJournalRef: arxivMeta?.journalRef,
            venueName: oaVenue.venueName,
            rawVenueName: oaVenue.rawVenueName,
            venueType: oaVenue.venueType,
            issnL: oaVenue.issnL,
            issns: oaVenue.issns,
            isPublishedVersion: oaVenue.isPublishedVersion,
            ccfRank: match.rank,
            ccfAbbr: match.entry?.abbr,
            ccfName: match.entry?.name,
            ccfType: match.entry?.type,
            ccfCategoryZh: match.entry?.categoryZh,
            ccfCategoryEn: match.entry?.categoryEn,
            matchedBy: match.matchedBy,
            ccfMatchSimilarity: match.similarity,
            searchMatchMode: oaVenue.searchMatchMode,
            titleMatchScore: oaVenue.titleMatchScore,
          };
        } else if (oaQuotaExceeded) {
          continue;
        } else if (useFallback) {
          const localRec = this.matchLocalItem(item);
          if (localRec) {
            fallbackCount++;
            matchedCcfCount++;
            record = {
              ...localRec,
              arxivId,
              arxivComment: arxivMeta?.comment,
              arxivJournalRef: arxivMeta?.journalRef,
            };
          } else {
            record = {
              schemaVersion: 1,
              itemKey: item.key,
              libraryID: item.libraryID,
              updatedAt: Date.now(),
              source: "not-found",
              arxivId,
              arxivComment: arxivMeta?.comment,
              arxivJournalRef: arxivMeta?.journalRef,
              ccfRank: "None",
            };
          }
        } else {
          record = {
            schemaVersion: 1,
            itemKey: item.key,
            libraryID: item.libraryID,
            updatedAt: Date.now(),
            source: "not-found",
            arxivId,
            arxivComment: arxivMeta?.comment,
            arxivJournalRef: arxivMeta?.journalRef,
            ccfRank: "None",
          };
        }

        this.cacheStore.set(record);
        const cacheKey = `${item.libraryID}:${item.key}`;
        if (record.source === "not-found" && q) {
          this.lastAutoNotFoundFingerprint.set(
            cacheKey,
            getQueryFingerprint(q),
          );
        } else {
          this.lastAutoNotFoundFingerprint.delete(cacheKey);
        }
        refreshedIds.push(item.id);
      }

      if (refreshedIds.length > 0) {
        Zotero.Notifier.trigger("refresh", "item", refreshedIds);
        this.cacheStore.scheduleFlush(300);
      }

      if (pw && progressItem) {
        if (oaQuotaExceeded) {
          if (arxivCommentCount > 0) {
            progressItem.setProgress(100);
            progressItem.setText(
              `arXiv 备注识别 ${arxivCommentCount} 篇（命中 CCF ${matchedCcfCount} 篇）；OpenAlex 今日免费额度已耗尽，请配置免费 API Key。`,
            );
            pw.startCloseTimer(6500);
          } else {
            progressItem.setError();
            progressItem.setText(
              "OpenAlex 今日免费额度已耗尽，请在设置中配置免费 API Key。",
            );
            pw.startCloseTimer(7000);
          }
        } else {
          progressItem.setProgress(100);
          const summaryParts = [
            `完成 ${targets.length} 篇`,
            `命中 CCF ${matchedCcfCount} 篇`,
            `OpenAlex 来源 ${openAlexFoundCount} 篇`,
          ];
          if (arxivCommentCount > 0) {
            summaryParts.push(`arXiv 备注 ${arxivCommentCount} 篇`);
          }
          if (fallbackCount > 0) {
            summaryParts.push(`本地回退 ${fallbackCount} 篇`);
          }
          progressItem.setText(summaryParts.join(" · "));
          pw.startCloseTimer(4500);
        }
      }
    } catch (err) {
      Zotero.logError(err);
      if (err instanceof OpenAlexQuotaError) {
        stopDrainingQueue = true;
      }
      if (pw && progressItem) {
        progressItem.setError();
        if (err instanceof OpenAlexQuotaError) {
          progressItem.setText(
            "OpenAlex 今日免费额度已耗尽，请在设置中配置免费 API Key。",
          );
        } else {
          progressItem.setText(
            `查询失败: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
        pw.startCloseTimer(7000);
      }
    } finally {
      this.isQuerying = false;
    }

    if (stopDrainingQueue) {
      this.autoQueryQueue.clear();
    } else if (this.autoQueryQueue.size > 0) {
      const queuedItems = Array.from(this.autoQueryQueue.values());
      this.autoQueryQueue.clear();
      void Promise.resolve().then(() =>
        this.queryItems(queuedItems, { force: false, silent: true }),
      );
    }
  }

  private async collectLibraryItems(
    libraryIDs: number[],
  ): Promise<Zotero.Item[]> {
    const itemMap = new Map<string, Zotero.Item>();
    for (const libId of libraryIDs) {
      if (!Number.isFinite(libId) || libId <= 0) continue;
      const all = await Zotero.Items.getAll(libId, true, false);
      for (const item of all || []) {
        if (!item || !item.isRegularItem() || item.deleted || item.isFeedItem) {
          continue;
        }
        itemMap.set(`${item.libraryID}:${item.key}`, item);
      }
    }
    return Array.from(itemMap.values());
  }

  private async runOneClickBatchQuery(
    items: Zotero.Item[],
    scopeLabel: string,
    options: { force?: boolean } = {},
  ): Promise<{ total: number; pending: number; cancelled: boolean; busy: boolean }> {
    if (this.isQuerying) {
      const pw = new Zotero.ProgressWindow({ closeOnClick: true });
      pw.changeHeadline("OpenAlex CCF 评级");
      pw.addDescription("已有查询任务正在运行，请稍候。");
      pw.show();
      pw.startCloseTimer(3000);
      return { total: items.length, pending: 0, cancelled: false, busy: true };
    }

    const regularItems = items.filter(
      (item) =>
        Boolean(item) &&
        item.isRegularItem() &&
        !item.deleted &&
        !item.isFeedItem,
    );

    if (regularItems.length === 0) {
      const pw = new Zotero.ProgressWindow({ closeOnClick: true });
      pw.changeHeadline("OpenAlex CCF 一键查询");
      pw.addDescription(`${scopeLabel}中没有可查询的常规文献。`);
      pw.show();
      pw.startCloseTimer(3000);
      return { total: 0, pending: 0, cancelled: false, busy: false };
    }

    const force = Boolean(options.force);
    const pendingItems = force
      ? regularItems
      : regularItems.filter((item) => {
          const existing = this.cacheStore.get(item.libraryID, item.key);
          return !existing || existing.source === "not-found";
        });

    if (pendingItems.length === 0) {
      const pw = new Zotero.ProgressWindow({ closeOnClick: true });
      pw.changeHeadline("OpenAlex CCF 一键查询");
      pw.addDescription(
        `${scopeLabel}中的 ${regularItems.length} 篇文献均已有缓存结果（可使用“强制重新查询”刷新）。`,
      );
      pw.show();
      pw.startCloseTimer(3500);
      return {
        total: regularItems.length,
        pending: 0,
        cancelled: false,
        busy: false,
      };
    }

    if (pendingItems.length > BULK_CONFIRM_THRESHOLD) {
      const confirmed = Services.prompt.confirm(
        Zotero.getMainWindow(),
        "OpenAlex CCF 一键查询确认",
        `即将在「${scopeLabel}」中${force ? "强制重新" : ""}查询 ${pendingItems.length} 篇文献的 CCF 评级，是否继续？`,
      );
      if (!confirmed) {
        return {
          total: regularItems.length,
          pending: pendingItems.length,
          cancelled: true,
          busy: false,
        };
      }
    }

    await this.queryItems(pendingItems, { force, silent: false });
    return {
      total: regularItems.length,
      pending: pendingItems.length,
      cancelled: false,
      busy: false,
    };
  }

  async queryCollectionOrLibrary(
    target: CollectionMenuTarget,
    options: { force?: boolean } = {},
  ): Promise<{ total: number; pending: number; cancelled: boolean; busy: boolean }> {
    if (target.collections.length > 0) {
      let recursive = true;
      try {
        const pref = Zotero.Prefs.get("recursiveCollections");
        if (pref !== undefined) {
          recursive = Boolean(pref);
        }
      } catch {
        recursive = true;
      }

      const items = collectCollectionItems(target.collections, recursive);
      const label =
        target.collections.length === 1
          ? `分类「${target.collections[0].name}」`
          : `所选 ${target.collections.length} 个分类`;
      return await this.runOneClickBatchQuery(items, label, options);
    }

    const libIDs =
      target.libraryIDs.length > 0
        ? target.libraryIDs
        : [Zotero.Libraries.userLibraryID];
    const items = await this.collectLibraryItems(libIDs);
    const label = libIDs.length > 1 ? `所选 ${libIDs.length} 个文库` : "当前文库";
    return await this.runOneClickBatchQuery(items, label, options);
  }

  async queryCurrentView(
    options: { force?: boolean } = {},
  ): Promise<{ total: number; pending: number; cancelled: boolean; busy: boolean }> {
    const target = resolveCollectionMenuTarget({});
    if (target) {
      return await this.queryCollectionOrLibrary(target, options);
    }
    return await this.queryCurrentLibrary(options);
  }

  async queryCurrentLibrary(
    options: { force?: boolean } = {},
  ): Promise<{ total: number; pending: number; cancelled: boolean; busy: boolean }> {
    const pane = Zotero.getActiveZoteroPane?.();
    const libraryIDs: number[] = [];
    if (pane) {
      if (typeof pane.getSelectedLibraryIDs === "function") {
        try {
          for (const id of pane.getSelectedLibraryIDs() || []) {
            if (typeof id === "number" && id > 0) libraryIDs.push(id);
          }
        } catch {
          // ignore
        }
      } else if (typeof pane.getSelectedLibraryID === "function") {
        try {
          const id = pane.getSelectedLibraryID();
          if (typeof id === "number" && id > 0) libraryIDs.push(id);
        } catch {
          // ignore
        }
      }
    }

    if (libraryIDs.length === 0) {
      libraryIDs.push(Zotero.Libraries.userLibraryID);
    }

    return await this.queryCollectionOrLibrary(
      { collections: [], libraryIDs },
      options,
    );
  }

  searchGoogleScholar(items: Zotero.Item[]): void {
    const regularItems = items.filter((item) => item && item.isRegularItem());
    const urls: string[] = [];
    for (const item of regularItems) {
      const url = buildGoogleScholarUrl({
        title: safeGetField(item, "title"),
        doi: safeGetField(item, "DOI"),
        firstAuthorLastName: extractFirstAuthorLastName(item),
      });
      if (url) urls.push(url);
    }

    if (urls.length === 0) {
      const pw = new Zotero.ProgressWindow({ closeOnClick: true });
      pw.changeHeadline("Google Scholar 搜索");
      pw.addDescription("所选文献缺少标题或 DOI，无法构建 Google Scholar 搜索。");
      pw.show();
      pw.startCloseTimer(3500);
      return;
    }

    if (urls.length > 5) {
      const confirmed = Services.prompt.confirm(
        Zotero.getMainWindow(),
        "Google Scholar 搜索确认",
        `即将在默认浏览器中打开 ${urls.length} 个 Google Scholar 搜索页面，是否继续？`,
      );
      if (!confirmed) return;
    }

    for (const url of urls) {
      Zotero.launchURL(url);
    }
  }

  async writeBackVenue(items: Zotero.Item[]): Promise<void> {
    const regularItems = items.filter((item) => item && item.isRegularItem());
    if (regularItems.length === 0) return;

    const planned: Array<{ item: Zotero.Item; plan: VenueUpdatePlan }> = [];
    for (const item of regularItems) {
      const record = this.cacheStore.get(item.libraryID, item.key);
      const plan = planVenueUpdate(extractItemSnapshot(item), record);
      planned.push({ item, plan });
    }

    const preprintConversions = planned.filter(
      (p) => p.plan.needsTypeConversion,
    );
    let allowPreprintConversion = true;
    if (preprintConversions.length > 0) {
      allowPreprintConversion = Services.prompt.confirm(
        Zotero.getMainWindow(),
        "OpenAlex CCF 写回确认",
        `选中的文献中有 ${preprintConversions.length} 篇当前为“预印本 (Preprint)”，已从 OpenAlex 或 arXiv 备注识别到正式发表期刊/会议。\n是否将其条目类型转换为正式期刊/会议论文并写入来源字段？（原有标题、作者、笔记和附件将完整保留）`,
      );
    }

    let updatedCount = 0;
    let convertedCount = 0;
    let skippedCount = 0;
    const updatedIds: number[] = [];

    for (const { item, plan } of planned) {
      if (plan.action === "skip" || plan.action === "unchanged") {
        skippedCount++;
        continue;
      }
      if (plan.needsTypeConversion && !allowPreprintConversion) {
        skippedCount++;
        continue;
      }

      try {
        if (plan.needsTypeConversion && plan.targetItemType) {
          const typeId = Zotero.ItemTypes.getID(plan.targetItemType);
          item.setType(typeId);
          convertedCount++;
        }

        for (const [field, value] of Object.entries(plan.fieldsToSet)) {
          try {
            item.setField(field, value);
          } catch (fieldErr) {
            Zotero.logError(fieldErr);
          }
        }

        await item.saveTx();
        updatedCount++;
        updatedIds.push(item.id);
      } catch (err) {
        Zotero.logError(err);
        skippedCount++;
      }
    }

    if (updatedIds.length > 0) {
      Zotero.Notifier.trigger("refresh", "item", updatedIds);
    }

    const pw = new Zotero.ProgressWindow({ closeOnClick: true });
    pw.changeHeadline("OpenAlex 期刊写回");
    pw.addDescription(
      `已更新 ${updatedCount} 篇${
        convertedCount > 0 ? `（含 ${convertedCount} 篇预印本转正）` : ""
      }，跳过 ${skippedCount} 篇。`,
    );
    pw.show();
    pw.startCloseTimer(4500);
  }

  async clearItemsCache(items: Zotero.Item[]): Promise<void> {
    const ids: number[] = [];
    for (const item of items) {
      if (!item || !item.isRegularItem()) continue;
      this.lastAutoNotFoundFingerprint.delete(`${item.libraryID}:${item.key}`);
      if (this.cacheStore.delete(item.libraryID, item.key)) {
        ids.push(item.id);
      }
    }
    if (ids.length > 0) {
      Zotero.Notifier.trigger("refresh", "item", ids);
      await this.cacheStore.flushNow();
    }
  }

  async clearAllCache(): Promise<void> {
    this.cacheStore.clear();
    this.lastAutoNotFoundFingerprint.clear();
    await this.cacheStore.flushNow();
    Zotero.ItemTreeManager.refreshColumns();
  }

  async testOpenAlexConnection(overrideKey?: string): Promise<RateLimitStatus> {
    if (typeof overrideKey === "string") {
      this.client.setApiKey(overrideKey);
    } else {
      this.syncApiKeyFromPrefs();
    }
    try {
      return await this.client.checkRateLimit();
    } finally {
      this.syncApiKeyFromPrefs();
    }
  }

  getStats() {
    return {
      catalog: this.matcher.getCatalogStats(),
      cache: this.cacheStore.stats(),
    };
  }
}
