import { describe, expect, it } from "vitest";
import {
  levenshteinDistance,
  levenshteinSimilarity,
  stripDiacritics,
} from "../src/core/string-similarity";

describe("string-similarity", () => {
  it("strips diacritics while preserving ASCII characters", () => {
    expect(stripDiacritics("Schrödinger's Naïve Résumé")).toBe(
      "Schrodinger's Naive Resume",
    );
    expect(stripDiacritics("Plain ASCII 123")).toBe("Plain ASCII 123");
    expect(stripDiacritics("")).toBe("");
  });

  it("computes exact Levenshtein distance and similarity", () => {
    expect(levenshteinDistance("pattern", "pattern")).toBe(0);
    expect(levenshteinDistance("patern", "pattern")).toBe(1);
    expect(levenshteinDistance("kitten", "sitting")).toBe(3);
    expect(levenshteinDistance("", "abc")).toBe(3);
    expect(levenshteinDistance("abc", "")).toBe(3);

    expect(levenshteinSimilarity("", "")).toBe(1);
    expect(levenshteinSimilarity("pattern", "pattern")).toBe(1);
    expect(levenshteinSimilarity("patern", "pattern")).toBeCloseTo(6 / 7, 5);
  });
});
