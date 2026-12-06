import ccfCatalogRaw from "../data/ccf-2026.json";
import venueAliasesRaw from "../data/venue-aliases.json";
import { CacheStore } from "../core/cache-store";
import { CCFMatcher, normalizeIssn } from "../core/ccf-matcher";
import {
  extractArxivId,
  normalizeDoi,
  OpenAlexClient,
  OpenAlexQuotaError,
} from "../core/openalex-client";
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
  RateLimitStatus,
} from "../types/openalex";
import { ColumnManager, PLUGIN_ID } from "./columns";
import { MenuController } from "./menus";
import { AutoQueryNotifier } from "./notifier";
import { ZoteroStorageAdapter } from "./storage-adapter";

const PREF_API_KEY = "extensions.openalex-ccf.apiKey";
const PREF_LOCAL_FALLBACK = "extensions.openalex-ccf.fallbackToLocalMetadata";
const STYLE_ELEMENT_ID = "openalex-ccf-style";
const FTL_FILENAME = "openalex-ccf.ftl";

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
  const title = safeGetField(item, "title");
  const year = parseYear(safeGetField(item, "date"));
  const arxivId = extractArxivId({ doi, url, extra }) || undefined;

  return {
    itemKey: item.key,
    libraryID: item.libraryID,
    title: title || undefined,
    doi: normalizeDoi(doi) || undefined,
    arxivId,
    year,
    firstAuthorLastName: extractFirstAuthorLastName(item),
    url: url || undefined,
    extra: extra || undefined,
  };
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

export class OpenAlexCCFPlugin {
  private id = PLUGIN_ID;
  private version = "1.0.0";
  private rootURI = "";
  private initialized = false;
  private prefPaneID: string | null = null;
  private isQuerying = false;

  private readonly matcher: CCFMatcher;
  private readonly cacheStore: CacheStore;
  private readonly client: OpenAlexClient;
  private readonly columnManager = new ColumnManager();
  private readonly menuController = new MenuController();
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
    this.version = params.version || "1.0.0";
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
      writeBackVenue: (items) => this.writeBackVenue(items),
      clearItemsCache: (items) => this.clearItemsCache(items),
    });

    this.notifier.register();
    Zotero.ItemTreeManager.refreshColumns();
  }

  async shutdown(): Promise<void> {
    if (!this.initialized) return;
    this.initialized = false;

    this.notifier.unregister();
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
  }

  onMainWindowUnload(win: Window & Record<string, any>): void {
    const doc = win?.document;
    if (!doc) return;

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
    };
  }

  async queryItems(
    items: Zotero.Item[],
    options: { force?: boolean; silent?: boolean } = {},
  ): Promise<void> {
    if (this.isQuerying) {
      if (!options.silent) {
        const pw = new Zotero.ProgressWindow({ closeOnClick: true });
        pw.changeHeadline("OpenAlex CCF 评级");
        pw.addDescription("已有查询任务正在运行，请稍候。");
        pw.show();
        pw.startCloseTimer(3000);
      }
      return;
    }

    const dedupedMap = new Map<string, Zotero.Item>();
    for (const item of items) {
      if (!item || !item.isRegularItem()) continue;
      dedupedMap.set(`${item.libraryID}:${item.key}`, item);
    }

    const targets = Array.from(dedupedMap.values()).filter((item) => {
      if (options.force) return true;
      const existing = this.cacheStore.get(item.libraryID, item.key);
      return !existing || existing.source === "not-found";
    });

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
    const useFallback = Boolean(Zotero.Prefs.get(PREF_LOCAL_FALLBACK, true));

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
    let fallbackCount = 0;

    try {
      const queryInputs = targets.map(extractQueryInput);
      const oaResults = await this.client.queryItems(
        queryInputs,
        (completed, total) => {
          if (progressItem) {
            const pct = Math.max(10, Math.round((completed / total) * 90));
            progressItem.setProgress(pct);
            progressItem.setText(`正在检索 OpenAlex (${completed}/${total})...`);
          }
        },
      );

      for (const item of targets) {
        const oaVenue = oaResults.get(item.key) || null;
        let record: CachedVenueRecord;

        if (oaVenue && (oaVenue.venueName || oaVenue.issns.length > 0)) {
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
            };
          } else {
            record = {
              schemaVersion: 1,
              itemKey: item.key,
              libraryID: item.libraryID,
              updatedAt: Date.now(),
              source: "openalex",
              openalexWorkId: oaVenue.workId,
              venueName: oaVenue.venueName,
              rawVenueName: oaVenue.rawVenueName,
              venueType: oaVenue.venueType,
              issnL: oaVenue.issnL,
              issns: oaVenue.issns,
              isPublishedVersion: oaVenue.isPublishedVersion,
              ccfRank: "None",
            };
          }
        } else if (useFallback) {
          const localRec = this.matchLocalItem(item);
          if (localRec) {
            fallbackCount++;
            matchedCcfCount++;
            record = localRec;
          } else {
            record = {
              schemaVersion: 1,
              itemKey: item.key,
              libraryID: item.libraryID,
              updatedAt: Date.now(),
              source: "not-found",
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
            ccfRank: "None",
          };
        }

        this.cacheStore.set(record);
        refreshedIds.push(item.id);
      }

      if (refreshedIds.length > 0) {
        Zotero.Notifier.trigger("refresh", "item", refreshedIds);
        this.cacheStore.scheduleFlush(300);
      }

      if (pw && progressItem) {
        progressItem.setProgress(100);
        const summaryParts = [
          `完成 ${targets.length} 篇`,
          `命中 CCF ${matchedCcfCount} 篇`,
          `OpenAlex 来源 ${openAlexFoundCount} 篇`,
        ];
        if (fallbackCount > 0) {
          summaryParts.push(`本地回退 ${fallbackCount} 篇`);
        }
        progressItem.setText(summaryParts.join(" · "));
        pw.startCloseTimer(4500);
      }
    } catch (err) {
      Zotero.logError(err);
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
        `选中的文献中有 ${preprintConversions.length} 篇当前为“预印本 (Preprint)”，但 OpenAlex 已查到正式发表期刊/会议。\n是否将其条目类型转换为正式期刊/会议论文并写入来源字段？（原有标题、作者、笔记和附件将完整保留）`,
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
