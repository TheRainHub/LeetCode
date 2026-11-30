import { describe, expect, it } from "vitest";
import { buildPlan, currentSources, evidenceBySource, scoreProblem, type PlanEntry } from "./company-plan";

const day = (s: string) => new Date(`${s}T00:00:00Z`);

describe("company problem sets", () => {
  const snapshots = new Map<string, Date | null>([
    ["a", day("2026-10-01")],
    ["b", day("2026-08-15")],
    ["c", day("2023-04-01")],
    ["d", null],
  ]);

  it("treats datasets updated within a year of the newest one as current", () => {
    expect(currentSources(snapshots)).toEqual(new Set(["a", "b"]));
    expect(currentSources(new Map([["x", null]]))).toEqual(new Set());
  });

  it("puts recent lists first, then problems several datasets agree on, then the rest", () => {
    const current = currentSources(snapshots);
    const e = (source: string, window: PlanEntry["window"], frequency: number): PlanEntry => ({
      source,
      window,
      frequency,
    });
    expect(scoreProblem([e("a", "30d", 100), e("c", "all", 40)], current)).toMatchObject({
      tier: "recent",
      recency: 3,
      sources: 2,
      score: 3300,
    });
    // An old dataset's "6 months" says nothing about recent interviews.
    expect(scoreProblem([e("c", "6m", 90)], current)).toMatchObject({ tier: "once", recency: 0, score: 190 });
    expect(scoreProblem([e("c", "all", 25), e("d", "all", 100)], current)).toMatchObject({
      tier: "repeated",
      score: 300,
    });

    const plan = buildPlan(
      [
        { title: "B once", entries: [e("a", "all", 50)] },
        { title: "A once", entries: [e("c", "all", 50)] },
        { title: "Recent 3m", entries: [e("b", "3m", 50), e("b", "all", 60)] },
        { title: "Recent 30d", entries: [e("a", "30d", 100), e("b", "all", 40), e("c", "all", 100)] },
        { title: "Two sources", entries: [e("c", "all", 25), e("d", "all", 100)] },
      ],
      current,
    );
    expect(plan.recent.map((p) => p.title)).toEqual(["Recent 30d", "Recent 3m"]);
    expect(plan.repeated.map((p) => p.title)).toEqual(["Two sources"]);
    expect(plan.once.map((p) => p.title)).toEqual(["A once", "B once"]);
  });

  it("shows each dataset's most specific window", () => {
    expect(
      evidenceBySource([
        { source: "a", window: "all", frequency: 75 },
        { source: "a", window: "30d", frequency: 100 },
        { source: "c", window: "all", frequency: 20 },
        { source: "c", window: "6m", frequency: 35 },
      ]),
    ).toEqual([
      { source: "a", window: "30d", frequency: 100 },
      { source: "c", window: "6m", frequency: 35 },
    ]);
  });
});
