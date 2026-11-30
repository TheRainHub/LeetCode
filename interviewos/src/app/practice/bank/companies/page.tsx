import { Search } from "lucide-react";
import Link from "next/link";
import { PageContainer, PageHeader } from "@/components/layout/page-header";
import { PracticeTabs } from "@/components/practice/practice-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { listCompanyDirectory } from "@/server/bank";
import { getDueCards, getDueProblems } from "@/server/srs";
import { getI18n } from "@/server/user";

export const metadata = { title: "Companies" };

const LIMIT = 60;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function BankCompaniesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const q = (first(sp.q) ?? "").trim().slice(0, 80);
  const all = first(sp.all) === "1";
  const [{ m }, directory, dueCards, dueProblems] = await Promise.all([
    getI18n(),
    listCompanyDirectory(q, all ? null : LIMIT),
    getDueCards(500),
    getDueProblems(),
  ]);
  const C = m.bank.companies;

  return (
    <PageContainer wide>
      <PageHeader title={C.title} description={C.description} />
      <PracticeTabs current="bank" reviewDue={dueCards.length + dueProblems.length} />

      <form action="/practice/bank/companies" method="get" className="mb-3 flex gap-2">
        <div className="relative flex-1">
          <Search className="text-subtle-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
          <input
            name="q"
            type="search"
            defaultValue={q}
            placeholder={C.search}
            aria-label={C.search}
            className="border-border bg-surface h-8 w-full rounded-md border pr-2 pl-8 text-sm"
          />
        </div>
        <Button type="submit" size="sm" variant="primary">
          {m.bank.filters.apply}
        </Button>
      </form>

      {directory.rows.length === 0 ? (
        <EmptyState title={C.none} />
      ) : (
        <>
          <p className="text-muted-foreground mb-2 text-xs" data-testid="companies-count">
            {C.showing(directory.rows.length, directory.total)}
          </p>
          <Card className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="companies-table">
              <thead className="border-border bg-surface-2 text-muted-foreground border-b text-left text-[11px]">
                <tr>
                  <th className="px-3 py-2 font-medium">{C.columns.company}</th>
                  <th className="px-3 py-2 text-right font-medium">{C.columns.problems}</th>
                  <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">
                    {C.columns.sources}
                  </th>
                  <th className="px-3 py-2 text-right font-medium">{C.columns.solved}</th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {directory.rows.map((c) => (
                  <tr
                    key={c.slug}
                    className="hover:bg-surface-2"
                    data-testid="company-row"
                    data-slug={c.slug}
                  >
                    <td className="px-3 py-2">
                      <Link
                        href={`/practice/bank/companies/${c.slug}`}
                        className="hover:text-primary font-medium"
                      >
                        {c.name}
                      </Link>
                      {c.tracked ? (
                        <Badge tone="primary" className="ml-2">
                          {C.target}
                        </Badge>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{c.problems}</td>
                    <td className="text-muted-foreground hidden px-3 py-2 text-right tabular-nums sm:table-cell">
                      {c.sources}
                    </td>
                    <td className="text-muted-foreground px-3 py-2 text-right tabular-nums">{c.solved}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          {!all && directory.total > directory.rows.length ? (
            <div className="mt-3 text-xs">
              <Link
                href={`/practice/bank/companies?${new URLSearchParams({ ...(q ? { q } : {}), all: "1" })}`}
                className="text-primary hover:underline"
              >
                {C.showAll}
              </Link>
            </div>
          ) : null}
        </>
      )}
    </PageContainer>
  );
}
