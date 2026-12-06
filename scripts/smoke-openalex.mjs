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

  const { OpenAlexClient, CCFMatcher } = await import(pathToFileURL(outMjs).href);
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

  await fs.rm(tmpDir, { recursive: true, force: true });
  if (failures > 0) {
    process.exit(1);
  }
  console.log("All live OpenAlex smoke tests passed!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
