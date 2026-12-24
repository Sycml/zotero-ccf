const TOOLBAR_BUTTON_ATTR = "data-openalex-ccf-toolbar";

function findToolbars(doc: Document): Element[] {
  const seen = new Set<Element>();
  const toolbars: Element[] = [];
  const matches = doc.querySelectorAll(
    ".zotero-items-toolbar, #zotero-items-toolbar",
  );
  for (const el of Array.from(matches)) {
    if (!seen.has(el)) {
      seen.add(el);
      toolbars.push(el);
    }
  }
  return toolbars;
}

function findInsertAnchor(toolbar: Element): Element | null {
  // Place alongside action buttons, right before the trailing spacer or search box
  const searchEl = toolbar.querySelector(
    "#zotero-tb-search, .zotero-tb-search, search-textbox",
  );
  if (searchEl && searchEl.parentElement === toolbar) {
    const prev = searchEl.previousElementSibling;
    if (
      prev &&
      (prev.tagName.toLowerCase() === "spacer" ||
        prev.tagName.toLowerCase() === "toolbarspacer" ||
        prev.classList?.contains("zotero-tb-spacer"))
    ) {
      return prev;
    }
    return searchEl;
  }

  // Fallback: before any direct flex spacer
  for (const child of Array.from(toolbar.children)) {
    const tag = child.tagName.toLowerCase();
    if (tag === "spacer" || tag === "toolbarspacer") {
      return child;
    }
  }
  return null;
}

export class ToolbarController {
  private rootURI = "";
  private onQueryClick: (() => Promise<unknown> | void) | null = null;
  private tabObserverID: string | null = null;
  private cleanupListeners = new WeakMap<Element, () => void>();

  register(rootURI: string, onQueryClick: () => Promise<unknown> | void): void {
    this.rootURI = rootURI;
    this.onQueryClick = onQueryClick;

    for (const win of Zotero.getMainWindows()) {
      this.attachToWindow(win);
    }

    // Zotero 11 supports multiple library tabs per window; attach when new tabs open
    try {
      this.tabObserverID = Zotero.Notifier.registerObserver(
        {
          notify: (event, type) => {
            if (type !== "tab" || (event !== "add" && event !== "select")) {
              return;
            }
            for (const win of Zotero.getMainWindows()) {
              this.attachToWindow(win);
            }
          },
        },
        ["tab"],
        "openalex-ccf-toolbar-tab-observer",
      );
    } catch (err) {
      Zotero.logError(err);
    }
  }

  attachToWindow(win: Window & Record<string, any>): void {
    const doc = win?.document as (Document & {
      createXULElement?: (tag: string) => Element;
    }) | null;
    if (!doc || !this.rootURI || !this.onQueryClick) return;

    const iconURI = `${this.rootURI}content/icons/menu-icon.svg`;
    const toolbars = findToolbars(doc);

    for (const toolbar of toolbars) {
      if (toolbar.querySelector(`[${TOOLBAR_BUTTON_ATTR}="true"]`)) {
        continue;
      }

      const btn =
        typeof doc.createXULElement === "function"
          ? doc.createXULElement("toolbarbutton")
          : doc.createElement("toolbarbutton");

      btn.setAttribute(TOOLBAR_BUTTON_ATTR, "true");
      btn.setAttribute("class", "zotero-tb-button openalex-ccf-toolbar-btn");
      btn.setAttribute("image", iconURI);
      btn.setAttribute("data-l10n-id", "openalex-ccf-toolbar-query");

      const handler = () => {
        if (!this.onQueryClick) return;
        void Promise.resolve(this.onQueryClick()).catch((err) => {
          Zotero.logError(err);
        });
      };
      btn.addEventListener("command", handler);
      this.cleanupListeners.set(btn, () => {
        btn.removeEventListener("command", handler);
      });

      const anchor = findInsertAnchor(toolbar);
      if (anchor && anchor.parentElement === toolbar) {
        toolbar.insertBefore(btn, anchor);
      } else {
        toolbar.appendChild(btn);
      }
    }
  }

  detachFromWindow(win: Window & Record<string, any>): void {
    const doc = win?.document;
    if (!doc) return;

    const buttons = doc.querySelectorAll(`[${TOOLBAR_BUTTON_ATTR}="true"]`);
    for (const btn of Array.from(buttons)) {
      const cleanup = this.cleanupListeners.get(btn);
      if (cleanup) {
        cleanup();
        this.cleanupListeners.delete(btn);
      }
      btn.remove();
    }
  }

  unregister(): void {
    if (this.tabObserverID) {
      try {
        Zotero.Notifier.unregisterObserver(this.tabObserverID);
      } catch (err) {
        Zotero.logError(err);
      }
      this.tabObserverID = null;
    }

    for (const win of Zotero.getMainWindows()) {
      this.detachFromWindow(win);
    }

    this.onQueryClick = null;
    this.rootURI = "";
  }
}
