import type { CachePersistence } from "../core/cache-store";
import type { CachedVenueRecord } from "../types/openalex";

export class ZoteroStorageAdapter implements CachePersistence {
  private getCachePath(): string {
    return PathUtils.join(Zotero.DataDirectory.dir, "openalex-ccf", "cache.json");
  }

  async load(): Promise<Record<string, CachedVenueRecord> | null> {
    try {
      const cachePath = this.getCachePath();
      if (!(await IOUtils.exists(cachePath))) {
        return null;
      }
      const data = await IOUtils.readJSON(cachePath);
      if (data && typeof data === "object" && data.records && typeof data.records === "object") {
        return data.records as Record<string, CachedVenueRecord>;
      }
      return data as Record<string, CachedVenueRecord>;
    } catch (err) {
      Zotero.logError(err);
      return null;
    }
  }

  async save(records: Record<string, CachedVenueRecord>): Promise<void> {
    try {
      const cachePath = this.getCachePath();
      const dir = PathUtils.parent(cachePath);
      await IOUtils.makeDirectory(dir, {
        ignoreExisting: true,
        createAncestors: true,
      });
      await IOUtils.writeJSON(
        cachePath,
        {
          schemaVersion: 1,
          updatedAt: Date.now(),
          records,
        },
        {
          tmpPath: `${cachePath}.tmp`,
        },
      );
    } catch (err) {
      Zotero.logError(err);
    }
  }
}
