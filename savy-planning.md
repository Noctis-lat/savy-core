# Savy — Project Planning

Central planning document for the Savy personal finance API. All product decisions, entity relationships, behaviors, and roadmap live here. Read this before building or modifying any feature.

> This document evolves across sessions. Each section may be incomplete — check the status markers.

---

## 1. Entities & Relationships

### Entity Map

```
Profile (root)
├── Bank[]
│   └── Account[]              ← bank groups accounts; cash accounts have bankId = null
│       ├── CreditCard? (1:1)  ← extension: credit-specific fields
│       │   └── CardStatement[]
│       ├── Loan? (1:1)        ← extension: loan-specific fields
│       ├── Transaction[]      ← origin or destination
│       ├── SavingsGoal[]      ← progress derived from account balance
│       ├── IncomeSource[]     ← periodic income targets this account
│       └── RecurringExpense[] ← periodic expenses charged to this account
├── Account[]                  ← direct relation (for bankless accounts: CASH)
├── Category[]                 ← classify transactions and budgets (INCOME | EXPENSE)
├── Budget[]                   ← informational plans over categories (items), recurring or one-time
├── SavingsGoal[]              ← savings targets linked to an account
├── IncomeSource[]             ← recurring income definitions
└── RecurringExpense[]         ← recurring expense definitions (subscriptions, services, etc.)
```

### Entity Descriptions

**Profile**
The app user. Linked to Supabase Auth via `authId` (JWT `sub` claim). Stores personal info (name, avatar, phone) and preferences (currency, locale, timezone). Root owner of all other entities.

**Bank**
Financial institution that groups accounts (BBVA, Citi, Nu, etc.). Has name, color, and logo. Cash accounts don't belong to a bank (`bankId = null`). Soft delete with `isActive`.

**Account**
Central entity of the system. Every financial interaction flows through an account. Types: `DEBIT`, `CREDIT`, `LOAN`, `CASH`. Belongs to a Profile and optionally to a Bank. Holds balance, currency, color, and icon. CreditCard and Loan are 1:1 extensions that add domain-specific rules — the money still moves through the account.

**Transaction**
A money movement. Types: `INCOME`, `EXPENSE`, `TRANSFER`, `PAYMENT`. Points to an origin account (`accountId`) and optionally a destination account (for transfers/payments). Can reference a Category. Has description, note, and date.

**Category**
User-defined label for classifying transactions. Type: `INCOME` or `EXPENSE`. Unique per profile+name+type. Has color and icon. Used by Transaction and Budget.

**Budget**
Informational, category-based plan (it never blocks transactions and is not tied to accounts). Has a `name` and a `kind`:
- `RECURRING` — repeats every `period` (`WEEKLY`, `BIWEEKLY`, `MONTHLY`, `YEARLY`) from `startDate`, with optional `endDate`.
- `ONE_TIME` — a single range from `startDate` to a required `endDate`; `period` is null.

A budget holds multiple **BudgetItem**s (`categoryId`, `amount`, unique per budget+category). Items can use `INCOME` or `EXPENSE` categories. Progress is computed per item for the current period from the transactions of that category (INCOME items sum incomes; EXPENSE items sum expenses, counting MSI/MSCI purchases by their billed installments), and rolled up into `totalPlanned` / `totalSpent` / `totalRemaining` / `totalPercentage`. When a recurring period ends, a **BudgetPeriodSnapshot** (with **BudgetItemSnapshot**s) is created lazily on read to freeze the history. Soft delete with `isActive`.

**SavingsGoal**
Savings target linked to a specific account. Stores target amount (`targetAmount`), optional deadline, and color. Progress is derived from the account balance — not stored separately. When a transaction affects the linked account, the goal progress updates automatically.

**IncomeSource**
Recurring income definition. Stores amount, frequency (`WEEKLY`, `BIWEEKLY`, `MONTHLY`), paydays (`Int[]`), destination account, optional `INCOME` category, and a `lastGeneratedAt` cursor. The system generates `INCOME` transactions (linked via `Transaction.incomeSourceId`) to the destination account when paydays are reached.

**RecurringExpense**
Recurring expense definition — the expense mirror of `IncomeSource`. Covers subscriptions (Netflix, Spotify), services (electricity, internet, rent), and any periodic expense. Distinguished by `type` enum: `SUBSCRIPTION`, `SERVICE`, `UNCLASSIFIED`. Stores amount, frequency (`WEEKLY`, `BIWEEKLY`, `MONTHLY`, `YEARLY`), billing days (`Int[]`), payment account (`accountId`), optional category, optional URL (for subscription management), color, and icon. Soft delete with `isActive`. Two delete modes: soft (cancel, keeps history) and permanent (hard delete). The system will generate `EXPENSE` transactions on the payment account when billing days are reached (reactive behavior pending implementation).

**CreditCard**
Credit card details, 1:1 extension of an Account of type `CREDIT`. Stores credit limit, cut day, payment due offset (`paymentDueDays`, default 20 days after the cut; replaces the deprecated `paymentDay`), over-limit tolerance, annual interest rate (as decimal: `0.3600 = 36%`), interest-free months, `autoPayOffPlans` (default true: a payment that clears the whole balance pays off every active installment plan) and `partialPngiInterestMode` (`WHOLE_BALANCE` default, or `UNPAID_PORTION`; see Interest below). Generates CardStatements lazily. Every credit limit change is kept with its effective date (`GET /credit-cards/:id/credit-limit-history`; `PATCH` accepts an optional past `creditLimitEffectiveDate`): a statement's minimum payment uses the limit in force at its cut, while available credit and the over-limit check use the current limit. Responses include the computed `availableCredit` (`creditLimit - account.balance`, uncapped: a credit balance adds to it), `debt` (`max(balance, 0)`) and `creditBalance` (`max(-balance, 0)`). An overpayment leaves a credit balance (saldo a favor) at 0%: new charges consume it first, it can be refunded to a DEBIT/CASH account (`POST /credit-cards/:id/credit-balance/refund`, a `TRANSFER` with no cash-advance fee), and a card cannot be deactivated or deleted while it holds one.

**CardStatement**
Statement generated for a billing period of a CreditCard. Contains period balance, minimum payment, no-interest payment (PNGI), interest amount (IVA included), payment due date (next business day, Mexican holidays honored), payment progress (`paidAmount`, `remainingBalance`, `isPaid`), and `isGenerated`. Calculated fields are frozen at generation; only payment-progress fields change afterwards, except when the user adopts the bank's figures (see StatementReconciliation).

**StatementReconciliation**
The real bank figures of a generated CardStatement (1:1, cascade on delete): saldo deudor total, PNGI, minimum payment, due date, and optional interest, IVA, fees and notes, next to a snapshot of the figures Savy computed. Responses show the per-field differences (bank − computed). The user may adopt the bank PNGI, minimum payment and due date on the latest statement of the card (`adoptedAt`): they then drive its status, the payments applied to it and the next period's interest trigger and late fee; undo restores the snapshot. The statement balance is never adjusted: a difference from movements is fixed by recording the missing movement.

**InstallmentPlan**
Per-purchase installment tracking for MSI (interest-free) and MSCI (with interest). 1:1 with the purchase `Transaction`. Stores type, total months, current month, monthly amount, optional annual interest rate, amortization (`FRENCH`, or `LEGACY_FLAT` for MSCI plans created before the French method) and status (`ACTIVE`, `COMPLETED`, `CANCELLED`, `PAID_OFF`), plus `payoffRequestedAt` when the user requested an early payoff, `paidOffAt` (the date a payoff took effect: the payment that cleared the card, or the cut that billed a requested payoff) and `cancelledAt` when a full refund cancelled it. MSCI plans use a French annuity on the outstanding balance (monthly rate = annual / 12); 16% IVA on each period's interest is billed on top of the fixed installment. The full purchase consumes credit immediately; the current mensualidad is included in each statement's PNGI and the plan advances one month per generated statement. Each billed installment is a system-generated `INSTALLMENT` transaction linked to its plan (`installmentPlanId`, `installmentNumber`).

**Loan**
Loan details, 1:1 extension of an Account of type `LOAN`. Stores principal, annual interest rate, term in months, start date, calculated monthly payment, and remaining balance.

---

## 2. Account as Central Entity

Account is the hub of the financial model. This is a deliberate design decision.

### Why

- **Uniform transaction interface**: `Transaction` only needs `accountId`. It doesn't care if the account is debit, credit, loan, or cash — the transaction logic is the same.
- **Extensions add rules, not flow**: `CreditCard` and `Loan` extend an Account with domain-specific fields and business rules (interest, statements, remaining balance), but money always enters and exits through the Account.
- **Query simplicity**: to get all credit cards of a bank → `Bank → Account[] → CreditCard`. No need for direct `Bank → CreditCard` relationships.

### Account behavior by type

| Type | Balance represents | Transaction effect |
|---|---|---|
| `DEBIT` | Available funds | INCOME increases, EXPENSE decreases |
| `CASH` | Cash on hand | Same as DEBIT |
| `CREDIT` | Used credit (debt) | EXPENSE increases balance (more debt), PAYMENT decreases it |
| `LOAN` | Remaining debt | PAYMENT decreases `Loan.remaining`, interest charges increase it |

---

## 3. Reactive Behaviors

Certain entities react when their linked account is affected by a transaction.

### SavingsGoal

The goal's progress is always in sync with its account balance. No separate "saved amount" field — progress = account balance vs. target amount. When the user deposits into the goal's account, progress increases automatically.

### Loan

- **Payment received** → `Transaction` of type `PAYMENT` to the loan's account → `Loan.remaining` decreases by the payment amount.
- **Interest charge** (periodic) → system generates an `EXPENSE` transaction on the loan's account → `Loan.remaining` increases by the interest amount.

### CreditCard

- **Purchase** → `Transaction EXPENSE` on the card's account → balance (used credit) increases.
- **Cut date reached** → system lazily generates a `CardStatement` (on dashboard or card-statements read) with calculated fields (minimum payment, no-interest payment, interest amount, payment due date). Missed periods are caught up in order, up to `CREDIT_CARD_MAX_CATCH_UP_PERIODS`.
- **Interest** → charged only when the previous statement was paid below its no-interest payment; average daily balance × rate / 360 × days, plus 16% IVA. The first statement carries no interest. When the previous PNGI was only partly paid by its due date, the card's `partialPngiInterestMode` decides the base: `WHOLE_BALANCE` (default) walks every daily balance of the period; `UNPAID_PORTION` counts the on-time payments toward that PNGI from the first day of the period, so only the unpaid portion plus new charges accrue (an inference: no Mexican primary source documents the exact formula).
- **Over-limit** → `EXPENSE` on a card that would exceed `creditLimit + overLimitTolerance` is rejected.
- **MSI / MSCI purchase** → `EXPENSE` with `msiMonths`/`msiType` creates an `InstallmentPlan`. MSCI requires `msiRate`, an annual rate greater than 0 (`0.24 = 24%`); MSI ignores it and stores no rate. Editing the purchase: description, category and note are always editable; amount, date and account only while the plan is `ACTIVE`, has billed no installment and has no payoff request (a new amount recomputes the mensualidad), and the type must stay `EXPENSE`.
- **Installments per cut** → at each cut, every plan that was ACTIVE at that cut (including one paid off or cancelled after it, since cuts are generated lazily; it keeps its status unless that cut bills its last installment, which completes it) bills one `INSTALLMENT` transaction (`"<purchase> (n/N)"`, amount = mensualidad without IVA, dated on the cut, linked to the statement). MSI rows do not change the balance (the full purchase already counted); for MSCI the interest component is added to the balance as new debt. FRENCH MSCI rows store their interest and IVA (`installmentInterest`, `installmentIva`); the IVA is also new debt and is part of PNGI, the statement balance and `minPaymentWithInstallments`. Like the interest charge, it is applied after the statement balance is frozen and billed through PNGI. An installment of 0 is never billed: a plan that already owes nothing closes as `COMPLETED`. `INSTALLMENT` is system-only (not creatable, editable or deletable) and never counts as spending or income.
- **Early payoff (whole card)** → when the card's `autoPayOffPlans` setting is on (default), a `PAYMENT` that leaves the card balance at `<= 0` marks its ACTIVE plans `PAID_OFF` (no more installments, out of PNGI). With the setting off, plans keep billing and the overpayment stays as saldo a favor (issuers differ); changing it never reopens plans already paid off. Removing that payment later reopens them when the card owes money again or when no other `PAYMENT` into the card remains (a reopened plan bills the installments of the cuts it skipped at the next cut, together with that cut's own, so it ends on its original schedule); otherwise they stay `PAID_OFF`, stamped with the latest remaining `PAYMENT` (an `INCOME`, refunds included, never pays plans off).
- **Early payoff (single plan)** → `PATCH /credit-cards/:id/installment-plans/:planId/pay-off` records `payoffRequestedAt` (undo with `.../cancel-pay-off` until the cut). The next cut bills the remaining principal as the final installment (`"<purchase> (N/N, payoff)"`, no interest or IVA: unaccrued MSCI interest is not charged) and the plan becomes `PAID_OFF`. `GET /credit-cards/:id/installment-plans` lists the active plans with their payoff amount.
- **Refund of an installment purchase** → `POST /credit-cards/:id/installment-plans/:planId/refunds` (`{ amount, date?, description? }`, date after the last cut) records an `INCOME` on the card linked to the plan (`refundedPlanId`, no category, so budgets ignore it) that lowers the debt like any refund. Product decision (no primary source): a **partial** refund is a credit and the plan keeps billing unchanged; when the refunds reach the purchase amount the plan is **`CANCELLED`** at the refund date (`cancelledAt`) and bills nothing more. Installments and MSCI interest already billed stay (and keep counting as spending); what was paid for them becomes saldo a favor. Refund rows cannot be edited; deleting one before the next cut reverses it and reopens the plan it cancelled.
- **Statement reconciliation** → `PUT /card-statements/:id/reconciliation` records the real bank figures of a generated cut (snapshot of the computed figures on the first record); `GET` returns the differences; `POST .../adopt` / `.../undo-adopt` (latest statement only, missing cuts generated first) switch the statement's PNGI, minimum payment and due date to the bank's or back, re-applying its payments; `DELETE` only when not adopted. Never adjusts the balance.
- **Statement detail** → `GET /card-statements/:id/transactions` lists installments first, each with a plan summary (billed / paid / remaining installments, principal/interest split, remaining principal, purchase).
- **Payment** → `Transaction PAYMENT` to the card's account → balance decreases; the payment is also applied to the latest unpaid statement (`paidAmount`, `remainingBalance`, `isPaid`). It cannot be dated after today in the profile's timezone (400, on create and on edits that change its date, destination or type): cuts are generated lazily, so a future-dated payment could settle debt of a cut not generated yet.


### IncomeSource

- **Payday reached** → system generates a `Transaction INCOME` to the `destinationAccountId` → account balance increases. **Implemented** as a daily cron (`IncomeGenerationModule`, 3 AM): paydays are evaluated in the profile's timezone (WEEKLY = weekday 1-7 with 1 = Monday; BIWEEKLY/MONTHLY = day of month, clamped to the month's last day), never before the source's `createdAt`. The transaction uses the source's name as description and its category. The `lastGeneratedAt` cursor only moves forward, so deleting a generated income does not recreate it.

### RecurringExpense

- **Billing day reached** → system generates a `Transaction EXPENSE` on the `accountId` → account balance decreases (asset) or increases (liability). **Implemented** as an hourly cron (`RecurringExpenseGenerationService`): billing days are evaluated in the profile's timezone (WEEKLY = weekday 1-7 with 1 = Monday; BIWEEKLY/MONTHLY = day of month, clamped to the month's last day; YEARLY = day of month in the `createdAt` month), never before the expense's `createdAt`. The transaction uses the expense's name as description and its category. The `lastGeneratedAt` cursor only moves forward, so deleting a generated expense does not recreate it.

---

## 4. Architecture Decisions

### Periodic transactions strategy

**Hybrid: scheduled jobs + lazy catch-up**

The API now runs on its own always-on server, so `@nestjs/schedule` cron jobs are reliable. Income sources are generated by a daily cron (`IncomeGenerationModule`). Credit card statements and budget snapshots still use the lazy (on-read) strategy; they can move to cron jobs later using the same service methods — only the trigger changes, no data model changes required.

---

## 5. Module Roadmap

### Built ✓

| Module | Description |
|---|---|
| PrismaModule | Global DB client |
| AuthModule | Supabase auth + JWT validation + guards |
| ProfilesModule | Profile CRUD + computed fields |
| AccountsModule | Account CRUD with soft delete |
| BanksModule | Bank CRUD with soft delete |
| CategoriesModule | Category CRUD |
| TransactionsModule | Transaction CRUD |
| CreditCardsModule | Credit card CRUD |
| CardStatementsModule | Statement generation |
| InstallmentPlansModule | Active MSI/MSCI plans of a card: early payoff and refunds |
| CreditBalanceModule | Refund of a card's credit balance (saldo a favor) |
| StatementReconciliationModule | Bank statement figures of a cut, differences and optional adoption |
| LoansModule | Loan CRUD |
| BudgetsModule | Multi-category budgets (recurring / one-time) with per-period progress and snapshots |
| SavingsGoalsModule | Savings goal CRUD |
| IncomeSourcesModule | Income source CRUD + bulk create |
| IncomeGenerationModule | Hourly cron generating INCOME transactions from income sources |
| RecurringExpensesModule | Recurring expense CRUD (subscriptions, services) with soft + hard delete + hourly cron generating EXPENSE transactions |
| DashboardModule | Analytics summary |

### To Build

| Priority | Feature | Dependencies | Status |
|---|---|---|---|
| 1 | RecurringExpense reactive behavior — EXPENSE transaction generation on billing day | RecurringExpensesModule, TransactionsModule | **Implemented** (hourly cron) |
| 2 | IncomeSource reactive behavior — INCOME transaction generation on payday | IncomeSourcesModule, TransactionsModule | **Implemented** (hourly cron) |
| 3 | Loan reactive behavior — interest charge + payment processing | LoansModule, TransactionsModule | Pending |
| 4 | CreditCard reactive behavior — statement generation on cut date | CreditCardsModule, CardStatementsModule | **Implemented** |
| 5 | SavingsGoal reactive behavior — auto progress from account balance | SavingsGoalsModule | Pending |

> **CreditCard reactive — open items**: the payment waterfall order is a documented assumption (see `docs/credit-cards-roadmap.md`, PR8). MSCI amortization uses the French method with IVA on top (PR #1); legacy MSCI plans keep the flat formula. Statement reconciliation never adjusts the balance; an adjustment row for bank charges (interest/IVA/fees) is a follow-up.

> Priority order is a suggestion based on dependency chains. The actual order may change based on frontend needs.

### Planned: analytics and loans

| Plan | Scope | Huly |
|---|---|---|
| [`docs/analytics-plan.md`](./docs/analytics-plan.md) | Daily balance snapshots, single expense rule, Statistics (flow, categories, fixed vs variable, net worth, cost of credit), card analytics, goal pace, budget compliance, fixed-payment cost, forecasts (commitments, month-end), insights, health score, period recap and CSV export. New modules: `balance-snapshots`, `statistics`, `card-analytics`, `forecast`, `insights`, `reports` | SAVY-102 to SAVY-190 |
| [`docs/loans-plan.md`](./docs/loans-plan.md) | Loans rebuild on a shared schedule engine, credit lines, simulator, lender figures. Replaces the pending "Loan reactive behavior" (priority 3 above) | SAVY-112, 113, 115–121, 191–240 |

---

## 6. Future Ideas & Backlog

- **Scheduler module** (`@nestjs/schedule`) for periodic transactions (see §4)
- **Recurring transactions** beyond income sources and recurring expenses (e.g., one-off scheduled transactions)
- **Multi-currency support** with exchange rate tracking
- ~~**Reports & analytics** module (spending trends, category breakdowns)~~ → planned in [`docs/analytics-plan.md`](./docs/analytics-plan.md)
- **Notifications** (budget exceeded, payment due, goal reached, subscription renewal reminder)
- **Import/export** (CSV, bank statement parsing)
- **Shared accounts** (multi-profile access to an account)
- **RecurringExpense enhancements**: trial period tracking, auto-renew flag, next billing date computation, manual payment marking

---

*Last updated: 2026-10-08 — Session: CreditCard reactive behavior implemented behind feature flag*
