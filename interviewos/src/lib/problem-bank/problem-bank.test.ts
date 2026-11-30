import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { COMPANY_SOURCES } from "@content/problem-bank";
import {
  extractPatternProblems,
  leetcodeSlug,
  normalizeFrequencies,
  parseCompanyCsv,
  parseCompanyWindowFilename,
  parsePatternFilename,
  parseProblemCatalog,
  slugify,
  titleFromSlug,
  windowFromFilename,
} from "./parse";
import { companyFor, emptyModel, readCompanyLists, readCompanySource, readPatterns } from "./read-sources";
import { visualizerKey, visualizerUrl } from "./visualizer";

const FIXTURES = join(process.cwd(), "e2e", "fixtures", "problem-bank");

describe("parseCsv", () => {
  it("handles quoted commas, escaped quotes, CRLF, a BOM and a trailing newline", () => {
    const text = '﻿a,b,c\r\n1,"x, y","say ""hi"""\r\n2,,last\n';
    expect(parseCsv(text)).toEqual([
      ["a", "b", "c"],
      ["1", "x, y", 'say "hi"'],
      ["2", "", "last"],
    ]);
  });
});

describe("dataset parsing", () => {
  it("maps file names to time windows", () => {
    expect(windowFromFilename("1. Thirty Days.csv")).toBe("30d");
    expect(windowFromFilename("2. Three Months.csv")).toBe("3m");
    expect(windowFromFilename("3. Six Months.csv")).toBe("6m");
    expect(windowFromFilename("4. More Than Six Months.csv")).toBe("6m_plus");
    expect(windowFromFilename("5. All.csv")).toBe("all");
    expect(windowFromFilename("6. Bonus.csv")).toBeNull();
    expect(windowFromFilename("three-months.csv")).toBe("3m");
    expect(windowFromFilename("more-than-six-months.csv")).toBe("6m_plus");
    expect(parseCompanyWindowFilename("goldman_sachs_1year.csv")).toEqual({
      company: "goldman_sachs",
      window: "1y",
    });
    expect(parseCompanyWindowFilename("apple_alltime.csv")).toEqual({ company: "apple", window: "all" });
    expect(parseCompanyWindowFilename("apple_3weeks.csv")).toBeNull();
  });

  it("extracts LeetCode slugs and builds names", () => {
    expect(leetcodeSlug("https://leetcode.com/problems/two-sum")).toBe("two-sum");
    expect(leetcodeSlug("https://leetcode.com/problems/Two-Sum/description/")).toBe("two-sum");
    expect(leetcodeSlug("https://example.com/problems/two-sum")).toBeNull();
    expect(slugify("Fast & Slow pointers")).toBe("fast-and-slow-pointers");
    expect(slugify("AQR Capital Management")).toBe("aqr-capital-management");
    expect(titleFromSlug("fruit-into-baskets")).toBe("Fruit Into Baskets");
  });

  it("parses company CSV rows, skipping invalid ones and ignoring the acceptance column", () => {
    const csv = [
      "Difficulty,Title,Frequency,Acceptance Rate,Link,Topics",
      'MEDIUM,Merge Intervals,92.34,0.0053,https://leetcode.com/problems/merge-intervals,"Array, Sorting"',
      'SUPERHARD,Broken,abc,0,https://example.com/x,""',
    ].join("\n");
    const { rows, skipped } = parseCompanyCsv(csv);
    expect(skipped).toBe(1);
    expect(rows).toEqual([
      {
        slug: "merge-intervals",
        title: "Merge Intervals",
        url: "https://leetcode.com/problems/merge-intervals/",
        difficulty: "medium",
        frequency: 92.34,
        tags: ["Array", "Sorting"],
      },
    ]);
  });

  it("reads the other datasets' columns: percentages, scores and counts, with or without difficulty", () => {
    const recency = parseCompanyCsv(
      "ID,URL,Title,Difficulty,Acceptance %,Frequency %\n146,https://leetcode.com/problems/lru-cache,LRU Cache,Medium,47.6%,62.5%",
    );
    expect(recency.rows[0]).toMatchObject({
      slug: "lru-cache",
      difficulty: "medium",
      frequency: 62.5,
      tags: [],
    });
    const scores = parseCompanyCsv(
      "ID,Title,Acceptance,Difficulty,Frequency,Leetcode Question Link\n1,Two Sum,45.6%,Easy,2.44, https://leetcode.com/problems/two-sum",
    );
    expect(scores.rows[0]).toMatchObject({ slug: "two-sum", difficulty: "easy", frequency: 2.44 });
    const counts = parseCompanyCsv(
      [
        "problem_link,problem_name,num_occur",
        "https://leetcode.com/problems/house-robber/,House Robber,3",
        "https://leetcode.com/problems/word-ladder/,Word Ladder,Lucid",
        "https://leetcode.com/problems/jump-game/,Jump Game,",
      ].join("\n"),
    );
    expect(counts.rows).toEqual([
      expect.objectContaining({ slug: "house-robber", difficulty: null, frequency: 3 }),
    ]);
    expect(counts.skipped).toBe(2);
    expect(parseCompanyCsv("Name,Notes\nx,y").rows).toEqual([]);
  });

  it("rescales each list so its most frequent problem is 100", () => {
    expect(normalizeFrequencies([{ frequency: 2.44 }, { frequency: 1.22 }, { frequency: 0 }])).toEqual([
      { frequency: 100 },
      { frequency: 50 },
      { frequency: 0 },
    ]);
    expect(normalizeFrequencies([{ frequency: 0 }])).toEqual([{ frequency: 0 }]);
  });

  it("reads difficulties from a problem catalogue with padded values", () => {
    const catalog = parseProblemCatalog(
      "name,link,difficulty,solution\nHouse Robber,https://leetcode.com/problems/house-robber/,Medium      ,x\nOdd,not-a-link,Easy,x",
    );
    expect([...catalog]).toEqual([["house-robber", "medium"]]);
  });

  it("parses the real pattern file names", () => {
    const names = [
      "✅  Pattern 01 : Sliding Window.md",
      "✅  Pattern 03: Fast & Slow pointers.md",
      "✅  Pattern 08:Tree Depth First Search.md",
      "✅ 🙃 Pattern 09: Two Heaps.md",
      "✅ Pattern 12:  Bitwise XOR.md",
      "✅ Pattern 13: Top 'K' Elements.md",
      "✅ Pattern 15: 0-1 Knapsack (Dynamic Programming).md",
      "✅ Pattern 16: 🔎 Topological Sort (Graph).md",
      "Pattern 01 - Sliding Window.md",
    ];
    expect(names.map(parsePatternFilename)).toEqual([
      { position: 1, name: "Sliding Window" },
      { position: 3, name: "Fast & Slow pointers" },
      { position: 8, name: "Tree Depth First Search" },
      { position: 9, name: "Two Heaps" },
      { position: 12, name: "Bitwise XOR" },
      { position: 13, name: "Top 'K' Elements" },
      { position: 15, name: "0-1 Knapsack (Dynamic Programming)" },
      { position: 16, name: "Topological Sort (Graph)" },
      { position: 1, name: "Sliding Window" },
    ]);
    expect(parsePatternFilename("README.md")).toBeNull();
  });

  it("extracts unique LeetCode links from pattern notes in order", () => {
    const md =
      "x https://leetcode.com/problems/b-problem/ y https://leetcode.com/problems/a-problem z https://leetcode.com/problems/b-problem/";
    expect(extractPatternProblems(md)).toEqual(["b-problem", "a-problem"]);
  });
});

describe("reading sources (fixtures)", () => {
  const model = emptyModel();
  readCompanyLists(join(FIXTURES, "leetcode-company-wise-problems"), model);
  readPatterns(join(FIXTURES, "coding-patterns"), model);

  it("reads companies with data, entries per window and counts problems once", () => {
    const withData = [...model.companies.values()].filter((c) => c.entries.length);
    expect(withData.map((c) => c.name)).toEqual(["Acme Robotics", "Apple", "Microsoft"]);
    const microsoft = model.companies.get("microsoft")!;
    expect(microsoft.entries.filter((e) => e.window === "30d")).toHaveLength(2);
    expect(microsoft.entries.filter((e) => e.window === "all")).toHaveLength(6);
    expect(model.skippedRows).toBe(1);
    expect(model.warnings).toEqual(["Unknown time window file: Microsoft/6. Bonus.csv"]);
  });

  it("adds pattern-only problems with unknown difficulty instead of guessing", () => {
    expect(model.patterns.map((p) => [p.position, p.slug, p.problems.length])).toEqual([
      [1, "sliding-window", 3],
      [16, "topological-sort-graph", 2],
    ]);
    expect(model.problems.get("fruit-into-baskets")).toMatchObject({
      title: "Fruit Into Baskets",
      difficulty: null,
      tags: [],
    });
    expect(model.problems.get("minimum-window-substring")).toMatchObject({ difficulty: "hard" });
    expect(model.problems.size).toBe(10);
  });
});

describe("reading every company dataset (fixtures)", () => {
  const model = emptyModel();
  for (const src of COMPANY_SOURCES) {
    if (src.format === "patterns") continue;
    readCompanySource(src.format, join(FIXTURES, src.dir), model, src.key, src.slugNames);
  }

  it("merges the same company across datasets and keeps entries per source", () => {
    const apple = model.companies.get("apple")!;
    expect(apple.name).toBe("Apple");
    expect(new Set(apple.entries.map((e) => e.source))).toEqual(
      new Set(["company-lists", "company-lists-recency", "company-lists-2023", "company-lists-2022"]),
    );
    expect(new Set(apple.entries.map((e) => e.slug)).size).toBe(7);
    expect(
      apple.entries.find((e) => e.source === "company-lists-2023" && e.slug === "merge-intervals"),
    ).toMatchObject({
      window: "all",
      frequency: 50,
    });
    // Folder names that are slugs do not replace a proper display name.
    expect(model.companies.get("microsoft")!.name).toBe("Microsoft");
  });

  it("maps renamed companies through the alias list", () => {
    expect(model.companies.has("facebook")).toBe(false);
    expect(model.companies.get("meta")).toMatchObject({ name: "Meta", nameGuessed: true });
  });

  it("fills a missing difficulty from the catalogue and skips malformed rows", () => {
    expect(model.problems.get("house-robber")).toMatchObject({ difficulty: "medium" });
    expect(model.problems.has("word-ladder")).toBe(false);
    expect(model.sourceStats.get("company-lists-2022")).toEqual({ companies: 1, entries: 2, skippedRows: 1 });
    expect(model.sourceStats.get("company-lists-recency")).toMatchObject({ companies: 2, entries: 6 });
  });

  it("prefers a proper display name over one derived from a slug", () => {
    const m = emptyModel();
    expect(companyFor(m, "goldman_sachs", true).name).toBe("Goldman Sachs");
    expect(companyFor(m, "Goldman Sachs", false)).toMatchObject({
      name: "Goldman Sachs",
      nameGuessed: false,
    });
    expect(companyFor(m, "jpmorgan", true)).toMatchObject({ slug: "j-p-morgan", name: "J P Morgan" });
    expect(companyFor(m, "J.P. Morgan", false)).toMatchObject({ slug: "j-p-morgan", name: "J.P. Morgan" });
  });
});

describe("algorithm-visualizer links", () => {
  it("uses the same key rule as the visualizer server", () => {
    expect(visualizerKey("Knight's Tour Problem")).toBe("knights-tour-problem");
    expect(visualizerKey("Boyer–Moore's Majority Vote")).toBe("boyermoores-majority-vote");
    expect(visualizerKey("Bellman-Ford's Shortest Path")).toBe("bellman-fords-shortest-path");
    expect(visualizerUrl("Brute Force", "Breadth-First Search")).toBe(
      "https://algorithm-visualizer.org/brute-force/breadth-first-search",
    );
  });
});
