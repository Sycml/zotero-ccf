# OpenAlex CCF Rank (`zotero-ccf`)

[简体中文](./README.md) | **English**

A modern Zotero plugin (compatible with **Zotero 8 – 11**) that automatically resolves each item's formal publication venue via **OpenAlex** and **arXiv**, and displays **CCF 2026 (7th Edition)** rankings and concise venue abbreviations right inside your Zotero item tree.

---

## Key Features

### 1. Built-in CCF 2026 (7th Edition) Catalog
- Ships with the complete China Computer Federation (CCF) 2026 7th Edition catalog across all **10 CS research areas**, covering **681 venues** (**295 journals + 386 conferences**).
- Includes CrossRef-verified ISSN / ISSN-L indexes for **246 journals** and **62 curated venue aliases** for OpenAlex naming variants and renamed titles.

### 2. Smart OpenAlex Retrieval with Exact → Fuzzy Fallback
- **DOI-First & Batch Queries**: Single-DOI lookups use the OpenAlex Singleton endpoint (`$0` cost under the 2026 pricing model); multi-item queries automatically batch up to 50 DOIs per request.
- **Exact Title Search with Fuzzy Fallback**: Items without a DOI hit first run strict `filter=title.search` matching (Dice similarity `>= 0.88`). If no exact match passes, the plugin reuses already-fetched candidates for fuzzy scoring (zero extra API calls) before falling back to OpenAlex relevance search (`/works?search=`). Balanced anti-false-positive guards—including **word-boundary first-author verification**, **publication-year windows**, **main-title extraction**, and **Levenshtein similarity**—protect against mismatched papers.
- **arXiv Preprint Promotion & Comments Extraction**:
  - Prefers published journal/conference locations in OpenAlex; when a DOI resolves to a preprint-only record, automatically searches for the published version (`type:!preprint`) using exact → fuzzy title matching.
  - When OpenAlex still shows a preprint or has no record, queries the official arXiv API to parse acceptance statements from `Comments` / `Journal-ref` (e.g., `Accepted at CoRL 2026.`, `NeurIPS 2024 Camera-ready Version`).

### 3. Five-Level CCF Matching Engine (L1 – L5)
Detected venues are matched against the CCF 2026 catalog from strictest to broadest:
1. **L1 · Exact ISSN Match** (highest confidence)
2. **L2 · Normalized Full Name Match** (strips `Proceedings of...`, years, and edition ordinals)
3. **L3 · Curated Alias & Unambiguous Sponsor-Stripped Match** (handles OpenAlex variants and 2026 renamed journals)
4. **L4 · Parenthetical / Year-Suffixed / Explicit Abbreviation Match** (with short-acronym guards and workshop filtering)
5. **L5 · Fuzzy Venue Name Fallback**: Triggered only when L1–L4 miss. Uses **IDF-weighted soft token alignment** + **normalized Levenshtein similarity**, supports academic abbreviation expansion (`Trans.`, `Int.`, `Conf.`, `Symp.`, `Proc.`), minor spelling typos, and compound-word splits (`Multi-Agent` ↔ `Multiagent`), backed by **topical token coverage rules**, **regional/form modifier conflict guards** (preventing false hits across `AsiaCCS`, `EuroS&P`, `Letters`, `Findings`, or `Workshop`), and an **ambiguity margin guard**.
- Any fuzzy retrieval or fuzzy CCF match is transparently labeled with its match method and similarity percentage in the hover tooltip.

### 4. Custom Item-Tree Columns & Sorting
Right-click the Zotero item-tree column header to enable any of the three columns (all adapt to Light and Dark modes):

| Column | Display | Details |
| --- | --- | --- |
| **`CCF Rank`** | `A` / `B` / `C` (optional `非CCF`) | Supports colored pill badges or minimalist plain `A` / `B` / `C` text; hides non-CCF labels by default (configurable in Settings), with natural `A → B → C` sorting; hover tooltip shows CCF category, catalog entry, venue source, match method, fuzzy similarity, and raw arXiv Comments |
| **`CCF Abbr`** | `TPAMI`, `CVPR`, `NeurIPS`, `CoRL`, `RA-L`, etc. | Displays the official CCF abbreviation (or catalog name if none); also automatically derives concise abbreviations for non-CCF venues (well-known venues, `arXiv`, `Workshop`, and ISO-4 shortening) |
| **`Published Venue`** | Venue name resolved from OpenAlex or arXiv | Prefixed with `✦ ` whenever the detected venue differs from Zotero's current local field, making write-back candidates easy to spot |

### 5. Auto-Query on Import, One-Click Batch Query, Google Scholar & Safe Write-Back
- **Non-Destructive Local Cache**: Query results are stored in `<Zotero Data Dir>/openalex-ccf/cache.json` without mutating your Zotero library fields automatically.
- **Automatic Query on Import**: Newly imported items (via Zotero Connector, Add by Identifier, BibTeX/RIS import, or PDF metadata recognition) are automatically debounced, queued, and queried in the background—including delayed follow-up checks when metadata/DOI is populated right after creation.
- **One-Click Batch Query** (automatically skips cached items; prompts for confirmation when > 100 items are queued):
  - **Main Toolbar Button**: Click the CCF icon in the Zotero toolbar to query all uncached items in the current collection (or current library).
  - **Collection / Library Context Menu**: Right-click any collection or library → **`OpenAlex CCF Rank`** to fetch unqueried items or force re-query all items.
  - **Tools Menu**: Select **Tools → `OpenAlex CCF: One-click Query Current Library`**.
  - **Preferences Button**: Click **One-click Query All Unqueried** in **Settings → OpenAlex CCF Rank** to backfill the library and refresh cache statistics.
- Right-click selected item(s) → **`OpenAlex CCF Rank`** submenu:
  - **Fetch CCF Rank (OpenAlex / arXiv)**: Query uncached or previously not-found items.
  - **Force Re-query OpenAlex / arXiv**: Bypass cache and refresh metadata.
  - **Search in Google Scholar**: Open Google Scholar search tabs in your default browser using item title or DOI (prompts for confirmation when opening > 5 tabs).
  - **Write Detected Venue Back to Item**: Safely updates `journalArticle` / `conferencePaper` fields; for `preprint` items with a detected published venue, prompts before converting item type while preserving title, authors, notes, and attachments.
  - **Clear Cached CCF Data**: Remove cached records for the selected items.

### 6. Preferences & Quota Management
Configure the plugin in Zotero **Settings → OpenAlex CCF Rank**:
- **OpenAlex API Key**: Optionally add a free OpenAlex API key ([openalex.org/settings/api](https://openalex.org/settings/api), `$1`/day budget and 30 req/s) or leave blank for keyless mode, with a **Test Connection / Quota** button.
- **Automation & Matching Toggles**:
  - Automatically query OpenAlex when new items are added (enabled by default)
  - Extract accepted venue from arXiv `Comments` / `Journal-ref` when unpublished in OpenAlex (enabled by default)
  - Fallback to local Zotero venue metadata if OpenAlex finds no match (enabled by default)
- **Column Display (Live Refresh)**:
  - Display CCF rank as colored pill badges (enabled by default; uncheck for plain `A` / `B` / `C` text)
  - Show `"Non-CCF"` label for non-CCF venues (hidden by default)
- **Catalog & Local Cache Stats**: View built-in CCF 2026 catalog counts, cached rank breakdown, trigger **One-click Query All Unqueried**, or clear all cached entries.

---

## Installation

1. Download the latest `zotero-openalex-ccf-*.xpi` from [Releases](https://github.com/Sycml/zotero-ccf/releases/latest).
2. In Zotero (8 – 11), open **Tools → Plugins**, click the top-right gear icon, and select **Install Plugin From File...**.
3. Choose the downloaded `.xpi` file to install.
4. Right-click the item-list column header and enable **`CCF Rank`**, **`CCF Abbr`**, and optionally **`Published Venue`**.

---

## Local Development & Build

Requires **Node.js 22+** and the `zip` command.

```bash
npm install           # Install dev dependencies
npm run typecheck     # Run strict TypeScript type checking
npm test              # Run Vitest unit test suite
npm run build         # Build dist/zotero-openalex-ccf-<version>.xpi
npm run build:ccf     # Rebuild CCF 2026 catalog and CrossRef ISSN index
npm run smoke         # Run live OpenAlex API smoke test
```

---

## Data Sources & Acknowledgements

- **CCF 2026 (7th Edition) Catalog**: Compiled from the official CCF catalog and open-source community datasets (`atom-im/ccf`, `WenyanLiu/CCFrank4dblp`), enriched with CrossRef Journals API ISSN verification.
- **Publication & Venue Metadata**: Powered by [OpenAlex](https://openalex.org/) (CC0 open scholarly knowledge graph) and the [arXiv API](https://info.arxiv.org/help/api/index.html).
