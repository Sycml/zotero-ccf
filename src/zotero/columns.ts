import type { CacheStore } from "../core/cache-store";
import {
  formatCcfTooltip,
  formatOpenAlexVenueCell,
  getBadgeVariant,
  getCcfAbbrColumnValue,
  getCcfColumnSortValue,
} from "../core/column-format";

export const PLUGIN_ID = "openalex-ccf@zotero-plugin.local";
export const PREF_SHOW_NON_CCF_LABEL = "extensions.openalex-ccf.showNonCcfLabel";
export const PREF_USE_PILL_BADGE = "extensions.openalex-ccf.usePillBadge";

function shouldShowNonCcfLabel(): boolean {
  try {
    return Boolean(Zotero.Prefs.get(PREF_SHOW_NON_CCF_LABEL, true));
  } catch {
    return false;
  }
}

function shouldUsePillBadge(): boolean {
  try {
    const val = Zotero.Prefs.get(PREF_USE_PILL_BADGE, true);
    return val === undefined ? true : Boolean(val);
  } catch {
    return true;
  }
}

function getLocalVenue(item?: Zotero.Item): string {
  if (!item) return "";
  try {
    if (item.itemType === "conferencePaper") {
      return (
        item.getField("proceedingsTitle", false, true) ||
        item.getField("conferenceName", false, true) ||
        item.getField("publicationTitle", false, true) ||
        ""
      );
    }
    return (
      item.getField("publicationTitle", false, true) ||
      item.getField("proceedingsTitle", false, true) ||
      ""
    );
  } catch {
    return "";
  }
}

function getAppLocale(): string {
  try {
    return Services?.locale?.appLocaleAsBCP47 || "zh-CN";
  } catch {
    return "zh-CN";
  }
}

export class ColumnManager {
  private registeredKeys: string[] = [];

  async register(cacheStore: CacheStore): Promise<void> {
    const l10n = new Localization(["openalex-ccf.ftl"]);
    const rankLabel =
      (await l10n.formatValue("openalex-ccf-col-rank")) || "CCF 评级";
    const abbrLabel =
      (await l10n.formatValue("openalex-ccf-col-abbr")) || "CCF 简称";
    const venueLabel =
      (await l10n.formatValue("openalex-ccf-col-venue")) || "发表来源";

    const rankKey = await Zotero.ItemTreeManager.registerColumn({
      dataKey: "ccfRank",
      label: rankLabel,
      pluginID: PLUGIN_ID,
      enabledTreeIDs: ["main"],
      width: "64px",
      minWidth: 52,
      zoteroPersist: ["width", "hidden", "sortDirection"],
      dataProvider: (item: Zotero.Item) => {
        if (!item || !item.isRegularItem()) return "";
        const record = cacheStore.get(item.libraryID, item.key);
        return getCcfColumnSortValue(record, {
          showNonCcfLabel: shouldShowNonCcfLabel(),
        });
      },
      // Must be a regular function so `this` binds to Zotero ItemTree for getRow(index)
      renderCell(index, data, column, _isFirstColumn, doc) {
        const cell = doc.createElement("span");
        cell.className = `cell ${column.className}`;

        const item = this?.getRow?.(index)?.ref;
        const record =
          item && item.isRegularItem()
            ? cacheStore.get(item.libraryID, item.key)
            : undefined;
        const tooltip = formatCcfTooltip(record, getAppLocale());

        if (!data) {
          if (tooltip) {
            cell.title = tooltip;
          }
          return cell;
        }

        const variant = getBadgeVariant(data);
        const usePill = shouldUsePillBadge();

        const labelEl = doc.createElement("span");
        labelEl.className = usePill
          ? `openalex-ccf-badge openalex-ccf-badge-${variant}`
          : `openalex-ccf-plain openalex-ccf-plain-${variant}`;
        labelEl.textContent = data;
        if (tooltip) {
          labelEl.title = tooltip;
          cell.title = tooltip;
        }
        cell.appendChild(labelEl);
        return cell;
      },
    });
    if (rankKey) this.registeredKeys.push(rankKey);

    const abbrKey = await Zotero.ItemTreeManager.registerColumn({
      dataKey: "ccfAbbr",
      label: abbrLabel,
      pluginID: PLUGIN_ID,
      enabledTreeIDs: ["main"],
      width: "96px",
      minWidth: 72,
      zoteroPersist: ["width", "hidden", "sortDirection"],
      dataProvider: (item: Zotero.Item) => {
        if (!item || !item.isRegularItem()) return "";
        const record = cacheStore.get(item.libraryID, item.key);
        return getCcfAbbrColumnValue(record);
      },
      renderCell(index, data, column, _isFirstColumn, doc) {
        const cell = doc.createElement("span");
        cell.className = `cell ${column.className} openalex-ccf-abbr-cell`;

        if (!data) {
          return cell;
        }

        const item = this?.getRow?.(index)?.ref;
        const record =
          item && item.isRegularItem()
            ? cacheStore.get(item.libraryID, item.key)
            : undefined;
        const tooltip = formatCcfTooltip(record, getAppLocale());

        const textSpan = doc.createElement("span");
        textSpan.className =
          record && record.ccfRank === "None"
            ? "openalex-ccf-abbr-text openalex-ccf-abbr-nonccf"
            : "openalex-ccf-abbr-text";
        textSpan.textContent = data;
        if (tooltip) {
          textSpan.title = tooltip;
          cell.title = tooltip;
        }
        cell.appendChild(textSpan);
        return cell;
      },
    });
    if (abbrKey) this.registeredKeys.push(abbrKey);

    const venueKey = await Zotero.ItemTreeManager.registerColumn({
      dataKey: "openalexVenue",
      label: venueLabel,
      pluginID: PLUGIN_ID,
      enabledTreeIDs: ["main"],
      width: "180px",
      minWidth: 96,
      zoteroPersist: ["width", "hidden", "sortDirection"],
      dataProvider: (item: Zotero.Item) => {
        if (!item || !item.isRegularItem()) return "";
        const record = cacheStore.get(item.libraryID, item.key);
        const formatted = formatOpenAlexVenueCell(
          record,
          getLocalVenue(item),
          getAppLocale(),
        );
        return formatted.text;
      },
      renderCell(index, data, column, _isFirstColumn, doc) {
        const cell = doc.createElement("span");
        cell.className = `cell ${column.className} openalex-ccf-venue-cell`;
        if (!data) {
          return cell;
        }

        const item = this?.getRow?.(index)?.ref;
        const record =
          item && item.isRegularItem()
            ? cacheStore.get(item.libraryID, item.key)
            : undefined;
        const formatted = formatOpenAlexVenueCell(
          record,
          getLocalVenue(item),
          getAppLocale(),
        );

        const textSpan = doc.createElement("span");
        textSpan.className = formatted.differs
          ? "openalex-ccf-venue-text openalex-ccf-venue-diff"
          : "openalex-ccf-venue-text";
        textSpan.textContent = data;
        if (formatted.tooltip) {
          textSpan.title = formatted.tooltip;
          cell.title = formatted.tooltip;
        }
        cell.appendChild(textSpan);
        return cell;
      },
    });
    if (venueKey) this.registeredKeys.push(venueKey);
  }

  async unregister(): Promise<void> {
    for (const key of this.registeredKeys) {
      try {
        await Zotero.ItemTreeManager.unregisterColumn(key);
      } catch (err) {
        Zotero.logError(err);
      }
    }
    this.registeredKeys = [];
  }
}
