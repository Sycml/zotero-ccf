export const PREF_AUTO_QUERY_ON_ADD = "extensions.openalex-ccf.autoQueryOnAdd";

type TimerHandle = ReturnType<typeof setTimeout>;

interface TimerApi {
  setTimeout: (fn: () => void, ms: number) => TimerHandle;
  clearTimeout: (handle: TimerHandle) => void;
}

export interface AutoQueryNotifierOptions {
  debounceMs?: number;
  recentAddWindowMs?: number;
  now?: () => number;
}

function resolveTimerApi(): TimerApi {
  if (
    typeof globalThis.setTimeout === "function" &&
    typeof globalThis.clearTimeout === "function"
  ) {
    return {
      setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
      clearTimeout: (handle) => globalThis.clearTimeout(handle),
    };
  }

  try {
    const cu = (globalThis as Record<string, any>).ChromeUtils;
    if (cu && typeof cu.importESModule === "function") {
      const mod = cu.importESModule("resource://gre/modules/Timer.sys.mjs");
      if (
        typeof mod?.setTimeout === "function" &&
        typeof mod?.clearTimeout === "function"
      ) {
        return {
          setTimeout: (fn, ms) => mod.setTimeout(fn, ms),
          clearTimeout: (handle) => mod.clearTimeout(handle),
        };
      }
    }
  } catch {
    // Fall back to main window timers below
  }

  const win = Zotero.getMainWindow?.();
  if (
    win &&
    typeof win.setTimeout === "function" &&
    typeof win.clearTimeout === "function"
  ) {
    return {
      setTimeout: (fn, ms) => win.setTimeout(fn, ms),
      clearTimeout: (handle) => win.clearTimeout(handle),
    };
  }

  throw new Error("No timer API available for AutoQueryNotifier");
}

function isAutoQueryEnabled(): boolean {
  try {
    const raw = Zotero.Prefs.get(PREF_AUTO_QUERY_ON_ADD, true);
    return raw === undefined ? true : Boolean(raw);
  } catch {
    return true;
  }
}

export class AutoQueryNotifier {
  private observerID: string | null = null;
  private pendingIds = new Set<number>();
  private recentlyAddedAt = new Map<number, number>();
  private debounceTimer: TimerHandle | null = null;
  private activeTimerApi: TimerApi | null = null;
  private readonly onBatchReady: (items: Zotero.Item[]) => Promise<void>;
  private readonly debounceMs: number;
  private readonly recentAddWindowMs: number;
  private readonly now: () => number;

  constructor(
    onBatchReady: (items: Zotero.Item[]) => Promise<void>,
    options: AutoQueryNotifierOptions = {},
  ) {
    this.onBatchReady = onBatchReady;
    this.debounceMs = options.debounceMs ?? 1500;
    this.recentAddWindowMs = options.recentAddWindowMs ?? 120_000;
    this.now = options.now ?? (() => Date.now());
  }

  register(): void {
    this.observerID = Zotero.Notifier.registerObserver(
      {
        notify: (event, type, ids) => {
          if (type !== "item") return;

          if (event === "delete" || event === "trash") {
            for (const rawId of ids) {
              const numId = Number(rawId);
              if (Number.isFinite(numId) && numId > 0) {
                this.pendingIds.delete(numId);
                this.recentlyAddedAt.delete(numId);
              }
            }
            return;
          }

          if (event !== "add" && event !== "modify") return;
          if (!isAutoQueryEnabled()) return;

          const currentTime = this.now();
          this.pruneRecentlyAdded(currentTime);

          let addedAny = false;
          for (const rawId of ids) {
            const numId = Number(rawId);
            if (!Number.isFinite(numId) || numId <= 0) continue;

            if (event === "add") {
              this.recentlyAddedAt.set(numId, currentTime);
              this.pendingIds.add(numId);
              addedAny = true;
            } else if (event === "modify" && this.recentlyAddedAt.has(numId)) {
              // Translators / PDF recognition / DOI plugins may populate metadata shortly after add
              this.pendingIds.add(numId);
              addedAny = true;
            }
          }

          if (addedAny && this.pendingIds.size > 0) {
            this.scheduleFlush();
          }
        },
      },
      ["item"],
      "openalex-ccf-item-observer",
    );
  }

  private pruneRecentlyAdded(currentTime: number): void {
    for (const [id, ts] of this.recentlyAddedAt.entries()) {
      if (currentTime - ts > this.recentAddWindowMs) {
        this.recentlyAddedAt.delete(id);
      }
    }
  }

  private scheduleFlush(): void {
    const timers = resolveTimerApi();
    if (this.debounceTimer !== null) {
      (this.activeTimerApi ?? timers).clearTimeout(this.debounceTimer);
    }
    this.activeTimerApi = timers;
    this.debounceTimer = timers.setTimeout(() => {
      this.debounceTimer = null;
      void this.flushPending();
    }, this.debounceMs);
  }

  private async flushPending(): Promise<void> {
    if (this.pendingIds.size === 0) return;
    const ids = Array.from(this.pendingIds);
    this.pendingIds.clear();

    try {
      const items = await Zotero.Items.getAsync(ids);
      const regularItems = (Array.isArray(items) ? items : []).filter(
        (item) =>
          Boolean(item) &&
          item.isRegularItem() &&
          !item.deleted &&
          !item.isFeedItem,
      );
      if (regularItems.length > 0) {
        await this.onBatchReady(regularItems);
      }
    } catch (err) {
      Zotero.logError(err);
    }
  }

  unregister(): void {
    if (this.debounceTimer !== null) {
      try {
        (this.activeTimerApi ?? resolveTimerApi()).clearTimeout(
          this.debounceTimer,
        );
      } catch (err) {
        Zotero.logError(err);
      }
      this.debounceTimer = null;
    }
    this.activeTimerApi = null;
    this.pendingIds.clear();
    this.recentlyAddedAt.clear();
    if (this.observerID) {
      try {
        Zotero.Notifier.unregisterObserver(this.observerID);
      } catch (err) {
        Zotero.logError(err);
      }
      this.observerID = null;
    }
  }
}
