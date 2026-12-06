#!/usr/bin/env node
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

async function nodeFetcher(url, options = {}) {
  const res = await fetch(url, {
    headers: options.headers || {},
    signal: AbortSignal.timeout(options.timeoutMs || 15000),
  });
  const headers = {};
  res.headers.forEach((v, k) => {
    headers[k.toLowerCase()] = v;
  });
  return {
    status: res.status,
    body: await res.text(),
    headers,
  };
}

async function main() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "oa-ccf-smoke-"));
  const entryTs = path.join(tmpDir, "entry.ts");
  const outMjs = path.join(tmpDir, "bundle.mjs");

  await fs.writeFile(
    entryTs,
    `
    export { OpenAlexClient } from ${JSON.stringify(path.join(ROOT_DIR, "src/core/openalex-client.ts"))};
    export { CCFMatcher } from ${JSON.stringify(path.join(ROOT_DIR, "src/core/ccf-matcher.ts"))};
    export { ArxivClient, parseArxivVenueFromMetadata } from ${JSON.stringify(path.join(ROOT_DIR, "src/core/arxiv-client.ts"))};
    `,
    "utf8",
  );

  await esbuild.build({
    entryPoints: [entryTs],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: outMjs,
    logLevel: "silent",
  });

  const { OpenAlexClient, CCFMatcher, ArxivClient, parseArxivVenueFromMetadata } =
    await import(pathToFileURL(outMjs).href);
  const ccfCatalog = JSON.parse(
    await fs.readFile(path.join(ROOT_DIR, "src/data/ccf-2026.json"), "utf8"),
  );
  const venueAliases = JSON.parse(
    await fs.readFile(path.join(ROOT_DIR, "src/data/venue-aliases.json"), "utf8"),
  );

  const matcher = new CCFMatcher(ccfCatalog, venueAliases);
  const client = new OpenAlexClient({
    fetcher: nodeFetcher,
    apiKey: process.env.OPENALEX_API_KEY || "",
  });
  const arxivClient = new ArxivClient({
    fetcher: nodeFetcher,
  });

  const testCases = [
    {
      label: "TPAMI journal paper (Faster R-CNN)",
      doi: "10.1109/TPAMI.2016.2577031",
      expectedRank: "A",
      expectedAbbr: "TPAMI",
    },
    {
      label: "CVPR conference paper (ResNet)",
      doi: "10.1109/CVPR.2016.90",
      expectedRank: "A",
      expectedAbbr: "CVPR",
    },
    {
      label: "arXiv DOI resolved to NeurIPS (Attention Is All You Need)",
      doi: "10.48550/arXiv.1706.03762",
      expectedRank: "A",
      expectedAbbr: "NeurIPS",
    },
    {
      label: "Non-CCF journal (Nature)",
      doi: "10.1038/nature14539",
      expectedRank: "None",
      expectedAbbr: undefined,
    },
  ];

  let failures = 0;
  console.log("Running live OpenAlex singleton smoke tests...");
  for (const tc of testCases) {
    const venue = await client.fetchBySingletonDoi(tc.doi);
    if (!venue) {
      console.error(`FAIL [${tc.label}]: OpenAlex returned null`);
      failures++;
      continue;
    }
    const match = matcher.match({
      issns: venue.issns,
      venueName: venue.venueName,
      rawVenueName: venue.rawVenueName,
      sourceType: venue.venueType,
    });

    const ok =
      match.rank === tc.expectedRank &&
      (!tc.expectedAbbr || match.entry?.abbr === tc.expectedAbbr);

    console.log(
      `${ok ? "PASS" : "FAIL"} [${tc.label}] -> OpenAlex="${venue.venueName}" (issnL=${venue.issnL || "-"}) -> CCF=${match.rank} (${match.entry?.abbr || "-"}, by=${match.matchedBy || "none"})`,
    );
    if (!ok) failures++;
  }

  console.log("Running live arXiv Atom comment extraction smoke test...");
  const arxivMetaMap = await arxivClient.fetchByArxivIds(["2405.14458"]);
  const arxivMeta = arxivMetaMap.get("2405.14458");
  const parsedVenue = arxivMeta ? parseArxivVenueFromMetadata(arxivMeta) : null;
  if (!arxivMeta || !parsedVenue) {
    console.error(
      `FAIL [arXiv 2405.14458]: could not fetch/parse comment (meta=${JSON.stringify(arxivMeta)})`,
    );
    failures++;
  } else {
    const arxivMatch = matcher.match({
      venueName: parsedVenue.venueName,
      sourceType: parsedVenue.venueType,
      isWorkshop: parsedVenue.isWorkshop,
    });
    const ok =
      arxivMatch.rank === "A" && arxivMatch.entry?.abbr === "NeurIPS";
    console.log(
      `${ok ? "PASS" : "FAIL"} [arXiv 2405.14458] -> comment="${arxivMeta.comment}" -> parsed="${parsedVenue.venueName}" -> CCF=${arxivMatch.rank} (${arxivMatch.entry?.abbr || "-"})`,
    );
    if (!ok) failures++;
  }

  await fs.rm(tmpDir, { recursive: true, force: true });
  if (failures > 0) {
    process.exit(1);
  }
  console.log("All live OpenAlex & arXiv smoke tests passed!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
