import { describe, expect, it } from "vitest";
import { buildGoogleScholarUrl } from "../src/core/scholar-url";

describe("buildGoogleScholarUrl", () => {
  it("quotes multi-word titles and encodes them safely", () => {
    const url = buildGoogleScholarUrl({
      title: '  "Attention Is All You Need." ',
      firstAuthorLastName: "Vaswani",
      doi: "10.5555/3295222.3295349",
    });
    expect(url).toBe(
      `https://scholar.google.com/scholar?q=${encodeURIComponent('"Attention Is All You Need"')}`,
    );
  });

  it("appends first author last name for short titles of two words or fewer", () => {
    const withAuthor = buildGoogleScholarUrl({
      title: "YOLOv10",
      firstAuthorLastName: "Wang",
    });
    expect(withAuthor).toBe(
      `https://scholar.google.com/scholar?q=${encodeURIComponent('"YOLOv10" Wang')}`,
    );

    const twoWords = buildGoogleScholarUrl({
      title: "Neural Radiance",
      firstAuthorLastName: "Mildenhall",
    });
    expect(twoWords).toBe(
      `https://scholar.google.com/scholar?q=${encodeURIComponent('"Neural Radiance" Mildenhall')}`,
    );

    const noAuthor = buildGoogleScholarUrl({
      title: "YOLOv10",
    });
    expect(noAuthor).toBe(
      `https://scholar.google.com/scholar?q=${encodeURIComponent('"YOLOv10"')}`,
    );
  });

  it("falls back to normalized DOI when title is empty", () => {
    const url = buildGoogleScholarUrl({
      title: "   ",
      doi: "https://doi.org/10.1109/TPAMI.2024.12345",
    });
    expect(url).toBe(
      `https://scholar.google.com/scholar?q=${encodeURIComponent("10.1109/tpami.2024.12345")}`,
    );
  });

  it("returns null when neither usable title nor valid DOI is present", () => {
    expect(buildGoogleScholarUrl({})).toBeNull();
    expect(buildGoogleScholarUrl({ title: '""...', doi: "not-a-doi" })).toBeNull();
  });
});
