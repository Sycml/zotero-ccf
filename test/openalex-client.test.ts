import { describe, expect, it } from "vitest";
import {
  extractArxivId,
  normalizeDoi,
  OpenAlexClient,
  OpenAlexQuotaError,
  selectBestVenue,
  titleSimilarity,
} from "../src/core/openalex-client";
import type { HttpFetcher, OpenAlexWork } from "../src/types/openalex";

describe("OpenAlexClient & Helpers", () => {
  it("normalizes DOIs and extracts arXiv IDs cleanly", () => {
    expect(normalizeDoi("https://doi.org/10.1109/TPAMI.2016.2577031")).toBe(
      "10.1109/tpami.2016.2577031",
    );
    expect(normalizeDoi("doi: 10.1109/CVPR.2016.90.")).toBe(
      "10.1109/cvpr.2016.90",
    );
    expect(normalizeDoi("not-a-doi")).toBeNull();

    expect(
      extractArxivId({ doi: "10.48550/arXiv.1706.03762" }),
    ).toBe("1706.03762");
    expect(
      extractArxivId({ url: "https://arxiv.org/abs/2305.10601v2" }),
    ).toBe("2305.10601");
    expect(
      extractArxivId({ extra: "arXiv: 2401.00001" }),
    ).toBe("2401.00001");
  });

  it("computes reliable title similarity", () => {
    expect(
      titleSimilarity(
        "Attention Is All You Need",
        "Attention is all you need!",
      ),
    ).toBe(1);
    expect(
      titleSimilarity(
        "Deep Residual Learning for Image Recognition",
        "Completely Unrelated Quantum Biology Paper",
      ),
    ).toBeLessThan(0.3);
  });

  it("uses singleton endpoint ($0 cost) and Authorization Bearer for single DOI", async () => {
    const calls: Array<{ url: string; headers?: Record<string, string> }> = [];
    const fetcher: HttpFetcher = async (url, options) => {
      calls.push({ url, headers: options?.headers });
      return {
        status: 200,
        headers: {},
        body: JSON.stringify({
          id: "https://openalex.org/W1",
          doi: "https://doi.org/10.1109/tpami.2016.2577031",
          title: "Faster R-CNN",
          publication_year: 2016,
          type: "article",
          primary_location: {
            is_published: true,
            version: "publishedVersion",
            source: {
              display_name:
                "IEEE Transactions on Pattern Analysis and Machine Intelligence",
              type: "journal",
              issn_l: "0162-8828",
              issn: ["0162-8828"],
            },
          },
          locations: [],
        } satisfies OpenAlexWork),
      };
    };

    const client = new OpenAlexClient({
      fetcher,
      apiKey: "secret-key-123",
      sleep: async () => {},
    });

    const results = await client.queryItems([
      {
        itemKey: "ITEM1",
        libraryID: 1,
        doi: "https://doi.org/10.1109/TPAMI.2016.2577031",
      },
    ]);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain(
      "/works/https://doi.org/10.1109%2Ftpami.2016.2577031",
    );
    expect(calls[0].headers?.Authorization).toBe("Bearer secret-key-123");
    const hit = results.get("ITEM1");
    expect(hit?.venueName).toBe(
      "IEEE Transactions on Pattern Analysis and Machine Intelligence",
    );
    expect(hit?.issnL).toBe("0162-8828");
  });

  it("splits 55 DOIs into batches of 50 + 5", async () => {
    const calls: string[] = [];
    const fetcher: HttpFetcher = async (url) => {
      calls.push(url);
      return {
        status: 200,
        headers: {},
        body: JSON.stringify({ results: [] }),
      };
    };

    const client = new OpenAlexClient({ fetcher, sleep: async () => {} });
    const items = Array.from({ length: 55 }, (_, i) => ({
      itemKey: `K${i}`,
      libraryID: 1,
      doi: `10.1000/test.${i}`,
    }));

    await client.queryItems(items);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain("per_page=50");
    expect(calls[1]).toContain("per_page=50");
  });

  it("prefers published venue over arXiv repository in locations[]", () => {
    const venue = selectBestVenue({
      id: "https://openalex.org/W2",
      type: "article",
      primary_location: {
        is_published: false,
        version: "submittedVersion",
        source: {
          display_name: "arXiv",
          type: "repository",
          issn_l: "2331-8422",
        },
      },
      locations: [
        {
          is_published: false,
          version: "submittedVersion",
          source: {
            display_name: "arXiv",
            type: "repository",
            issn_l: "2331-8422",
          },
        },
        {
          is_published: true,
          version: "publishedVersion",
          source: {
            display_name: "Conference on Neural Information Processing Systems",
            type: "conference",
            issn_l: "1049-5258",
          },
        },
      ],
    });
    expect(venue?.venueName).toBe(
      "Conference on Neural Information Processing Systems",
    );
    expect(venue?.isPreprintOnly).toBe(false);
  });

  it("resolves preprint-only arXiv records to published venue via title search", async () => {
    const fetcher: HttpFetcher = async (url) => {
      if (url.includes("/works/https://doi.org/10.48550%2Farxiv.2401.12345")) {
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            id: "https://openalex.org/W_PRE",
            doi: "https://doi.org/10.48550/arXiv.2401.12345",
            title: "Scalable Graph Reasoning with Transformers",
            publication_year: 2024,
            type: "preprint",
            primary_location: {
              source: { display_name: "arXiv", type: "repository" },
            },
            locations: [],
          }),
        };
      }
      if (url.includes("title.search:") && url.includes("type:!preprint")) {
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            results: [
              {
                id: "https://openalex.org/W_PUB",
                title: "Scalable Graph Reasoning with Transformers",
                publication_year: 2025,
                type: "conference-paper",
                primary_location: {
                  is_published: true,
                  version: "publishedVersion",
                  source: {
                    display_name:
                      "International Conference on Learning Representations",
                    type: "conference",
                  },
                },
              },
            ],
          }),
        };
      }
      return { status: 404, headers: {}, body: "{}" };
    };

    const client = new OpenAlexClient({ fetcher, sleep: async () => {} });
    const results = await client.queryItems([
      {
        itemKey: "PRE1",
        libraryID: 1,
        title: "Scalable Graph Reasoning with Transformers",
        year: 2024,
        url: "https://arxiv.org/abs/2401.12345",
      },
    ]);

    const res = results.get("PRE1");
    expect(res?.venueName).toBe(
      "International Conference on Learning Representations",
    );
    expect(res?.isPreprintOnly).toBe(false);
  });

  it("retries transient 429 with Retry-After and fast-fails on daily_budget", async () => {
    let attempts = 0;
    const sleepCalls: number[] = [];
    const retryFetcher: HttpFetcher = async () => {
      attempts++;
      if (attempts === 1) {
        return {
          status: 429,
          headers: { "Retry-After": "1" } as Record<string, string>,
          body: JSON.stringify({ reason: "requests_per_second" }),
        };
      }
      return {
        status: 200,
        headers: {} as Record<string, string>,
        body: JSON.stringify({
          id: "https://openalex.org/W3",
          title: "Test",
          type: "article",
          primary_location: {
            is_published: true,
            source: { display_name: "IEEE Access", type: "journal" },
          },
        }),
      };
    };

    const client = new OpenAlexClient({
      fetcher: retryFetcher,
      sleep: async (ms) => {
        sleepCalls.push(ms);
      },
    });
    const ok = await client.fetchBySingletonDoi("10.1109/ACCESS.2020.1");
    expect(attempts).toBe(2);
    expect(sleepCalls).toEqual([1000]);
    expect(ok?.venueName).toBe("IEEE Access");

    let budgetAttempts = 0;
    const budgetClient = new OpenAlexClient({
      fetcher: async () => {
        budgetAttempts++;
        return {
          status: 429,
          headers: {},
          body: JSON.stringify({
            reason: "daily_budget",
            message: "Insufficient budget",
          }),
        };
      },
      sleep: async () => {},
    });

    await expect(
      budgetClient.fetchBySingletonDoi("10.1109/ACCESS.2020.1"),
    ).rejects.toBeInstanceOf(OpenAlexQuotaError);
    expect(budgetAttempts).toBe(1);
  });

  it("parses /rate-limit endpoint response", async () => {
    const client = new OpenAlexClient({
      apiKey: "key-abc",
      fetcher: async () => ({
        status: 200,
        headers: {},
        body: JSON.stringify({
          rate_limit: {
            daily_budget_usd: 1.0,
            daily_used_usd: 0.02,
            daily_remaining_usd: 0.98,
            per_second_limits: { all_requests: 30 },
          },
        }),
      }),
    });

    const rl = await client.checkRateLimit();
    expect(rl.authenticated).toBe(true);
    expect(rl.dailyRemainingUsd).toBe(0.98);
    expect(rl.perSecondLimit).toBe(30);
  });

  it("falls back to ?search= fuzzy query when title.search returns empty (typos/hyphenation)", async () => {
    const calls: string[] = [];
    const fetcher: HttpFetcher = async (url) => {
      calls.push(url);
      if (url.includes("title.search:")) {
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({ results: [] }),
        };
      }
      if (url.includes("search=")) {
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            results: [
              {
                id: "https://openalex.org/W_FUZZY_1",
                title: "3DGS: Real-Time Radiance Field Rendering for Dynamic Scenes",
                publication_year: 2024,
                type: "conference-paper",
                authorships: [
                  { author: { display_name: "Bernhard Kerbl" } },
                ],
                primary_location: {
                  is_published: true,
                  version: "publishedVersion",
                  source: {
                    display_name: "ACM Transactions on Graphics",
                    type: "journal",
                    issn_l: "0730-0301",
                  },
                },
              },
            ],
          }),
        };
      }
      return { status: 404, headers: {}, body: "{}" };
    };

    const client = new OpenAlexClient({ fetcher, sleep: async () => {} });
    const results = await client.queryItems([
      {
        itemKey: "FUZZY1",
        libraryID: 1,
        title: "3D-GS: Real Time Radiance Field Renderng for Dynamic Scenes [Preprint]",
        year: 2024,
        firstAuthorLastName: "Kerbl",
      },
    ]);

    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain("title.search:");
    expect(calls[1]).toContain("search=");
    const hit = results.get("FUZZY1");
    expect(hit?.venueName).toBe("ACM Transactions on Graphics");
    expect(hit?.searchMatchMode).toBe("title-fuzzy");
    expect(hit?.titleMatchScore).toBeGreaterThanOrEqual(0.8);
  });

  it("reuses candidates already returned by title.search without extra HTTP call when subtitle changed and author matches", async () => {
    const calls: string[] = [];
    const fetcher: HttpFetcher = async (url) => {
      calls.push(url);
      return {
        status: 200,
        headers: {},
        body: JSON.stringify({
          results: [
            {
              id: "https://openalex.org/W_REUSE",
              title: "NeRF-W: Neural Radiance Fields for Unconstrained Photo Collections",
              publication_year: 2021,
              type: "conference-paper",
              authorships: [
                { author: { display_name: "Ricardo Martin-Brualla" } },
              ],
              primary_location: {
                is_published: true,
                version: "publishedVersion",
                source: {
                  display_name:
                    "IEEE/CVF Conference on Computer Vision and Pattern Recognition",
                  type: "conference",
                },
              },
            },
          ],
        }),
      };
    };

    const client = new OpenAlexClient({ fetcher, sleep: async () => {} });
    const results = await client.queryItems([
      {
        itemKey: "REUSE1",
        libraryID: 1,
        title: "NeRF-W: Neural Radiance Fields in the Wild for Photo Collections",
        year: 2021,
        firstAuthorLastName: "Martin-Brualla",
      },
    ]);

    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("title.search:");
    const hit = results.get("REUSE1");
    expect(hit?.venueName).toBe(
      "IEEE/CVF Conference on Computer Vision and Pattern Recognition",
    );
    expect(hit?.searchMatchMode).toBe("title-fuzzy");
  });

  it("promotes preprint to published venue via fuzzy search when published subtitle differs", async () => {
    const calls: string[] = [];
    const fetcher: HttpFetcher = async (url) => {
      calls.push(url);
      if (url.includes("/works/https://doi.org/10.48550%2Farxiv.2402.99999")) {
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            id: "https://openalex.org/W_PRE2",
            doi: "https://doi.org/10.48550/arXiv.2402.99999",
            title: "FlashAttention-3: Fast Attention on Hopper GPUs",
            publication_year: 2024,
            type: "preprint",
            primary_location: {
              source: { display_name: "arXiv", type: "repository" },
            },
            locations: [],
          }),
        };
      }
      if (url.includes("title.search:") && url.includes("type:!preprint")) {
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({ results: [] }),
        };
      }
      if (url.includes("search=") && url.includes("filter=type:!preprint")) {
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            results: [
              {
                id: "https://openalex.org/W_PUB2",
                title:
                  "FlashAttention-3: Fast and Accurate Attention with Asynchrony and Low-precision",
                publication_year: 2024,
                type: "conference-paper",
                authorships: [{ author: { display_name: "Jay Shah" } }],
                primary_location: {
                  is_published: true,
                  version: "publishedVersion",
                  source: {
                    display_name:
                      "Advances in Neural Information Processing Systems",
                    type: "conference",
                  },
                },
              },
            ],
          }),
        };
      }
      return { status: 404, headers: {}, body: "{}" };
    };

    const client = new OpenAlexClient({ fetcher, sleep: async () => {} });
    const results = await client.queryItems([
      {
        itemKey: "PRE_FUZZY",
        libraryID: 1,
        title: "FlashAttention-3: Fast Attention with Asynchrony on Hopper GPUs",
        year: 2024,
        firstAuthorLastName: "Shah",
        url: "https://arxiv.org/abs/2402.99999",
      },
    ]);

    const res = results.get("PRE_FUZZY");
    expect(res?.venueName).toBe(
      "Advances in Neural Information Processing Systems",
    );
    expect(res?.isPreprintOnly).toBe(false);
    expect(res?.searchMatchMode).toBe("title-fuzzy");
    expect(calls.some((u) => u.includes("search="))).toBe(true);
  });

  it("guards against fuzzy false positives (author mismatch, short surname substring, year mismatch, short title)", async () => {
    const fetcher: HttpFetcher = async (url) => {
      if (url.includes("title.search:")) {
        return { status: 200, headers: {}, body: JSON.stringify({ results: [] }) };
      }
      return {
        status: 200,
        headers: {},
        body: JSON.stringify({
          results: [
            {
              id: "https://openalex.org/W_WRONG_AUTHOR",
              title: "Efficient Diffusion Models for High Resolution Image Generation",
              publication_year: 2024,
              type: "article",
              authorships: [{ author: { display_name: "Alice Williams" } }],
              primary_location: {
                is_published: true,
                source: { display_name: "Nature", type: "journal" },
              },
            },
            {
              id: "https://openalex.org/W_WRONG_YEAR",
              title: "Scalable Reinforcement Learning for Robotic Manipulation",
              publication_year: 2018,
              type: "article",
              authorships: [{ author: { display_name: "Wei Zhang" } }],
              primary_location: {
                is_published: true,
                source: { display_name: "Nature", type: "journal" },
              },
            },
          ],
        }),
      };
    };

    const client = new OpenAlexClient({ fetcher, sleep: async () => {} });

    // Medium similarity (~0.71) with short surname "Li" must NOT match "Williams"
    const resShortSurname = await client.searchByTitleFuzzy({
      itemKey: "G1",
      libraryID: 1,
      title: "Efficient Diffusion Models for Video Synthesis and Generation",
      year: 2024,
      firstAuthorLastName: "Li",
    });
    expect(resShortSurname).toBeNull();

    // Year out of window (2018 vs 2024) must be rejected even with high similarity + author match
    const resWrongYear = await client.searchByTitleFuzzy({
      itemKey: "G2",
      libraryID: 1,
      title: "Scalable Reinforcement Learning for Robotic Manipulation",
      year: 2024,
      firstAuthorLastName: "Zhang",
    });
    expect(resWrongYear).toBeNull();

    // Very short title must never fuzzy match
    const resShortTitle = await client.searchByTitleFuzzy({
      itemKey: "G3",
      libraryID: 1,
      title: "Diffusion",
      year: 2024,
    });
    expect(resShortTitle).toBeNull();
  });

  it("does not trigger extra ?search= request when exact title.search succeeds", async () => {
    const calls: string[] = [];
    const fetcher: HttpFetcher = async (url) => {
      calls.push(url);
      return {
        status: 200,
        headers: {},
        body: JSON.stringify({
          results: [
            {
              id: "https://openalex.org/W_EXACT",
              title: "Attention Is All You Need",
              publication_year: 2017,
              type: "conference-paper",
              primary_location: {
                is_published: true,
                source: {
                  display_name: "Advances in Neural Information Processing Systems",
                  type: "conference",
                },
              },
            },
          ],
        }),
      };
    };

    const client = new OpenAlexClient({ fetcher, sleep: async () => {} });
    const results = await client.queryItems([
      {
        itemKey: "EXACT1",
        libraryID: 1,
        title: "Attention Is All You Need",
        year: 2017,
      },
    ]);

    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("title.search:");
    expect(results.get("EXACT1")?.searchMatchMode).toBe("title-exact");
  });
});
