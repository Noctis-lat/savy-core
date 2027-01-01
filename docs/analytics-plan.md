# Analytics plan: statistics, forecasts, insights and reports (savy-core, savy-web, Savy-mobile)

> Status: planned, 1 Jan 2027. Every piece is a Huly task in project SAVY (SAVY-102 to SAVY-190). This document is the map; the tasks hold the details. Loans and credit lines have their own plan: [`loans-plan.md`](./loans-plan.md).

The plan gives users three things:
- **Where they stand over time**: flows, categories and net worth by period.
- **What is coming**: commitments and the month-end projection.
- **What it means**: insights, a health score and period recaps.

Each insight is built in the module that owns its data. New modules hold only the cross-entity views.

## Quick path

1. Start with **SAVY-105** (daily balance snapshots). History only exists from its deploy, so every day without it is history that is lost for good.
2. In parallel, do the foundations: SAVY-114 (opening balance), SAVY-99 (shared cash-flow function), SAVY-107 (savings target) and SAVY-15 (periods in the profile timezone, tracked outside this plan).
3. Then SAVY-106 (single expense rule), which unblocks Statistics (SAVY-125).
4. Follow each épica's waves. The native "Blocked by" field is the source of truth for order.

## Where each piece lives

| Kind of data | Home | Examples |
|---|---|---|
| About one entity | That entity's module | Card cost → `card-analytics`; goal pace → `savings-goals`; budget compliance → `budgets` |
| Present snapshot | `DashboardModule` (exists) | Net worth today, `monthDelta` |
| Change over time, across entities | `StatisticsModule` (new, `src/statistics/`) | Cash flow, categories, fixed vs variable, net worth, cost of credit |
| What has not happened yet | `ForecastModule` (new, `src/forecast/`) | Commitments calendar, month-end, spending pace |
| Conclusions | `InsightsModule` (new, `src/insights/`) | Rule-based insights, health score |
| Period documents | `ReportsModule` (new, `src/reports/`) | Monthly and yearly recap, CSV export |
| History source | `BalanceSnapshotsModule` (new, `src/balance-snapshots/`) | Daily account and net-worth snapshots |

## Decisions (closed 30 Dec 2026 – 1 Jan 2027)

| # | Decision | Task |
|---|---|---|
| 1 | One expense rule system-wide, with `installmentBasis`. The default, `installments`, counts each INSTALLMENT row in its purchase's category, including MSCI interest and IVA. `purchase` counts the full purchase. TRANSFER, PAYMENT and opening-balance rows never count | SAVY-106, SAVY-114 |
| 2 | Balance and net-worth snapshots start at deploy, with no backfill | SAVY-105 |
| 3 | `Profile.savingsRateTarget` defaults to 0.20 and is editable | SAVY-107 |
| 4 | Health score (details below): six components, linear between their extremes. A component that does not apply redistributes its weight. The API returns every component | SAVY-185 |
| 5 | Insights are computed on read (no cron). The API returns `{ key, code, severity, params, entity }`, clients own the copy, and a dismissal lasts for its period | SAVY-179 |
| 6 | CSV export is built in core; PDF and share images in the clients. A closed period's recap is stored as `PeriodReport` | SAVY-188 |
| 7 | Loan charges (interest, IVA, fees, penalties) count in analytics as "costo de deuda", through `debtCostWhere()` | SAVY-116, loans-plan §12 Q3 |
| 8 | The budget "near limit" threshold is `BUDGET_NEAR_LIMIT_RATIO = 0.85` | SAVY-20 |
| 9 | Thresholds and edge rules: see the table further down | Several |

**Health score components**

| Component | Weight | 0 points | 100 points |
|---|---|---|---|
| Savings rate | 25 | 0 or less | At least `savingsRateTarget` |
| Credit utilization | 20 | 90% or more | 10% or less |
| Emergency fund (liquid balance ÷ average monthly expenses) | 20 | 0 months | 6 months or more |
| Debt load (monthly debt payments ÷ income) | 15 | 50% or more | 10% or less |
| Card payment behavior | 10 | 0% | 100% |
| Budgets within plan | 10 | 0% | 100% |

## API conventions (all new endpoints)

- **Money**: integer cents as a `number`. Never `Decimal`, `toFixed` or 2-decimal rounding (SAVY-38).
- **Rates**: decimals (`0.2` = 20%).
- **Period**: `granularity` is `month | quarter | year`. `date` is optional and accepts any `yyyy-MM-dd` inside the period; it defaults to today in the profile timezone. Series take a `periods` count. Calendar periods come from `calendarPeriods()` in `src/common/utils/period.util.ts` (SAVY-125).
- **Expense basis**: every endpoint that sums expenses accepts `installmentBasis` and echoes it in the response.
- **Dates**: `Transaction.date` is a calendar day in the profile timezone (SAVY-15). Percent changes use `percentChange()` in `period-comparison.util.ts`.
- **Validation errors**: `400`, from the global `ValidationPipe`.

## Épicas

| Block | Épica | Waves (core → web → mobile) |
|---|---|---|
| A · Foundations | SAVY-102 Daily snapshots | 105 |
| | SAVY-103 Single expense rule | 114 → 106 → 108 → 110 |
| | SAVY-104 Savings target | 107 → 109 → 111 |
| B · Loans | SAVY-112, SAVY-113, SAVY-191 to SAVY-194 | See [`loans-plan.md`](./loans-plan.md) |
| C · Statistics base | SAVY-122 Flow, savings rate, categories, accounts | 125 → 126 → 129 → 130 |
| | SAVY-123 Fixed vs variable | 127 → 131 → 133 |
| | SAVY-124 Net worth evolution | 128 → 132 → 134 |
| D · Credit | SAVY-135 Card utilization | 140 → 141 → 142 |
| | SAVY-136 Card cost | 143 → 144 → 145 |
| | SAVY-137 Statement payment behavior | 146 → 147 → 148 |
| | SAVY-138 Card payoff date | 149 → 150 → 151 |
| | SAVY-139 Cost of credit (cards + loans) | 152 → 153 → 154 |
| E · Goals, budgets, fixed payments | SAVY-155 Goal pace | 158 → 159 → 160 |
| | SAVY-156 Budget compliance | 161 → 162 → 163 |
| | SAVY-157 Fixed payments cost and price increases | 164 → 165 → 166 |
| F · Forecasts | SAVY-167 Commitments calendar | 169 → 170 → 171 |
| | SAVY-168 Month-end and spending pace (Inicio) | 172 → 173 → 174 |
| G · Insights and reports | SAVY-175 Insights | 179 → 180 → 181 |
| | SAVY-176 Credit, goal, budget and fixed-payment insights | 182 → 183 → 184 |
| | SAVY-177 Financial health score | 185 → 186 → 187 |
| | SAVY-178 Period recap and CSV export | 188 → 189 → 190 |

## Related work outside this plan

| Task | Relation |
|---|---|
| SAVY-15 / SAVY-56 | Periods in the profile timezone; card dates read as calendar days. Both block many tasks here |
| SAVY-38 | Integer-cent rounding in the credit module; fixes `AGENTS.md` on money |
| SAVY-18, 19, 20, 25, 27 | Budget income/expense split and history; required by budget compliance |
| SAVY-13 | Fixed-payments tabs (web); required by SAVY-165 |
| SAVY-73 (notifications) | SAVY-91 (goal.behind) should reuse the goal pace function from SAVY-158. SAVY-92 (summaries) can reuse the period recap |

## Thresholds and edge rules (closed 1 Jan 2027)

| Topic | Decision | Task |
|---|---|---|
| Unusual expense | At least 2× the category's average transaction (last 3 closed months) and at least $500 (`50000` cents) | SAVY-179 |
| "Well above average" | At least 1.3× the category's average (30% above) | SAVY-179 |
| Pace tolerance | ±10% separates on track from behind or ahead | SAVY-158, SAVY-172 |
| Budget recalibration | Suggested when an item went over in at least 3 of the last 4 closed periods. The suggestion is the average spent, rounded up to a multiple of $50 (`5000` cents) | SAVY-161 |
| Fixed payment price increase | Shown only if the change happened in the last 90 days | SAVY-164 |
| Emergency fund | Excludes savings-goal money (accounts with `isSavingGoal` or linked to an active `SavingsGoal`). The net worth figure does not change | SAVY-185 |
| Loan `BALANCE_ADJUSTMENT` rows | Stored with `isOpeningBalance: true`. They move the balance and net worth, but never count as income, expense or cost of debt | SAVY-204, SAVY-116 |

## Known gaps

- **No design for the new screens.** The mobile design (`Savy-mobile/docs/design/screens/SCREENS.md`) covers only Statistics v1. The web and mobile tasks describe content and states, not layout.
- **Mobile credit screens are placeholders.** The mobile credit tasks (SAVY-142, 145, 148, 151) assume a minimal screen. Porting the full credit screen is not in this plan.
- **New client libraries:**
  - web (SAVY-189): `html-to-image`, `jspdf`;
  - mobile (SAVY-190): `expo-sharing`, `expo-print`, `expo-file-system`, `react-native-view-shot`.

## Docs to update with the code

Each task updates `AGENTS.md` (module table, scheduled jobs) for what it ships, and moves its row in `savy-planning.md` §5 to "Built".
