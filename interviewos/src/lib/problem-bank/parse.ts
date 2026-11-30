import { z } from "zod";
import { parseCsv } from "./csv";

/**
 * Time windows of the company lists. Each is relative to its dataset's snapshot date (the
 * commit date of the source), not to today: "3m" in a 2023 snapshot means late 2022 – 2023.
 */
export type BankWindow = "30d" | "3m" | "6m" | "1y" | "2y" | "6m_plus" | "all";
export const BANK_WINDOWS: BankWindow[] = ["30d", "3m", "6m", "1y", "2y", "6m_plus", "all"];

/** File names used by the company-wise datasets, e.g. "2. Three Months.csv" or "three-months.csv". */
const WINDOW_BY_NAME: Record<string, BankWindow> = {
  "thirty days": "30d",
  "three months": "3m",
  "six months": "6m",
  "more than six months": "6m_plus",
  all: "all",
};

export function windowFromFilename(fileName: string): BankWindow | null {
  const base = fileName
    .replace(/\.csv$/i, "")
    .replace(/^\s*\d+\.\s*/, "")
    .replace(/[-_]+/g, " ")
    .trim()
    .toLowerCase();
  return WINDOW_BY_NAME[base] ?? null;
}

const SUFFIX_WINDOWS: Record<string, BankWindow> = {
  "6months": "6m",
  "1year": "1y",
  "2year": "2y",
  alltime: "all",
};

/** "goldman_sachs_1year.csv" → { company: "goldman_sachs", window: "1y" } (one flat folder of lists). */
export function parseCompanyWindowFilename(fileName: string): { company: string; window: BankWindow } | null {
  const m = /^(.+)_(6months|1year|2year|alltime)\.csv$/i.exec(fileName);
  return m ? { company: m[1]!, window: SUFFIX_WINDOWS[m[2]!.toLowerCase()]! } : null;
}

/** Extracts the problem slug from a LeetCode problem URL. */
export function leetcodeSlug(url: string): string | null {
  const m = /leetcode\.com\/problems\/([a-z0-9-]+)/i.exec(url);
  return m ? m[1]!.toLowerCase() : null;
}

export function leetcodeUrl(slug: string): string {
  return `https://leetcode.com/problems/${slug}/`;
}

export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** "longest-substring-without-repeating-characters" → "Longest Substring Without Repeating Characters" */
export function titleFromSlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(" ");
}

export type Difficulty = "easy" | "medium" | "hard";

export interface CompanyRow {
  slug: string;
  title: string;
  url: string;
  /** Null when the list has no difficulty column. */
  difficulty: Difficulty | null;
  /** As given by the source: a percentage, a score or a count. See `normalizeFrequencies`. */
  frequency: number;
  tags: string[];
}

/** Header names used by the different datasets for the same column (matched case-insensitively). */
const COLUMNS = {
  link: ["link", "url", "leetcode question link", "problem_link"],
  title: ["title", "problem_name", "name"],
  difficulty: ["difficulty"],
  frequency: ["frequency", "frequency %", "num_occur"],
  topics: ["topics"],
} as const;

function columnIndex(header: string[]) {
  const names = header.map((h) => h.trim().toLowerCase());
  const find = (aliases: readonly string[]) => names.findIndex((n) => aliases.includes(n));
  return {
    link: find(COLUMNS.link),
    title: find(COLUMNS.title),
    difficulty: find(COLUMNS.difficulty),
    frequency: find(COLUMNS.frequency),
    topics: find(COLUMNS.topics),
  };
}

const difficultySchema = z
  .string()
  .transform((s) => s.trim().toLowerCase())
  .pipe(z.enum(["easy", "medium", "hard"]));
const frequencySchema = z
  .string()
  .transform((s) => {
    const t = s.trim().replace(/%$/, "");
    return t === "" ? Number.NaN : Number(t);
  })
  .pipe(z.number().min(0).max(1_000_000));
const titleSchema = z.string().trim().min(1).max(300);

/**
 * Parses one company list. Columns are found by name, so the formats of all supported datasets
 * work. Rows that fail validation are counted, not thrown, so a single malformed line can't
 * block an import. Acceptance-rate columns are ignored.
 */
export function parseCompanyCsv(text: string): { rows: CompanyRow[]; skipped: number } {
  const table = parseCsv(text);
  const header = table[0];
  if (!header) return { rows: [], skipped: 0 };
  const col = columnIndex(header);
  if (col.link < 0 || col.title < 0 || col.frequency < 0) return { rows: [], skipped: table.length - 1 };
  const rows: CompanyRow[] = [];
  let skipped = 0;
  for (const cells of table.slice(1)) {
    if (cells.every((c) => !c.trim())) continue;
    const slug = leetcodeSlug(cells[col.link] ?? "");
    const title = titleSchema.safeParse(cells[col.title] ?? "");
    const frequency = frequencySchema.safeParse(cells[col.frequency] ?? "");
    const difficulty = col.difficulty >= 0 ? difficultySchema.safeParse(cells[col.difficulty] ?? "") : null;
    if (!slug || !title.success || !frequency.success || (difficulty && !difficulty.success)) {
      skipped++;
      continue;
    }
    rows.push({
      slug,
      title: title.data,
      url: leetcodeUrl(slug),
      difficulty: difficulty?.success ? difficulty.data : null,
      frequency: frequency.data,
      tags:
        col.topics >= 0
          ? (cells[col.topics] ?? "")
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean)
          : [],
    });
  }
  return { rows, skipped };
}

/**
 * Rescales one list's frequencies so its most frequent problem is 100. The datasets use
 * different scales (percentages, scores, counts); within one list the order is what matters.
 */
export function normalizeFrequencies<T extends { frequency: number }>(rows: T[]): T[] {
  const max = rows.reduce((m, r) => Math.max(m, r.frequency), 0);
  return rows.map((r) => ({ ...r, frequency: max > 0 ? Math.round((r.frequency / max) * 1000) / 10 : 0 }));
}

/** A problem catalogue (title, link, difficulty) used to fill in difficulties a list lacks. */
export function parseProblemCatalog(text: string): Map<string, Difficulty> {
  const table = parseCsv(text);
  const col = columnIndex(table[0] ?? []);
  const out = new Map<string, Difficulty>();
  if (col.link < 0 || col.difficulty < 0) return out;
  for (const cells of table.slice(1)) {
    const slug = leetcodeSlug(cells[col.link] ?? "");
    const difficulty = difficultySchema.safeParse(cells[col.difficulty] ?? "");
    if (slug && difficulty.success) out.set(slug, difficulty.data);
  }
  return out;
}

/** "✅  Pattern 01 : Sliding Window.md" (or "Pattern 01 - Sliding Window.md") → { position: 1, name: "Sliding Window" } */
export function parsePatternFilename(fileName: string): { position: number; name: string } | null {
  const m = /Pattern\s*0*(\d+)\s*[:\-–]?\s*(.+?)\.md$/i.exec(fileName);
  if (!m) return null;
  const name = m[2]!
    .replace(/[^\p{L}\p{N}\s'&()/.-]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return name ? { position: Number(m[1]), name } : null;
}

/** LeetCode problem slugs linked from a pattern's notes, in order of first appearance. */
export function extractPatternProblems(markdown: string): string[] {
  const seen = new Set<string>();
  for (const m of markdown.matchAll(/https?:\/\/(?:www\.)?leetcode\.com\/problems\/([a-z0-9-]+)/gi)) {
    seen.add(m[1]!.toLowerCase());
  }
  return [...seen];
}
