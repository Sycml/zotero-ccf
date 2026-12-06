export const PREF_AUTO_QUERY_ON_ADD = "extensions.openalex-ccf.autoQueryOnAdd";

export class AutoQueryNotifier {
  private observerID: string | null = null;
  private pendingIds = new Set<number>();
  private debounceTimer: number | null = null;
  private onBatchReady: (items: Zotero.Item[]) => Promise<void>;

  constructor(onBatchReady: (items: Zotero.Item[]) => Promise<void>) {
    this.onBatchReady = onBatchReady;
  }

  register(): void {
    this.observerID = Zotero.Notifier.registerObserver(
      {
        notify: (event, type, ids) => {
          if (type !== "item" || event !== "add") return;
          const autoEnabled = Boolean(
            Zotero.Prefs.get(PREF_AUTO_QUERY_ON_ADD, true),
          );
          if (!autoEnabled) return;

          for (const rawId of ids) {
            const numId = Number(rawId);
            if (Number.isFinite(numId) && numId > 0) {
              this.pendingIds.add(numId);
            }
          }
          if (this.pendingIds.size > 0) {
            this.scheduleFlush();
          }
        },
      },
      ["item"],
      "openalex-ccf-item-observer",
    );
  }

  private scheduleFlush(): void {
    if (this.debounceTimer !== null) {
      Zotero.clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = Zotero.setTimeout(() => {
      this.debounceTimer = null;
      void this.flushPending();
    }, 1500);
  }

  private async flushPending(): Promise<void> {
    if (this.pendingIds.size === 0) return;
    const ids = Array.from(this.pendingIds);
    this.pendingIds.clear();

    try {
      const items = await Zotero.Items.getAsync(ids);
      const regularItems = items.filter((item) => item && item.isRegularItem());
      if (regularItems.length > 0) {
        await this.onBatchReady(regularItems);
      }
    } catch (err) {
      Zotero.logError(err);
    }
  }

  unregister(): void {
    if (this.debounceTimer !== null) {
      Zotero.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.pendingIds.clear();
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
