import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AutoQueryNotifier,
  PREF_AUTO_QUERY_ON_ADD,
} from "../src/zotero/notifier";
import { OpenAlexCCFPlugin } from "../src/zotero/plugin";

interface MockItemOptions {
  id: number;
  key: string;
  libraryID?: number;
  itemType?: string;
  regular?: boolean;
  deleted?: boolean;
  isFeedItem?: boolean;
  fields?: Record<string, string>;
}

function createMockItem(opts: MockItemOptions): Zotero.Item {
  const fields = opts.fields ?? {};
  return {
    id: opts.id,
    key: opts.key,
    libraryID: opts.libraryID ?? 1,
    itemType: opts.itemType ?? "journalArticle",
    deleted: opts.deleted ?? false,
    isFeedItem: opts.isFeedItem ?? false,
    isRegularItem: () => opts.regular ?? true,
    getField: (field: string) => fields[field] ?? "",
    setField: (field: string, value: string) => {
      fields[field] = value;
    },
    setType: () => {},
    getCreators: () => [],
    saveTx: async () => opts.id,
  };
}

describe("AutoQueryNotifier", () => {
  let registeredObserver: Zotero.Notifier.Observer | null = null;
  let prefsStore: Record<string, any> = {};
  let itemsById = new Map<number, Zotero.Item>();
  let unregisterSpy: ReturnType<typeof vi.fn>;
  let logErrorSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    registeredObserver = null;
    prefsStore = {};
    itemsById = new Map();
    unregisterSpy = vi.fn();
    logErrorSpy = vi.fn();

    (globalThis as any).Zotero = {
      DataDirectory: { dir: "/tmp/zotero-test" },
      logError: logErrorSpy,
      getMainWindow: () => null,
      getMainWindows: () => [],
      Prefs: {
        get: (key: string) => prefsStore[key],
        set: (key: string, val: any) => {
          prefsStore[key] = val;
        },
        clear: (key: string) => {
          delete prefsStore[key];
        },
        registerObserver: () => Symbol("pref"),
        unregisterObserver: () => {},
      },
      Notifier: {
        registerObserver: (obs: Zotero.Notifier.Observer) => {
          registeredObserver = obs;
          return "obs-1";
        },
        unregisterObserver: unregisterSpy,
        trigger: vi.fn(),
      },
      Items: {
        getAsync: async (ids: number[]) =>
          ids
            .map((id) => itemsById.get(id))
            .filter((item): item is Zotero.Item => Boolean(item)),
      },
      ItemTreeManager: {
        refreshColumns: vi.fn(),
      },
      HTTP: {
        request: vi.fn(),
      },
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (globalThis as any).Zotero;
  });

  it("triggers debounced batch query on item add without needing Zotero.setTimeout", async () => {
    const onBatchReady = vi.fn(async () => {});
    const item1 = createMockItem({
      id: 101,
      key: "AAA111",
      fields: { title: "Paper One", DOI: "10.1000/one" },
    });
    const item2 = createMockItem({
      id: 102,
      key: "BBB222",
      fields: { title: "Paper Two", DOI: "10.1000/two" },
    });
    itemsById.set(101, item1);
    itemsById.set(102, item2);

    // Explicitly verify Zotero.setTimeout does NOT exist in mock Zotero runtime
    expect((globalThis as any).Zotero.setTimeout).toBeUndefined();

    const notifier = new AutoQueryNotifier(onBatchReady, { debounceMs: 1500 });
    notifier.register();
    expect(registeredObserver).not.toBeNull();

    // Two rapid imports should coalesce into one batch
    registeredObserver!.notify("add", "item", [101]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(onBatchReady).not.toHaveBeenCalled();

    registeredObserver!.notify("add", "item", [102]);
    await vi.advanceTimersByTimeAsync(1500);

    expect(onBatchReady).toHaveBeenCalledTimes(1);
    expect(onBatchReady).toHaveBeenCalledWith([item1, item2]);
    expect(logErrorSpy).not.toHaveBeenCalled();

    notifier.unregister();
    expect(unregisterSpy).toHaveBeenCalledWith("obs-1");
  });

  it("defaults autoQueryOnAdd to true when pref is undefined and respects explicit false", async () => {
    const onBatchReady = vi.fn(async () => {});
    const item1 = createMockItem({ id: 201, key: "CCC111" });
    itemsById.set(201, item1);

    const notifier = new AutoQueryNotifier(onBatchReady, { debounceMs: 500 });
    notifier.register();

    // Pref unset (undefined) -> should default to enabled
    registeredObserver!.notify("add", "item", [201]);
    await vi.advanceTimersByTimeAsync(500);
    expect(onBatchReady).toHaveBeenCalledTimes(1);

    // Explicitly disabled -> should NOT trigger
    prefsStore[PREF_AUTO_QUERY_ON_ADD] = false;
    registeredObserver!.notify("add", "item", [201]);
    await vi.advanceTimersByTimeAsync(500);
    expect(onBatchReady).toHaveBeenCalledTimes(1);

    notifier.unregister();
  });

  it("triggers on modify only for recently added items (e.g. PDF metadata recognition)", async () => {
    let fakeNow = 10_000;
    const onBatchReady = vi.fn(async () => {});
    const recentItem = createMockItem({ id: 301, key: "REC111" });
    const oldItem = createMockItem({ id: 302, key: "OLD222" });
    itemsById.set(301, recentItem);
    itemsById.set(302, oldItem);

    const notifier = new AutoQueryNotifier(onBatchReady, {
      debounceMs: 500,
      recentAddWindowMs: 60_000,
      now: () => fakeNow,
    });
    notifier.register();

    // Modify on an old item that was never recently added -> ignored
    registeredObserver!.notify("modify", "item", [302]);
    await vi.advanceTimersByTimeAsync(500);
    expect(onBatchReady).not.toHaveBeenCalled();

    // Add item, then modify 5s later (metadata populated) -> both fire
    registeredObserver!.notify("add", "item", [301]);
    await vi.advanceTimersByTimeAsync(500);
    expect(onBatchReady).toHaveBeenCalledTimes(1);

    fakeNow += 5_000;
    registeredObserver!.notify("modify", "item", [301]);
    await vi.advanceTimersByTimeAsync(500);
    expect(onBatchReady).toHaveBeenCalledTimes(2);

    // Modify after recentAddWindowMs expires -> ignored
    fakeNow += 65_000;
    registeredObserver!.notify("modify", "item", [301]);
    await vi.advanceTimersByTimeAsync(500);
    expect(onBatchReady).toHaveBeenCalledTimes(2);

    notifier.unregister();
  });

  it("ignores non-regular, deleted, feed, and trashed items", async () => {
    const onBatchReady = vi.fn(async () => {});
    itemsById.set(401, createMockItem({ id: 401, key: "ATT1", regular: false }));
    itemsById.set(402, createMockItem({ id: 402, key: "DEL2", deleted: true }));
    itemsById.set(403, createMockItem({ id: 403, key: "FED3", isFeedItem: true }));
    const toTrash = createMockItem({ id: 404, key: "TRS4" });
    itemsById.set(404, toTrash);

    const notifier = new AutoQueryNotifier(onBatchReady, { debounceMs: 500 });
    notifier.register();

    registeredObserver!.notify("add", "item", [401, 402, 403, 404]);
    registeredObserver!.notify("trash", "item", [404]);
    await vi.advanceTimersByTimeAsync(500);

    expect(onBatchReady).not.toHaveBeenCalled();
    notifier.unregister();
  });
});

describe("OpenAlexCCFPlugin auto-query queueing and deduplication", () => {
  beforeEach(() => {
    (globalThis as any).Zotero = {
      DataDirectory: { dir: "/tmp/zotero-test" },
      logError: vi.fn(),
      getMainWindow: () => null,
      getMainWindows: () => [],
      Prefs: {
        get: () => undefined,
        set: () => {},
        clear: () => {},
        registerObserver: () => Symbol("pref"),
        unregisterObserver: () => {},
      },
      Notifier: {
        registerObserver: () => "obs-1",
        unregisterObserver: () => {},
        trigger: vi.fn(),
      },
      Items: {
        getAsync: async () => [],
      },
      ItemTreeManager: {
        refreshColumns: vi.fn(),
      },
      HTTP: {
        request: vi.fn(),
      },
    };
  });

  afterEach(() => {
    delete (globalThis as any).Zotero;
  });

  it("queues silent auto-queries arriving while another query is in flight", async () => {
    const plugin = new OpenAlexCCFPlugin();
    const queriedKeys: string[][] = [];

    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    let callCount = 0;
    (plugin as any).client.queryItems = vi.fn(async (inputs: any[]) => {
      callCount++;
      queriedKeys.push(inputs.map((i) => i.itemKey));
      if (callCount === 1) {
        await firstGate;
      }
      const result = new Map();
      for (const q of inputs) {
        result.set(q.itemKey, {
          workId: `W-${q.itemKey}`,
          venueName: "IEEE/CVF Conference on Computer Vision and Pattern Recognition",
          venueType: "conference",
          issns: [],
          isPublishedVersion: true,
          isPreprintOnly: false,
        });
      }
      return result;
    });

    const item1 = createMockItem({
      id: 1,
      key: "ITEM1",
      fields: { title: "First Paper", DOI: "10.1000/1" },
    });
    const item2 = createMockItem({
      id: 2,
      key: "ITEM2",
      fields: { title: "Second Paper", DOI: "10.1000/2" },
    });

    const firstPromise = plugin.queryItems([item1], {
      force: false,
      silent: true,
    });
    // While first query is still running, second silent import arrives
    await plugin.queryItems([item2], { force: false, silent: true });

    releaseFirst();
    await firstPromise;
    // Allow queued drain microtask + async queryItems to settle
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(queriedKeys).toEqual([["ITEM1"], ["ITEM2"]]);
    expect(plugin.getStats().cache.total).toBe(2);
  });

  it("skips empty-metadata items until metadata arrives, and avoids re-querying unchanged not-found items", async () => {
    const plugin = new OpenAlexCCFPlugin();
    const querySpy = vi.fn(async (inputs: any[]) => {
      const result = new Map();
      for (const q of inputs) {
        if (q.doi === "10.1000/found") {
          result.set(q.itemKey, {
            workId: "W-FOUND",
            venueName: "NeurIPS",
            venueType: "conference",
            issns: [],
            isPublishedVersion: true,
            isPreprintOnly: false,
          });
        } else {
          result.set(q.itemKey, null);
        }
      }
      return result;
    });
    (plugin as any).client.queryItems = querySpy;

    // 1. Freshly added item with no title/DOI yet -> should be skipped without caching not-found
    const fields: Record<string, string> = {};
    const item = createMockItem({ id: 10, key: "DELAYED1", fields });

    await plugin.queryItems([item], { force: false, silent: true });
    expect(querySpy).toHaveBeenCalledTimes(0);
    expect(plugin.getStats().cache.total).toBe(0);

    // 2. Preliminary title added -> queried once, returns not-found
    fields.title = "Unrecognized Preliminary Title";
    await plugin.queryItems([item], { force: false, silent: true });
    expect(querySpy).toHaveBeenCalledTimes(1);
    expect(plugin.getStats().cache.notFound).toBe(1);

    // 3. Unrelated modify (e.g. tag added, title/DOI unchanged) -> NOT re-queried
    await plugin.queryItems([item], { force: false, silent: true });
    expect(querySpy).toHaveBeenCalledTimes(1);

    // 4. DOI populated later -> fingerprint changes -> automatically re-queried and matched!
    fields.DOI = "10.1000/found";
    await plugin.queryItems([item], { force: false, silent: true });
    expect(querySpy).toHaveBeenCalledTimes(2);
    expect(plugin.getStats().cache.rankA).toBe(1);
    expect(plugin.getStats().cache.notFound).toBe(0);
  });
});
