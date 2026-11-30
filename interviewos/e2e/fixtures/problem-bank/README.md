# Problem bank test fixtures

Synthetic data in the same file formats as the real sources, used by unit tests and
the Playwright suite (`npm run bank:import -- --sources e2e/fixtures/problem-bank --no-fetch`).
Problem titles and links are real LeetCode problems; **frequencies and company
assignments are made up** and must not be read as real interview data.

Four company-list layouts are covered: `leetcode-company-wise-problems` (folders with
"N. Window.csv"), `leetcode-companywise-interview-questions` (folders with "three-months.csv"),
`LeetCode-Questions-CompanyWise` ("apple_alltime.csv") and `leetcode-company-wise-problems-2022`
(`companies/Apple.csv` plus a difficulty catalogue). Each fixture folder has a `.snapshot-date` file
standing in for the Git commit date of the real repository.
