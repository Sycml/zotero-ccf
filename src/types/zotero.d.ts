/* Ambient declarations for Zotero 10 plugin runtime APIs */

declare namespace Zotero {
  const DataDirectory: {
    dir: string;
  };

  function debug(message: string, level?: number): void;
  function logError(err: unknown): void;
  function getMainWindow(): Window & Record<string, any>;
  function getMainWindows(): Array<Window & Record<string, any>>;
  function getActiveZoteroPane(): ZoteroPane;
  function launchURL(url: string): void;

  interface CollectionTreeRow {
    isLibrary?(includeUser?: boolean): boolean;
    isCollection?(): boolean;
    isTrash?(): boolean;
    isFeed?(): boolean;
    isFeeds?(): boolean;
    ref?: Collection | { libraryID?: number; id?: number; name?: string };
  }

  interface Collection {
    id: number;
    key?: string;
    libraryID: number;
    name: string;
    getChildItems(asIDs?: boolean, includeDeleted?: boolean): Item[];
    getChildCollections?(asIDs?: boolean, includeDeleted?: boolean): Collection[];
  }

  interface ZoteroPane {
    getSelectedItems(asIDs?: boolean): Item[];
    getSelectedCollections?(): Collection[];
    getSelectedCollection?(): Collection | false | null;
    getSelectedLibraryIDs?(): number[];
    getSelectedLibraryID?(): number;
    getCollectionTreeRow?(): CollectionTreeRow | null;
    getCollectionTreeRows?(): CollectionTreeRow[];
  }

  namespace Libraries {
    const userLibraryID: number;
  }

  interface Creator {
    firstName?: string;
    lastName?: string;
    name?: string;
    fieldMode?: number;
    creatorTypeID?: number;
  }

  interface Item {
    id: number;
    key: string;
    libraryID: number;
    itemType: string;
    deleted?: boolean;
    isFeedItem?: boolean;
    isRegularItem(): boolean;
    getField(
      field: string,
      unformatted?: boolean,
      includeBaseMapped?: boolean,
    ): string;
    setField(field: string, value: string): void;
    setType(itemTypeID: number): void;
    getCreators(): Creator[];
    saveTx(options?: Record<string, unknown>): Promise<number>;
  }

  namespace Items {
    function get(ids: number | number[]): Item | Item[];
    function getAsync(ids: number[]): Promise<Item[]>;
    function getAll(
      libraryID: number,
      onlyTopLevel?: boolean,
      includeDeleted?: boolean,
    ): Promise<Item[]>;
  }

  namespace ItemTypes {
    function getID(name: string): number;
    function getName(id: number): string;
    function isValidForType(fieldID: number | string, itemTypeID: number): boolean;
  }

  namespace ItemFields {
    function isValidForType(field: string | number, itemTypeID: number): boolean;
  }

  namespace Prefs {
    function get(pref: string, global?: boolean): any;
    function set(pref: string, value: any, global?: boolean): void;
    function clear(pref: string, global?: boolean): void;
    function registerObserver(
      pref: string,
      callback: (value: any) => void,
      global?: boolean,
    ): symbol;
    function unregisterObserver(id: symbol): void;
  }

  namespace HTTP {
    interface RequestOptions {
      method?: string;
      headers?: Record<string, string>;
      body?: string;
      timeout?: number;
      successCodes?: number[] | false;
      responseType?: string;
    }

    function request(
      method: string,
      url: string,
      options?: RequestOptions,
    ): Promise<XMLHttpRequest>;
  }

  namespace Notifier {
    interface Observer {
      notify(
        event: string,
        type: string,
        ids: Array<number | string>,
        extraData?: Record<string, any>,
      ): void | Promise<void>;
    }

    function registerObserver(
      observer: Observer,
      types: string[],
      id?: string,
      priority?: number,
    ): string;
    function unregisterObserver(id: string): void;
    function trigger(
      event: string,
      type: string,
      ids: Array<number | string>,
      extraData?: Record<string, any>,
    ): void;
  }

  interface ItemTreeColumnOptions {
    dataKey: string;
    label: string;
    pluginID: string;
    enabledTreeIDs?: string[];
    sortReverse?: boolean;
    flex?: number;
    width?: string;
    fixedWidth?: boolean;
    staticWidth?: boolean;
    noPadding?: boolean;
    minWidth?: number;
    showInColumnPicker?: boolean;
    dataProvider?: (item: Item, dataKey: string) => string;
    renderCell?: (
      this: { getRow?(index: number): { ref?: Item } | undefined },
      index: number,
      data: string,
      column: ItemTreeColumnOptions & { className: string },
      isFirstColumn: boolean,
      doc: Document,
    ) => HTMLElement;
    zoteroPersist?: string[];
  }

  namespace ItemTreeManager {
    function registerColumn(options: ItemTreeColumnOptions): Promise<string>;
    function unregisterColumn(dataKey: string): Promise<boolean> | boolean;
    function refreshColumns(): void;
  }

  interface MenuContext {
    items?: Item[];
    collection?: Collection | null;
    collections?: Collection[];
    collectionTreeRow?: CollectionTreeRow | null;
    collectionTreeRows?: CollectionTreeRow[];
    libraryID?: number;
    menuElem?: Element;
    setL10nArgs(args: string): void;
    setEnabled(enabled: boolean): void;
    setVisible(visible: boolean): void;
    setIcon(icon: string, darkIcon?: string): void;
  }

  interface MenuData {
    menuType: "menuitem" | "separator" | "submenu";
    l10nID?: string;
    l10nArgs?: string;
    icon?: string;
    darkIcon?: string;
    onShowing?: (event: Event, context: MenuContext) => void;
    onCommand?: (event: Event, context: MenuContext) => void;
    menus?: MenuData[];
  }

  interface MenuOptions {
    menuID: string;
    pluginID: string;
    target: string;
    menus: MenuData[];
  }

  namespace MenuManager {
    function registerMenu(options: MenuOptions): string;
    function unregisterMenu(menuID: string): void;
  }

  namespace PreferencePanes {
    interface RegisterOptions {
      pluginID: string;
      src: string;
      id?: string;
      label?: string;
      image?: string;
      scripts?: string[];
      stylesheets?: string[];
      helpURL?: string;
    }

    function register(options: RegisterOptions): Promise<string>;
    function unregister(id: string): void;
  }

  class ProgressWindow {
    constructor(options?: { window?: Window; closeOnClick?: boolean });
    show(): boolean;
    changeHeadline(text: string, cssIconKey?: string, postText?: string): void;
    addLines(labels: string | string[], icons?: string | string[]): void;
    addDescription(text: string): void;
    startCloseTimer(ms?: number, requireMouseOver?: boolean): void;
    close(): void;
    ItemProgress: new (icon: string | null, text: string) => {
      setProgress(percent: number): void;
      setText(text: string): void;
      setIcon(icon: string): void;
      setError(): void;
    };
  }

  let OpenAlexCCF: any;
}

declare const Services: {
  prompt: {
    confirm(
      parent: Window | null,
      dialogTitle: string,
      text: string,
    ): boolean;
    alert(
      parent: Window | null,
      dialogTitle: string,
      text: string,
    ): void;
  };
  locale: {
    appLocaleAsBCP47: string;
  };
  scriptloader: {
    loadSubScript(url: string, targetObj?: object): void;
  };
};

declare const IOUtils: {
  exists(path: string): Promise<boolean>;
  makeDirectory(
    path: string,
    options?: { ignoreExisting?: boolean; createAncestors?: boolean },
  ): Promise<void>;
  readJSON(path: string): Promise<any>;
  writeJSON(
    path: string,
    value: any,
    options?: { tmpPath?: string },
  ): Promise<number>;
  remove(path: string, options?: { ignoreAbsent?: boolean }): Promise<void>;
};

declare const PathUtils: {
  join(...parts: string[]): string;
  parent(path: string): string;
};

declare class Localization {
  constructor(resourceIds: string[], sync?: boolean);
  formatValue(id: string, args?: Record<string, any>): Promise<string | null>;
}
