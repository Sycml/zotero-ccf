import { normalizeDoi } from "./openalex-client";

export interface ScholarSearchInput {
  title?: string;
  doi?: string;
  firstAuthorLastName?: string;
}

export function buildGoogleScholarUrl(
  input: ScholarSearchInput,
): string | null {
  const rawTitle = (input.title || "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["“”]+|["“”]+$/g, "")
    .replace(/\.+$/, "")
    .replace(/"/g, "")
    .trim();

  if (rawTitle.length > 0) {
    const wordCount = rawTitle.split(/\s+/).length;
    const author = (input.firstAuthorLastName || "").trim();
    const query =
      wordCount <= 2 && author.length > 0
        ? `"${rawTitle}" ${author}`
        : `"${rawTitle}"`;
    return `https://scholar.google.com/scholar?q=${encodeURIComponent(query)}`;
  }

  const doi = normalizeDoi(input.doi);
  if (doi) {
    return `https://scholar.google.com/scholar?q=${encodeURIComponent(doi)}`;
  }

  return null;
}
