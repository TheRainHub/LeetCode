/**
 * Imports the problem bank from external open datasets into PostgreSQL.
 *
 *   npm run bank:import                         # clone/pull sources into .data-sources/, then import
 *   npm run bank:import -- --no-fetch           # use existing copies only
 *   npm run bank:import -- --sources <dir>      # read clones from another directory
 *
 * The datasets are not committed to this repository; they are fetched from
 * their GitHub repositories (see content/problem-bank.ts). Only metadata is
 * stored — titles, links, difficulty, tags, company frequencies and pattern
 * membership — never problem statements. User progress is never modified.
 */
import "dotenv/config";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { inArray, isNotNull, notInArray, sql as dsql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { directDatabaseUrl, usesTransactionPooler } from "../src/lib/db/url";
import { BANK_SOURCES, COMPANY_DATASET_NAMES, PATTERN_TO_LESSON } from "../content/problem-bank";
import * as s from "../src/lib/db/schema";
import { GitNotFoundError, gitCommitFiles, prepareGitSource } from "./lib/git-source";
import {
  emptyModel,
  readCompanySource,
  readPatterns,
  type BankModel,
} from "../src/lib/problem-bank/read-sources";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const option = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const sourcesDir = resolve(option("--sources") ?? ".data-sources");
const fetch = !flag("--no-fetch");

const url = directDatabaseUrl();
const sql = postgres(url, { max: 1, prepare: !usesTransactionPooler(url), onnotice: () => {} });
const db = drizzle(sql, { schema: s });

const chunk = <T>(xs: T[], n: number) =>
  Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

async function write(
  model: BankModel,
  read: { companies: string[]; patterns: boolean },
  meta: Map<string, { commit: string | null; commitDate: Date | null }>,
) {
  const patternsSource = BANK_SOURCES.find((x) => x.format === "patterns")!;
  await db.transaction(async (tx) => {
    // Problems: full metadata from company lists; pattern-only problems never overwrite known titles.
    const all = [...model.problems.values()];
    const known = all.filter((p) => p.difficulty !== null);
    const guessed = all.filter((p) => p.difficulty === null);
    for (const batch of chunk(known, 1000)) {
      await tx
        .insert(s.bankProblems)
        .values(
          batch.map((p) => ({
            slug: p.slug,
            title: p.title,
            url: p.url,
            difficulty: p.difficulty,
            tags: p.tags,
          })),
        )
        .onConflictDoUpdate({
          target: s.bankProblems.slug,
          set: {
            title: dsql`excluded.title`,
            url: dsql`excluded.url`,
            difficulty: dsql`excluded.difficulty`,
            tags: dsql`case when cardinality(excluded.tags) > 0 then excluded.tags else ${s.bankProblems.tags} end`,
            updatedAt: dsql`now()`,
          },
        });
    }
    for (const batch of chunk(guessed, 1000)) {
      await tx
        .insert(s.bankProblems)
        .values(batch.map((p) => ({ slug: p.slug, title: p.title, url: p.url, difficulty: null, tags: [] })))
        .onConflictDoNothing({ target: s.bankProblems.slug });
    }
    const idRows = await tx.select({ id: s.bankProblems.id, slug: s.bankProblems.slug }).from(s.bankProblems);
    const problemId = new Map(idRows.map((r) => [r.slug, r.id]));

    if (read.companies.length) {
      const companies = [...model.companies.values()].filter((c) => c.entries.length);
      for (const batch of chunk(companies, 500)) {
        await tx
          .insert(s.bankCompanies)
          .values(batch.map((c) => ({ slug: c.slug, name: c.name })))
          .onConflictDoUpdate({ target: s.bankCompanies.slug, set: { name: dsql`excluded.name` } });
      }
      const companyRows = await tx
        .select({ id: s.bankCompanies.id, slug: s.bankCompanies.slug, name: s.bankCompanies.name })
        .from(s.bankCompanies);
      const companyId = new Map(companyRows.map((r) => [r.slug, r.id]));

      // Frequencies are replaced per source: they describe a dataset snapshot, not user data.
      // Sources that could not be read this time keep their previous entries.
      await tx.delete(s.bankProblemCompanies).where(inArray(s.bankProblemCompanies.source, read.companies));
      const entries = companies.flatMap((c) =>
        c.entries.map((e) => ({
          problemId: problemId.get(e.slug)!,
          bankCompanyId: companyId.get(c.slug)!,
          source: e.source,
          window: e.window,
          frequency: e.frequency,
        })),
      );
      for (const batch of chunk(entries, 5000)) await tx.insert(s.bankProblemCompanies).values(batch);

      // Link dataset companies to InterviewOS company tracks.
      await tx.update(s.bankCompanies).set({ companyId: null }).where(isNotNull(s.bankCompanies.companyId));
      const tracks = await tx.select({ id: s.companies.id, slug: s.companies.slug }).from(s.companies);
      for (const t of tracks) {
        const names = COMPANY_DATASET_NAMES[t.slug];
        if (names?.length)
          await tx
            .update(s.bankCompanies)
            .set({ companyId: t.id })
            .where(inArray(s.bankCompanies.name, names));
      }
    }

    if (read.patterns) {
      const topicRows = await tx.select({ slug: s.topics.slug }).from(s.topics);
      const topicSlugs = new Set(topicRows.map((t) => t.slug));
      for (const p of model.patterns) {
        const lesson = PATTERN_TO_LESSON[p.position] ?? null;
        const values = {
          slug: p.slug,
          name: p.name,
          position: p.position,
          topicSlug: lesson && topicSlugs.has(lesson) ? lesson : null,
          sourceUrl: `${patternsSource.repoUrl}/blob/HEAD/${encodeURIComponent(p.fileName)}`,
        };
        await tx
          .insert(s.bankPatterns)
          .values(values)
          .onConflictDoUpdate({ target: s.bankPatterns.slug, set: values });
      }
      const keep = model.patterns.map((p) => p.slug);
      if (keep.length) await tx.delete(s.bankPatterns).where(notInArray(s.bankPatterns.slug, keep));
      const patternRows = await tx
        .select({ id: s.bankPatterns.id, slug: s.bankPatterns.slug })
        .from(s.bankPatterns);
      const patternId = new Map(patternRows.map((r) => [r.slug, r.id]));
      await tx.delete(s.bankProblemPatterns);
      const links = model.patterns.flatMap((p) =>
        p.problems.map((slug) => ({ problemId: problemId.get(slug)!, patternId: patternId.get(p.slug)! })),
      );
      for (const batch of chunk(links, 5000))
        if (batch.length) await tx.insert(s.bankProblemPatterns).values(batch).onConflictDoNothing();
    }

    // Problems InterviewOS can execute itself (same LeetCode slug).
    await tx.execute(
      dsql`update bank_problems b set internal_problem_id = c.id from coding_problems c where c.slug = b.slug`,
    );
    await tx.execute(
      dsql`update bank_problems b set internal_problem_id = null where not exists (select 1 from coding_problems c where c.slug = b.slug)`,
    );

    const now = new Date();
    for (const src of BANK_SOURCES) {
      const m = meta.get(src.key);
      if (!m) continue;
      const sourceStats = model.sourceStats.get(src.key);
      const stats: Record<string, number> =
        src.format === "patterns"
          ? {
              patterns: model.patterns.length,
              links: model.patterns.reduce((n, p) => n + p.problems.length, 0),
            }
          : {
              companies: sourceStats?.companies ?? 0,
              entries: sourceStats?.entries ?? 0,
              skippedRows: sourceStats?.skippedRows ?? 0,
            };
      const values = {
        key: src.key,
        repoUrl: src.repoUrl,
        commit: m.commit,
        commitDate: m.commitDate,
        importedAt: now,
        stats,
      };
      await tx
        .insert(s.bankSources)
        .values(values)
        .onConflictDoUpdate({ target: s.bankSources.key, set: values });
    }
  });
}

/**
 * The date a source's data describes. Git sources use the commit date; a folder without Git
 * history (e.g. test fixtures) may name it in a ".snapshot-date" file (YYYY-MM-DD).
 */
function snapshotDate(dir: string, commitDate: Date | null): Date | null {
  if (commitDate) return commitDate;
  const marker = join(dir, ".snapshot-date");
  if (!existsSync(marker)) return null;
  const text = readFileSync(marker, "utf8").trim();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00Z`) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

async function main() {
  const model = emptyModel();
  const read = { companies: [] as string[], patterns: false };
  const meta = new Map<string, { commit: string | null; commitDate: Date | null }>();
  for (const src of BANK_SOURCES) {
    const dir = join(sourcesDir, src.dir);
    // The patterns repository has file names Windows cannot create (they contain ":"), so it is
    // read straight from Git without checking the files out.
    const isPatterns = src.format === "patterns";
    let prepared: ReturnType<typeof prepareGitSource>;
    try {
      prepared = prepareGitSource(src.repoUrl, dir, { fetch, label: "bank", checkout: !isPatterns });
    } catch (err) {
      // Without git no source can be read; say so once instead of once per source.
      if (err instanceof GitNotFoundError) throw err;
      console.warn(
        `[bank] could not get ${src.repoUrl}: ${(err as Error).message.split("\n")[0]}; skipping it.`,
      );
      continue;
    }
    if (!prepared.ok) continue;
    if (src.format === "patterns") {
      readPatterns(existsSync(join(dir, ".git")) ? gitCommitFiles(dir) : dir, model);
      read.patterns = true;
    } else {
      readCompanySource(src.format, dir, model, src.key, src.slugNames);
      read.companies.push(src.key);
    }
    meta.set(src.key, { commit: prepared.commit, commitDate: snapshotDate(dir, prepared.commitDate) });
  }
  if (!read.companies.length && !read.patterns) throw new Error(`No sources found in ${sourcesDir}.`);
  await write(model, read, meta);
  const companies = [...model.companies.values()].filter((c) => c.entries.length);
  const entries = companies.reduce((n, c) => n + c.entries.length, 0);
  console.log(
    `[bank] ${model.problems.size} problems · ${companies.length} companies · ${entries} company/window entries from ${read.companies.length} source(s) · ${model.patterns.length} patterns`,
  );
  for (const [key, st] of model.sourceStats)
    console.log(
      `[bank]   ${key}: ${st.companies} companies, ${st.entries} entries${st.skippedRows ? `, ${st.skippedRows} skipped row(s)` : ""}`,
    );
  for (const w of model.warnings.slice(0, 10)) console.log(`[bank] warning: ${w}`);
}

main()
  .catch((err) => {
    // Database errors carry the full statement and parameters; the cause is what matters.
    const e = err as Error & { cause?: unknown };
    const message = e.cause instanceof Error ? e.cause.message : e instanceof Error ? e.message : String(err);
    console.error("[bank] import failed:", message.slice(0, 500));
    process.exitCode = 1;
  })
  .finally(() => sql.end());
