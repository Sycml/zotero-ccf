import type { CacheStore } from "../core/cache-store";
import { PLUGIN_ID } from "./columns";

export interface MenuPluginCallbacks {
  queryItems(items: Zotero.Item[], options: { force: boolean }): Promise<void>;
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
  private registeredMenuID: string | null = null;

  register(
    rootURI: string,
    cacheStore: CacheStore,
    callbacks: MenuPluginCallbacks,
  ): void {
    const iconURI = `${rootURI}content/icons/menu-icon.svg`;

    this.registeredMenuID = Zotero.MenuManager.registerMenu({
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
  }

  unregister(): void {
    if (this.registeredMenuID) {
      try {
        Zotero.MenuManager.unregisterMenu(this.registeredMenuID);
      } catch (err) {
        Zotero.logError(err);
      }
      this.registeredMenuID = null;
    }
  }
}
