import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// The server imported e2e/fixtures/problem-bank (synthetic frequencies) before the suite started.
const slugs = (page: Page) =>
  page.getByTestId("bank-row").evaluateAll((rows) => rows.map((r) => r.getAttribute("data-slug")));

test("problem bank: filter by company and period, track a self-reported status, browse patterns", async ({
  page,
}) => {
  await page.goto("/practice/bank");
  // 10 problems from the first dataset and the pattern notes, plus 3 only the other datasets report.
  await expect(page.getByTestId("bank-count")).toHaveText("1–13 of 13");

  await page.locator("#bank-company").selectOption("microsoft");
  await expect(page).toHaveURL(/company=microsoft/);
  await page.locator("#bank-window").selectOption("30d");
  await expect(page).toHaveURL(/window=30d/);
  await expect(page.getByTestId("bank-count")).toHaveText("1–2 of 2 · Microsoft · Last 30 days");
  expect(await slugs(page)).toEqual(["two-sum", "lru-cache"]);
  // InterviewOS has an executable Two Sum, so the row links to the workspace.
  await expect(
    page.locator('[data-slug="two-sum"]').getByRole("link", { name: "Solve in InterviewOS" }),
  ).toBeVisible();

  // Wait for the server action (a POST to the current page) before navigating away.
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/practice/bank")),
    page.getByTestId("bank-row").first().getByRole("combobox").selectOption("solved"),
  ]);
  await page.goto("/practice/bank?status=solved");
  expect(await slugs(page)).toEqual(["two-sum"]);
  await expect(page.getByLabel("Status for Two Sum")).toHaveValue("solved");

  await page.goto("/practice/bank?tag=Stack");
  expect(await slugs(page)).toEqual(["valid-parentheses"]);

  await page.goto("/practice/patterns");
  const sliding = page.getByTestId("pattern-sliding-window");
  await expect(sliding).toContainText("3 problems");
  await sliding.getByRole("link", { name: /Practice this pattern/ }).click();
  await expect(page).toHaveURL(/pattern=sliding-window/);
  expect((await slugs(page)).sort()).toEqual([
    "fruit-into-baskets",
    "longest-substring-without-repeating-characters",
    "minimum-window-substring",
  ]);
  // Known only from the pattern notes: difficulty is shown as unknown, not guessed.
  await expect(page.locator('[data-slug="fruit-into-baskets"]').getByText("Unknown")).toBeVisible();
});

test("company and lesson pages show matching bank problems", async ({ page }) => {
  await page.goto("/companies/microsoft");
  const card = page.getByTestId("company-bank");
  // The fixture's 3-month list has only 4 problems (< 5), so the card falls back to all time (6).
  await expect(card).toContainText("All time");
  await expect(card).toContainText("1 of 6 solved (self-reported)");
  await expect(card.getByRole("link", { name: /All 6 problems for this company/ })).toHaveAttribute(
    "href",
    "/practice/bank?company=microsoft",
  );
  await expect(card.getByTestId("company-bank-set")).toHaveText("Problem set: all 6 from every source →");
  await expect(card.getByTestId("company-bank-set")).toHaveAttribute(
    "href",
    "/practice/bank/companies/microsoft",
  );

  await page.goto("/companies/cdn77");
  await expect(page.getByTestId("company-bank")).toContainText("no entry for this company");

  await page.goto("/learn/lesson/sliding-window");
  const lesson = page.getByTestId("lesson-bank");
  await expect(
    lesson.getByRole("link", { name: /Longest Substring Without Repeating Characters/ }),
  ).toBeVisible();
  await expect(lesson.getByRole("link", { name: "Sliding Window", exact: true })).toHaveAttribute(
    "href",
    "https://algorithm-visualizer.org/dynamic-programming/sliding-window",
  );
});

test("company problem set: every dataset merged, grouped by recency and agreement, with the evidence", async ({
  page,
}) => {
  const rows = (tier: string) =>
    page
      .getByTestId(`plan-tier-${tier}`)
      .getByTestId("bank-row")
      .evaluateAll((els) => els.map((r) => r.getAttribute("data-slug")));

  await page.goto("/practice/bank");
  await page.getByTestId("bank-companies-link").click();
  await expect(page).toHaveURL(/\/practice\/bank\/companies$/);
  // Target companies first, then by the number of problems across all datasets; "facebook" is Meta.
  expect(
    await page.getByTestId("company-row").evaluateAll((els) => els.map((r) => r.getAttribute("data-slug"))),
  ).toEqual(["apple", "microsoft", "acme-robotics", "meta"]);
  await page.getByRole("link", { name: "Apple", exact: true }).click();

  await expect(page).toHaveURL(/\/practice\/bank\/companies\/apple$/);
  // Two Sum was marked solved in the first test.
  await expect(page.getByTestId("plan-summary")).toHaveText("7 problems · 1 solved (self-reported)");
  await expect(page.getByTestId("plan-sources").locator("li")).toHaveText([
    /LeetCode company-wise problem lists · data as of Oct 2026 · 3 problems/,
    /by recency · data as of Aug 2026 · 3 problems/,
    /\(2023\) · data as of Apr 2023 · 3 problems/,
    /\(2022\) · data as of May 2022 · 2 problems/,
  ]);

  // Recent lists of current datasets first; the 2023 dataset's "6 months" does not count as recent.
  expect(await rows("recent")).toEqual(["two-sum", "lru-cache", "trapping-rain-water"]);
  expect(await rows("repeated")).toEqual(["reverse-linked-list"]);
  expect(await rows("once")).toEqual(["house-robber", "merge-intervals", "minimum-window-substring"]);
  await expect(page.getByTestId("plan-tier-recent").getByTestId("plan-tier-count")).toHaveText(
    "3 · 1 solved",
  );
  await expect(page.locator('[data-slug="two-sum"]').getByTestId("bank-evidence").locator("span")).toHaveText(
    ["Oct 2026 · 30d", "Aug 2026 · all", "Apr 2023 · 6m"],
  );
  // Difficulty for a problem only the 2022 list has comes from its catalogue, not a guess.
  await expect(page.locator('[data-slug="house-robber"]')).toContainText("Medium");

  await page.getByTestId("plan-toggle-solved").click();
  await expect(page).toHaveURL(/hide=solved/);
  expect(await rows("recent")).toEqual(["lru-cache", "trapping-rain-water"]);
  await page.getByRole("link", { name: "Hard", exact: true }).click();
  await expect(page).toHaveURL(/difficulty=hard/);
  expect(await rows("recent")).toEqual(["trapping-rain-water"]);
  await expect(page.getByTestId("plan-tier-repeated")).toContainText("No problems match these filters.");

  // The bank's company filter links to the set as well.
  await page.goto("/practice/bank?company=apple");
  await page.getByTestId("bank-plan-link").click();
  await expect(page).toHaveURL(/\/practice\/bank\/companies\/apple$/);

  await page.goto("/practice/bank/companies/no-such-company");
  await expect(page.getByText("This company is not in the imported lists.")).toBeVisible();
});
