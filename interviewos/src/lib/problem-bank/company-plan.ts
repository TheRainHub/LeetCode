import type { BankWindow } from "./parse";

/**
 * A company's problem set: every problem any dataset reports for the company, grouped by how
 * likely it is to come up. The grouping only uses what the datasets say (which lists a problem
 * is in, how recent those lists are, how many datasets agree) and is explained in the UI.
 */

export type PlanTier = "recent" | "repeated" | "once";
export const PLAN_TIERS: PlanTier[] = ["recent", "repeated", "once"];

/** Windows that count as "recently asked", with their weight (more recent = higher). */
const RECENT_WEIGHT: Partial<Record<BankWindow, number>> = { "30d": 3, "3m": 2, "6m": 1 };
/** From most to least specific; used to pick the window shown for a source. */
const WINDOW_RANK: Record<BankWindow, number> = {
  "30d": 0,
  "3m": 1,
  "6m": 2,
  "1y": 3,
  "2y": 4,
  "6m_plus": 5,
  all: 6,
};
/** A dataset counts as current when it was updated within this many days of the newest one. */
export const CURRENT_WITHIN_DAYS = 365;

export interface PlanEntry {
  source: string;
  window: BankWindow;
  /** 0–100 within the list. */
  frequency: number;
}

export interface PlanScore {
  tier: PlanTier;
  /** 3 = listed for the last 30 days, 2 = 3 months, 1 = 6 months (current datasets only), 0 = not recent. */
  recency: number;
  sources: number;
  frequency: number;
  score: number;
}

/**
 * Datasets whose windows say something about recent interviews: those updated within a year of
 * the newest dataset. Relative to the newest rather than to today, so the grouping does not
 * silently change as time passes; the UI shows each dataset's date.
 */
export function currentSources(snapshots: Map<string, Date | null>): Set<string> {
  const dated = [...snapshots].filter((x): x is [string, Date] => x[1] instanceof Date);
  if (!dated.length) return new Set();
  const newest = Math.max(...dated.map(([, d]) => d.getTime()));
  const limit = CURRENT_WITHIN_DAYS * 86_400_000;
  return new Set(dated.filter(([, d]) => newest - d.getTime() <= limit).map(([key]) => key));
}

export function scoreProblem(entries: PlanEntry[], current: Set<string>): PlanScore {
  let recency = 0;
  let frequency = 0;
  const sources = new Set<string>();
  for (const e of entries) {
    sources.add(e.source);
    frequency = Math.max(frequency, e.frequency);
    if (current.has(e.source)) recency = Math.max(recency, RECENT_WEIGHT[e.window] ?? 0);
  }
  const tier: PlanTier = recency > 0 ? "recent" : sources.size >= 2 ? "repeated" : "once";
  return {
    tier,
    recency,
    sources: sources.size,
    frequency,
    score: recency * 1000 + sources.size * 100 + frequency,
  };
}

/** Groups problems into tiers, each ordered by recency, then agreement between datasets, then frequency. */
export function buildPlan<T extends { title: string; entries: PlanEntry[] }>(
  problems: T[],
  current: Set<string>,
): Record<PlanTier, (T & { plan: PlanScore })[]> {
  const out: Record<PlanTier, (T & { plan: PlanScore })[]> = { recent: [], repeated: [], once: [] };
  for (const p of problems) {
    const plan = scoreProblem(p.entries, current);
    out[plan.tier].push({ ...p, plan });
  }
  for (const tier of PLAN_TIERS)
    out[tier].sort((a, b) => b.plan.score - a.plan.score || a.title.localeCompare(b.title));
  return out;
}

/** For each source reporting a problem, its most specific window and the frequency there. */
export function evidenceBySource(entries: PlanEntry[]): PlanEntry[] {
  const best = new Map<string, PlanEntry>();
  for (const e of entries) {
    const prev = best.get(e.source);
    if (
      !prev ||
      WINDOW_RANK[e.window] < WINDOW_RANK[prev.window] ||
      (e.window === prev.window && e.frequency > prev.frequency)
    )
      best.set(e.source, e);
  }
  return [...best.values()];
}
