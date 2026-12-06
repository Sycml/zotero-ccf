import { describe, expect, it } from "vitest";
import {
  ArxivClient,
  normalizeArxivId,
  parseArxivAtomXml,
  parseArxivVenueFromMetadata,
} from "../src/core/arxiv-client";
import type { HttpFetcher } from "../src/types/openalex";

describe("arxiv-client", () => {
  it("normalizes new-style, old-style, and versioned arXiv IDs", () => {
    expect(normalizeArxivId("2405.14458v2")).toBe("2405.14458");
    expect(normalizeArxivId("arXiv:2501.01234")).toBe("2501.01234");
    expect(normalizeArxivId("cs/0601001v1")).toBe("cs/0601001");
    expect(normalizeArxivId("https://arxiv.org/abs/2308.00001v3")).toBe(
      "2308.00001",
    );
    expect(normalizeArxivId("not-an-arxiv-id")).toBeNull();
    expect(normalizeArxivId("")).toBeNull();
  });

  it("parses Atom XML entries with entities, versioned IDs, comment, and journal_ref", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry>
    <id>http://arxiv.org/abs/2405.14458v2</id>
    <title>YOLOv10: Real-Time End-to-End Object Detection &amp; Benchmarks</title>
    <arxiv:comment>Code: https://github.com/THU-MIG/yolov10; NeurIPS 2024 Camera-ready Version &amp; &quot;Spotlight&quot;</arxiv:comment>
  </entry>
  <entry>
    <id>http://arxiv.org/abs/cs/0601001v1</id>
    <title>Legacy Paper</title>
    <arxiv:journal_ref>IEEE Transactions on Pattern Analysis &amp; Machine Intelligence, vol. 30, pp. 1-12</arxiv:journal_ref>
    <arxiv:comment>Accepted at TPAMI</arxiv:comment>
  </entry>
</feed>`;

    const parsed = parseArxivAtomXml(xml);
    expect(parsed.size).toBe(2);

    const first = parsed.get("2405.14458");
    expect(first).toBeDefined();
    expect(first?.title).toBe(
      "YOLOv10: Real-Time End-to-End Object Detection & Benchmarks",
    );
    expect(first?.comment).toBe(
      'Code: https://github.com/THU-MIG/yolov10; NeurIPS 2024 Camera-ready Version & "Spotlight"',
    );
    expect(first?.journalRef).toBeUndefined();

    const second = parsed.get("cs/0601001");
    expect(second).toBeDefined();
    expect(second?.journalRef).toBe(
      "IEEE Transactions on Pattern Analysis & Machine Intelligence, vol. 30, pp. 1-12",
    );
    expect(second?.comment).toBe("Accepted at TPAMI");
  });

  it("extracts accepted conference/journal venues and workshops from comments and journal_ref", () => {
    expect(
      parseArxivVenueFromMetadata({ comment: "Accepted at CoRL 2026." }),
    ).toEqual({
      venueName: "CoRL 2026",
      rawText: "Accepted at CoRL 2026.",
      venueType: "conference",
      sourceField: "comment",
      isWorkshop: false,
    });

    expect(
      parseArxivVenueFromMetadata({
        comment:
          "Code: https://github.com/THU-MIG/yolov10; NeurIPS 2024 Camera-ready Version",
      }),
    ).toEqual({
      venueName: "NeurIPS 2024",
      rawText:
        "Code: https://github.com/THU-MIG/yolov10; NeurIPS 2024 Camera-ready Version",
      venueType: "conference",
      sourceField: "comment",
      isWorkshop: false,
    });

    expect(
      parseArxivVenueFromMetadata({
        comment:
          "Accepted to CVPR 2026 (Oral). 15 pages, 8 figures. Project page: https://example.com",
      }),
    ).toEqual({
      venueName: "CVPR 2026",
      rawText:
        "Accepted to CVPR 2026 (Oral). 15 pages, 8 figures. Project page: https://example.com",
      venueType: "conference",
      sourceField: "comment",
      isWorkshop: false,
    });

    expect(
      parseArxivVenueFromMetadata({
        comment: "Published as a conference paper at ICLR 2026",
      }),
    ).toEqual({
      venueName: "ICLR 2026",
      rawText: "Published as a conference paper at ICLR 2026",
      venueType: "conference",
      sourceField: "comment",
      isWorkshop: false,
    });

    expect(
      parseArxivVenueFromMetadata({
        comment:
          "Accepted by IEEE Transactions on Pattern Analysis and Machine Intelligence",
      }),
    ).toEqual({
      venueName:
        "IEEE Transactions on Pattern Analysis and Machine Intelligence",
      rawText:
        "Accepted by IEEE Transactions on Pattern Analysis and Machine Intelligence",
      venueType: "journal",
      sourceField: "comment",
      isWorkshop: false,
    });

    expect(
      parseArxivVenueFromMetadata({
        comment: "Accepted at CVPR 2026 Workshop on Embodied AI",
      }),
    ).toEqual({
      venueName: "CVPR 2026 Workshop on Embodied AI",
      rawText: "Accepted at CVPR 2026 Workshop on Embodied AI",
      venueType: "conference",
      sourceField: "comment",
      isWorkshop: true,
    });

    expect(
      parseArxivVenueFromMetadata({
        journalRef: "Journal of Machine Learning Research, vol. 25, pp. 1-42",
        comment: "Accepted at JMLR",
      }),
    ).toEqual({
      venueName: "Journal of Machine Learning Research",
      rawText: "Journal of Machine Learning Research, vol. 25, pp. 1-42",
      venueType: "journal",
      sourceField: "journal_ref",
      isWorkshop: false,
    });
  });

  it("ignores submissions, under-review notes, and non-venue page counts", () => {
    expect(
      parseArxivVenueFromMetadata({ comment: "Submitted to ICLR 2026" }),
    ).toBeNull();
    expect(
      parseArxivVenueFromMetadata({
        comment: "Preprint. Under review at NeurIPS 2025.",
      }),
    ).toBeNull();
    expect(
      parseArxivVenueFromMetadata({ comment: "15 pages, 5 figures" }),
    ).toBeNull();
    expect(
      parseArxivVenueFromMetadata({
        journalRef: "arXiv:2405.14458",
        comment: "Code available at https://github.com/example/repo",
      }),
    ).toBeNull();
  });

  it("batches requests into chunks of 25 and retries on 429/503 responses", async () => {
    const requestedUrls: string[] = [];
    const sleepCalls: number[] = [];
    let attemptCount = 0;

    const fetcher: HttpFetcher = async (url) => {
      requestedUrls.push(url);
      attemptCount += 1;
      if (attemptCount === 1) {
        return { status: 429, body: "rate limited", headers: {} };
      }
      if (attemptCount === 2) {
        return { status: 503, body: "service unavailable", headers: {} };
      }

      const idListParam = new URL(url).searchParams.get("id_list") || "";
      const ids = idListParam.split(",").filter(Boolean);
      const entries = ids
        .map(
          (id) => `<entry>
  <id>http://arxiv.org/abs/${id}v1</id>
  <arxiv:comment>Accepted at CoRL 2026.</arxiv:comment>
</entry>`,
        )
        .join("\n");

      return {
        status: 200,
        body: `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">${entries}</feed>`,
        headers: {},
      };
    };

    const client = new ArxivClient({
      fetcher,
      maxRetries: 2,
      sleep: async (ms) => {
        sleepCalls.push(ms);
      },
    });

    const ids: string[] = [];
    for (let i = 1; i <= 28; i++) {
      ids.push(`2601.${String(i).padStart(5, "0")}`);
    }
    // Duplicate with version suffix + invalid ID should be deduped/ignored
    ids.push("2601.00001v2", "invalid-id");

    const map = await client.fetchByArxivIds(ids);
    expect(map.size).toBe(28);
    expect(map.get("2601.00001")?.comment).toBe("Accepted at CoRL 2026.");
    expect(map.get("2601.00028")?.comment).toBe("Accepted at CoRL 2026.");

    // First chunk retried twice (429, 503, then 200), second chunk succeeded on first call
    expect(sleepCalls).toEqual([600, 1200]);
    expect(requestedUrls.length).toBe(4);
    expect(new URL(requestedUrls[0]).searchParams.get("max_results")).toBe("25");
    expect(new URL(requestedUrls[3]).searchParams.get("max_results")).toBe("3");
  });
});
