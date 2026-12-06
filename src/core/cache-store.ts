import type { CachedVenueRecord } from "../types/openalex";

export interface CachePersistence {
  load(): Promise<Record<string, CachedVenueRecord> | null>;
  save(data: Record<string, CachedVenueRecord>): Promise<void>;
}

export class CacheStore {
  private map = new Map<string, CachedVenueRecord>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private persistence?: CachePersistence;

  constructor(persistence?: CachePersistence) {
    this.persistence = persistence;
  }

  static makeKey(libraryID: number, itemKey: string): string {
    return `${libraryID}:${itemKey}`;
  }

  get(libraryID: number, itemKey: string): CachedVenueRecord | undefined {
    return this.map.get(CacheStore.makeKey(libraryID, itemKey));
  }

  set(record: CachedVenueRecord): void {
    this.map.set(CacheStore.makeKey(record.libraryID, record.itemKey), record);
  }

  delete(libraryID: number, itemKey: string): boolean {
    return this.map.delete(CacheStore.makeKey(libraryID, itemKey));
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }

  stats(): {
    total: number;
    rankA: number;
    rankB: number;
    rankC: number;
    nonCcf: number;
    notFound: number;
  } {
    let rankA = 0;
    let rankB = 0;
    let rankC = 0;
    let nonCcf = 0;
    let notFound = 0;
    for (const rec of this.map.values()) {
      if (rec.source === "not-found") {
        notFound++;
      } else if (rec.ccfRank === "A") {
        rankA++;
      } else if (rec.ccfRank === "B") {
        rankB++;
      } else if (rec.ccfRank === "C") {
        rankC++;
      } else {
        nonCcf++;
      }
    }
    return {
      total: this.map.size,
      rankA,
      rankB,
      rankC,
      nonCcf,
      notFound,
    };
  }

  serialize(): Record<string, CachedVenueRecord> {
    const out: Record<string, CachedVenueRecord> = {};
    for (const [key, val] of this.map.entries()) {
      out[key] = val;
    }
    return out;
  }

  hydrate(raw: unknown): number {
    this.map.clear();
    if (!raw || typeof raw !== "object") return 0;
    let count = 0;
    for (const [key, value] of Object.entries(raw as Record<string, any>)) {
      if (
        value &&
        typeof value === "object" &&
        typeof value.itemKey === "string" &&
        typeof value.libraryID === "number" &&
        typeof value.ccfRank === "string"
      ) {
        this.map.set(key, value as CachedVenueRecord);
        count++;
      }
    }
    return count;
  }

  async load(): Promise<number> {
    if (!this.persistence) return 0;
    const data = await this.persistence.load();
    if (!data) return 0;
    return this.hydrate(data);
  }

  scheduleFlush(delayMs = 500): void {
    if (!this.persistence) return;
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer);
    }
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flushNow();
    }, delayMs);
  }

  async flushNow(): Promise<void> {
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (!this.persistence) return;
    await this.persistence.save(this.serialize());
  }
}
