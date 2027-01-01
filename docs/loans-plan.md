# Loans and credit lines: rebuild plan (savy-core, savy-web, Savy-mobile)

> Status: draft for owner approval, 31 Dec 2026. Single source of truth for the rebuild. Huly tasks are derived from it after approval.

## 0. Verdict

- **Rebuild Loans around one pure schedule engine** (`src/common/finance/`) that also serves a **new Credit line type**. Credit cards keep their own module; they only share the low-level finance functions (annuity, IVA, rounding, business days).
- **New `RepaymentPlan` entity**: a Loan owns exactly one plan; a Credit line owns one plan per purchase or drawdown. Installments, payment allocations and schedule versions all hang off the plan, so no table is duplicated per type.
- **Inputs are the source of truth; the schedule is derived.** Plan terms + PAYMENT transactions + plan events (prepayment mode, lender figures, balance sync, restructure) are replayed by the engine on every write. Installments, allocations and the loan's system ledger rows are rewritten from that replay, so `Account.balance` never drifts again and deleting an old payment recomputes everything after it.
- **Ledger model**: disbursement adds principal to the liability account; interest, IVA, fees and penalties are system EXPENSE rows posted when an installment is billed (due date reached or first money applied to it); payments are the existing `PAYMENT` transactions. `Loan.remaining` and the client-sent `monthlyPayment` are removed.
- **Money is integer cents** (Decimal(12,2) with zero fractional digits, enforced by DB checks on new columns); rates are decimals in `Decimal(10,6)` (up to 9,999.99%). The engine rounds half-up to whole cents per row, last row absorbs the residual.
- **Mexican rules built in**: 16% IVA on nominal interest by default (optional `REAL_18A` with Banxico UDI), reduce-payment as the default prepayment effect (Banxico C16/2007), next-business-day due dates, CAT sin IVA (Banxico C21/2009), configurable late policy (moratorium XOR fee per period).
- **Web and mobile** get a real Préstamos area (list + KPIs, detail with dynamic amortization table, pay / prepay, simulator, credit lines) and an atomic create flow that replaces the two-step account+loan creation.
- **Deploy order**: core expand migration + backfill (dry-run, then apply) → web and mobile → core contract migration that drops the old Loan columns.

### 0.1 Current state (verified in code, 31 Dec 2026)

| Repo | Finding | Fixed in |
|---|---|---|
| core | `Loan` is CRUD only; `monthlyPayment` comes from the client; `remaining` is never updated by payments and drifts from `Account.balance` (the banks spec already notes it) | §2.1 D6, §4.1 |
| core | `Loan` has no `name/color/icon`, yet `assertIdentityEditable` rejects identity edits on loan accounts → a loan's name cannot be edited anywhere | §5.2 |
| core | `findAllByProfile` / `findOne` return inactive loans; `create` accepts an inactive LOAN account; `PATCH /loans/:id` can set `remaining` freely | §6.1, §9.2 |
| core | `DELETE /accounts/:id` and `PATCH /accounts/:id/activate` on a LOAN account only touch the account: the loan stays active | §5.2 |
| core | `PATCH /accounts/:id` accepts `balance` on LOAN accounts (`UpdateAccountDto.balance`) | §5.2 |
| core | Dashboard `computeLoans`: `nextPaymentDue` always `null`, no `name` / `accountId` | §5.3 |
| core | `interestRate Decimal(5,4)` caps at 999.99% | D7 |
| core | PAYMENT into a LOAN is allowed and may be future-dated (the future-date guard is card-only); TRANSFER validates only its destination (DEBIT/CASH), so a LOAN origin already works | §4.3, §4.7 |
| core | No disbursement modeling; the account opening balance is the only trace of the debt | §4.3 |
| core | `mexican-holidays.ts` moves 16 September to the third Monday (LFT art. 74 keeps it fixed) and lacks CNBV bank holidays; `business-days.util.ts` uses server-local `Date` | §3.3 |
| core | Credit code rounds cent values with `toDecimalPlaces(2)` (fractions of a cent) | §3.1, §12 Q1 |
| web | `/app/loans` placeholder; `LOANS.DETAIL` constant exists but the route is not registered (404) although `accountDetailRoutes.LOAN` links to it; loan created inside create-account (`loan-fields`, `buildLoanPayload`, typed `monthlyPayment`), two non-atomic requests; `bank-detail-loans` renders `0.165%` and links to the generic account; `useUpdateLoan` invalidates only `loans` | §7.7 |
| mobile | Loans and credits screens are placeholders; wizard `step-loan`; `Tasa 0.165%` bug; dashboard ignores loans; no chart library; no test runner | §8.4 |

## 1. Product capabilities

What the user can do when this plan ships. Section numbers in brackets point to where each capability is specified.

### 1.1 Track real debts

| Capability | Detail | Spec |
|---|---|---|
| Register a loan | Bank personal, payroll, auto, mortgage, group microcredit, Infonavit/Fovissste, Kueski Cash, Kueski Pay (one contract per purchase), Nu/Klar/Baubap/Banco Azteca. One form creates the account, the loan and its disbursement atomically | §2.2, §6.1 |
| Import a loan already running | Past disbursement date, N installments already paid, current saldo insoluto from the lender's statement, optional current payment. The engine marks past rows as imported and re-projects the rest from the lender's balance | §3.8, §11 |
| Register a credit line | Aplazo, Mercado Crédito (purchases and the MP personal loan on the same limit), DiDi Préstamos / Paga Después, Coppel. Limit + release rule; every purchase or cash drawdown gets its own schedule | §2.3, §6.2 |
| Dynamic amortization table | One row per installment: projected vs actual (principal, interest, IVA, fees, penalties, total, saldo insoluto, status). Recomputed on every payment: on time, partial, late, missed, prepayment (reduce payment or reduce term), pago adelantado | §3, §4 |
| Lender figures win | Enter what the lender actually charged for an installment (interest, IVA, fees, total) or the saldo insoluto on a date; Savy adopts it and shows the difference, like card statement reconciliation | §4.9 |
| Restructure / refinance / early payoff | New terms from a date (restructure), a new loan that pays off the old one (refinance), or a payoff quote with accrued interest to the day | §4.8, §11 |

### 1.2 Per-loan key information

Shown on the loan detail header and used by the dashboard. Metric definitions follow [statements_and_user_info.md](./research_notes/Funcionamiento%20préstamos%20México/statements_and_user_info.md) "Loan summary metrics".

| Metric (es-MX label) | Definition |
|---|---|
| Saldo insoluto | Unpaid principal today |
| Capital pagado / % pagado | Σ principal paid (scheduled + prepayments) / original principal |
| Intereses pagados, IVA pagado | Σ ordinary interest paid; Σ IVA paid (interest, moratorium, fees) |
| Comisiones y seguros pagados | Σ fees and insurance paid |
| Penalizaciones | Σ moratorium interest + late fees (+IVA) paid, and accrued to date |
| Próximo pago | Date (business-day adjusted), amount, installment "13 de 36", and "para ponerte al corriente" amount when overdue |
| Atraso | Days past due, overdue amount, accrued moratorium; warning at ≥ 90 days (CNBV stage 3) |
| Fecha estimada de liquidación | Due date of the last projected installment |
| Total restante | Σ remaining installment totals with IVA, plus the "sin IVA" figure comparable to the carátula |
| Costo total proyectado | Paid + remaining − original principal |
| Ahorro por pagos anticipados | Projected cost of version 1 − projected cost of the current version |
| CAT | Reported by the lender (as entered) and computed by Savy (sin IVA, one decimal), plus remaining-term CAT |
| Buró | Date a delinquency mark should drop (first delinquency + 72 months) |

### 1.3 Credit line information

| Metric | Definition |
|---|---|
| Límite, usado, disponible | `available = limit − Σ held(plan)`; `held` follows the line's release rule (§2.3) |
| Próximos pagos | All installments of all active purchases, merged by date ("Pagos de esta quincena") |
| Compras activas | Each purchase with its progress, next installment and cost (fee + IVA or interest) |
| Costo efectivo anual | EAR of each purchase (flat fees are shown as an annual rate, not as the headline %) |

### 1.4 Simulator

| Feature | Detail |
|---|---|
| Inputs | Amount, term, frequency, anchor, cost model, rate or fee, amortization method, payment basis (before / including IVA), IVA options, opening fee (deducted / financed / paid apart), insurance, first payment at origination, down payment |
| Outputs | Payment, full table, totals (interest, IVA, fees, total to pay with and without IVA), **CAT sin IVA** (Circular 21/2009 method, periods 12/13/24/26/52; note that from 16-Nov-2027 Circular 14/2026 renames the advertised figure "CAT de publicidad", 66th percentile, with the same formula), effective annual cost with IVA |
| Compare | 2 to 4 scenarios side by side (e.g. BBVA PPI vs Kueski vs Aplazo), same amount |
| "¿Me conviene?" signals | EAR for flat-fee BNPL (Aplazo 15% in 5 quincenas = 645.6% EAR, see [loan_vs_credit_classification.md](./research_notes/Funcionamiento%20préstamos%20México/loan_vs_credit_classification.md) §6); payment-to-income ratio using active income sources (§5.8); total cost as % of amount |
| Save as loan | A simulation can be turned into a loan (prefilled create form) |

### 1.5 Prepayment simulator

For an existing loan: amount + date → both effects side by side (reduce payment: new payment; reduce term: new count and last installment) with interest + IVA saved, plus "pago adelantado" (no savings, only timing). Worked example C is the fixture (§3.10).

### 1.6 Notifications

Loan and credit-line events plug into the notifications module (Novu, ids `savy.{module}.{event}`, per-notification toggles in Profile). Channels follow the card equivalents. Catalog in §5.7.

## 2. Domain model

### 2.1 Decisions

| # | Decision | Why | Rejected alternative |
|---|---|---|---|
| D1 | One `RepaymentPlan` table holds the terms and owns the schedule. `Loan` 1:1 plan; `CreditLine` 1:N plans | The research's own conclusion: "a Loan is a plan with no parent and a line drawdown is a plan with a parent" ([classification](./research_notes/Funcionamiento%20préstamos%20México/loan_vs_credit_classification.md) §4). Installments, allocations and versions get one FK instead of a polymorphic one | Terms columns on both `Loan` and a `CreditLinePurchase` table: ~35 duplicated columns and two code paths |
| D2 | Credit-line purchases do **not** reuse the card `InstallmentPlan` | `InstallmentPlan` is billed at statement cuts through INSTALLMENT rows, is monthly-only, counts `currentMonth`, is tied to a CREDIT purchase transaction and its status is driven by card payoff rules. Aplazo's 15-day anchor, payment at checkout and flat fee + IVA cannot be expressed; reusing it would drag cuts, PNGI and minimum payments into lines ([classification](./research_notes/Funcionamiento%20préstamos%20México/loan_vs_credit_classification.md) §4 option b) | Reuse `InstallmentPlan` (gets limit/available for free, but wrong semantics) |
| D3 | New `AccountType.CREDIT_LINE` | A line is a liability with a limit but no card engine. Reusing `CREDIT` would trigger statement generation; reusing `LOAN` would make "is this a loan?" depend on a missing relation and mix lines into loan lists | Reuse `LOAN` (fewer enum touchpoints, ambiguous everywhere else) |
| D4 | Installments, allocations and version snapshots are **persisted but derived** | Persisted: dashboard and cron query "next due across all plans" by index; notifications need stable ids; the UI reads tables without recomputing. Derived: the engine rewrites them from inputs on every write (§4.1), so they cannot drift | Pure on-the-fly computation (simple, but every list/dashboard read replays every plan and cron cannot query due dates) · Mutable persisted rows edited in place (drift, the current `Loan.remaining` bug) |
| D5 | Identity (`name`, `color`, `icon`) lives on `Loan` and `CreditLine` (entity-superior pattern) | Same as CreditCard / SavingsGoal. Fixes the current bug: `AccountsService.assertIdentityEditable` blocks loan-account identity edits, yet `Loan` has no identity fields, so a loan's name cannot be changed anywhere | — |
| D6 | `Loan.remaining`, `Loan.monthlyPayment`, `principal`, `interestRate`, `termMonths`, `startDate` move to the plan or disappear | `remaining` = account ledger; payment = engine output (or lender override). Dropped in the contract migration (§9.6) | Keep and sync (two sources of truth) |
| D7 | Rates and CAT use `Decimal(10,6)` | `Decimal(5,4)` caps at 999.99%; Kueski's CAT is 4,228.90% and Aplazo EARs reach 7,946% ([fintech](./research_notes/Funcionamiento%20préstamos%20México/fintech_and_bnpl.md) §1.2, §2.4). Six decimals keep daily rates exact (0.19%/day × 360) | — |
| D8 | Schedule dates are **local calendar dates** (`@db.Date`, API `YYYY-MM-DD`) in the profile's timezone | A due date is a day, not an instant. Transactions keep instants (dated at local noon, like income generation) | Instants at UTC midnight (timezone bugs at day edges) |
| D9 | Amortization method is `FRENCH \| GERMAN` only; "flat" is a **cost model** | Flat add-on and flat fee are cost structures with equal installments, not ways to split principal. Keeping them in `costModel` makes invalid combos (GERMAN + FLAT_FEE) unrepresentable | `amortizationMethod: FLAT` (allows nonsense combinations) |

### 2.2 Entities

Money columns are integer cents (`Decimal(12,2)`, `CHECK (col = trunc(col))` on every new money column). Rates are annual decimals (`0.165` = 16.5%).

**`Loan`** (table `loans`, extended)

| Field | Type | Notes |
|---|---|---|
| `id`, `accountId` (unique) | uuid | Account type `LOAN` |
| `name`, `color?`, `icon?` | string | Entity-superior; synced one-way to the account in the same `$transaction` |
| `loanType` | `LoanType` | Drives defaults (§2.5) |
| `lenderName?` | string | Free text when the lender is not a Savy `Bank` (the account's `bankId` stays the primary link) |
| `status` | `LoanStatus` | `ACTIVE`, `PAID_OFF`, `REFINANCED`, `CANCELLED` (mirrors the plan) |
| `isActive` | bool | Archive flag (soft delete), independent of status |
| `refinancedByLoanId?` | uuid | Set when a refinance closes this loan |
| `createdAt`, `updatedAt` | | |

**`CreditLine`** (new, `credit_lines`)

| Field | Type | Notes |
|---|---|---|
| `id`, `accountId` (unique) | uuid | Account type `CREDIT_LINE` |
| `name`, `color?`, `icon?`, `lenderName?` | | Entity-superior |
| `creditLimit` | cents | Current limit |
| `releaseRule` | `CreditLineReleaseRule` | `PER_INSTALLMENT` (Aplazo revolvente, DiDi Préstamos) or `ON_PLAN_PAYOFF` (Mercado Crédito, Aplazo non-revolving, Coppel) |
| `limitIncludesFee` | bool | Aplazo: the line must cover purchase + commission |
| `lateInstallmentBlocksRelease` | bool | Aplazo: a late cuota stops releasing until the plan ends |
| `statementDay?` | 1–31 | Informational grouping only (Coppel cuts on the 20th); never drives charges |
| `defaultTerms` | Json | Validated template that prefills new purchases (cost model, frequency, anchor, rate or fee, IVA, late policy) |
| `status` | `ACTIVE`, `CLOSED` | A line with active plans cannot close |
| `isActive`, timestamps | | |

**`RepaymentPlan`** (new, `repayment_plans`). Exactly one of `loanId` / `creditLineId` is set (DB check).

| Group | Fields |
|---|---|
| Owner | `loanId?` (unique), `creditLineId?`, `description?`, `merchant?`, `drawdownType` (`LOAN`, `PURCHASE`, `CASH`, `BILL_PAYMENT`), `categoryId?` (merchant purchases) |
| Disbursement | `requestedAmount` (what the user asked for), `originalPrincipal` (financed principal, incl. financed fees), `disbursementDate` (date), `disbursementMode` (`CASH_TO_ACCOUNT`, `MERCHANT`, `NONE`), `disbursementAccountId?` (DEBIT/CASH receiving cash), `downPayment` (cents, default 0) |
| Calendar | `paymentFrequency` (`WEEKLY`, `BIWEEKLY` = 14 days, `SEMIMONTHLY` = quincenal, `MONTHLY`, `SINGLE`), `scheduleAnchor` (§3.3), `dueDay?`, `firstPaymentDate` (date), `firstPaymentAtOrigination` (bool), `businessDayRule` (`NEXT_BUSINESS_DAY` default, `NONE`), `termPeriods` |
| Cost | `costModel` (`RATE_ON_BALANCE`, `FLAT_FEE_ON_PURCHASE`, `FLAT_ADD_ON`, `ZERO_INTEREST`), `annualRate` Decimal(10,6), `flatRate?` Decimal(10,6) (fee % or add-on %), `flatRateBasis?` (`TERM_TOTAL` Coppel "por el plazo", `ANNUAL_ON_ORIGINAL` Azteca/Baubap "saldos globales"), `dayCountBasis` (`ACTUAL_360`, `PERIOD_RATE`), `amortizationMethod` (`FRENCH`, `GERMAN`), `paymentBasis` (`FIXED_BEFORE_IVA`, `FIXED_INCLUDING_IVA`), `stubMode` (`INTEREST_ONLY_FIRST`, `EXTENDED_FIRST`), `fixedPaymentOverride?` (lender-stated payment before IVA) |
| IVA | `ivaMode` (`NOMINAL`, `REAL_18A`), `ivaRate` Decimal(5,4) default 0.16, `ivaOnInterest`, `ivaOnFees` |
| Late policy | `lateMode` (`NONE`, `MORATORIUM`, `FIXED_FEE`, `PCT_OF_INSTALLMENT`, `TIERED_FEE`, `FEE_THEN_MORATORIUM`), `moratoriumMultiplier?` Decimal(6,4) (2.0 BBVA, 1.2 Banamex), `moratoriumAnnualRate?` (fixed, e.g. Azteca 1.8), `moratoriumBase` (`OVERDUE_PRINCIPAL`, `OVERDUE_INSTALLMENT`, `WHOLE_BALANCE`), `lateFeeAmount?`, `lateFeePct?`, `lateFeeTiers?` Json (Kueski), `lateFeeRecurrence` (`ONCE`, `MONTHLY`: Coppel 2%/month), `lateFeeMaxEvents?` (Banorte/Santander: 3), `graceDays` + `graceDayType` (`CALENDAR`, `BUSINESS`) |
| Prepayment | `prepaymentDefault` (`REDUCE_PAYMENT` default, `REDUCE_TERM`), `prepaymentFeeRate` (Azteca 0.06), `midPeriodInterest` (`DAILY` default: old balance until the prepayment date, new balance after; `FROM_NEXT_PERIOD`: the current period keeps its projected interest), `flatCostRefundableOnPrepay` (false: Aplazo "no disminuye aunque pagues antes") |
| Allocation | `allocationOrder` String[] validated against `AllocationComponent`; default in §4.2 |
| Integrations | `chargeCategoryId?` (category for interest/fee rows, §5.4), `autopayAccountId?` (domiciliación / payroll deduction, §5.6) |
| Import | `importedAsOf?`, `importedInstallmentsPaid?`, `importedPrincipal?`, `importedPaidInterest?`, `importedPaidIva?` (KPIs only), `importedCurrentPayment?` |
| Lifecycle | `status` (`ACTIVE`, `PAID_OFF`, `REFINANCED`, `CANCELLED`), `accruedThrough?` (local date cursor, §4.4), `nextActionAt?` (indexed instant for the cron, §9.3), `acceleratedAt?`, `firstDelinquencyDate?`, `paidOffAt?`, `cancelledAt?`, `refinancesPlanId?`, `reportedCat?` Decimal(10,6), timestamps |

**`RepaymentPlanCharge`** (new, `repayment_plan_charges`): configured fees and insurance, per [fees_insurance_and_cat.md](./research_notes/Funcionamiento%20préstamos%20México/fees_insurance_and_cat.md) "fee and insurance data model".

| Field | Values |
|---|---|
| `kind` | `OPENING`, `ADMIN_PERIODIC`, `INSURANCE`, `APPRAISAL`, `OTHER` |
| `amountType` | `FIXED`, `PCT_OF_PRINCIPAL`, `PCT_OF_BALANCE`, `PCT_OF_PRINCIPAL_PER_PERIOD` (BBVA insurance: amount × months × 0.0007489) |
| `value` | Decimal(12,6) |
| `timing` | `UPFRONT_DEDUCTED`, `UPFRONT_PAID` (from `paidFromAccountId`), `FINANCED`, `PER_PERIOD` |
| `ivaApplies`, `ivaFinanced`, `requiredForCredit` | `ivaFinanced`: for `FINANCED` charges, whether the IVA is also added to principal (BBVA auto suggests yes; configurable). `requiredForCredit` drives CAT inclusion (C21 §4.2 c–e) |
| `paidFromAccountId?` | For `UPFRONT_PAID`: the DEBIT/CASH account that paid it |

**`RepaymentEvent`** (new, `repayment_events`): non-payment inputs of the replay, append-only, soft-deletable (`revertedAt`).

| `type` | Payload | Effect |
|---|---|---|
| `LENDER_FIGURES` | installment number, interest, IVA, fees, insurance, total, optional principal | Overrides that installment's computed figures (§4.9) |
| `BALANCE_SYNC` | date, saldo insoluto from the lender | Re-anchors principal; posts a `BALANCE_ADJUSTMENT` row for the difference; re-projects |
| `TERMS_CHANGE` | effective date or installment, new rate / term / payment / frequency, reason (`RESTRUCTURE`, `RATE_STEP`, `CORRECTION`), `capitalizeOverdue` | Re-projects from that point (restructures, BBVA Hipoteca Creciente step rates, lender-announced changes) |
| `ACCELERATION` | date | Whole balance due; moratorium base becomes `WHOLE_BALANCE` when configured |
| `PAYOFF_REQUEST` | — | Reserved for credit-line purchases paid off by the line (audit trail) |
| `REFUND` | transaction id, amount, full/partial | Credit-line purchase refund (§11) |

**`RepaymentInstallment`** (new, `repayment_installments`, derived, unique `[planId, number]`, index `[planId, status, effectiveDueDate]`)

| Group | Fields |
|---|---|
| Calendar | `number`, `periodStart`, `periodEnd`, `days`, `dueDate` (nominal), `effectiveDueDate` (business-day rolled, used for lateness) |
| Projection | `openingPrincipal`, `principal`, `interest`, `interestIva`, `fees`, `feesIva`, `insurance`, `total`, `closingPrincipal`, `source` (`ENGINE`, `LENDER`, `IMPORTED`) |
| Actuals | `status` (`SCHEDULED`, `DUE`, `PAID`, `PARTIAL`, `OVERDUE`, `PAID_IN_ADVANCE`, `IMPORTED`, `CANCELLED`), `billedAt?`, `paidAt?`, `paidPrincipal`, `paidInterest`, `paidIva`, `paidFees`, `paidPenalties`, `moratoriumAccrued`, `moratoriumIva`, `lateFee`, `lateFeeIva`, `daysPastDue` |

**`PaymentAllocation`** (new, `payment_allocations`, derived): `transactionId`, `installmentId?`, `component` (`LATE_FEE`, `LATE_FEE_IVA`, `MORATORIUM`, `MORATORIUM_IVA`, `FEE`, `FEE_IVA`, `INSURANCE`, `INTEREST_IVA`, `INTEREST`, `PRINCIPAL`, `PREPAYMENT_PRINCIPAL`, `ADVANCE`, `PREPAYMENT_FEE`), `amount`.

**`RepaymentScheduleVersion`** (new, `repayment_schedule_versions`): `planId`, `version` (1 = original), `reason` (`ORIGINAL`, `IMPORT`, `PREPAYMENT`, `RESTRUCTURE`, `TERMS_EDIT`, `BALANCE_SYNC`), `effectiveDate`, `triggerTransactionId?`, `triggerEventId?`, `rows` Json (projected rows at that moment), `totals` Json (interest, IVA, fees, total, computed CAT). Immutable snapshots for "plan vs actual" and "ahorro por pagos anticipados"; regenerated by the backfill if the engine changes.

**`UdiValue`** (new, `udi_values`): `date` (unique), `value` Decimal(12,6). Fed daily from Banxico SIE series SP68257 (§5.9). Only `REAL_18A` plans read it.

**`Transaction`** (new columns)

| Column | Use |
|---|---|
| `repaymentPlanId?` | Every loan/line ledger row and every PAYMENT into a loan or line (a PAYMENT into a line with no plan = "auto, oldest due first") |
| `repaymentInstallmentId?` | Charge rows (which installment billed them) |
| `debtEntryType?` (`DebtEntryType`) | System rows: `DISBURSEMENT`, `OPENING_IMPORT`, `INTEREST`, `MORATORIUM`, `LATE_FEE`, `FEE`, `INSURANCE`, `FLAT_COST`, `PREPAYMENT_FEE`, `BALANCE_ADJUSTMENT`. Rows with a value are read-only to users (extend `assertUserManaged`) |
| `ivaAmount` | IVA included in `amount` for charge rows (generic; the card-specific `installmentIva` is not reused) |
| `debtPaymentMode?` (`DebtPaymentMode`) | PAYMENT intent: `AUTO` (default), `PREPAY_REDUCE_PAYMENT`, `PREPAY_REDUCE_TERM`, `ADVANCE`, `PAYOFF` |
| `refundedRepaymentPlanId?` | INCOME on a credit line recorded as a purchase refund |

Card columns (`commissionType`, `installment*`, `applied*`) stay card-only.

### 2.3 Credit line availability

```
held(plan) = 0                                   if plan is PAID_OFF or CANCELLED
           = base − Σ principal of installments  if releaseRule = PER_INSTALLMENT
             paid on time (late ones count only
             when lateInstallmentBlocksRelease = false)
           = base                                if releaseRule = ON_PLAN_PAYOFF
base = originalPrincipal + (flat fee + IVA when limitIncludesFee)
available = max(0, creditLimit − Σ held)
```

A new purchase above `available` is accepted with a warning flag (`overLimit: true`), not rejected: the user records what the lender approved. Evidence: [fintech_and_bnpl.md](./research_notes/Funcionamiento%20préstamos%20México/fintech_and_bnpl.md) §2.3 (Aplazo), §3.2 (Mercado Crédito shared limit).

### 2.4 AccountType `CREDIT_LINE`: impact list

| Place | Change |
|---|---|
| `transactions.service.ts` `LIABILITY_TYPES`, `recurring-expense-generation.service.ts` `LIABILITY_TYPES`, `net-worth.util.ts`, `accounts.service.ts` opening-balance `isLiability` | Replace the three copies with one `isLiabilityType()` in `src/common/utils/account-type.util.ts` that includes `CREDIT_LINE` |
| `validateDestinationType` | PAYMENT destination: `CREDIT`, `LOAN`, `CREDIT_LINE` |
| Accounts DTO enum, filters, `accountsDistribution` (dashboard), banks endpoints | Accept and group the new type |
| web/mobile account type maps, icons, labels ("Línea de crédito"), `accountDetailRoutes` | New entry routing to the line detail |
| Net worth | Liability, same sign rules as LOAN |

### 2.5 Defaults by `loanType`

| `loanType` | Frequency | Cost model | Day count | Stub | IVA on interest | Late mode | Source |
|---|---|---|---|---|---|---|---|
| `PERSONAL`, `PAYROLL` | Monthly (payroll may be biweekly) | Rate on balance, French, before IVA | `ACTUAL_360` | Interest only first | Yes | Moratorium 2× | BBVA PPI/payroll contracts |
| `AUTO` | Monthly | Same | `ACTUAL_360` | Interest only first | Yes | Fixed fee (670 + IVA example) | BBVA auto |
| `MORTGAGE` | Monthly | Same | `ACTUAL_360` | Interest only first | **No** (LIVA 15 X d); opening fee IVA-exempt | Fixed fee | LIVA, BBVA tariff |
| `HOUSING_FUND` (Infonavit/Fovissste) | Monthly | Same | `PERIOD_RATE` | Extended first | **No** | None | Ley del Infonavit (balance sync for legacy VSM credits) |
| `GROUP_MICROCREDIT` | Weekly | Same | `ACTUAL_360` | Extended first | Yes | Moratorium 2× | Compartamos |
| `FINTECH_CASH` (Kueski, Nu, Klar, Baubap, Azteca) | Semimonthly 15/EOM (Kueski) / monthly | Same | `ACTUAL_360` | Extended first | Yes | Tiered fee | Kueski contracts |
| `BNPL` (Kueski Pay) | Semimonthly 15/EOM | Same or zero interest | `ACTUAL_360` | Extended first | Yes | Tiered fee, no moratorium | Kueski Pay contract cl. 6–7 |
| `OTHER` | Monthly | Same | `ACTUAL_360` | Interest only first | Yes | None | — |

Every default is editable. Credit-line purchases take their defaults from `CreditLine.defaultTerms`.

### 2.6 Migrations

| Migration | Content |
|---|---|
| `loans_expand` | New enums; `AccountType.CREDIT_LINE`; `credit_lines`, `repayment_plans`, `repayment_plan_charges`, `repayment_events`, `repayment_installments`, `payment_allocations`, `repayment_schedule_versions`, `udi_values`; new `loans` columns (`name`, `color`, `icon`, `loan_type`, `lender_name`, `status`, `refinanced_by_loan_id`), nullable at first; new `transactions` columns + indexes; integer-cent and owner-exclusivity CHECK constraints (raw SQL in the migration) |
| Backfill (script, §9.5) | Creates a plan per existing loan, fills identity from the account, replays payments, posts missing charges |
| `loans_contract` (after web and mobile ship) | `loans.name` / `loan_type` NOT NULL; drop `principal`, `interest_rate`, `term_months`, `start_date`, `monthly_payment`, `remaining` |

## 3. Schedule engine

Pure TypeScript, no Prisma client, no `Date.now()`, no I/O. Inputs are plain objects; money is `number` of integer cents; rate math uses `Prisma.Decimal` (decimal.js), as `msci-amortization.util.ts` already does.

### 3.1 Where it lives (shared with credit cards)

```
src/common/finance/
├── money.ts              roundCents (half-up, 0 dp), sumCents, assertCents
├── rates.ts              periodsPerYear, paymentRate, periodInterest (ACTUAL_360 | PERIOD_RATE)
├── iva.ts                ivaOn(cents, rate), real18AIvaBase(...)
├── annuity.ts            frenchPayment, frenchPaymentIncludingIva, germanPrincipal, periodsForPayment
├── cat.ts                solvePeriodRate (IRR), cat, effectiveAnnualRate, totalToPay
├── calendar/
│   ├── local-date.ts      LocalDate helpers (re-exports src/common/utils/timezone.util.ts)
│   ├── mexican-bank-holidays.ts
│   └── business-days.ts   nextBusinessDay(LocalDate), isBusinessDay
└── schedule/
    ├── types.ts           PlanTerms, PlanCharge, EngineEvent, EnginePayment, ScheduleRow, ReplayResult
    ├── dates.ts           generateDueDates(terms)
    ├── cost-models/       rate-on-balance.ts, flat-fee.ts, flat-add-on.ts, zero-interest.ts
    ├── project.ts         project(terms, state) → future rows
    ├── allocation.ts      allocate(amount, openItems, order)
    ├── penalties.ts       moratorium, lateFee
    ├── prepayment.ts      reducePayment, reduceTerm, advance, payoffQuote
    └── replay.ts          replay(terms, charges, payments, events, asOf) → ReplayResult
```

| Existing file | What happens |
|---|---|
| `credit-cards/calculations/msci-amortization.util.ts` | `frenchMonthlyPayment` and `IVA_RATE` become thin wrappers over `annuity.ts` / `iva.ts`; behavior unchanged until the card rounding decision (§12 Q1) |
| `credit-cards/calculations/business-days.util.ts`, `mexican-holidays.ts` | Re-export from `calendar/`; the card statement engine keeps compiling unchanged |
| `income-generation`, `recurring-expense-generation` private timezone helpers | Not touched here (out of scope); the new code uses `timezone.util.ts` only |

**Rounding.** Existing credit code rounds cent values with `toDecimalPlaces(2)`, which stores fractions of a cent (e.g. 16% of 245,637 cents = 39,301.92). The engine rounds every computed amount with `roundCents` (half-up to 0 decimal places). Totals are sums of rounded rows, never recomputed from totals (Example E note in [statements_and_user_info.md](./research_notes/Funcionamiento%20préstamos%20México/statements_and_user_info.md)).

### 3.2 Cost models × methods × basis

Notation: `P` principal, `n` termPeriods, `B` opening balance of the row, `ivaRate` default 0.16.

| Cost model | Row computation | Evidence |
|---|---|---|
| `RATE_ON_BALANCE` + `FRENCH` + `FIXED_BEFORE_IVA` | `A = roundCents(P·r / (1 − (1+r)^−n))` with `r = paymentRate`; `I_k = periodInterest(B)`; `IVA_k = roundCents(ivaRate·I_k)` (0 if `!ivaOnInterest`); `C_k = A − I_k`; last row `C_n = B` | BBVA "pagos fijos antes de IVA" ([interest](./research_notes/Funcionamiento%20préstamos%20México/interest_and_amortization.md) Q1) |
| `RATE_ON_BALANCE` + `FRENCH` + `FIXED_INCLUDING_IVA` | `A' = roundCents(P·r' / (1 − (1+r')^−n))`, `r' = r·(1+ivaRate)`; `C_k = A' − I_k − IVA_k` | Kueski example (220.27 per quincena, IVA inside) |
| `RATE_ON_BALANCE` + `GERMAN` | `C = roundCents(P/n)`, last row absorbs; `I_k` on `B` | Variant A3 |
| `RATE_ON_BALANCE` + `SINGLE` frequency | One row: `I = roundCents(P·annualRate·days/360)` | Kueski pago único |
| `FLAT_FEE_ON_PURCHASE` | `fee = roundCents(P·flatRate)`, `feeIva = roundCents(ivaRate·fee)` if `ivaOnFees`; `T = P + fee + feeIva`; `A = roundCents(T/n)`, last `= T − (n−1)·A`. Row split: principal, fee and IVA each `roundCents(x/n)`, residuals in the last row. The full fee + IVA is posted at origination (sunk, §4.3) | Aplazo ([fintech](./research_notes/Funcionamiento%20préstamos%20México/fintech_and_bnpl.md) §2.2–2.4) |
| `FLAT_ADD_ON` | `I = roundCents(P·flatRate)` (`TERM_TOTAL`) or `roundCents(P·annualRate·termDays/360)` (`ANNUAL_ON_ORIGINAL`); IVA on `I` if `ivaOnInterest`; equal installments like the flat fee; interest posted per installment at billing | Coppel 45/67.5/92%; Azteca "saldos globales"; Baubap |
| `ZERO_INTEREST` | `A = roundCents(P/n)`, last absorbs | Kueski Pay 2/4 quincenas, Aplazo+ |

**Payment rate vs interest.** `paymentRate` is `annualRate × periodDays / 360` with `periodDays` = 7, 14, 15, 30 (so monthly = annual/12, semimonthly = annual/24). `periodInterest` uses `days/360` with the actual days of the row under `ACTUAL_360` (BBVA, Kueski, Banamex, Scotiabank, BanCoppel contracts) and `paymentRate` under `PERIOD_RATE` (HSBC, Santander, Banorte; also Example A). With `ACTUAL_360` the payment stays fixed and day drift lands in the last row ([interest](./research_notes/Funcionamiento%20préstamos%20México/interest_and_amortization.md) inference 2).

**Stub first period.** `INTEREST_ONLY_FIRST` (BBVA "primer pago irregular"): row 1 = interest (+IVA) for the actual days from disbursement to `firstPaymentDate`, no principal; rows 2…n+1 amortize. `EXTENDED_FIRST` (Kueski "intereses del primer pago corresponden a los días"): row 1 is a regular amortizing row whose interest uses the actual stub days. The stub always uses actual days, even under `PERIOD_RATE`.

**Fees and insurance.** `PER_PERIOD` charges add `fees`/`feesIva`/`insurance` to each row (`PCT_OF_BALANCE` uses the row's opening balance). `FINANCED` charges are added to `originalPrincipal` (plus IVA when `ivaFinanced`). Upfront charges never enter rows (§4.3). Life insurance is IVA-exempt (`ivaApplies: false`).

### 3.3 Due-date generation

| `scheduleAnchor` | Rule | Used by |
|---|---|---|
| `EVERY_N_DAYS` | `firstPaymentDate + k·N` days, N = 7 / 14 / 15 by frequency | Aplazo default ("15 días naturales"), microcredit |
| `CALENDAR_15_EOM` | 15th and last day of the month. Default first date (Kueski rule): disbursed on day 1–7 → 15th; day 8 to last-8 → end of month; last 8 days → 15th of next month | Kueski, Kueski Pay |
| `CALENDAR_15_30` | 15th and 30th (28th/29th in February, 30th in 31-day months) | Aplazo "15 y 30" |
| `DAY_OF_MONTH` | `dueDay` each month, clamped to the month's last day | Banks, Nu, Klar, Mercado Crédito |
| `SAME_DAY_AS_DISBURSEMENT` | Disbursement day-of-month, clamped | Coppel furniture |

- `firstPaymentAtOrigination`: installment 1 is due on `disbursementDate` (Aplazo); `downPayment` reduces the financed principal (Coppel 10–20%).
- `effectiveDueDate = nextBusinessDay(dueDate)` when `businessDayRule = NEXT_BUSINESS_DAY`. Interest periods use the nominal `dueDate`; lateness and fees use `effectiveDueDate` (no fee or moratorium when paid on the next business day, [prepayments](./research_notes/Funcionamiento%20préstamos%20México/prepayments_and_late_payments.md) Q6).
- All dates are `LocalDate` in the profile timezone (`resolveTimeZone`), never server-local `Date`.

**Holidays.** The new `mexican-bank-holidays.ts` works on `LocalDate` and fixes two defects of the current `mexican-holidays.ts`: (1) it moves **16 September** to the third Monday, but LFT art. 74 keeps 16 September fixed (only February, March and November move); (2) it omits bank-only holidays of the CNBV calendar (Holy Thursday and Friday via Easter computus, 12 December, 2 November when the CNBV lists it, 1 October every six years from 2030). A per-year override table lets ops correct it when the CNBV publishes the calendar in the DOF. Cards pick up the fix through the re-export; the card backfill dry-run (§9.5) quantifies any due-date change before it ships.

### 3.4 IVA variants

| Mode | IVA of a row | Notes |
|---|---|---|
| `NOMINAL` (default) | `roundCents(ivaRate · interest)` | Matches every ex-ante figure (CONDUSEF projection, Banamex simulator, Kueski sample). [iva_on_interest.md](./research_notes/Funcionamiento%20préstamos%20México/iva_on_interest.md) |
| `REAL_18A` | `roundCents(ivaRate · max(0, B · (periodRate − inflation)))`, `inflation = UDI(periodEnd) / UDI(periodStart − 1) − 1`, `periodRate = annualRate·days/360` | Past periods use published UDI; if the end-day UDI is missing, the previous period of equal length (18-A). Future rows use the trailing-12-month average inflation prorated by days and are flagged `estimated`. Deflation yields IVA above 16% of interest (correct by law) |
| `ivaOnInterest = false` | 0 | Home mortgages, Infonavit/Fovissste, business credits |
| Moratorium interest | Same base as ordinary interest (18-A counts it as interest) | |
| Fees and late fees | `roundCents(ivaRate · fee)` on the full amount when `ivaOnFees` | |
| Lender figures | Stored IVA wins over any mode (§4.9) | |

`ivaRate` is per plan (0.16 default, 0.08 only if the user confirms a border-region lender applies it).

### 3.5 CAT and effective cost

- **CAT sin IVA** (Banxico Circular 21/2009 §4–5): uniform grid with `ppy` = 52 / 26 / 24 / 12 (13 reserved for 28-day periods added by Circular 14/2026); inflow at t0 = amount received net of upfront required fees and insurance (without IVA); outflows = principal + interest + periodic required fees + required insurance, **without IVA**; `SINGLE` uses `days/360` as exponent. Solve the period rate by bisection on `(−0.99, 100]` with a Newton polish; keep the positive root closest to zero as a safeguard. `CAT = (1+i)^ppy − 1`, displayed with one decimal and the "sin IVA" legend.
- **Monto total a pagar**: sin IVA (carátula definition, C21 §6) and con IVA (amortization-table definition); both returned.
- **Costo efectivo anual con IVA**: same solver over flows **with** IVA and the actual amount financed (e.g. Aplazo: `P − A` when the first installment is paid at checkout). Labeled as an effective cost, never as CAT.
- **Remaining CAT**: from today's principal, remaining payments and term (C21 §5.5).
- Circular 14/2026 (in force 16-Nov-2027) keeps the formula; the UI labels a lender-entered advertised CAT as "CAT promedio" before that date and "CAT de publicidad" after it ([fees](./research_notes/Funcionamiento%20préstamos%20México/fees_insurance_and_cat.md) Q3).

### 3.6 Replay: what makes the table dynamic

`replay(terms, charges, payments, events, asOf)` is deterministic and idempotent:

1. Build version 1 rows from the terms (or the import state, §3.8).
2. Walk inputs in chronological order (payments by `date` then `createdAt`; events by effective date). Before each input, **bill** every installment whose `effectiveDueDate` is on or before the input date and mark unpaid ones `OVERDUE`; accrue moratorium / late fees up to that date (§4.4).
3. Apply the input: allocation (§4.2), prepayment re-amortization (§3.7), advance, payoff, terms change, balance sync, lender figures, acceleration, refund.
4. After the last input, bill up to `asOf`, compute `daysPastDue` and accrued moratorium to `asOf`, and **project** future rows from the current principal and the current payment rule.
5. Emit: installments (projection + actuals), allocations per payment, the **desired ledger** (system rows that must exist on the account: disbursement, charges, adjustments), schedule versions created along the way, summary metrics.

The service layer diffs the desired ledger against the stored system rows and writes inserts / amount updates / deletes with matching balance deltas in the same `$transaction` (§4.1).

### 3.7 Prepayment, advance and payoff math

| Operation | Rule | Evidence |
|---|---|---|
| `REDUCE_PAYMENT` (default) | Whole amount reduces principal; keep remaining count `n'`; `A = roundCents(B·r / (1 − (1+r)^−n'))` | Banxico C16/2007 §2.1; CONDUSEF SOFOM ENR art. 21 |
| `REDUCE_TERM` | Keep `A`; `n' = ceil(−ln(1 − B·r/A) / ln(1+r))`; the last row is smaller and is never merged into the previous one | Santander, Banamex contracts |
| Mid-period | `DAILY`: current period interest = old balance × days before + new balance × days after; `FROM_NEXT_PERIOD`: current period unchanged | Banamex / BanCoppel / Scotiabank (daily) vs fixed-period contracts |
| `ADVANCE` (pago adelantado) | Covers the next installment totals (with IVA) in order, marks them `PAID_IN_ADVANCE`; principal and interest unchanged; settles on each due date | CONDUSEF art. 22, C16/2007 §2.2 |
| `PAYOFF` | `principal + accrued interest (lastDue → date) + IVA + unpaid charges + prepaymentFee`; remaining rows `CANCELLED`; plan `PAID_OFF` | BanCoppel wording, C16/2007 |
| Flat cost models | Prepayment reduces principal only; posted fee/add-on is not refunded when `flatCostRefundableOnPrepay = false` | Aplazo |

Each prepayment creates a schedule version with reason `PREPAYMENT`.

### 3.8 Import of a loan in progress

Inputs: original terms, `importedAsOf`, `importedInstallmentsPaid = k`, `importedPrincipal` (saldo insoluto on the lender statement), optional `importedCurrentPayment`.

1. Build the original schedule (version 1) for reference.
2. Rows 1…k become `IMPORTED` (no ledger rows, no allocations).
3. If `importedPrincipal` differs from the projected closing balance of row k (unknown past prepayments or rounding), re-project from `importedPrincipal`: with `importedCurrentPayment` → keep it and derive the count (reduce-term math); without it → keep the remaining count and derive the payment. This is version 2 (`IMPORT`).
4. Ledger: one `OPENING_IMPORT` row for `importedPrincipal` dated `importedAsOf` (no disbursement transaction).
5. KPIs (interest and IVA paid) use `importedPaidInterest/Iva` when given; otherwise they show "desde que registraste el préstamo".

### 3.9 Engine outputs used by the API

`ScheduleRow` (per installment), `AllocationLine` (per payment), `LedgerEntry` (desired system rows), `ScheduleVersionSnapshot`, `PlanSummary` (all §1.2 metrics), `PaymentQuote` (next installment, amount to be current, payoff today), `PrepaymentComparison` (both modes + advance), `SimulationResult` (rows, totals, CAT, EAR, warnings).

### 3.10 Test fixtures (converted to cents)

All from the research notes; assertions are exact cents.

| ID | Case | Expected (cents) | Source |
|---|---|---|---|
| A | 10,000,000, 36 monthly, 30%, IVA 16%, `PERIOD_RATE`, before IVA | payment 424,516; row 1 principal 174,516 / interest 250,000 / IVA 40,000; balance after 12 = 7,592,454; row 36 principal 414,145 / interest 10,354 / IVA 1,657; Σ interest 5,282,559, Σ IVA 845,209, total 16,127,768 | [interest](./research_notes/Funcionamiento%20préstamos%20México/interest_and_amortization.md) Example A |
| A2 | Same, fixed including IVA | payment 451,229 (last 451,246); Σ interest 5,382,983, Σ IVA 861,278, total 16,244,261 | Variant A2 |
| A3 | Same, German | principal 277,778; row 1 total 567,778; row 2 559,723; row 36 285,833; Σ 4,625,000 / 740,000 / 15,365,000 | Variant A3 |
| A4 | `ACTUAL_360` 31-day row on 10,000,000; 10-day stub | 258,333 + IVA 41,333; stub 83,333 + IVA 13,333, no principal | Variant A4 |
| A5 | Biweekly 72 payments (`r = 0.30/24`) | payment 211,450 | Variant A5 |
| B1–B4 | CAT of A: no fees / 2.75% fee deducted / + insurance 269,604 / fee financed (principal 10,275,000, payment 436,190) | 34.49%, 37.37%, 40.38%, 37.29%; payments with IVA (invalid CAT) 40.92% | [fees](./research_notes/Funcionamiento%20préstamos%20México/fees_insurance_and_cat.md) Example B |
| C | A + prepay 2,000,000 after #12 | baseline remaining interest 2,595,913 / IVA 415,346; `REDUCE_PAYMENT` payment 312,690 (last 313,905 incl. IVA), interest 1,912,101, IVA 305,937, saved 793,221; `REDUCE_TERM` 17 payments, last total 76,984, interest 1,276,487, IVA 204,238, saved 1,530,534 | [prepayments](./research_notes/Funcionamiento%20préstamos%20México/prepayments_and_late_payments.md) Example C |
| C-adv | Pago adelantado 849,032 on the same day | rows 13–14 `PAID_IN_ADVANCE`; interest 189,811 (+30,370) and 183,944 (+29,431) still charged; savings 0 | Example C |
| D1–D3 | 10 days late on #13 (moratorium 2×); fixed fee; partial 200,000 on #1 | moratorium 3,912 + IVA 626, total to settle 459,424; fee 67,000 + IVA 10,720; allocation IVA 40,000 / interest 160,000 / principal 0 | Example D |
| E | Summary after 12 on-time payments of A | capital pagado 2,407,546 (24.08%); interest paid 2,686,646; IVA paid 429,863 (sum of rows); total paid 5,524,055; cost to date 3,116,509 | [statements](./research_notes/Funcionamiento%20préstamos%20México/statements_and_user_info.md) Example E |
| K1 | Kueski quincenas: 100,000, 5 × 15 days, 0.19%/day (`annualRate` 0.684), `PERIOD_RATE`, including IVA | installment 22,027; row 1 interest 2,850 / IVA 456 / capital 18,721; total 110,133; EAR sin IVA 96.3% | [fintech](./research_notes/Funcionamiento%20préstamos%20México/fintech_and_bnpl.md) §1.6 A |
| K2 | Kueski pago único: 200,000, 30 days, 486% | interest 81,000, IVA 12,960, total 293,960 | §1.6 B |
| K3 | Kueski Pay 300,000, 6 quincenas, 6.04%/quincena + IVA | installment 62,952, total 377,713 | §1.6 C |
| AP | Aplazo 300,000, 5 quincenas, first at checkout, fee 15% / 8% + IVA | 70,440 × 5 = 352,200, EAR 645.6%; 65,568 × 5 = 327,840, EAR 197.3% | §2.4 |
| CP | Coppel personal loan 1,000,000, 12 months, add-on 45% | installment 120,833 (last 120,837), total 1,450,000, EAR 106.7% | §4 |
| BB | Baubap 50,000, 0.83%/day, 90 days, `ANNUAL_ON_ORIGINAL` | add-on interest 37,350 | §6 |
| R18 | `REAL_18A` on 10,000,000 at 2.5% / 30 days | Jun 2026 44,275; Sep 35,712; Nov 26,731 (vs 40,000 nominal) | [iva_on_interest](./research_notes/Funcionamiento%20préstamos%20México/iva_on_interest.md) |

Not fixtures: Kueski's published 1,101.87 (rounded marketing rate) and Compartamos' 109.3% CAT (unexplained gap).

## 4. Payment processing

### 4.1 Single source of truth (no drift)

| Layer | Owner | Rule |
|---|---|---|
| User inputs | User | PAYMENT transactions (with `debtPaymentMode`), plan terms, `RepaymentEvent`s, charges config |
| Derived state | Engine | Installments, allocations, versions, summary |
| Ledger | Engine + user | `Account.balance` = Σ ledger rows, as today. System rows (`debtEntryType` set) are rewritten by the replay diff; users cannot edit them |

Invariant checked in tests and by the backfill `--verify` flag: `account.balance = outstanding principal + billed unpaid charges (interest, IVA, fees, penalties) − unapplied credit`. `Loan.remaining` disappears; every API figure comes from the replay or the account.

**Write path** (`DebtLedgerService.sync(tx, planId, asOf)`), used by every write that touches a loan or line:

1. `SELECT id FROM accounts WHERE id = $accountId FOR UPDATE` (same lock every balance-moving write on that account takes, pattern of `credit-balance.service.ts`).
2. Load terms, charges, events and PAYMENT transactions of the plan (for a line: of all its plans).
3. `replay(..., asOf = now in the profile timezone)`.
4. Diff desired vs stored system rows → insert / update amount / delete, each with its `applyBalance` delta.
5. Replace installments, allocations; append new schedule versions; update `accruedThrough`, `status`, `firstDelinquencyDate`, `paidOffAt`; mirror `Loan.status`.

All inside the caller's `$transaction`. Cost is linear in installments + inputs (≤ a few hundred rows), well under the request budget.

### 4.2 Allocation waterfall

Default order (oldest installment first; within an installment):

1. Late fee IVA → late fee
2. Moratorium IVA → moratorium
3. Fees and insurance IVA → fees and insurance
4. Interest IVA → interest
5. Principal

Then, if money is left after everything exigible (billed and overdue) **and** the next unbilled installment, the excess follows `debtPaymentMode`:

| Mode | Excess goes to |
|---|---|
| `AUTO` (default) | Prepayment with the plan's `prepaymentDefault` (regulation: excess is prepayment unless the client signs the adelantado legend, C16/2007 §2.2) |
| `PREPAY_REDUCE_PAYMENT` / `PREPAY_REDUCE_TERM` | Prepayment with that effect |
| `ADVANCE` | Next installments as pago adelantado |
| `PAYOFF` | Settles everything; rejected with the exact quote if the amount is short |

A payment dated before the next due date covers that installment first (adelantado ≤ one installment needs no authorization), then the excess rule applies. `allocationOrder` is per plan; the UI exposes presets: **Estándar** (above, Banamex/BanCoppel/Scotiabank), **Kueski** (late fee → interest → IVA → principal, Kueski contract cl. 4), **Intereses primero** (Código de Comercio art. 364 fallback). Evidence: [prepayments](./research_notes/Funcionamiento%20préstamos%20México/prepayments_and_late_payments.md) Q6 "Application order".

### 4.3 Disbursement and opening fee

| Mode | Ledger rows on creation |
|---|---|
| `CASH_TO_ACCOUNT` | `TRANSFER` loan account → `disbursementAccountId` for the net amount received (`debtEntryType = DISBURSEMENT`) |
| `MERCHANT` (Kueski Pay, credit-line purchase, Elektra) | `EXPENSE` on the loan/line account for the purchase, with `categoryId` (counts as spending, like a card purchase) |
| `NONE` (mortgage, auto, refinance-free imports) | Opening row on the account, excluded from spending analytics like the account opening balance |
| Cash drawdown on a line | `TRANSFER` line account → DEBIT/CASH |

Opening fee (one `OPENING` charge):

| Timing | Principal | Rows |
|---|---|---|
| `UPFRONT_DEDUCTED` | = requested | Disbursement for `principal − fee − IVA` + `FEE` row `fee + IVA` on the loan account. The account ends at `principal` |
| `FINANCED` | = requested + fee (+ IVA if `ivaFinanced`) | Disbursement for `requested` + `FEE` row; account ends at `principal` |
| `UPFRONT_PAID` | = requested | Disbursement for `requested` + `EXPENSE` `fee + IVA` on `paidFromAccountId` (linked to the plan) |

The two first cases produce the same ledger shape; only the engine's principal differs. Flat costs (`FLAT_FEE_ON_PURCHASE`) are one `FLAT_COST` row at origination (sunk cost, the debt is the total to pay). `TRANSFER` today only validates the destination type, so a LOAN/CREDIT_LINE origin already works with `applyBalance` (liability origin increments debt).

### 4.4 Billing, late detection and penalties

- **Billing** = posting the installment's interest (+IVA), periodic fees and insurance as system EXPENSE rows (`INTEREST`, `FEE`, `INSURANCE`, linked to the installment, dated the nominal due date at local noon). It happens at the earlier of `effectiveDueDate` reached or the first money allocated to the installment, so early payments never push the balance below principal for long, and an on-time payer sees `balance = saldo insoluto` right after paying.
- **Lazy + cron (both)**: every read of a plan or line runs `sync` when `accruedThrough < today` (cheap check, the card catch-up pattern), and an hourly cron (`@Cron(EVERY_HOUR)`, same shape as `IncomeGenerationService`) runs `sync` for plans whose next `effectiveDueDate` or grace deadline passed in the profile timezone. Lazy keeps reads correct without the cron; the cron is needed for notifications, autopay and dashboard figures of users who do not open the loan. Per-plan failures are logged and do not stop the job.
- **Moratorium**: accrues daily at `moratoriumMultiplier × annualRate` (or `moratoriumAnnualRate`) / 360 on `moratoriumBase` from `effectiveDueDate + 1`. It is **displayed** as accrued to today and **posted** (`MORATORIUM` row + IVA) when a payment settles it and at each following due date, so the ledger gets one row per period instead of one per day. Ordinary interest keeps running on overdue principal (BanCoppel contract); interest is never charged on interest (Código de Comercio art. 363).
- **Late fees**: `FIXED_FEE`, `PCT_OF_INSTALLMENT` (Aplazo 40% after 7 days), `TIERED_FEE` (Kueski by unpaid capital), recurring `MONTHLY` (Coppel 2%), `FEE_THEN_MORATORIUM` (Banorte: fee from day 6 for 3 events, then moratorium). One event per missed installment, capped at `lateFeeMaxEvents`; the grace period counts `CALENDAR` or `BUSINESS` days. Rule "no fee and moratorium in the same period" is enforced by `lateMode` and surfaced as a warning if the lender figures show both (C22/2010 §4 d).
- **Consequences shown**: `daysPastDue`, `firstDelinquencyDate`, ≥ 90 days (or > 6 biweekly / > 13 weekly periods) → stage-3 warning, Buró drop date = first delinquency + 72 months (LRSIC art. 23). Missed payments never re-amortize the schedule; only a restructure does.
- **Acceleration**: user-recorded event (the lender declared the whole balance due): all principal becomes exigible; moratorium base switches to the whole balance when configured (Banamex, HSBC).

### 4.5 Partial payments

Allocated by the waterfall; the installment becomes `PARTIAL` before its due date and `OVERDUE` after it, with moratorium on the unpaid principal part. A later payment settles the oldest overdue items first (CNBV criterion B-6 ¶90, all bank orders reviewed). Fixture D3.

### 4.6 Editing, deleting and undoing

- Editing or deleting a PAYMENT into a loan or line (existing `PATCH/DELETE /transactions/:id`) triggers `sync`, which replays from scratch: later payments re-allocate, statuses and penalties change retroactively, charges are re-posted. The transactions service calls `DebtLedgerService.sync` at the same hook points where it calls the card payment apply/undo today (`transactions.service.ts` create ~L317, update ~L365–433, delete ~L570).
- `GET /loans/:id/payments/:transactionId/impact?action=delete` returns the before/after summary so web and mobile show "Esto cambiará…" before confirming.
- System rows are read-only (`assertUserManaged` extended to `debtEntryType`), like card fee rows.

### 4.7 Dating rules

| Rule | Why |
|---|---|
| PAYMENT into a LOAN / CREDIT_LINE cannot be dated after the end of today (profile timezone) | Same reasoning as `assertCardPaymentNotFuture`: lazy billing would apply money to installments before it existed. Future payments are "próximo pago" projections and reminders, not transactions |
| PAYMENT cannot be dated before the plan's disbursement date (or `importedAsOf`) | No debt existed |
| User EXPENSE / INCOME / TRANSFER originating on a LOAN account are rejected; on a CREDIT_LINE only through purchase and drawdown endpoints | The loan ledger must stay engine-controlled. Refunds on lines go through `POST /credit-lines/:id/purchases/:planId/refunds` |
| Autopay PAYMENTs are dated the `effectiveDueDate` at local noon | Matches income generation |

### 4.8 Restructure, refinance, payoff

| Operation | Model |
|---|---|
| Restructure (same lender) | `TERMS_CHANGE` event with reason `RESTRUCTURE`; optional `capitalizeOverdue` adds overdue interest + IVA to principal (flagged as an assumption in the UI, research gap). New version; loan stays `ACTIVE` |
| Step rates (BBVA Hipoteca Creciente) | `TERMS_CHANGE` events with reason `RATE_STEP`, created at loan creation from a rate table |
| Refinance (another loan pays it off) | New loan with `refinancesPlanId`; its disbursement is a PAYMENT from the new loan account to the old one (`debtPaymentMode = PAYOFF`; PAYMENT origin is not type-restricted today and a liability origin increments debt). Old plan `REFINANCED`, `Loan.refinancedByLoanId` set |
| Early payoff | PAYMENT with `PAYOFF`; `GET /loans/:id/quote?date=` gives the exact amount; after payoff the UI reminds the user the lender owes a finiquito within 10 business days (CONDUSEF arts. 20–21) |

### 4.9 Lender-reported figures

Pattern of `statement-reconciliation` (bank figures + computed snapshot + per-field differences), adapted:

- `PUT /loans/:id/installments/:number/lender-figures` stores a `LENDER_FIGURES` event (interest, IVA, fees, insurance, total, optional principal). The replay uses those values for that installment (source `LENDER`), keeps the computed values in the response as `computed*` with differences, and never recomputes them. `DELETE` reverts the event (undo).
- `POST /loans/:id/balance-sync` stores a `BALANCE_SYNC` (saldo insoluto on a date); the difference posts one `BALANCE_ADJUSTMENT` row and re-projects (the Infonavit VSM and "my bank says something else" path).
- After two or more lender-figure installments, the summary exposes `ivaRatioObserved` (Σ IVA / Σ interest). If it drifts from 0.16 and tracks inflation, the UI suggests `REAL_18A` ([iva_on_interest](./research_notes/Funcionamiento%20préstamos%20México/iva_on_interest.md) implication 4).
- The lender's stated payment goes in `fixedPaymentOverride` (Kueski's rounded amounts, bank tables that differ by cents).

### 4.10 Concurrency

Every write that changes a loan or line ledger (payment create/update/delete, charge sync, events, terms edits, purchases, cron, autopay, backfill) takes the account row lock first. The cron processes one plan per transaction and logs lock waits; the replay is idempotent, so a retried run produces the same rows.

## 5. Integrations

### 5.1 Transactions (`src/transactions/`)

| Change | Detail |
|---|---|
| PAYMENT hook | After `applyBalance`, when the destination is `LOAN` or `CREDIT_LINE`: set `repaymentPlanId` (loan: its plan; line: the requested plan or null = auto) and call `DebtLedgerService.sync`. Same on update (old and new destination) and delete |
| Validation | Destination types + `CREDIT_LINE`; dating rules §4.7; `debtPaymentMode` only on PAYMENTs into LOAN/CREDIT_LINE; reject user EXPENSE/INCOME/TRANSFER with a LOAN origin |
| Read-only rows | `assertUserManaged` rejects rows with `debtEntryType` ("generated by the loan engine") |
| Module wiring | `DebtLedgerService` lives in a new `RepaymentModule` that imports only Prisma; `TransactionsModule` imports it. `LoansModule` and `CreditLinesModule` import both. No cycle (TransactionsModule does not import LoansModule) |
| `isLiabilityType()` | One helper replaces the duplicated `LIABILITY_TYPES` arrays (§2.4) |

### 5.2 Accounts (`src/accounts/`)

| Issue today | Fix |
|---|---|
| `assertIdentityEditable` blocks name/color/icon on loan accounts, and `Loan` has no identity → a loan's name is uneditable | `Loan` gets identity (D5); `PATCH /loans/:id` syncs it to the account in one `$transaction`; the 400 message keeps pointing to the loan |
| Web/mobile create the LOAN account, then the loan, in two requests (non-atomic; a failure leaves an orphan LOAN account) | `POST /loans` and `POST /credit-lines` create account + entity + plan + disbursement rows in one `$transaction`. `POST /accounts` with `LOAN` / `CREDIT_LINE` stays accepted until the contract deploy, then returns 400 "usa /loans" |
| `DELETE /accounts/:id` and `PATCH /accounts/:id/activate` on a LOAN account leave the loan active (confirmed: `accounts.service.ts` `remove`/`activate` only touch the account) | For `LOAN` / `CREDIT_LINE` accounts both delegate to the loan/line service, which toggles entity + account together |
| `PATCH /accounts/:id` can set `balance` on any account | Rejected for `LOAN` / `CREDIT_LINE` (it would break the ledger invariant); the path is `POST /loans/:id/balance-sync` |
| Opening balance logic (`isLiability`) | Uses `isLiabilityType()` |

### 5.3 Dashboard and net worth

- `computeLoans` returns, per active loan: `id`, `accountId`, `name`, `color`, `icon`, `loanType`, `status`, `originalPrincipal`, `outstandingPrincipal`, `balance` (account), `progress`, `nextPayment` (`{ date, amount, installmentNumber, totalInstallments }`), `overdueAmount`, `daysPastDue`. Legacy fields `principal`, `remaining` (= account balance, no longer the drifting column) and `monthlyPayment` (= next installment total) stay until the contract deploy. `nextPaymentDue` stops being always `null`.
- `creditOverview.creditLines`: `id`, `name`, `limit`, `used`, `available`, `nextPayment`, `overdueAmount`.
- New `debtPayments`: the next 5 installments across loans and lines (cards keep their own block).
- Net worth needs no formula change (account balances are now accurate); `CREDIT_LINE` counts as a liability through `isLiabilityType()`.
- Dashboard reads trigger the lazy `sync` only for plans with `accruedThrough < today`.

### 5.4 Budgets and categories

- Charge rows (`INTEREST`, `MORATORIUM`, `LATE_FEE`, `FEE`, `INSURANCE`, `FLAT_COST`) are EXPENSEs with `categoryId = plan.chargeCategoryId`. Null by default, so budgets (category-based) ignore them; a user who wants "costo de deuda" in a budget picks a category on the loan.
- PAYMENTs never count as spending (unchanged). Merchant disbursements count under their purchase category (like card purchases). `NONE` and `OPENING_IMPORT` rows are excluded like the account opening balance.

### 5.5 Banks (`src/banks/`)

`GET /banks/:id/loans` reads `loan.remaining` (drifts; the spec already notes "the account balance is the source of truth") and the raw `interestRate`. Rewrite it on the plan summary: `name`, `outstandingPrincipal`, `balance`, `annualRate`, `progress`, `nextPayment`, `status`. Add `GET /banks/:id/credit-lines`. Bank KPIs that sum debt use account balances (already correct once the ledger is).

### 5.6 Recurring expenses and autopay

- `RecurringExpense.accountId` can no longer be a `LOAN` or `CREDIT_LINE` account (an EXPENSE there increments the debt; a loan installment is not a subscription). The backfill report lists existing ones so the user can recreate them as autopay.
- **Autopay** (`autopayAccountId` on the plan, opt-in): the hourly cron creates the PAYMENT for the installment total on its `effectiveDueDate` (local noon) from that DEBIT/CASH account, through the normal transactions path. Covers domiciliación and payroll deduction (descuento vía nómina). Cursor = installment status; an already-paid installment creates nothing. Insufficient balance does not block (Savy records, it does not move money).

### 5.7 Notifications

Emitted by `sync` as domain events through a `DebtNotificationPort` interface. If the notifications epic (SAVY-73) has not shipped, the port's default implementation only logs. Ids follow the SAVY-73 catalog style (`{module}.{event}`, snake_case, like `card.payment_due`); payment due and overdue cannot be turned off, like cards; channels mirror the card equivalents (B = in-app inbox, P = push, E = email); dedup key `{planId}:{installment}:{event}` as Novu `transactionId`; one toggle per notification in Profile settings.

| Id | When | Channels |
|---|---|---|
| `loan.payment_due` | 3 days before and on `effectiveDueDate`, if not paid | B·P·E |
| `loan.payment_overdue` | Day after `effectiveDueDate` + grace | B·P |
| `loan.late_fee_charged` | A late fee or moratorium row is posted | B·P |
| `loan.delinquency_90` | `daysPastDue` reaches 90 | B·P·E |
| `loan.paid_off` | Plan becomes `PAID_OFF` (includes the finiquito reminder) | B·P·E |
| `loan.prepayment_applied` | A prepayment creates a version (shows savings) | B |
| `loan.autopay_registered` | Autopay created a PAYMENT | B·P |
| `credit_line.payment_due` | Same rule, grouped per day across purchases | B·P·E |
| `credit_line.payment_overdue` | Same rule | B·P |
| `credit_line.high_usage` | `used ≥ 90%` of the limit (same threshold as cards) | B·P |

### 5.8 Income sources

`debtToIncomeRatio` = Σ monthly-equivalent installment of active plans / Σ monthly-equivalent amount of active income sources. Monthly factors: weekly × 52/12, 14-day × 26/12, semimonthly × 2, monthly × 1, single = 0 (shown apart); income `WEEKLY` × 52/12, `BIWEEKLY` (two paydays a month) × 2, `MONTHLY` × 1. Returned in `GET /loans/summary` and in simulations ("con este préstamo tus pagos serían el 34% de tus ingresos"). Thresholds in §12 Q4.

### 5.9 UDI feed (only for `REAL_18A`)

`UdiFeedService` (daily cron) fetches Banxico SIE series SP68257 with env `BANXICO_SIE_TOKEN` into `udi_values` (initial load from 2020). Without the token, creating or switching a plan to `REAL_18A` returns 400 ("El modo IVA real no está disponible"). Add the variable to `.env.example` and AGENTS.md's environment table.

## 6. API contract

Conventions (all endpoints): `/api` prefix, Bearer auth, `{ success, data, message? }` envelope, every DTO field with `@ApiProperty` (example + description), every endpoint with `@ApiOperation` and the `ApiSuccessResponse` / `ApiArraySuccessResponse` / `ApiErrorResponse` decorators. **Money = integer cents (`number`)**, **rates = decimals** (`0.165`), **schedule dates = `YYYY-MM-DD`** local dates, instants = ISO strings. Ownership is always resolved through `account.profileId` of the current user; a foreign id is a 404. Writes that re-project accept `?dryRun=true` and return the same body without persisting (rolled back `$transaction`).

### 6.1 Loans (`LoansController`, tag `loans`)

| Method | Path | Request | Response | Errors |
|---|---|---|---|---|
| GET | `/loans` | Query: `isActive` (default **true**, fixes "returns inactive"), `status`, `loanType`, `bankId`, `sortBy` (`createdAt`, `name`, `outstandingPrincipal`, `nextDueDate`), `order` | `LoanListItem[]` | 401 |
| GET | `/loans/summary` | — | `LoansSummary` (counts, Σ outstanding, Σ balance, monthly-equivalent payments, overdue count and amount, next payment, `debtToIncomeRatio`, interest + IVA paid this year) | 401 |
| GET | `/loans/defaults` | — | Term defaults per `loanType` (§2.5) and the late-policy presets (`BBVA_LIKE`, `BANORTE_LIKE`, `BANAMEX_LIKE`, `FIXED_FEE`, `KUESKI`, `APLAZO`) | 401 |
| GET | `/loans/:id` | — | `LoanDetail` | 404 |
| POST | `/loans` | `CreateLoanDto` | 201 `LoanDetail` | 400 invalid combination, inactive/foreign/wrong-type accounts, `REAL_18A` without UDI feed, import figures inconsistent · 404 bank, account, category |
| PATCH | `/loans/:id` | `UpdateLoanDto`: `name`, `color`, `icon`, `bankId`, `lenderName`, `loanType`, `chargeCategoryId`, `autopayAccountId`, `allocationOrder`, late policy, `prepaymentDefault`, `reportedCat` | `LoanDetail` | 400 economic terms sent here ("usa /terms-changes") · 404 |
| POST | `/loans/:id/terms-changes` | `TermsChangeDto` (`effectiveDate` or `fromInstallment`, `reason`, any of `annualRate`, `termPeriods`, `fixedPaymentOverride`, `paymentFrequency`, `scheduleAnchor`, `dueDay`, `capitalizeOverdue`) | `LoanDetail` + `versionCreated` | 400 · 404 |
| DELETE | `/loans/:id/events/:eventId` | — | `LoanDetail` (event reverted, replayed) | 404 |
| GET | `/loans/:id/events` | — | `RepaymentEvent[]` | 404 |
| GET | `/loans/:id/schedule` | Query: `version` (`current` default, `original`, number) | `ScheduleRow[]` + `totals` | 404 |
| GET | `/loans/:id/versions` | — | `ScheduleVersionSummary[]` (reason, date, payment, count, totals, savings vs previous) | 404 |
| GET | `/loans/:id/payments` | Query: `page`, `perPage` | `LoanPayment[]` (transaction + allocations + mode) | 404 |
| GET | `/loans/:id/payments/:transactionId/impact` | Query: `action` (`delete`, `update`), `amount?`, `date?` | `ImpactPreview` (summary before/after, rows that change status) | 404 |
| GET | `/loans/:id/quote` | Query: `date?` (today by default; not after today + 60 days) | `PaymentQuote` | 400 · 404 |
| POST | `/loans/:id/prepayment-preview` | `{ amount, date }` | `PrepaymentComparison` | 400 amount ≤ 0, overdue warning · 404 |
| PUT | `/loans/:id/installments/:number/lender-figures` | `LenderFiguresDto` (`interest`, `iva`, `fees?`, `insurance?`, `total`, `principal?`, `notes?`) | `ScheduleRow` with `computed*` and `differences` | 400 total ≠ parts · 404 |
| DELETE | `/loans/:id/installments/:number/lender-figures` | — | `ScheduleRow` | 404 |
| POST | `/loans/:id/balance-sync` | `{ date, outstandingPrincipal, notes? }` | `LoanDetail` + `adjustment` | 400 future date · 404 |
| POST / DELETE | `/loans/:id/acceleration` | `{ date }` / — | `LoanDetail` | 404 |
| DELETE | `/loans/:id` | — | `{ message: "Loan deactivated" }` (loan + account; semantics unchanged so old clients keep working) | 404 |
| PATCH | `/loans/:id/activate` | — | `LoanDetail` | 404 |
| DELETE | `/loans/:id/permanent` | — | `{ message }` (cascade) | 404 |
| POST | `/loans/simulations` | `SimulationDto` (`amount` + `LoanTermsDto` + `charges[]` + `includeIncomeRatio?`) | `SimulationResult` | 400 |
| POST | `/loans/simulations/compare` | `{ scenarios: SimulationDto[] }` (2–4, each with a `label`) | `{ results: SimulationResult[], cheapestByTotal, lowestCat, lowestPayment }` | 400 |

Payments are **not** a loans endpoint: they stay `POST/PATCH/DELETE /transactions` (type `PAYMENT`, `destinationAccountId` = loan account) with two new optional fields, `debtPaymentMode` and `repaymentPlanId`. One ledger path for every client.

### 6.2 Credit lines (`CreditLinesController`, tag `credit-lines`)

| Method | Path | Request | Response | Errors |
|---|---|---|---|---|
| GET | `/credit-lines` | Query: `isActive` (default true), `sortBy`, `order` | `CreditLineListItem[]` (limit, used, available, next payment) | 401 |
| GET | `/credit-lines/:id` | — | `CreditLineDetail` | 404 |
| POST | `/credit-lines` | `CreateCreditLineDto` (identity, `bankId?`, `lenderName?`, `creditLimit`, `releaseRule`, `limitIncludesFee`, `lateInstallmentBlocksRelease`, `statementDay?`, `defaultTerms`, optional `importedPurchases[]` with the §3.8 import block) | 201 `CreditLineDetail` | 400 · 404 |
| PATCH | `/credit-lines/:id` | Identity, limit, rules, `defaultTerms` | `CreditLineDetail` | 400 · 404 |
| GET | `/credit-lines/:id/upcoming` | Query: `from?`, `to?` | Installments of every active purchase merged by date | 404 |
| GET | `/credit-lines/:id/purchases` | Query: `status` | `PurchaseListItem[]` | 404 |
| POST | `/credit-lines/:id/purchases` | `CreatePurchaseDto` (`description`, `merchant?`, `drawdownType`, `amount`, `date`, `categoryId?` (purchase), `destinationAccountId?` (cash), terms overrides, `initialPayment?: { accountId }` for first installment at checkout) | 201 `PurchaseDetail` (+ `overLimit` flag) | 400 · 404 |
| GET | `/credit-lines/:id/purchases/:planId` | — | `PurchaseDetail` (schedule, payments, summary) | 404 |
| PATCH | `/credit-lines/:id/purchases/:planId` | `description`, `merchant`, `categoryId` | `PurchaseDetail` | 404 |
| POST | `/credit-lines/:id/purchases/:planId/terms-changes` | `TermsChangeDto` | `PurchaseDetail` | 400 · 404 |
| POST | `/credit-lines/:id/purchases/:planId/refunds` | `{ amount, date, refundFlatCost? }` | `PurchaseDetail` (full refund → `CANCELLED`) | 400 amount > purchase · 404 |
| DELETE | `/credit-lines/:id/purchases/:planId` | — | `{ message }` | 400 purchase has payments ("registra un reembolso") · 404 |
| POST | `/credit-lines/:id/purchases/:planId/prepayment-preview` | `{ amount, date }` | `PrepaymentComparison` | 400 · 404 |
| PUT / DELETE | `/credit-lines/:id/purchases/:planId/installments/:number/lender-figures` | Same as loans | `ScheduleRow` | 404 |
| GET | `/credit-lines/:id/quote` | Query: `date?` | Per-purchase and total quotes | 404 |
| DELETE · PATCH · DELETE | `/credit-lines/:id` · `/:id/activate` · `/:id/permanent` | — | Same semantics as loans | 400 deactivating a line with unpaid purchases · 404 |

### 6.3 Other contract changes

| Endpoint | Change |
|---|---|
| `POST/PATCH /transactions` | `debtPaymentMode?`, `repaymentPlanId?`; validation §4.7; response adds `debtEntryType`, `ivaAmount`, `repaymentPlanId` |
| `GET /accounts/:id/transactions` | Same new fields, so account screens label system rows |
| `PATCH /accounts/:id` | 400 on `balance` for LOAN / CREDIT_LINE |
| `POST /accounts` | `CREDIT_LINE` accepted in the enum; LOAN / CREDIT_LINE rejected after the contract deploy |
| `DELETE /accounts/:id`, `PATCH /accounts/:id/activate` | Delegate for LOAN / CREDIT_LINE (§5.2) |
| `GET /dashboard` | §5.3 |
| `GET /banks/:id/loans`, new `GET /banks/:id/credit-lines` | §5.5 |

### 6.4 Key shapes

```ts
// Shared by create, simulate and purchases
interface LoanTermsDto {
  requestedAmount: number;               // cents
  disbursementDate: string;              // YYYY-MM-DD
  paymentFrequency: "WEEKLY" | "BIWEEKLY" | "SEMIMONTHLY" | "MONTHLY" | "SINGLE";
  scheduleAnchor: "EVERY_N_DAYS" | "CALENDAR_15_EOM" | "CALENDAR_15_30" | "DAY_OF_MONTH" | "SAME_DAY_AS_DISBURSEMENT";
  dueDay?: number;
  firstPaymentDate?: string;             // default computed from the anchor
  firstPaymentAtOrigination?: boolean;
  downPayment?: number;
  termPeriods: number;
  costModel: "RATE_ON_BALANCE" | "FLAT_FEE_ON_PURCHASE" | "FLAT_ADD_ON" | "ZERO_INTEREST";
  annualRate?: number;                   // 0.30
  flatRate?: number; flatRateBasis?: "TERM_TOTAL" | "ANNUAL_ON_ORIGINAL";
  dayCountBasis?: "ACTUAL_360" | "PERIOD_RATE";
  amortizationMethod?: "FRENCH" | "GERMAN";
  paymentBasis?: "FIXED_BEFORE_IVA" | "FIXED_INCLUDING_IVA";
  stubMode?: "INTEREST_ONLY_FIRST" | "EXTENDED_FIRST";
  fixedPaymentOverride?: number;
  ivaMode?: "NOMINAL" | "REAL_18A"; ivaRate?: number; ivaOnInterest?: boolean; ivaOnFees?: boolean;
  latePolicy?: LatePolicyDto; prepaymentDefault?: "REDUCE_PAYMENT" | "REDUCE_TERM";
  prepaymentFeeRate?: number; midPeriodInterest?: "DAILY" | "FROM_NEXT_PERIOD";
}

interface ScheduleRow {
  number: number; dueDate: string; effectiveDueDate: string; days: number;
  openingPrincipal: number; principal: number; interest: number; interestIva: number;
  fees: number; feesIva: number; insurance: number; total: number; closingPrincipal: number;
  status: "SCHEDULED" | "DUE" | "PAID" | "PARTIAL" | "OVERDUE" | "PAID_IN_ADVANCE" | "IMPORTED" | "CANCELLED";
  source: "ENGINE" | "LENDER" | "IMPORTED"; estimated: boolean;
  paid: { principal: number; interest: number; iva: number; fees: number; penalties: number; date: string | null };
  penalties: { moratorium: number; moratoriumIva: number; lateFee: number; lateFeeIva: number };
  daysPastDue: number;
  computed?: { interest: number; iva: number; total: number }; // when source = LENDER
}

interface PaymentQuote {
  date: string;
  nextInstallment: { number: number; dueDate: string; amount: number } | null;
  toBeCurrent: number;                   // overdue + penalties to date
  payoff: { principal: number; accruedInterest: number; iva: number; charges: number; prepaymentFee: number; total: number };
}

interface PrepaymentComparison {
  baseline: { remainingInstallments: number; payment: number; interest: number; iva: number; endDate: string };
  reducePayment: { payment: number; lastPayment: number; interest: number; iva: number; savings: number };
  reduceTerm: { remainingInstallments: number; lastPayment: number; endDate: string; interest: number; iva: number; savings: number };
  advance: { installmentsCovered: number; savings: 0 };
  warnings: ("OVERDUE_INSTALLMENTS" | "BELOW_ONE_INSTALLMENT" | "PREPAYMENT_FEE")[];
}

interface SimulationResult {
  label?: string; payment: number; rows: ScheduleRow[];
  totals: { interest: number; iva: number; fees: number; insurance: number; totalWithIva: number; totalWithoutIva: number };
  netReceived: number; cat: number; effectiveAnnualCostWithIva: number;
  debtToIncomeRatio?: number; warnings: string[];
}
```

## 7. savy-web

Follows savy-web AGENTS.md: one component per kebab-case folder, named exports, list pages as layout-only `index.tsx` + header/kpis/filters/list, controllers in `src/storage/`, query keys as string constants in `src/content/services/`, Zod schemas in `src/schemas/{domain}/`, modal forms with parent / form / submit split, stories for every `src/components/**` component, tests in `test/`. Reference implementation: the credits module (`src/screens/app/credits/**`, `src/components/credit-cards/pay-credit-card`, `edit-credit-card`). Charts: recharts through `src/components/ui/chart`.

### 7.1 Routes and navigation

| Route (`ROUTES.APP`) | Screen | Notes |
|---|---|---|
| `LOANS.ROOT` `/app/loans` | `Loans` list | Replaces the "Próximamente" placeholder |
| `LOANS.DETAIL` `/app/loans/:loan_id` | `LoanDetail` | Constant exists; **register it** in `src/app/router/index.tsx` (today it 404s, and `accountDetailRoutes.LOAN` already points to it) |
| `LOANS.SIMULATOR` `/app/loans/simulator` (new) | `LoanSimulator` | Also reachable from the credit lines header |
| `CREDIT_LINES.ROOT` `/app/credit-lines` (new) | `CreditLines` list | |
| `CREDIT_LINES.DETAIL` `/app/credit-lines/:credit_line_id` (new) | `CreditLineDetail` | Purchases open in a sheet (no route) |

Sidebar group "Compromisos" (`src/content/app/menuItems.ts`): Créditos, Préstamos, **Líneas de crédito** (new). `accountDetailRoutes` gets `CREDIT_LINE` → `/app/credit-lines/:credit_line_id` (`byAccountId: true`).

### 7.2 Screens

| Screen | Components (`src/screens/app/...`) | Content |
|---|---|---|
| `loans/` | `loans-header` (title, "Nuevo préstamo", "Simulador"), `loans-kpis` (Saldo total, Pago mensual equivalente, Próximo pago, % de tus ingresos), `loans-filters` (search, status `FilterSelect`, type `FilterSelect`, active `FilterToggle`), `loans-list` (+ skeleton, empty, error) with `loan-list-item` (name, lender, progress bar, saldo insoluto, next payment, overdue badge) | Data: `useQueryLoans(filters)`, `useQueryLoansSummary` |
| `loans/loan-detail/` | `loan-detail-header` (identity, status badge, actions: Pagar, Adelantar pago, Editar, more menu), `loan-summary` (§1.2 metrics as `SummaryCard`/`KpiCard`; `StatusCallout` when overdue or ≥ 90 days), `loan-balance-chart` (line: projected balance of version 1 vs current vs actual), `loan-schedule` (`AppTable`: No., fecha, capital, interés, IVA, comisiones, total, saldo, estado; toggle "Proyectado / Original / Versión N"; row action "Cifras del banco"), `loan-payments` (payments with allocation breakdown, edit/delete with impact preview), `loan-versions` (timeline with savings), `loan-terms` (read-only terms card + "Reestructurar / corregir condiciones"), `loan-danger-zone` (`DangerZone`: archivar, eliminar definitivamente) | Data: `useQueryLoan`, `useQueryLoanSchedule`, `useQueryLoanPayments`, `useQueryLoanVersions` |
| `loans/loan-simulator/` | `simulator-form` (amount, frequency, term, cost model, rate / fee, advanced accordion: day count, method, basis, IVA, fees, insurance, first payment at checkout), `simulator-result` (payment, totals, CAT sin IVA with legend, costo efectivo con IVA, % de ingresos, table), `simulator-compare` (up to 4 scenario columns, highlights cheapest), "Registrar como préstamo" (opens create with values) | Data: `useSimulateLoan`, `useCompareLoans` (mutations, no cache) |
| `credit-lines/` | header, kpis (Límite total, Usado, Disponible, Pagos de esta quincena), filters, list with `credit-line-list-item` (usage bar) | |
| `credit-lines/credit-line-detail/` | header, `credit-line-usage` (limit / used / available, release rule explained), `credit-line-upcoming` (merged installments by date), `credit-line-purchases` (list; row opens `purchase-detail-sheet` with schedule, payments, refund, prepay), danger zone | |

### 7.3 Entity components (`src/components/loans/`, `src/components/credit-lines/`)

| Component | Purpose |
|---|---|
| `create-loan` (dialog, steps: Tipo → Condiciones → Desembolso y comisiones → ¿Ya lo estás pagando? (import) → Resumen with projected table) | Replaces `create-account/.../loan-fields`; calls atomic `POST /loans`. Picking "Préstamo" in create-account opens this dialog instead |
| `edit-loan` | Identity and non-economic settings |
| `pay-loan` | PAYMENT via `POST /transactions` with quote prefill ("Pago del periodo", "Ponerme al corriente", "Liquidar") and mode selector |
| `prepay-loan` | Amount + date → `PrepaymentComparison` cards (reduce payment / reduce term / adelantado), then PAYMENT with the chosen mode |
| `loan-lender-figures` | Per-installment bank figures with differences |
| `loan-balance-sync`, `loan-terms-change` | Forms with `dryRun` preview before saving |
| `loan-status-badge`, `loan-progress` | Shared display |
| `create-credit-line`, `edit-credit-line`, `create-credit-line-purchase` (with "primer pago al comprar"), `refund-credit-line-purchase`, `pay-credit-line` | Line flows |

Design-system additions (entity-agnostic): none required; `AppTable`, `KpiCard`, `SummaryCard`, `ProgressBar`, `StatusCallout`, `DangerZone`, `FormSheet`, `FormDatePicker`, `FormSelect`, `FormSwitch` cover the screens.

### 7.4 Services, hooks, query keys

- `src/services/loans/` (rewrite `index.ts` + `loans.d.ts`): `getLoans`, `getLoansSummary`, `getLoan`, `createLoan`, `updateLoan`, `deleteLoan`, `activateLoan`, `deleteLoanPermanent`, `getLoanSchedule`, `getLoanVersions`, `getLoanPayments`, `getLoanPaymentImpact`, `getLoanQuote`, `getLoanPrepaymentPreview`, `createLoanTermsChange`, `revertLoanEvent`, `getLoanEvents`, `putLoanLenderFigures`, `deleteLoanLenderFigures`, `createLoanBalanceSync`, `setLoanAcceleration`, `simulateLoan`, `compareLoans`.
- `src/services/credit-lines/`: same shape for lines and purchases.
- `src/services/transactions`: `debtPaymentMode`, `repaymentPlanId`, `debtEntryType`, `ivaAmount`.
- Query keys: `loanKeys = { loans, loansSummary, loanDefaults, loan, loanSchedule, loanVersions, loanPayments, loanQuote, loanEvents }`; `creditLineKeys = { creditLines, creditLine, creditLineUpcoming, creditLinePurchases, creditLinePurchase, creditLineQuote }`.

**Invalidation matrix** (today `useUpdateLoan` only invalidates `loans`):

| Mutation | loan* keys of that loan | loans + summary | creditLine* | accounts | transactions | dashboard | banks (`bankLoans`, `bankCreditLines`) |
|---|---|---|---|---|---|---|---|
| Create / delete / activate loan | ✓ | ✓ | | ✓ | ✓ | ✓ | ✓ |
| Update loan (identity) | ✓ | ✓ | | ✓ | | ✓ | ✓ |
| Terms change, balance sync, lender figures, acceleration, revert event | ✓ | ✓ | | ✓ | ✓ | ✓ | ✓ |
| PAYMENT create / edit / delete into a loan or line | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Credit line or purchase create / edit / refund / delete | | | ✓ | ✓ | ✓ | ✓ | ✓ |

The transaction hooks (`useCreateTransaction`, `useUpdateTransaction`, `useDeleteTransaction`) add the loan and credit-line namespaces when the destination or origin is a LOAN / CREDIT_LINE account.

### 7.5 Schemas (`src/schemas/loans/`, `src/schemas/credit-lines/`)

`createLoanSchema` (per step: `loanTypeStepSchema`, `loanTermsStepSchema`, `loanDisbursementStepSchema`, `loanImportStepSchema`), `updateLoanSchema`, `loanPaymentSchema`, `prepaymentSchema`, `lenderFiguresSchema`, `balanceSyncSchema`, `termsChangeSchema`, `simulatorSchema`, `createCreditLineSchema`, `updateCreditLineSchema`, `createPurchaseSchema`, `refundPurchaseSchema`. Money fields are cents (`parseCurrencyToCents`), rates are typed as percent and converted with `percentToRate`; `.optional()` over `.nullable()`. Form default values live in `src/content/loans/`; the per-`loanType` term defaults (§2.5) come from `GET /loans/defaults` (cached with `staleTime: Infinity`) so web and mobile never duplicate them.

### 7.6 Copy (es-MX)

| Concept | Label |
|---|---|
| Unpaid principal | Saldo insoluto |
| Installment | Pago / Mensualidad / Quincena (by frequency) — "Pago 13 de 36" |
| Prepayment, reduce payment / term | Pago anticipado · "Bajar el pago" / "Terminar antes" |
| Payment in advance | Pago adelantado ("cubre tus próximos pagos; no reduce intereses") |
| Moratorium interest / late fee | Intereses moratorios / Penalización por pago tardío |
| CAT | "CAT 34.5% sin IVA. Para fines informativos y de comparación" |
| Effective cost | Costo efectivo anual con IVA |
| Lender figures | Cifras del banco |
| Payoff | Liquidar préstamo · "Pide tu carta finiquito: el banco tiene 10 días hábiles" |
| Credit line | Línea de crédito · Límite · Usado · Disponible |
| 90-day warning | "Tu préstamo lleva 90 días de atraso: el banco ya lo considera vencido" |

### 7.7 Existing bugs fixed here

| Bug | Fix |
|---|---|
| `/app/loans/:loan_id` not registered (404), yet linked from accounts | Register `LOANS.DETAIL` |
| `bank-detail-loans` renders `{loan.interestRate}%` ("0.165%") and navigates to `/app/accounts/:accountId` | `formatPercent(annualRate, 2)`; navigate to `LOANS.DETAIL`; show name, saldo insoluto, next payment |
| Loan created inside create-account (`loan-fields`, `buildLoanPayload`, user-typed `monthlyPayment`, two requests) | Remove `loan-fields` and `buildLoanPayload`; LOAN type opens `create-loan`; payment is computed by the API |
| Loan hooks invalidate too little | §7.4 matrix |
| `/app/loans` placeholder | §7.2 |

## 8. Savy-mobile

Follows Savy-mobile AGENTS.md: `src/app/` holds thin route files only; screens in `src/screens/` mirror web; URLs are the web `ROUTES` (+ `ROUTES.MOBILE` for mobile-only sheets); shared layer (`services`, `hooks`, `schemas`, `types`, `storage`, `utils`, `content`) is **copied from savy-web** with the documented adaptations; money through the `Amount` primitive (cents, U+2212 minus); no invented colors or spacing.

**No designs exist** for loans or credit lines (`docs/design/screens/SCREENS.md` only has the illustrative "Qué debo / Qué me deben" screen, out of scope). Screens are composed from `docs/design/design-system/COMPONENTS.md` components and the reference screens below; a design review task precedes implementation.

### 8.1 Routes

| Route file | Screen | Presentation |
|---|---|---|
| `app/(tabs)/(home,transactions,plans,more)/loans/index.tsx` (replaces `loans.tsx`) | `Loans` | Stack, keeps TabBar |
| `…/loans/[loan_id].tsx` | `LoanDetail` | Stack |
| `…/loans/simulator.tsx` | `LoanSimulator` | Stack |
| `…/credit-lines/index.tsx`, `…/credit-lines/[credit_line_id].tsx` | `CreditLines`, `CreditLineDetail` | Stack |
| `app/loans/new.tsx` | `LoanNew` wizard | Stack above tabs (like `accounts/new`) |
| `app/credit-lines/new.tsx` | `CreditLineNew` | Stack above tabs |
| `app/loans/[loan_id]/pay.tsx`, `prepay.tsx`, `lender-figures.tsx`, `edit.tsx` | Sheets | `presentation: "formSheet"` in `app/_layout.tsx` (pattern of `transactions/new`, `payments/new`) |
| `app/credit-lines/[credit_line_id]/purchase-new.tsx`, `purchases/[plan_id].tsx`, `pay.tsx` | Sheets | formSheet |

`ROUTES.APP.CREDIT_LINES` and `LOANS.SIMULATOR` come from the web constants; the sheet paths go in `ROUTES.MOBILE`. Más › Finanzas (`src/content/more/moreMenu.ts`): add **Líneas de crédito** (`countKey: "creditLines"`) after Préstamos.

### 8.2 Screens and reference implementations

| Screen | Built from | Reference |
|---|---|---|
| `Loans` | `stats` / `stat-tile` KPIs, `list-group` + `list-row` per loan with `progress-bar`, `segmented` (Activos / Liquidados / Archivados), empty state | `credits` list pattern, `goals` list |
| `LoanDetail` | Header with `ring` (% pagado), `progress-summary`, next-payment card with "Pagar" `quick-action`, schedule as `list-group` rows grouped by status (Próximos / Pagados / Atrasados) with a row sheet showing the full breakdown, balance chart, payments list (`swipeable-row` edit/delete with impact alert), danger zone | `goals/goals-detail`, `payments/payment-detail` |
| `LoanNew` wizard | One step per screen: tipo (`choice-chips`), monto (`large-amount-field`), plazo + frecuencia (`choice-buttons`, `day-grid-picker` for due day), tasa (`percent-field`), desembolso (`select-sheet` of accounts), comisiones, "¿Ya lo estás pagando?" (import), resumen with projected payment | `accounts/create-account-wizard` (its `step-loan` is removed; choosing "Préstamo" there navigates to `loans/new`) |
| Pay / prepay sheets | `amount-field`, `select-field` (origin account), mode `segmented`; prepay shows the two savings cards | `payments/payment-new` |
| `LoanSimulator` | Same inputs as the wizard + compare (two scenarios side by side on phones, up to 4 in a horizontal pager) | — |
| `CreditLines`, `CreditLineDetail` | `ratio-bar` for used / available, upcoming installments list, purchases `list-group` | `credits` |

**Charts**: mobile has no chart library; `donut-chart`, `gauge` and `ring` are custom `react-native-svg`. Add one entity-agnostic `line-chart` pattern (`src/components/design-system/patterns/data-display/line-chart/`) for the balance curve (projected vs actual), specified in the design review.

### 8.3 Shared layer

Copy from savy-web after web merges: `src/services/loans`, `src/services/credit-lines`, `src/hooks/loans/*`, `src/hooks/credit-lines/*`, `src/schemas/loans/*`, `src/schemas/credit-lines/*`, `src/content/services/loans.ts` (+ `creditLines.ts`), `src/content/loans/*`, transaction type changes, invalidation additions in transaction hooks. Run `diff -rq ../savy-web/src/services src/services` and the adaptations list (toast, router, env).

### 8.4 Existing bugs fixed here

| Bug | Fix |
|---|---|
| `bank-detail-loans` shows `Tasa ${loan.interestRate}%` ("Tasa 0.165%") | `formatPercent` (copied from web) |
| Loans and credit-line screens are placeholders | §8.2 |
| Wizard `step-loan` user-typed monthly payment + two-step create | Removed; atomic `POST /loans` |
| Deactivating a LOAN account from the accounts screen leaves the loan active | Fixed in core (§5.2); mobile only invalidates loan keys |
| Dashboard ignores loans | Dashboard "Compromisos" card uses `creditOverview.loans` / `creditLines` and `debtPayments` |

## 9. Cross-cutting concerns

### 9.1 Module layout (core)

| Module | Path | Contents |
|---|---|---|
| Finance library | `src/common/finance/` | Pure engine (§3.1) |
| `RepaymentModule` | `src/repayment/` | `DebtLedgerService` (sync + ledger diff), `RepaymentQueryService` (summaries, quotes), `RepaymentCronService` (hourly), `UdiFeedService` (daily), `DebtNotificationPort` |
| `LoansModule` | `src/loans/` (rewritten) | Controller, service, DTOs, defaults |
| `CreditLinesModule` | `src/credit-lines/` | Controller, service, purchases, DTOs |

NestJS route order: `/loans/defaults`, `/loans/summary` and `/loans/simulations*` are declared before `/loans/:id`.

### 9.2 Ownership and validation

- Every lookup goes through `account.profileId` (loan → account, line → account, plan → loan/line → account). Foreign or missing ids are 404.
- Referenced accounts must belong to the user and be active: `disbursementAccountId`, `autopayAccountId`, `paidFromAccountId` (DEBIT/CASH), `accountId` when attaching (LOAN without a loan). `chargeCategoryId` must be an EXPENSE category of the user; `categoryId` of a purchase too.
- New money DTO fields use `@IsInt()` + `@Min(0)` (cents), rates `@IsNumber()` with bounds (`annualRate` 0–100, i.e. 10,000%).
- Fixes of today's loose rules: create rejects inactive accounts; `PATCH` cannot set balances or economic terms directly.

### 9.3 Time

All due dates, billing, lateness, quotes and cron decisions use the profile's IANA timezone (`resolveTimeZone`) and `LocalDate`. System rows are dated at local noon of their day. The cron runs hourly and handles each plan when its `nextActionAt` (new indexed column, set by `sync`: the earliest upcoming due date, grace deadline, reminder or autopay instant) has passed.

### 9.4 Consistency

- One writer path (`DebtLedgerService.sync`) under the account row lock; every loan/line write goes through it.
- Replay is deterministic and idempotent: same inputs → same rows; re-running the cron or the backfill is safe.
- DB checks: integer cents on new money columns, exactly one owner per plan, `termPeriods ≥ 1`.

### 9.5 Backfill (`scripts/backfill-loans.ts`, `bun run backfill:loans`)

Same shape as `backfill:card-statements`: dry-run by default, `--apply` to persist, `--verify` to check the ledger invariant only, `--profile <id>` to scope.

| Step | Detail |
|---|---|
| 1. Identity | `Loan.name/color/icon` from the account; `loanType = OTHER` (user can change it) |
| 2. Plan | From the legacy columns: `originalPrincipal = principal`, `annualRate = interestRate`, `termPeriods = termMonths`, monthly, `DAY_OF_MONTH` = day of `startDate`, `firstPaymentDate = startDate + 1 month`, French, before IVA, IVA on interest |
| 3. Import state | `importedAsOf = account.createdAt`; `importedPrincipal` = the account's opening-balance row amount (fallback `remaining`); `importedInstallmentsPaid` = due dates between the first payment date and `createdAt` |
| 4. Payment | If the legacy `monthlyPayment` differs from the engine payment by more than 100 cents, keep it as `fixedPaymentOverride` |
| 5. Replay | Existing PAYMENTs into the loan account become plan payments (`AUTO`); charges are posted from `importedAsOf` on |
| 6. Report | Per loan: balance before / after, charges posted, net-worth change per profile; orphan LOAN accounts (no loan; surfaced in the UI as "Completa los datos de tu préstamo"); loan/account `isActive` mismatches (aligned to the account); recurring expenses on LOAN accounts; PAYMENTs dated in the future or before the start |

Also run `backfill:card-statements` in dry-run after the holiday fix (§3.3) and report card due-date diffs before merging it.

### 9.6 Deploy order and compatibility

Merging to `main` deploys production; Prisma migrations are applied to Supabase before the merge (card-module practice).

| Step | What | Compatibility |
|---|---|---|
| 1 | core: finance library + `loans_expand` migration + RepaymentModule + new endpoints + transactions/accounts/dashboard/banks integration | Legacy response fields of `/loans` (`principal`, `interestRate`, `termMonths`, `startDate`, `monthlyPayment`, `remaining`) are still emitted, now computed from the plan/ledger. Legacy `POST /loans` body (`accountId` + old fields) is still accepted and mapped to terms. `POST /accounts` still accepts LOAN |
| 2 | Backfill dry-run → owner review → `--apply` → `--verify` | — |
| 3 | savy-web release | Uses only the new contract |
| 4 | Savy-mobile store release | Old app versions keep working thanks to step 1 compatibility |
| 5 | core `loans_contract`: drop legacy columns; stop accepting the legacy create body and LOAN/CREDIT_LINE in `POST /accounts` | Only after the mobile minimum supported version includes step 4 |

### 9.7 Performance

- Replay is O(installments + inputs) per plan; a 360-row mortgage with a few hundred payments replays in milliseconds.
- Reads never replay unless `accruedThrough < today`; lists read persisted installments via `[planId, status, effectiveDueDate]`.
- The cron selects by `nextActionAt` (indexed) instead of scanning every plan.

### 9.8 Logging and observability

Pino structured logs with `planId`, `profileId`, `trigger` (`payment`, `cron`, `read`, `backfill`), rows inserted / updated / deleted and duration. Cron logs a per-run summary and per-plan failures (the job continues). Invariant violations found by `--verify` are logged as errors.

### 9.9 Docs to update with the code

`AGENTS.md` (module table, scheduled jobs, money/rate precision, `BANXICO_SIE_TOKEN`), `savy-planning.md` (Loan and CreditLine entities, "Loan.remaining" replaced by the ledger), `.env.example`, Swagger.

## 10. Testing

### savy-core (Jest)

| Layer | What |
|---|---|
| Finance library (unit, pure) | Every fixture of §3.10 to the cent; rounding (half-up, last-row residual, closing balance exactly 0); each cost model × method × basis × frequency; stub modes; every anchor incl. February, 31-day months, Kueski first-date rule; business-day rolling with the corrected holidays (16 Sep fixed, Holy Thursday/Friday, 12 Dec); `REAL_18A` incl. deflation and "rate ≤ inflation → 0"; CAT B1–B4 and the invalid-with-IVA case; EAR for Aplazo; `periodsForPayment` |
| Replay (unit) | On-time, partial (D3), late with moratorium (D1), fee mode (D2), fee-then-moratorium, several missed periods, advance (C-adv), both prepayment modes (C), mid-period prepayment `DAILY` vs `FROM_NEXT_PERIOD`, payoff quote, lender figures override, balance sync, terms change, acceleration, import (§3.8), refund, deleting an earlier payment, idempotency (replay twice = same output) |
| Services (unit, fake Prisma like `card-statements/testing/fake-db.ts`) | Ledger diff (insert / update / delete with balance deltas), invariant after every operation, ownership 404s, validation 400s, dating rules, credit-line availability per release rule |
| Integration (real Postgres, pattern of `statement-generation.integration.spec.ts`) | Concurrent payments on the same loan (row lock), transactions hook (create / update / delete PAYMENT), accounts delegation (deactivate LOAN account), cron idempotency, backfill dry-run vs apply |
| Controllers | DTO validation, envelope, route order (`/loans/summary` not captured by `/:id`) |
| Regression | Card module suite stays green after the finance move; card backfill dry-run reports only the expected holiday diffs |

### savy-web (tests in `test/`)

Service functions (payload shapes, cents, rates), hooks' invalidation sets, `formatPercent` usage in bank loans, schema validation per wizard step, simulator form → result rendering, schedule table status rendering, prepayment comparison, create-account "Préstamo" opening `create-loan`. Stories for every new `src/components/loans/**` and `src/components/credit-lines/**` component.

### Savy-mobile

No test runner (AGENTS.md forbids adding one without agreement). Verification: `bun run check` + `bun run check-types`, the shared layer is diffed against web (which is tested), and a manual QA checklist per screen (create wizard incl. import, pay, prepay both modes, lender figures, credit line purchase with payment at checkout, refund, deactivate from accounts, dashboard card, Más menu counts).

## 11. Edge cases

| Case | Expected behavior |
|---|---|
| Import mid-loan | §3.8: imported rows, re-projection from the lender's saldo insoluto, no fake history in the ledger; KPIs labeled "desde que lo registraste" without imported totals |
| Restructure | `TERMS_CHANGE` (`RESTRUCTURE`), new version from the effective date, optional capitalization of overdue interest + IVA (flagged as assumption) |
| Refinance | New loan pays off the old one with a system PAYMENT (`PAYOFF`); old plan `REFINANCED`; both linked |
| Early payoff | Quote for the day (principal + accrued interest + IVA + unpaid charges + prepayment fee); plan `PAID_OFF`, future rows `CANCELLED`, account balance 0, finiquito reminder |
| Due date on a holiday or weekend | `effectiveDueDate` rolls forward; paying that day is on time (no fee, no moratorium); interest periods keep the nominal date |
| Several missed periods | Each installment `OVERDUE`; moratorium on each overdue principal (or late fee per event up to `lateFeeMaxEvents`); no re-amortization; 90-day warning; payments settle oldest first |
| Partial then full | First payment → `PARTIAL` (waterfall), moratorium on the unpaid principal after the due date, second payment settles penalties first then the rest → `PAID` |
| Credit-line purchase full refund | `REFUND` event + INCOME on the line account linked to the plan; plan `CANCELLED`; posted flat cost refunded only if `refundFlatCost` (Aplazo policy unknown, §12 gaps); limit released |
| Credit-line purchase partial refund | Applied as principal reduction with the line's prepayment default (reduce payment) |
| Kueski "one open purchase at a time" | Not enforced: it is the lender's underwriting policy, not an accounting rule. Each Kueski Pay purchase is its own Loan (`BNPL`); the create form shows a hint if another active Kueski loan exists |
| First payment at checkout | Installment 1 due on the purchase date; `initialPayment` creates the PAYMENT atomically; EAR computed on `P − A` |
| Deflation with `REAL_18A` | IVA above 16% of interest (June 2026 fixture: 442.75 vs 400.00); never negative: `max(0, …)` |
| Tiny last installment | Kept as its own smaller row (never merged), as Santander / Banamex contracts allow |
| Deleting an earlier payment after later ones | Impact preview first; replay re-allocates later payments, may create retroactive overdue rows and penalties; charges re-posted; versions after that point regenerated |
| Payment larger than payoff | Rejected with the exact payoff amount for `PAYOFF`; for `AUTO` the excess beyond payoff becomes credit in favor on the account (negative balance), shown as "saldo a favor" like cards |
| Rate change announced by the lender | `TERMS_CHANGE` (`CORRECTION` or `RATE_STEP`); no variable-rate engine (no retail variable-rate contract was found) |
| Lender payment differs by cents | `fixedPaymentOverride`; the last row absorbs the difference |
| Legacy Infonavit in VSM/UMA | Pesos balance via periodic `BALANCE_SYNC` from the statement |
| Loan account archived while overdue | Allowed; cron and notifications skip inactive plans; reactivation replays to today |
| LOAN account without a loan (legacy orphan) | Listed by the backfill; detail screen offers "Completa los datos" (`POST /loans` with `accountId`) |

## 12. Product decisions (closed 2027-01-01)

The owner delegated these decisions. All eight recommended defaults are **adopted** as written below, with two clarifications:

- **Q1.** Whole-cent rounding in the credit-card code is tracked by its own task. If the credit-module cents task already exists in Huly, loans reuse it instead of duplicating it. The loans engine rounds to whole cents from day one either way.
- **Q2.** It is moot in practice. The only user is the owner, and no legacy loan data exists, so the backfill has nothing to replay. The backfill is kept as a safety net (dry-run/apply) that handles zero or more legacy rows, and it follows the adopted rule: interest from the account creation date.

| # | Question | Decision | Tradeoff |
|---|---|---|---|
| Q1 | Switch the **credit-card** code to whole-cent rounding too? (today `toDecimalPlaces(2)` on cents stores fractions of a cent) | Yes, as its own task after the finance move, gated by a `backfill:card-statements` dry-run | Touches card figures (sub-cent diffs on existing statements) vs. two rounding rules in one codebase |
| Q2 | Backfill posts interest charges from each legacy loan's account creation date | Yes | Balances and net worth finally include interest (they never did), but every legacy user's debt jumps at once; alternative: start charging from the backfill date (less accurate, no jump) |
| Q3 | Do loan charges (interest, IVA, fees, penalties) count as expenses in analytics? | Yes in analytics ("Costo de deuda"), no in budgets unless the loan has `chargeCategoryId` | Honest cost of debt vs. spending charts that now include interest the user never "spent" at a store |
| Q4 | Debt-to-income thresholds | ≤ 30% healthy, 30–40% caution, > 40% high | Common consumer-finance guidance, not a Mexican regulation (research did not cover it) |
| Q5 | Autopay creates PAYMENTs automatically on due dates | Opt-in per loan, off by default | Accurate payroll-loan tracking vs. phantom payments when the real debit failed |
| Q6 | `REAL_18A` needs a Banxico SIE token and a daily feed | Ship it behind `BANXICO_SIE_TOKEN`; hide the option when absent | More infra for a mode few users will pick (mainly low-rate auto/payroll loans) |
| Q7 | Credit lines get their own sidebar / Más entry ("Líneas de crédito") | Yes (§7.1, §8.1) | Clear separation vs. one more navigation item; alternative: a tab inside Préstamos |
| Q8 | Moratorium and late fees posted automatically from configured policy (not only from lender figures) | Yes, with a per-loan "no registrar penalizaciones" switch (`lateMode = NONE`) | Realistic debt vs. penalties the lender may have waived |

### Research gaps (inputs that would change defaults)

| Gap | Impact | Note |
|---|---|---|
| Whether lenders bill IVA on nominal or real interest | Default `NOMINAL` could understate/overstate IVA on low-rate loans | One high-inflation-month statement settles it ([iva_on_interest](./research_notes/Funcionamiento%20préstamos%20México/iva_on_interest.md) Gaps) |
| Kueski prepayment: contract (reduce installments) vs FAQ (last quincenas) | Default mode for `BNPL` / `FINTECH_CASH` | Both modes supported ([fintech](./research_notes/Funcionamiento%20préstamos%20México/fintech_and_bnpl.md) §1.5) |
| Aplazo fee on refunds and cash product price (25% vs 29%) | `refundFlatCost` default | User enters real figures |
| Mercado Lending IVA on interest; Coppel merchandise rate and IVA; DiDi formula | Line defaults | Plan-level overrides |
| CNBV bank-holiday calendar per year | Business-day rolling | Per-year override table (§3.3) |
| Mid-period interest of fixed-period contracts; capitalization on restructure | `midPeriodInterest`, `capitalizeOverdue` defaults | [prepayments](./research_notes/Funcionamiento%20préstamos%20México/prepayments_and_late_payments.md) Gaps |
| Compartamos CAT mismatch (109.3% vs ~105–107%) | None (not a fixture) | [fees](./research_notes/Funcionamiento%20préstamos%20México/fees_insurance_and_cat.md) Example B |
| Infonavit/Fovissste rates and VSM conversion | Housing-fund defaults | Balance sync covers it |

## 13. References

### Research notes (this repo)

| Note | Used for |
|---|---|
| [interest_and_amortization.md](./research_notes/Funcionamiento%20préstamos%20México/interest_and_amortization.md) | Day count, French/German, payment basis, stub, Example A |
| [iva_on_interest.md](./research_notes/Funcionamiento%20préstamos%20México/iva_on_interest.md) | `NOMINAL` vs `REAL_18A`, UDI formula, R18 fixtures |
| [fees_insurance_and_cat.md](./research_notes/Funcionamiento%20préstamos%20México/fees_insurance_and_cat.md) | Charges model, CAT algorithm, Circular 14/2026, Example B |
| [prepayments_and_late_payments.md](./research_notes/Funcionamiento%20préstamos%20México/prepayments_and_late_payments.md) | C16/2007, reduce payment / term, adelantado, moratorium, waterfall, restructuring, Examples C and D |
| [statements_and_user_info.md](./research_notes/Funcionamiento%20préstamos%20México/statements_and_user_info.md) | Table columns, summary metrics, versions, Example E |
| [lender_comparison.md](./research_notes/Funcionamiento%20préstamos%20México/lender_comparison.md) | Per-bank day count, late templates, allocation orders |
| [fintech_and_bnpl.md](./research_notes/Funcionamiento%20préstamos%20México/fintech_and_bnpl.md) | Kueski, Aplazo, Mercado Crédito, Coppel, DiDi mechanics and fixtures |
| [loan_vs_credit_classification.md](./research_notes/Funcionamiento%20préstamos%20México/loan_vs_credit_classification.md) | Loan vs credit line vs card, plan-with-parent model |

### Code read for this plan (savy-core)

`prisma/schema.prisma` (Loan, Account, Transaction, InstallmentPlan, enums) · `src/loans/*` · `src/transactions/transactions.service.ts` (`applyBalance`, `LIABILITY_TYPES`, `validateDestinationType`, `assertCardPaymentNotFuture`, `assertUserManaged`, plan row lock) · `src/accounts/accounts.service.ts` (`assertIdentityEditable`, `remove`, `activate`, opening balance) · `src/credit-cards/calculations/*` (`msci-amortization.util.ts`, `credit-calculation.service.ts`, `business-days.util.ts`, `mexican-holidays.ts`) · `src/card-statements/*` (lazy generation, `installment-billing.util.ts`, backfill) · `src/common/utils/timezone.util.ts`, `money.util.ts`, `net-worth.util.ts` · `src/common/interceptors/response.interceptor.ts` · `src/dashboard/dashboard.service.ts` (`computeLoans`) · `src/banks/banks.service.ts` (`findLoansByBank`) · `src/income-generation/*`, `src/recurring-expenses/recurring-expense-generation.service.ts` (cron + cursor) · `src/statement-reconciliation/*` (bank-figures pattern) · `src/credit-balance/credit-balance.service.ts` (row lock) · [`docs/credit-cards-roadmap.md`](./credit-cards-roadmap.md).

### Other repos

savy-web `AGENTS.md`, `src/screens/app/loans`, `src/screens/app/credits/**`, `src/hooks/loans/*`, `src/services/loans/*`, `src/utils/accounts/buildLoanPayload.ts`, `src/components/accounts/create-account/.../loan-fields`, `src/screens/app/banks/bank-detail/components/bank-detail-loans`, `src/app/router/*`, `src/content/app/menuItems.ts`. Savy-mobile `AGENTS.md`, `src/app/app/(tabs)/(home,transactions,plans,more)/loans.tsx`, `src/screens/app/loans`, `src/components/accounts/create-account-wizard/components/step-loan`, `src/screens/app/banks/bank-detail/components/bank-detail-loans`, `src/content/more/moreMenu.ts`, `src/components/design-system/**`.

### Related plans

Notifications module (Huly epic SAVY-73; catalog ids `savy.{module}.{event}`, per-notification toggles in Profile).
