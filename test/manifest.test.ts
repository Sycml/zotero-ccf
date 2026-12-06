import { describe, expect, it } from "vitest";
import manifest from "../addon/manifest.json";

describe("Zotero Manifest Validation", () => {
  it("contains all required Zotero manifest fields and compatible version bounds", () => {
    expect(manifest.manifest_version).toBe(2);

    const zoteroApp = manifest.applications?.zotero;
    expect(zoteroApp).toBeDefined();

    // Zotero requires id, update_url, and strict_max_version (and rejects * in strict_min_version)
    expect(typeof zoteroApp.id).toBe("string");
    expect(zoteroApp.id).toMatch(/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/);

    expect(typeof zoteroApp.update_url).toBe("string");
    expect(zoteroApp.update_url.startsWith("https://")).toBe(true);

    expect(typeof zoteroApp.strict_min_version).toBe("string");
    expect(zoteroApp.strict_min_version).not.toContain("*");

    expect(typeof zoteroApp.strict_max_version).toBe("string");
    expect(["10.*", "11.*"]).toContain(zoteroApp.strict_max_version);

    expect(manifest.icons["48"]).toBe("content/icons/icon-48.png");
    expect(manifest.icons["96"]).toBe("content/icons/icon-96.png");
  });
});
