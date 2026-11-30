import { Building2, ExternalLink, ListOrdered } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BankTable, type EvidenceChip } from "@/components/bank/bank-table";
import { PageContainer, PageHeader } from "@/components/layout/page-header";
import { PracticeTabs } from "@/components/practice/practice-tabs";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { formatDay } from "@/lib/dates";
import {
  buildPlan,
  currentSources,
  evidenceBySource,
  PLAN_TIERS,
  type PlanTier,
} from "@/lib/problem-bank/company-plan";
import type { BankStatus } from "@/lib/problem-bank/filters";
import { getCompanyPlan } from "@/server/bank";
import { getDueCards, getDueProblems } from "@/server/srs";
import { getI18n } from "@/server/user";

export const metadata = { title: "Company problem set" };

/** Rows shown per group before "Show all". */
const GROUP_LIMIT = 30;
const SLUG = /^[a-z0-9][a-z0-9-]{0,119}$/;
const DIFFICULTIES = ["easy", "medium", "hard"] as const;
type Difficulty = (typeof DIFFICULTIES)[number];
const RECENT_WINDOWS = new Set(["30d", "3m", "6m"]);

interface View {
  difficulty: Difficulty | null;
  hideSolved: boolean;
  expand: PlanTier | null;
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const isSolved = (s: BankStatus | null) => s === "solved" || s === "solved_with_help";

function planHref(slug: string, view: View, patch: Partial<View> = {}) {
  const v = { ...view, ...patch };
  const q = new URLSearchParams();
  if (v.difficulty) q.set("difficulty", v.difficulty);
  if (v.hideSolved) q.set("hide", "solved");
  if (v.expand) q.set("expand", v.expand);
  const s = q.toString();
  return `/practice/bank/companies/${slug}${s ? `?${s}` : ""}`;
}

export default async function CompanyPlanPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  if (!SLUG.test(slug)) notFound();
  const sp = await searchParams;
  const view: View = {
    difficulty: (DIFFICULTIES as readonly string[]).includes(first(sp.difficulty) ?? "")
      ? (first(sp.difficulty) as Difficulty)
      : null,
    hideSolved: first(sp.hide) === "solved",
    expand: (PLAN_TIERS as string[]).includes(first(sp.expand) ?? "") ? (first(sp.expand) as PlanTier) : null,
  };

  const [{ m, locale }, data, dueCards, dueProblems] = await Promise.all([
    getI18n(),
    getCompanyPlan(slug),
    getDueCards(500),
    getDueProblems(),
  ]);
  const B = m.bank;
  const P = B.plan;
  const tabs = <PracticeTabs current="bank" reviewDue={dueCards.length + dueProblems.length} />;
  if (!data) {
    return (
      <PageContainer>
        <PageHeader title={B.companies.title} />
        {tabs}
        <EmptyState
          title={P.notFound}
          action={
            <Button asChild size="sm">
              <Link href="/practice/bank/companies">{P.allCompanies}</Link>
            </Button>
          }
        />
      </PageContainer>
    );
  }

  const monthYear = (d: Date | null) =>
    d
      ? formatDay(d.toISOString().slice(0, 10), locale, {
          weekday: undefined,
          day: undefined,
          month: "short",
          year: "numeric",
        })
      : P.dateUnknown;
  const sourceByKey = new Map(data.sources.map((s) => [s.key, s]));
  const current = currentSources(new Map(data.sources.map((s) => [s.key, s.snapshot])));
  const plan = buildPlan(data.problems, current);

  const evidence: Record<number, EvidenceChip[]> = {};
  for (const p of data.problems) {
    evidence[p.id] = evidenceBySource(p.entries)
      .map((e) => ({ e, src: sourceByKey.get(e.source) }))
      .sort((a, b) => (b.src?.snapshot?.getTime() ?? 0) - (a.src?.snapshot?.getTime() ?? 0))
      .map(({ e, src }) => ({
        label: `${monthYear(src?.snapshot ?? null)} · ${B.windowsShort[e.window]}`,
        title: P.evidenceHelp(
          src?.name ?? e.source,
          monthYear(src?.snapshot ?? null),
          B.filters.windows[e.window],
          e.frequency,
        ),
        recent: current.has(e.source) && RECENT_WINDOWS.has(e.window),
      }));
  }

  const solvedTotal = data.problems.filter((p) => isSolved(p.status)).length;
  const filter = <T extends { difficulty: string | null; status: BankStatus | null }>(rows: T[]) =>
    rows.filter(
      (r) =>
        (!view.difficulty || r.difficulty === view.difficulty) && !(view.hideSolved && isSolved(r.status)),
    );

  const pill = (active: boolean, href: string, label: string, testId?: string) => (
    <Link
      key={href + label}
      href={href}
      data-testid={testId}
      aria-current={active ? "true" : undefined}
      className={
        active
          ? "bg-surface-3 text-foreground rounded-md px-2 py-1 text-xs font-medium"
          : "text-muted-foreground hover:text-foreground rounded-md px-2 py-1 text-xs"
      }
    >
      {label}
    </Link>
  );

  return (
    <PageContainer wide>
      <PageHeader
        title={P.title(data.company.name)}
        description={P.description(data.company.name, data.sources.length)}
        actions={
          <div className="flex gap-1">
            {data.company.trackSlug ? (
              <Button asChild size="sm" variant="ghost">
                <Link href={`/companies/${data.company.trackSlug}`}>
                  <Building2 />
                  {m.common.nav.companies}
                </Link>
              </Button>
            ) : null}
            <Button asChild size="sm" variant="ghost">
              <Link href="/practice/bank/companies">
                <ListOrdered />
                {P.allCompanies}
              </Link>
            </Button>
          </div>
        }
      />
      {tabs}

      <div className="mb-4 flex flex-col gap-2 text-xs">
        <p className="text-sm font-medium" data-testid="plan-summary">
          {P.summary(data.problems.length, solvedTotal)}
        </p>
        <div>
          <p className="text-muted-foreground mb-1 font-medium">{P.sources}</p>
          <ul className="text-subtle-foreground flex flex-col gap-0.5" data-testid="plan-sources">
            {data.sources.map((s) => (
              <li key={s.key}>
                <a
                  href={s.repoUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="hover:text-foreground inline-flex items-center gap-1 underline"
                >
                  {P.source(s.name, monthYear(s.snapshot), s.problems)}
                  <ExternalLink className="size-3" aria-hidden />
                </a>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-subtle-foreground">{P.caution}</p>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-1" data-testid="plan-filters">
        {pill(!view.difficulty, planHref(slug, view, { difficulty: null }), P.anyDifficulty)}
        {DIFFICULTIES.map((d) =>
          pill(view.difficulty === d, planHref(slug, view, { difficulty: d }), m.common.difficulty[d]),
        )}
        <span className="bg-border mx-2 h-4 w-px" aria-hidden />
        {pill(
          view.hideSolved,
          planHref(slug, view, { hideSolved: !view.hideSolved }),
          view.hideSolved ? P.showSolved : P.hideSolved,
          "plan-toggle-solved",
        )}
      </div>

      <p className="text-subtle-foreground mb-3 text-[11px]">{P.order}</p>

      <div className="flex flex-col gap-6">
        {PLAN_TIERS.map((tier) => {
          const all = plan[tier];
          if (!all.length) return null;
          const rows = filter(all);
          const shown = view.expand === tier ? rows : rows.slice(0, GROUP_LIMIT);
          const solved = all.filter((p) => isSolved(p.status)).length;
          return (
            <section key={tier} data-testid={`plan-tier-${tier}`}>
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">{P.tiers[tier].title}</h2>
                  <p className="text-muted-foreground text-xs">{P.tiers[tier].help}</p>
                </div>
                <span className="text-muted-foreground text-xs tabular-nums" data-testid="plan-tier-count">
                  {P.tierSummary(all.length, solved)}
                </span>
              </div>
              {rows.length ? (
                <Card className="overflow-x-auto">
                  <BankTable rows={shown} m={m} metric="evidence" evidence={evidence} />
                </Card>
              ) : (
                <p className="text-muted-foreground text-xs">{P.empty}</p>
              )}
              {rows.length > GROUP_LIMIT ? (
                <div className="mt-2 text-xs">
                  <Link
                    href={planHref(slug, view, { expand: view.expand === tier ? null : tier })}
                    className="text-primary hover:underline"
                  >
                    {view.expand === tier ? P.showFewer : P.showAll(rows.length)}
                  </Link>
                </div>
              ) : null}
            </section>
          );
        })}
      </div>
    </PageContainer>
  );
}
