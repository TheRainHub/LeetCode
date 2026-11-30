import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { COMPANY_ALIASES, type BankSourceFormat } from "@content/problem-bank";
import {
  type BankWindow,
  type CompanyRow,
  type Difficulty,
  extractPatternProblems,
  leetcodeUrl,
  normalizeFrequencies,
  parseCompanyCsv,
  parseCompanyWindowFilename,
  parsePatternFilename,
  parseProblemCatalog,
  slugify,
  titleFromSlug,
  windowFromFilename,
} from "./parse";

export interface BankProblemModel {
  slug: string;
  title: string;
  url: string;
  difficulty: Difficulty | null;
  tags: string[];
}

export interface BankCompanyEntry {
  slug: string;
  source: string;
  window: BankWindow;
  /** 0–100, relative to the most frequent problem in the same list. */
  frequency: number;
}

export interface BankCompanyModel {
  slug: string;
  name: string;
  /** The name was derived from a slug (no source gave a proper display name yet). */
  nameGuessed: boolean;
  entries: BankCompanyEntry[];
}

export interface BankPatternModel {
  slug: string;
  name: string;
  position: number;
  fileName: string;
  problems: string[];
}

export interface BankSourceStats {
  companies: number;
  entries: number;
  skippedRows: number;
}

export interface BankModel {
  problems: Map<string, BankProblemModel>;
  /** By canonical company slug; companies from different sources with the same slug are merged. */
  companies: Map<string, BankCompanyModel>;
  patterns: BankPatternModel[];
  sourceStats: Map<string, BankSourceStats>;
  warnings: string[];
  skippedRows: number;
}

const isDir = (p: string) => statSync(p).isDirectory();

/** The company a source's name refers to, merging names that differ between datasets. */
export function companyFor(model: BankModel, rawName: string, slugName: boolean): BankCompanyModel {
  const own = slugify(rawName);
  const slug = COMPANY_ALIASES[own] ?? own;
  const proper = !slugName && slug === own;
  const name = proper ? rawName.trim() : titleFromSlug(slug);
  let company = model.companies.get(slug);
  if (!company) {
    company = { slug, name, nameGuessed: !proper, entries: [] };
    model.companies.set(slug, company);
  } else if (proper && company.nameGuessed) {
    company.name = name;
    company.nameGuessed = false;
  }
  return company;
}

function statsFor(model: BankModel, source: string): BankSourceStats {
  let stats = model.sourceStats.get(source);
  if (!stats) {
    stats = { companies: 0, entries: 0, skippedRows: 0 };
    model.sourceStats.set(source, stats);
  }
  return stats;
}

/** Adds one company list (one source, one window) to the model. */
function addList(
  model: BankModel,
  company: BankCompanyModel,
  source: string,
  window: BankWindow,
  text: string,
  difficultyFor?: (slug: string) => Difficulty | null,
) {
  const { rows, skipped } = parseCompanyCsv(text);
  const stats = statsFor(model, source);
  model.skippedRows += skipped;
  stats.skippedRows += skipped;
  // Two names in one source can map to the same company (aliases), so merge into existing entries.
  const existing = new Map(
    company.entries.filter((e) => e.source === source && e.window === window).map((e) => [e.slug, e]),
  );
  const before = company.entries.some((e) => e.source === source);
  for (const row of normalizeFrequencies(rows)) {
    const prev = existing.get(row.slug);
    if (prev) {
      prev.frequency = Math.max(prev.frequency, row.frequency);
      continue;
    }
    mergeProblem(model, row.difficulty ? row : { ...row, difficulty: difficultyFor?.(row.slug) ?? null });
    const entry = { slug: row.slug, source, window, frequency: row.frequency };
    company.entries.push(entry);
    existing.set(row.slug, entry);
    stats.entries++;
  }
  if (!before && company.entries.some((e) => e.source === source)) stats.companies++;
}

/** One folder per company, one CSV per time window. */
export function readCompanyFolders(dir: string, model: BankModel, source: string, slugNames = false): void {
  for (const name of readdirSync(dir).sort()) {
    const companyDir = join(dir, name);
    if (name.startsWith(".") || !isDir(companyDir)) continue;
    const files = readdirSync(companyDir)
      .filter((f) => f.toLowerCase().endsWith(".csv"))
      .sort();
    if (!files.length) continue;
    const company = companyFor(model, name, slugNames);
    for (const file of files) {
      const window = windowFromFilename(file);
      if (!window) {
        model.warnings.push(`Unknown time window file: ${name}/${file}`);
        continue;
      }
      addList(model, company, source, window, readFileSync(join(companyDir, file), "utf8"));
    }
  }
}

/** One flat folder of "<company>_<window>.csv" files. */
export function readCompanyWindowFiles(dir: string, model: BankModel, source: string): void {
  for (const file of readdirSync(dir).sort()) {
    if (!file.toLowerCase().endsWith(".csv")) continue;
    const parsed = parseCompanyWindowFilename(file);
    if (!parsed) {
      model.warnings.push(`Unknown list file: ${file}`);
      continue;
    }
    const company = companyFor(model, parsed.company, true);
    addList(model, company, source, parsed.window, readFileSync(join(dir, file), "utf8"));
  }
}

/** companies/<Company>.csv (all time), with difficulties from data/leetcode_problems.csv when present. */
export function readCompanyFiles(dir: string, model: BankModel, source: string): void {
  const catalogPath = join(dir, "data", "leetcode_problems.csv");
  const catalog = existsSync(catalogPath)
    ? parseProblemCatalog(readFileSync(catalogPath, "utf8"))
    : new Map<string, Difficulty>();
  const companiesDir = join(dir, "companies");
  if (!existsSync(companiesDir)) return;
  for (const file of readdirSync(companiesDir).sort()) {
    if (!file.toLowerCase().endsWith(".csv")) continue;
    const company = companyFor(model, file.replace(/\.csv$/i, ""), false);
    addList(
      model,
      company,
      source,
      "all",
      readFileSync(join(companiesDir, file), "utf8"),
      (slug) => catalog.get(slug) ?? null,
    );
  }
}

/** Reads one company dataset in its format. */
export function readCompanySource(
  format: Exclude<BankSourceFormat, "patterns">,
  dir: string,
  model: BankModel,
  source: string,
  slugNames = false,
): void {
  if (format === "company-folders") readCompanyFolders(dir, model, source, slugNames);
  else if (format === "company-window-files") readCompanyWindowFiles(dir, model, source);
  else readCompanyFiles(dir, model, source);
}

/** Back-compatible name for the first dataset's layout. */
export const readCompanyLists = (dir: string, model: BankModel) =>
  readCompanyFolders(dir, model, "company-lists");

function mergeProblem(model: BankModel, row: CompanyRow) {
  const existing = model.problems.get(row.slug);
  if (!existing) {
    model.problems.set(row.slug, {
      slug: row.slug,
      title: row.title,
      url: row.url,
      difficulty: row.difficulty,
      tags: row.tags,
    });
    return;
  }
  existing.difficulty ??= row.difficulty;
  if (row.tags.length > existing.tags.length) existing.tags = row.tags;
}

/**
 * Top-level files of a source. A directory on disk, or a Git commit read without checking the
 * files out (some sources have file names Windows cannot create, e.g. with ":").
 */
export interface SourceFiles {
  names(): string[];
  read(name: string): string;
}

export function directoryFiles(dir: string): SourceFiles {
  return {
    names: () => readdirSync(dir).filter((f) => statSync(join(dir, f)).isFile()),
    read: (name) => readFileSync(join(dir, name), "utf8"),
  };
}

/** Reads the pattern notes: one Markdown file per pattern, LeetCode links inside. */
export function readPatterns(source: string | SourceFiles, model: BankModel): void {
  const files = typeof source === "string" ? directoryFiles(source) : source;
  for (const file of files.names().sort()) {
    if (!file.endsWith(".md")) continue;
    const parsed = parsePatternFilename(file);
    if (!parsed) continue;
    const problems = extractPatternProblems(files.read(file));
    for (const slug of problems) {
      if (!model.problems.has(slug)) {
        // Known only from the notes: difficulty and tags are unknown rather than guessed.
        model.problems.set(slug, {
          slug,
          title: titleFromSlug(slug),
          url: leetcodeUrl(slug),
          difficulty: null,
          tags: [],
        });
      }
    }
    model.patterns.push({
      slug: slugify(parsed.name),
      name: parsed.name,
      position: parsed.position,
      fileName: file,
      problems,
    });
  }
  model.patterns.sort((a, b) => a.position - b.position);
}

export function emptyModel(): BankModel {
  return {
    problems: new Map(),
    companies: new Map(),
    patterns: [],
    sourceStats: new Map(),
    warnings: [],
    skippedRows: 0,
  };
}
