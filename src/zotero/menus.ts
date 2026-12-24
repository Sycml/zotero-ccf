import type { CacheStore } from "../core/cache-store";
import { PLUGIN_ID } from "./columns";

export interface CollectionMenuTarget {
  collections: Zotero.Collection[];
  libraryIDs: number[];
}

export interface MenuPluginCallbacks {
  queryItems(items: Zotero.Item[], options: { force: boolean }): Promise<void>;
  queryCollectionOrLibrary(
    target: CollectionMenuTarget,
    options: { force: boolean },
  ): Promise<unknown>;
  queryCurrentLibrary(options: { force: boolean }): Promise<unknown>;
  searchGoogleScholar(items: Zotero.Item[]): void;
  writeBackVenue(items: Zotero.Item[]): Promise<void>;
  clearItemsCache(items: Zotero.Item[]): Promise<void>;
}

function resolveRegularItems(context: Zotero.MenuContext): Zotero.Item[] {
  const rawItems =
    context.items && context.items.length > 0
      ? context.items
      : Zotero.getActiveZoteroPane()?.getSelectedItems() || [];
  return rawItems.filter((item) => item && item.isRegularItem());
}

function isNonQueryableTreeRow(row?: Zotero.CollectionTreeRow | null): boolean {
  if (!row) return false;
  try {
    if (row.isTrash?.() || row.isFeed?.() || row.isFeeds?.()) {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function resolveCollectionMenuTarget(
  context: Partial<Zotero.MenuContext> = {},
): CollectionMenuTarget | null {
  const pane = Zotero.getActiveZoteroPane?.();
  const rows: Zotero.CollectionTreeRow[] = [];

  if (Array.isArray(context.collectionTreeRows) && context.collectionTreeRows.length > 0) {
    rows.push(...context.collectionTreeRows);
  } else if (context.collectionTreeRow) {
    rows.push(context.collectionTreeRow);
  } else if (pane && typeof pane.getCollectionTreeRows === "function") {
    try {
      const selectedRows = pane.getCollectionTreeRows();
      if (Array.isArray(selectedRows)) rows.push(...selectedRows);
    } catch {
      // ignore
    }
  } else if (pane && typeof pane.getCollectionTreeRow === "function") {
    try {
      const row = pane.getCollectionTreeRow();
      if (row) rows.push(row);
    } catch {
      // ignore
    }
  }

  if (rows.length > 0 && rows.every((row) => isNonQueryableTreeRow(row))) {
    return null;
  }

  const collections: Zotero.Collection[] = [];
  const seenCollectionIds = new Set<number>();
  const addCollection = (col?: Zotero.Collection | false | null) => {
    if (!col || typeof col !== "object" || typeof col.id !== "number") return;
    if (seenCollectionIds.has(col.id)) return;
    seenCollectionIds.add(col.id);
    collections.push(col);
  };

  if (Array.isArray(context.collections)) {
    for (const col of context.collections) addCollection(col);
  }
  if (context.collection) {
    addCollection(context.collection);
  }
  if (collections.length === 0 && pane) {
    if (typeof pane.getSelectedCollections === "function") {
      try {
        for (const col of pane.getSelectedCollections() || []) {
          addCollection(col);
        }
      } catch {
        // ignore
      }
    } else if (typeof pane.getSelectedCollection === "function") {
      try {
        addCollection(pane.getSelectedCollection());
      } catch {
        // ignore
      }
    }
  }

  if (collections.length > 0) {
    return { collections, libraryIDs: [] };
  }

  const libraryIDs: number[] = [];
  const seenLibIds = new Set<number>();
  const addLibraryID = (libId?: number) => {
    if (typeof libId !== "number" || !Number.isFinite(libId) || libId <= 0) {
      return;
    }
    if (seenLibIds.has(libId)) return;
    seenLibIds.add(libId);
    libraryIDs.push(libId);
  };

  for (const row of rows) {
    if (isNonQueryableTreeRow(row)) continue;
    if (row.isLibrary?.(true)) {
      const refLib = row.ref?.libraryID ?? row.ref?.id;
      addLibraryID(refLib);
    }
  }

  if (libraryIDs.length === 0 && typeof context.libraryID === "number") {
    addLibraryID(context.libraryID);
  }

  if (libraryIDs.length === 0 && pane) {
    if (typeof pane.getSelectedLibraryIDs === "function") {
      try {
        for (const id of pane.getSelectedLibraryIDs() || []) {
          addLibraryID(id);
        }
      } catch {
        // ignore
      }
    } else if (typeof pane.getSelectedLibraryID === "function") {
      try {
        addLibraryID(pane.getSelectedLibraryID());
      } catch {
        // ignore
      }
    }
  }

  if (libraryIDs.length === 0) {
    return null;
  }

  return { collections: [], libraryIDs };
}

function hasSearchableScholarField(item: Zotero.Item): boolean {
  try {
    return Boolean(
      (item.getField("title", false, true) || "").trim() ||
        (item.getField("DOI", false, true) || "").trim(),
    );
  } catch {
    return false;
  }
}

export class MenuController {
  private registeredMenuIDs: string[] = [];

  register(
    rootURI: string,
    cacheStore: CacheStore,
    callbacks: MenuPluginCallbacks,
  ): void {
    const iconURI = `${rootURI}content/icons/menu-icon.svg`;

    const itemMenuID = Zotero.MenuManager.registerMenu({
      menuID: "openalex-ccf-item-menu",
      pluginID: PLUGIN_ID,
      target: "main/library/item",
      menus: [
        {
          menuType: "submenu",
          l10nID: "openalex-ccf-menu-root",
          icon: iconURI,
          onShowing: (_event, context) => {
            const items = resolveRegularItems(context);
            context.setVisible(items.length > 0);
          },
          menus: [
            {
              menuType: "menuitem",
              l10nID: "openalex-ccf-menu-query",
              onCommand: (_event, context) => {
                const items = resolveRegularItems(context);
                void callbacks.queryItems(items, { force: false });
              },
            },
            {
              menuType: "menuitem",
              l10nID: "openalex-ccf-menu-force-query",
              onCommand: (_event, context) => {
                const items = resolveRegularItems(context);
                void callbacks.queryItems(items, { force: true });
              },
            },
            {
              menuType: "separator",
            },
            {
              menuType: "menuitem",
              l10nID: "openalex-ccf-menu-google-scholar",
              onShowing: (_event, context) => {
                const items = resolveRegularItems(context);
                context.setEnabled(items.some(hasSearchableScholarField));
              },
              onCommand: (_event, context) => {
                const items = resolveRegularItems(context);
                callbacks.searchGoogleScholar(items);
              },
            },
            {
              menuType: "separator",
            },
            {
              menuType: "menuitem",
              l10nID: "openalex-ccf-menu-writeback",
              onShowing: (_event, context) => {
                const items = resolveRegularItems(context);
                const hasWritableVenue = items.some((item) => {
                  const rec = cacheStore.get(item.libraryID, item.key);
                  return (
                    rec &&
                    (rec.source === "openalex" ||
                      rec.source === "arxiv-comment") &&
                    Boolean(rec.venueName) &&
                    rec.venueType !== "repository"
                  );
                });
                context.setEnabled(hasWritableVenue);
              },
              onCommand: (_event, context) => {
                const items = resolveRegularItems(context);
                void callbacks.writeBackVenue(items);
              },
            },
            {
              menuType: "menuitem",
              l10nID: "openalex-ccf-menu-clear-cache",
              onShowing: (_event, context) => {
                const items = resolveRegularItems(context);
                const hasCached = items.some((item) =>
                  Boolean(cacheStore.get(item.libraryID, item.key)),
                );
                context.setEnabled(hasCached);
              },
              onCommand: (_event, context) => {
                const items = resolveRegularItems(context);
                void callbacks.clearItemsCache(items);
              },
            },
          ],
        },
      ],
    });
    if (itemMenuID) this.registeredMenuIDs.push(itemMenuID);

    const collectionMenuID = Zotero.MenuManager.registerMenu({
      menuID: "openalex-ccf-collection-menu",
      pluginID: PLUGIN_ID,
      target: "main/library/collection",
      menus: [
        {
          menuType: "submenu",
          l10nID: "openalex-ccf-menu-root",
          icon: iconURI,
          onShowing: (_event, context) => {
            const target = resolveCollectionMenuTarget(context);
            context.setVisible(target !== null);
          },
          menus: [
            {
              menuType: "menuitem",
              l10nID: "openalex-ccf-menu-collection-query",
              onCommand: (_event, context) => {
                const target = resolveCollectionMenuTarget(context);
                if (!target) return;
                void callbacks.queryCollectionOrLibrary(target, {
                  force: false,
                });
              },
            },
            {
              menuType: "menuitem",
              l10nID: "openalex-ccf-menu-collection-force-query",
              onCommand: (_event, context) => {
                const target = resolveCollectionMenuTarget(context);
                if (!target) return;
                void callbacks.queryCollectionOrLibrary(target, {
                  force: true,
                });
              },
            },
          ],
        },
      ],
    });
    if (collectionMenuID) this.registeredMenuIDs.push(collectionMenuID);

    const toolsMenuID = Zotero.MenuManager.registerMenu({
      menuID: "openalex-ccf-tools-menu",
      pluginID: PLUGIN_ID,
      target: "main/menubar/tools",
      menus: [
        {
          menuType: "menuitem",
          l10nID: "openalex-ccf-menu-tools-query-all",
          icon: iconURI,
          onCommand: () => {
            void callbacks.queryCurrentLibrary({ force: false });
          },
        },
      ],
    });
    if (toolsMenuID) this.registeredMenuIDs.push(toolsMenuID);
  }

  unregister(): void {
    for (const menuID of this.registeredMenuIDs) {
      try {
        Zotero.MenuManager.unregisterMenu(menuID);
      } catch (err) {
        Zotero.logError(err);
      }
    }
    this.registeredMenuIDs = [];
  }
}
