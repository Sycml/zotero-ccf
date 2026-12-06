#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseToml } from "smol-toml";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const OUTPUT_PATH = path.join(ROOT_DIR, "src/data/ccf-2026.json");

const ATOM_CCF_URL =
  "https://raw.githubusercontent.com/atom-im/ccf/master/config.toml";
const CCFRANK_URL =
  "https://raw.githubusercontent.com/WenyanLiu/CCFrank4dblp/master/data/ccfRanks.js";

const CATEGORIES = [
  {
    id: 0,
    zh: "计算机体系结构/并行与分布计算/存储系统",
    en: "Computer Architecture / Parallel and Distributed Computing / Storage System",
  },
  {
    id: 1,
    zh: "计算机网络",
    en: "Computer Networks",
  },
  {
    id: 2,
    zh: "网络与信息安全",
    en: "Network and Information Security",
  },
  {
    id: 3,
    zh: "软件工程/系统软件/程序设计语言",
    en: "Software Engineering / System Software / Programming Languages",
  },
  {
    id: 4,
    zh: "数据库/数据挖掘/内容检索",
    en: "Database / Data Mining / Content Retrieval",
  },
  {
    id: 5,
    zh: "计算机科学理论",
    en: "Computer Science Theory",
  },
  {
    id: 6,
    zh: "计算机图形学与多媒体",
    en: "Computer Graphics and Multimedia",
  },
  {
    id: 7,
    zh: "人工智能",
    en: "Artificial Intelligence",
  },
  {
    id: 8,
    zh: "人机交互与普适计算",
    en: "Human-Computer Interaction and Pervasive Computing",
  },
  {
    id: 9,
    zh: "交叉/综合/新兴",
    en: "Cross-disciplinary / Comprehensive / Emerging",
  },
];

const CATEGORY_BY_ZH = new Map(CATEGORIES.map((c) => [c.zh, c]));

const TEXT_FIXES = [
  [/Associationfor/g, "Association for"],
  [/ApplicationsSymposium/g, "Applications Symposium"],
  [/andSimulation/g, "and Simulation"],
  [/NetworkManagement/g, "Network Management"],
  [
    /AustralasiaConferenceonInformation SecurityandPrivacy/g,
    "Australasia Conference on Information Security and Privacy",
  ],
  [/VulnerabilityAssessment/g, "Vulnerability Assessment"],
  [/andTools/g, "and Tools"],
  [/DatabaseTechnology/g, "Database Technology"],
  [/DataSystems/g, "Data Systems"],
  [/andDatabases/g, "and Databases"],
  [/andStatistical/g, "and Statistical"],
  [/onInteractive/g, "on Interactive"],
  [/ArtificialIntelligence/g, "Artificial Intelligence"],
  [/AutomaticFace/g, "Automatic Face"],
  [/onBiometrics/g, "on Biometrics"],
  [/inComputational/g, "in Computational"],
  [/ComputerGraphics/g, "Computer Graphics"],
  [/Human-\s+Computer/g, "Human-Computer"],
  [/\s*,\s*/g, ", "],
  [/\s{2,}/g, " "],
];

function cleanVenueText(raw) {
  let out = String(raw || "").trim();
  for (const [pattern, replacement] of TEXT_FIXES) {
    out = out.replace(pattern, replacement);
  }
  return out.trim();
}

function strictTitleKey(raw) {
  return String(raw || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/^the\s+/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function slugify(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function normalizeIssn(raw) {
  if (!raw) return null;
  const cleaned = String(raw)
    .toUpperCase()
    .replace(/[^0-9X]/g, "");
  if (cleaned.length !== 8) return null;
  const formatted = `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
  return /^\d{4}-\d{3}[\dX]$/.test(formatted) ? formatted : null;
}

function extractDblpKey(url) {
  const m = String(url || "").match(/\/(journals|conf)\/([^/]+)/i);
  return m ? `/${m[1].toLowerCase()}/${m[2].toLowerCase()}` : "";
}

async function fetchJson(url, headers = {}, retries = 2) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent":
            "Zotero-OpenAlex-CCF-Builder/1.0 (mailto:zotero-openalex-ccf@example.org)",
          ...headers,
        },
        signal: AbortSignal.timeout(15000),
      });
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
      return { status: res.status, ok: res.ok, text: await res.text() };
    } catch (err) {
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  return { status: 0, ok: false, text: "" };
}

async function loadCcFrankCleanNames() {
  const map = new Map();
  try {
    const res = await fetch(CCFRANK_URL, {
      headers: { "User-Agent": "Zotero-OpenAlex-CCF-Builder/1.0" },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return map;
    const js = await res.text();
    const match = js.match(/var\s+CCF_RANKS\s*=\s*(\[[\s\S]*?\]);/);
    if (!match) return map;
    // Evaluate array literal safely inside Function scope
    const rows = new Function(`return (${match[1]});`)();
    for (const row of rows) {
      if (!row || !row.dblpKey || !row.full) continue;
      if (row.shareUrl || row.rank === "P") continue;
      const key = String(row.dblpKey).toLowerCase();
      if (!map.has(key)) {
        map.set(key, String(row.full).trim());
      }
    }
  } catch (err) {
    console.warn("Warning: failed to load CCFrank4dblp clean names:", err.message);
  }
  return map;
}

async function lookupJournalIssns(journalName, state) {
  const targetKey = strictTitleKey(journalName);
  const issns = new Set();

  // 1) CrossRef Journals API
  try {
    const crUrl = `https://api.crossref.org/journals?query=${encodeURIComponent(
      journalName,
    )}&rows=5`;
    const res = await fetchJson(crUrl);
    if (res.ok) {
      const json = JSON.parse(res.text);
      const items = json?.message?.items || [];
      for (const item of items) {
        const candidateKey = strictTitleKey(item.title);
        if (candidateKey === targetKey) {
          for (const rawIssn of item.ISSN || []) {
            const norm = normalizeIssn(rawIssn);
            if (norm) issns.add(norm);
          }
          for (const it of item["issn-type"] || []) {
            const norm = normalizeIssn(it?.value);
            if (norm) issns.add(norm);
          }
        }
      }
    }
  } catch {
    // Fallback to OpenAlex below
  }

  // 2) OpenAlex /sources fallback (only if CrossRef found nothing and OpenAlex budget is healthy)
  if (issns.size === 0 && !state.openAlexExhausted) {
    try {
      const oaUrl = `https://api.openalex.org/sources?search=${encodeURIComponent(
        journalName,
      )}&per-page=5&select=id,display_name,type,issn_l,issn,alternate_titles`;
      const res = await fetchJson(oaUrl, {}, 0);
      if (res.status === 429) {
        state.openAlexExhausted = true;
      } else if (res.ok) {
        const json = JSON.parse(res.text);
        for (const src of json?.results || []) {
          if (src.type !== "journal") continue;
          const namesToCheck = [
            src.display_name,
            ...(src.alternate_titles || []),
          ];
          const matched = namesToCheck.some(
            (n) => strictTitleKey(n) === targetKey,
          );
          if (matched) {
            const l = normalizeIssn(src.issn_l);
            if (l) issns.add(l);
            for (const rawIssn of src.issn || []) {
              const norm = normalizeIssn(rawIssn);
              if (norm) issns.add(norm);
            }
          }
        }
      }
    } catch {
      // Ignore transient network errors
    }
  }

  return Array.from(issns).sort();
}

async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;

  async function next() {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => next()),
  );
  return results;
}

async function main() {
  console.log("Fetching CCF 2026 (7th edition) TOML from atom-im/ccf...");
  const tomlRes = await fetch(ATOM_CCF_URL, {
    headers: { "User-Agent": "Zotero-OpenAlex-CCF-Builder/1.0" },
    signal: AbortSignal.timeout(15000),
  });
  if (!tomlRes.ok) {
    throw new Error(`Failed to fetch atom-im/ccf TOML: HTTP ${tomlRes.status}`);
  }
  const parsed = parseToml(await tomlRes.text());
  const rawJournals = parsed?.params?.journal?.list || [];
  const rawConfs = parsed?.params?.conf?.list || [];

  const ccFrankCleanNames = await loadCcFrankCleanNames();
  console.log(
    `Loaded ${rawJournals.length} journals and ${rawConfs.length} conferences (CCFrank helper names: ${ccFrankCleanNames.size}).`,
  );

  const usedIds = new Set();
  const entries = [];

  function makeEntry(raw, venueType) {
    const category = CATEGORY_BY_ZH.get(String(raw.field || "").trim());
    if (!category) {
      throw new Error(`Unknown CCF category field: ${raw.field}`);
    }
    const rank = String(raw.rank || "").trim();
    if (!["A", "B", "C"].includes(rank)) {
      throw new Error(`Invalid rank "${rank}" for ${raw.fullname}`);
    }

    const dblpUrl = String(raw.url || "").trim();
    const dblpKey = extractDblpKey(dblpUrl);
    let name = cleanVenueText(raw.fullname);

    // Fix known upstream atom-im/ccf bug on journals/www
    if (dblpKey === "/journals/www") {
      name = "World Wide Web";
    } else if (dblpKey && ccFrankCleanNames.has(dblpKey)) {
      const candidate = cleanVenueText(ccFrankCleanNames.get(dblpKey));
      // Only adopt CCFrank name if it matches when spaces are stripped (i.e., spacing fix, not a different venue)
      if (
        candidate.toLowerCase().replace(/[^a-z0-9]/g, "") ===
        name.toLowerCase().replace(/[^a-z0-9]/g, "")
      ) {
        name = candidate;
      }
    }

    const abbr = String(raw.abbr || "").trim();
    const publisher = String(raw.publisher || "").trim();
    const baseSlug = slugify(abbr || name) || "venue";
    let id = `${venueType}:${baseSlug}`;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${venueType}:${baseSlug}-${suffix++}`;
    }
    usedIds.add(id);

    return {
      id,
      rank,
      type: venueType,
      categoryId: category.id,
      categoryZh: category.zh,
      categoryEn: category.en,
      abbr,
      name,
      publisher,
      dblpUrl,
      issns: [],
    };
  }

  for (const item of rawJournals) {
    entries.push(makeEntry(item, "journal"));
  }
  for (const item of rawConfs) {
    entries.push(makeEntry(item, "conference"));
  }

  // Enrich journals with ISSNs via CrossRef / OpenAlex
  const journalEntries = entries.filter((e) => e.type === "journal");
  const issnCache = new Map();
  const state = { openAlexExhausted: false };
  console.log(
    `Enriching ISSNs for ${journalEntries.length} CCF journals (strict normalized title match only)...`,
  );

  let enrichedCount = 0;
  await runWithConcurrency(journalEntries, 3, async (entry, idx) => {
    const key = strictTitleKey(entry.name);
    if (issnCache.has(key)) {
      entry.issns = issnCache.get(key);
    } else {
      const issns = await lookupJournalIssns(entry.name, state);
      issnCache.set(key, issns);
      entry.issns = issns;
      await new Promise((r) => setTimeout(r, 80));
    }
    if (entry.issns.length > 0) enrichedCount++;
    if ((idx + 1) % 50 === 0 || idx === journalEntries.length - 1) {
      console.log(
        `  Processed ${idx + 1}/${journalEntries.length} journals (${enrichedCount} with ISSNs)`,
      );
    }
  });

  // Remove empty issns arrays on conferences to keep JSON compact
  for (const entry of entries) {
    if (!entry.issns || entry.issns.length === 0) {
      delete entry.issns;
    }
  }

  const output = {
    version: "2026-7th",
    source: "CCF 2026 (7th Edition, March 2026)",
    generatedAt: new Date().toISOString(),
    categories: CATEGORIES,
    entries,
  };

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, JSON.stringify(output, null, 2) + "\n", "utf8");
  console.log(
    `Wrote ${entries.length} entries (${journalEntries.length} journals, ${
      entries.length - journalEntries.length
    } conferences, ${enrichedCount} journals with ISSNs) to ${OUTPUT_PATH}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
