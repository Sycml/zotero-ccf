import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CacheStore } from "../src/core/cache-store";
import {
  MenuController,
  resolveCollectionMenuTarget,
} from "../src/zotero/menus";
import {
  collectCollectionItems,
  OpenAlexCCFPlugin,
} from "../src/zotero/plugin";
import { ToolbarController } from "../src/zotero/toolbar";

function makeItem(
  id: number,
  key: string,
  opts: {
    libraryID?: number;
    regular?: boolean;
    deleted?: boolean;
    isFeedItem?: boolean;
    doi?: string;
    title?: string;
  } = {},
): Zotero.Item {
  const fields: Record<string, string> = {
    title: opts.title ?? `Paper ${key}`,
    DOI: opts.doi ?? `10.1000/${key}`,
  };
  return {
    id,
    key,
    libraryID: opts.libraryID ?? 1,
    itemType: "journalArticle",
    deleted: opts.deleted ?? false,
    isFeedItem: opts.isFeedItem ?? false,
    isRegularItem: () => opts.regular ?? true,
    getField: (field: string) => fields[field] ?? "",
    setField: (field: string, value: string) => {
      fields[field] = value;
    },
    setType: () => {},
    getCreators: () => [],
    saveTx: async () => id,
  };
}

class MockProgressWindow {
  static descriptions: string[] = [];
  changeHeadline = vi.fn();
  addDescription = vi.fn((desc: string) => {
    MockProgressWindow.descriptions.push(desc);
  });
  show = vi.fn(() => true);
  startCloseTimer = vi.fn();
  close = vi.fn();
  ItemProgress = class {
    setProgress = vi.fn();
    setText = vi.fn();
    setIcon = vi.fn();
    setError = vi.fn();
  };
}

describe("collectCollectionItems", () => {
  it("collects deduplicated regular items recursively or non-recursively", () => {
    const itemA = makeItem(1, "A");
    const itemB = makeItem(2, "B");
    const attachment = makeItem(3, "ATT", { regular: false });
    const deleted = makeItem(4, "DEL", { deleted: true });
    const feed = makeItem(5, "FED", { isFeedItem: true });

    const subCollection: Zotero.Collection = {
      id: 20,
      libraryID: 1,
      name: "Sub",
      getChildItems: () => [itemA, itemB, deleted],
      getChildCollections: () => [],
    };

    const rootCollection: Zotero.Collection = {
      id: 10,
      libraryID: 1,
      name: "Root",
      getChildItems: () => [itemA, attachment, feed],
      getChildCollections: () => [subCollection],
    };

    const nonRecursive = collectCollectionItems([rootCollection], false);
    expect(nonRecursive.map((i) => i.key)).toEqual(["A"]);

    const recursive = collectCollectionItems([rootCollection], true);
    expect(recursive.map((i) => i.key)).toEqual(["A", "B"]);
  });
});

describe("resolveCollectionMenuTarget", () => {
  afterEach(() => {
    delete (globalThis as any).Zotero;
  });

  it("supports Zotero 10+ multi-select getSelectedCollections and ignores Trash/Feed rows", () => {
    const col: Zotero.Collection = {
      id: 11,
      libraryID: 1,
      name: "AI Papers",
      getChildItems: () => [],
    };

    (globalThis as any).Zotero = {
      getActiveZoteroPane: () => ({
        getSelectedCollections: () => [col],
        getSelectedCollection: () => {
          throw new Error("Removed in Zotero 10");
        },
        getCollectionTreeRows: () => [
          { isCollection: () => true, isTrash: () => false },
        ],
      }),
    };

    expect(resolveCollectionMenuTarget({})).toEqual({
      collections: [col],
      libraryIDs: [],
    });

    // Trash row returns null
    expect(
      resolveCollectionMenuTarget({
        collectionTreeRow: { isTrash: () => true },
      }),
    ).toBeNull();

    // Feed row returns null
    expect(
      resolveCollectionMenuTarget({
        collectionTreeRow: { isFeed: () => true },
      }),
    ).toBeNull();
  });

  it("falls back to Zotero 8/9 singular getSelectedCollection and getSelectedLibraryID", () => {
    (globalThis as any).Zotero = {
      getActiveZoteroPane: () => ({
        getSelectedCollection: () => false,
        getSelectedLibraryID: () => 2,
      }),
    };

    expect(resolveCollectionMenuTarget({})).toEqual({
      collections: [],
      libraryIDs: [2],
    });
  });
});

describe("OpenAlexCCFPlugin one-click batch query", () => {
  let confirmMock: ReturnType<typeof vi.fn>;
  let allLibraryItems: Zotero.Item[];
  let selectedCollections: Zotero.Collection[];

  beforeEach(() => {
    MockProgressWindow.descriptions = [];
    confirmMock = vi.fn(() => true);
    allLibraryItems = [];
    selectedCollections = [];

    (globalThis as any).Services = {
      prompt: {
        confirm: confirmMock,
        alert: vi.fn(),
      },
      locale: { appLocaleAsBCP47: "zh-CN" },
    };

    (globalThis as any).Zotero = {
      DataDirectory: { dir: "/tmp/zotero-test" },
      Libraries: { userLibraryID: 1 },
      ProgressWindow: MockProgressWindow,
      logError: vi.fn(),
      getMainWindow: () => null,
      getMainWindows: () => [],
      getActiveZoteroPane: () => ({
        getSelectedItems: () => [],
        getSelectedCollections: () => selectedCollections,
        getSelectedLibraryIDs: () => [1],
      }),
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
        getAll: async () => allLibraryItems,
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
    delete (globalThis as any).Services;
  });

  it("queries uncached items in the selected collection via queryCurrentView without confirmation for <= 100 items", async () => {
    const item1 = makeItem(1, "K1");
    const item2 = makeItem(2, "K2");
    selectedCollections = [
      {
        id: 50,
        libraryID: 1,
        name: "CV Papers",
        getChildItems: () => [item1, item2],
        getChildCollections: () => [],
      },
    ];

    const plugin = new OpenAlexCCFPlugin();
    const querySpy = vi.fn(async (inputs: any[]) => {
      const m = new Map();
      for (const q of inputs) {
        m.set(q.itemKey, {
          workId: `W-${q.itemKey}`,
          venueName: "CVPR",
          venueType: "conference",
          issns: [],
          isPublishedVersion: true,
          isPreprintOnly: false,
        });
      }
      return m;
    });
    (plugin as any).client.queryItems = querySpy;

    const res = await plugin.queryCurrentView();
    expect(res).toEqual({
      total: 2,
      pending: 2,
      cancelled: false,
      busy: false,
    });
    expect(confirmMock).not.toHaveBeenCalled();
    expect(querySpy).toHaveBeenCalledTimes(1);

    // Calling again should skip already-cached items
    const res2 = await plugin.queryCurrentView();
    expect(res2.pending).toBe(0);
    expect(querySpy).toHaveBeenCalledTimes(1);
  });

  it("asks confirmation before querying > 100 uncached items and cancels cleanly if declined", async () => {
    allLibraryItems = Array.from({ length: 105 }, (_, idx) =>
      makeItem(idx + 1, `BULK${idx + 1}`),
    );
    confirmMock.mockReturnValue(false);

    const plugin = new OpenAlexCCFPlugin();
    const querySpy = vi.fn();
    (plugin as any).client.queryItems = querySpy;

    const res = await plugin.queryCurrentLibrary();
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(res).toEqual({
      total: 105,
      pending: 105,
      cancelled: true,
      busy: false,
    });
    expect(querySpy).not.toHaveBeenCalled();
  });
});

describe("MenuController and ToolbarController", () => {
  afterEach(() => {
    delete (globalThis as any).Zotero;
  });

  it("registers item, collection, and Tools menus and unregisters all of them", () => {
    const registeredTargets: string[] = [];
    const unregisteredIDs: string[] = [];

    (globalThis as any).Zotero = {
      logError: vi.fn(),
      MenuManager: {
        registerMenu: vi.fn((opts: any) => {
          registeredTargets.push(opts.target);
          return opts.menuID;
        }),
        unregisterMenu: vi.fn((id: string) => {
          unregisteredIDs.push(id);
        }),
      },
    };

    const controller = new MenuController();
    controller.register("chrome://openalex-ccf/", new CacheStore(), {
      queryItems: async () => {},
      queryCollectionOrLibrary: async () => {},
      queryCurrentLibrary: async () => {},
      searchGoogleScholar: () => {},
      writeBackVenue: async () => {},
      clearItemsCache: async () => {},
    });

    expect(registeredTargets).toEqual([
      "main/library/item",
      "main/library/collection",
      "main/menubar/tools",
    ]);

    controller.unregister();
    expect(unregisteredIDs).toEqual([
      "openalex-ccf-item-menu",
      "openalex-ccf-collection-menu",
      "openalex-ccf-tools-menu",
    ]);
  });

  it("injects toolbar button idempotently, fires click callback, and cleans up on unregister", () => {
    const listeners = new Map<string, Set<() => void>>();
    const createdButtons: any[] = [];
    const children: any[] = [];
    const searchEl = {
      tagName: "search-textbox",
      parentElement: null as any,
      previousElementSibling: null,
    };

    const toolbar: any = {
      children,
      querySelector: (selector: string) => {
        if (selector.includes("data-openalex-ccf-toolbar")) {
          return createdButtons.find((b) => !b._removed) || null;
        }
        if (selector.includes("zotero-tb-search")) {
          return searchEl;
        }
        return null;
      },
      insertBefore: (el: any, ref: any) => {
        const idx = children.indexOf(ref);
        if (idx >= 0) children.splice(idx, 0, el);
        else children.push(el);
      },
      appendChild: (el: any) => children.push(el),
    };
    searchEl.parentElement = toolbar;
    children.push(searchEl);

    const mockDoc: any = {
      querySelectorAll: (selector: string) => {
        if (selector.includes("zotero-items-toolbar")) return [toolbar];
        if (selector.includes("data-openalex-ccf-toolbar")) {
          return createdButtons.filter((b) => !b._removed);
        }
        return [];
      },
      createXULElement: (tag: string) => {
        const attrs: Record<string, string> = {};
        const el: any = {
          tagName: tag,
          _removed: false,
          attrs,
          setAttribute: (k: string, v: string) => {
            attrs[k] = v;
          },
          addEventListener: (evt: string, fn: () => void) => {
            if (!listeners.has(evt)) listeners.set(evt, new Set());
            listeners.get(evt)!.add(fn);
          },
          removeEventListener: (evt: string, fn: () => void) => {
            listeners.get(evt)?.delete(fn);
          },
          remove: () => {
            el._removed = true;
            const idx = children.indexOf(el);
            if (idx >= 0) children.splice(idx, 1);
          },
        };
        createdButtons.push(el);
        return el;
      },
    };

    const mockWin: any = { document: mockDoc };
    const unregisterObserver = vi.fn();

    (globalThis as any).Zotero = {
      logError: vi.fn(),
      getMainWindows: () => [mockWin],
      Notifier: {
        registerObserver: () => "tab-obs-1",
        unregisterObserver,
      },
    };

    const onClick = vi.fn();
    const toolbarController = new ToolbarController();
    toolbarController.register("chrome://openalex-ccf/", onClick);
    // Calling attachToWindow again must be idempotent
    toolbarController.attachToWindow(mockWin);

    expect(createdButtons).toHaveLength(1);
    expect(children[0]).toBe(createdButtons[0]);
    expect(children[1]).toBe(searchEl);
    expect(createdButtons[0].attrs["data-l10n-id"]).toBe(
      "openalex-ccf-toolbar-query",
    );

    // Simulate clicking toolbar button
    for (const fn of listeners.get("command") || []) fn();
    expect(onClick).toHaveBeenCalledTimes(1);

    // Unregister cleans up DOM and tab observer
    toolbarController.unregister();
    expect(createdButtons[0]._removed).toBe(true);
    expect(listeners.get("command")?.size ?? 0).toBe(0);
    expect(unregisterObserver).toHaveBeenCalledWith("tab-obs-1");
  });
});
