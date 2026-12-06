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
});
