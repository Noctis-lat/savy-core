# Credit Cards — Status and Remaining Work

Plan to make the credit card module behave like a real Mexican credit card (Banxico, CONDUSEF, LTOSF, LIVA).
This document tracks what has shipped and what is left.

Last updated: 2026-12-26 · `main` @ `97d2967` (statement reconciliation on branch `feat/statement-reconciliation`)

Research backing this plan: `docs/reports/Funcionamiento tarjetas de crédito México.md` (source notes in `docs/research_notes/Funcionamiento tarjetas de crédito México/`).

---

## 1. Shipped

| Step | Commit | What it does | Migration |
|---|---|---|---|
| PR1 | `7dfbc3f` | Balance reconstruction counts every movement type (`cardDebtDelta`). Statement balance and PNGI include the period interest plus IVA. Minimum payment = `max(1.5% revolving + interest, 1.25% limit)`, capped at what is owed. | — |
| PR2 | `0f4b1b8` | Interest is charged only when on-time credits (up to the previous due date) do not cover the previous PNGI. The ADB excludes financed installment principal. Catch-up keeps the most recent periods. Inactive cards and statements are skipped. | — |
| PR3 | `a67b4f0` | Payment waterfall (commissions → interest → revolving → MSCI → MSI), taken from statement buckets. The per-payment breakdown is stored and reversed on edit or delete. Statuses: paid / partial / overdue / pending. Clients can no longer edit `paidAmount`/`isPaid`. | `20261218070000` |
| Backfill | `dc56732` | `bun run backfill:card-statements` (dry-run by default, `--apply` to persist) recomputes existing statements with the current math. | — |
| Timezone | `32e225b` | Cut dates, periods, due dates and the interest window use the profile's IANA timezone. | — |
| PR4 | `16f5ce4` | `lastStatement` on `POST /credit-cards` imports the last bank statement, so a card can be registered with existing debt. `isImported` / `isEstimated` flags. | `20261218090000` |
| PR5 | `2868586`, `54d2c3a` | `lastStatement.installmentPlans` imports MSI/MSCI plans that are already running (`importedMonths`). | `20261218110000` |
| PR6 | `ee62707` | Cash advances: `cashAdvanceFeeRate` fee + IVA, interest from day one with no grace period, over-limit check on transfers and payments drawn from a card. | `20261218130000` |
| PR7 | `3d1f203` | Automatic fees: annual fee (once per year, in `annualFeeMonth`) and late payment fee (capped at the unpaid minimum). Generated and imported statements can no longer be hard-deleted. | `20261218150000` |
| PR8 (MSCI), PR #1 | `c344257`, `0667cd6`, `f975149` | MSCI plans amortize with the French method (annual / 12) and bill 16% IVA on each period's interest on top of the fixed installment. Existing MSCI plans are marked `LEGACY_FLAT` and keep billing as before. | `20261222120000` |
| PR8 (payoff), PR #2 | `d47f9a0`, `d19d4fa`, `15f4ad2` | Early payoff of a single MSI/MSCI plan: the user requests it and the next cut bills the remaining principal as the final installment; the plan becomes `PAID_OFF`. | `20261223120000` |
| PR8 (refund), PR #3 | `98de9c4`, `c0f7018`, `c954863` | Refunds of an MSI/MSCI purchase: a credit on the card linked to the plan; a full refund cancels the plan (`CANCELLED`, `cancelledAt`), a partial refund leaves it unchanged. | `20261224120000` |
| PR8 (follow-ups), PR #4 | `59cfe93`, `6647fb1`, `166d5ae`, `8a23040`, `7b655ff`, `c10e34a` | Imported plan validation, no empty installment rows, MSCI rate bounds, re-stamp only to PAYMENTs, plan purchase edits kept in sync. | — |
| PR8 (auto payoff), PR #5 | `49410e4`, `045a92e`, `9e3797a`, `8e5bc1c` | Per-card `autoPayOffPlans`, stored `paidOffAt`, catch-up of installments skipped while a plan was paid off. | `20261225120000` |
| PR8 (status at cut), PR #6 | `f91d54f`, `a0d5d63`, `062460c`, `b69275a` | Plans billed by their status at the cut; card payments dated after today rejected. | — |
| Cleanup, PR #7 | `87c4e16` | Stale credit card flag comment and stale accounts type test. | — |
| PR9 (partial PNGI), PR #8 | `d92d00b`, `7bb4377`, `97d2967` | Per-card `partialPngiInterestMode`: `WHOLE_BALANCE` (default, previous behavior) or `UNPAID_PORTION`, where on-time payments toward a partly paid PNGI count from the first day of the period. | `20261226120000` |
| PR9 (reconciliation) | branch `feat/statement-reconciliation` (not merged yet) | Real bank figures of a generated statement with a snapshot of the computed figures and per-field differences; optional adoption of the bank PNGI, minimum payment and due date on the latest statement. The balance is never adjusted. | `20261227120000` (not applied yet) |
| Saldo a favor | branch `feat/credit-balance` (not merged yet) | `debt` / `creditBalance` on cards and statements, per-card debt totals (no netting), dashboard `available` = `availableCredit`, refund of the credit balance to a DEBIT/CASH account, and cards holding a credit balance cannot be closed. | — |
| Credit limit history | branch `feat/credit-limit-history` (not merged yet) | Each `creditLimit` change is stored with its effective date (`GET /credit-cards/:id/credit-limit-history`); the 1.25% minimum payment term uses the limit in force at the cut, in generation and the backfill. Available credit and the over-limit check keep the current limit. | `20261228120000` (not applied yet) |

All migrations up to PR #8 (`20261226120000`) are applied to the Supabase database. The backfill was run with `--apply` after PR3. A dry-run after every later step reported 0 diffs.

### 1.1 Validation against research

Confirmed by cited sources:

| Behavior | Evidence |
|---|---|
| Interest = ADB × annual / 360 × days, financed installment principal excluded | CONDUSEF 360-day footnote; LTOSF 18 Bis 6; Nu contract |
| All-or-nothing grace when the previous PNGI is covered | Nu contract (partial-PNGI treatment is unsourced, configurable per card, see PR9) |
| Minimum = max(1.5% revolving + interest and IVA, 1.25% limit), capped | C34 4.1; C13/2011 2.1 |
| PNGI and `minPaymentWithInstallments` (minimum + current installments) | CONDUSEF statement glossary and §7 |
| Due date rolls to the next business day | LTOSF; BBVA contract (20-day offset is contractual) |
| Cash advance fee + IVA, interest from day one | BBVA contract (7% + IVA); LIVA (fee taxed in full) |
| Late fee capped at the unpaid minimum | C22/2010 4.e (one of two readings of "amount of the default") |
| CAT informational only | CONDUSEF format |

Contradicted by evidence:

- **MSCI formula** `P/n + P·rate/n`: inconsistent with any plausible bank method. Replaced for new plans in PR #1 (see PR8).
- **Payment waterfall**: paying exactly "minimum + installments" leaves the installment unpaid in the stored breakdown. Money figures are unaffected (they use totals); see "Payment application order" in the backlog.
- **Cash-advance interest** not reduced by same-period repayments: BBVA accrues on the daily unpaid cash balance (see Known limitations).

---

## 2. Remaining backend work

### PR8 — Installment plans (shipped)

- **MSCI amortization — shipped in PR #1 (`c344257`, `0667cd6`, `f975149`; migration `20261222120000_msci_french_amortization`, applied).**
  - Before: `calculateMsciMonthlyAmount` returned `P/n + P·rate/n`, so total interest was always `P × rate` regardless of term.
  - **Decision (2026-12-22):** **French annuity on the outstanding balance**, monthly rate = annual / 12, with **16% IVA on each period's interest added on top** of the fixed payment. Amount due per cut = fixed payment + IVA, so it decreases slightly every month.
    - Evidence (primary, Banamex "Pagos Fijos"): FAQ "El pago mensual incluye capital e intereses, no incluye IVA"; amortization table has separate "Pago mensual" and "Pago con IVA" columns; calculator code uses `r = tasa/12`, `interest_k = balance_{k−1} × r`, `IVA_k = 0.16 × interest_k`. Supported by the CONDUSEF per-plan "IVA de intereses del periodo" field and LIVA art. 17 (IVA accrues per period). Details: `docs/research_notes/Funcionamiento tarjetas de crédito México/msci_iva_placement.md`.
    - Example (Banamex method): 12,000 / 24% / 6 → fixed 2,142.31; due 2,180.71 in month 1 down to 2,149.03 in month 6.
    - Confidence: high for Banamex, medium for other issuers. IVA is 16% of nominal interest (as the simulator does), not the LIVA 18-A real-interest base; banks call simulator figures approximate, so the user's statement amount stays the override.
  - Comparison (computed for the report, not from a source; French payment before IVA):

| Plan (P / annual / n) | Current: payment · total interest | French: payment · total interest | Implied annual of current |
|---|---|---|---|
| 6,000 / 12% / 12 | 560.00 · 720.00 | 533.09 · 397.11 | 21.46% |
| 10,000 / 24% / 24 | 516.67 · 2,400.00 | 528.71 · 2,689.06 | 21.57% |
| 20,000 / 30% / 18 | 1,444.44 · 6,000.00 | 1,393.40 · 5,081.23 | 35.05% |
| 12,000 / 24% / 6 | 2,480.00 · 2,880.00 | 2,142.31 · 853.86 | 78.18% |
| 12,000 / 24% / 3 | 4,960.00 · 2,880.00 | 4,161.06 · 483.17 | 138.94% |

  - What shipped:
    - `InstallmentPlan.amortization` (`FRENCH` default, `LEGACY_FLAT`). The migration marks every existing MSCI plan `LEGACY_FLAT`: they keep their stored `monthlyAmount`, flat split and no separate IVA, so their money figures do not change.
    - Pure schedule in `src/credit-cards/calculations/msci-amortization.util.ts`: fixed payment `P·r / (1 − (1 + r)^−n)` rounded to whole cents (`r = 0` → `P/n`); per installment `interest_k = round(balance_{k−1} × r)`, `IVA_k = round(16% × interest_k)` (amounts are integer cents, rounded to whole cents), principal = payment − interest; the last installment amortizes whatever is left, so the plan closes at exactly 0. The balance walks from the purchase with the stored `monthlyAmount`, so imported plans with a bank-provided payment work too.
    - Billing (`StatementGenerationService.billInstallment`): installment `k = currentMonth + 1` (imported plans continue at `importedMonths + 1`). The `INSTALLMENT` row amount is principal + interest (no IVA, so budgets are unchanged); `Transaction.installmentInterest` / `installmentIva` store the split. `account.balance` grows by interest + IVA. PNGI, the statement balance and `minPaymentWithInstallments` include the IVA.
    - `remainingPrincipal` uses the French schedule balance for FRENCH plans (ADB exclusion, revolving principal, imported plan validation, statement detail `remainingAmount`). It does not feed available credit: that is `creditLimit − account.balance`, where the full purchase already counts.
    - Payment waterfall: the MSCI bucket is row amount + `installmentIva`, so IVA is not treated as revolving. The order itself is unchanged (see "Payment application order" in the backlog).
    - Statement detail: `installment.ivaAmount`; the split is read from the stored columns. The backfill reverses the stored interest + IVA of FRENCH rows.
    - `msiRate` (purchases) and `installmentPlans[].interestRate` (imports) are documented as ANNUAL rates; `msiRate` is required and > 0 for MSCI (400 otherwise).
    - Tests cover 12,000 / 24% / 6 (2,142.31; 2,180.71 → 2,149.03), `r = 0`, last-installment closing, imported start offset, and LEGACY_FLAT plans keeping the old numbers.
  - Open point: real statements may bill period interest as annual / 360 × days (CONDUSEF format) instead of the simulator's annual / 12; we use annual / 12 for the schedule.
- **Early payoff of a single plan — shipped in PR #2 (`d47f9a0`, `d19d4fa`, `15f4ad2`; migration `20261223120000_installment_plan_payoff_request`, applied).**
  - Sources: CONDUSEF notes some banks require an explicit request (otherwise the extra payment stays as saldo a favor); Nu allows prepaying and unaccrued interest is saved ("prepaying saves interest").
  - Endpoints (`:id` = CreditCard id; each one generates the card's missing statements first, so a request never lands on a cut that already passed):
    - `GET /credit-cards/:id/installment-plans`: ACTIVE plans, oldest purchase first, with billed/remaining installments, `remainingPrincipal` (the payoff amount) and `payoffRequestedAt`.
    - `PATCH /credit-cards/:id/installment-plans/:planId/pay-off`: sets `InstallmentPlan.payoffRequestedAt`. 400 when the plan is not ACTIVE, already has a request or has no remaining principal (or the card is inactive); 404 when the plan is not on the user's card.
    - `PATCH /credit-cards/:id/installment-plans/:planId/cancel-pay-off`: clears the request while the plan is still ACTIVE (undo until the cut bills it).
  - Billing at the next cut (`isPayoffDue`: ACTIVE and `payoffRequestedAt <= periodEnd`, so a request placed after a cut waits for the next one even during catch-up): one final `INSTALLMENT` row numbered `totalMonths` (`"<purchase> (N/N, payoff)"`) with amount = remaining principal (`planRemainingPrincipal`: French schedule balance for FRENCH MSCI, linear for MSI and LEGACY_FLAT) and `installmentInterest` / `installmentIva` stored as 0 on every plan type, so the statement detail and the backfill never re-split it as a regular mensualidad. `account.balance` does not move (the principal already counts). PNGI counts the payoff once (out of revolving through `remainingBalance`, back in as `currentMensualidad`), and `minPaymentWithInstallments`, the payment waterfall and budgets pick up the row like any installment. The plan becomes `PAID_OFF` with `currentMonth = totalMonths`; `payoffRequestedAt` stays as the audit trail and `paidOffByTransactionId` stays null, so undoing a payment never reopens it.
  - Statement detail: the payoff row closes every installment left (billed = total; paid = total once its statement is paid). Backfill: `plansAsOfCut` keeps `payoffRequestedAt` (the payoff cut recomputes as a payoff) and treats a plan whose final row was billed before the cut as fully billed.
  - **Assumption (principal only):** unaccrued future MSCI interest and the interest of the current period are not charged. Unverified whether banks charge the interest accrued since the last cut.
  - Auto payoff interplay: if a payment clears the card before the cut, `payOffInstallmentPlans` marks the plan `PAID_OFF` and the request is moot (not billed). If that payment is undone and the plan reopens, `payoffRequestedAt` is still set, so the next cut bills the payoff. Accepted.
- **Auto payoff when the whole balance reaches 0 — per-card setting, shipped in PR #5 (`49410e4`, `045a92e`; migration `20261225120000_installment_plan_payoff_settings`, applied; the same migration adds `InstallmentPlan.paidOffAt` and `missedInstallments`, below).**
  - Issuers differ (some keep billing the plans, BBVA nets the saldo a favor), so `CreditCard.autoPayOffPlans` (default `true`, the previous behavior) decides it. Exposed as an optional boolean in `POST /credit-cards` and `PATCH /credit-cards/:id`, and in every card response.
  - `true`: a `PAYMENT` that leaves the card balance at `<= 0` pays off every ACTIVE plan of the card (`payOffInstallmentPlans`). `false`: plans keep billing their installments and the overpayment stays as saldo a favor that covers them.
  - Changing the setting is not retroactive: plans already paid off stay `PAID_OFF`, and undoing their payment still reopens them.
  - **Payoff date (`InstallmentPlan.paidOffAt`).** The financed principal of a `PAID_OFF` plan used to be released in the ADB walk at `updatedAt`, which any later write moved (e.g. the re-stamp). Now `paidOffAt` stores it: the stamping PAYMENT's date for an automatic payoff (the re-stamp in `reassignPaidOffPlans` only moves `paidOffByTransactionId` and keeps `paidOffAt`; a reopen clears it; `missedInstallments` is kept since PR #6, see below), and the cut's `periodEnd` for a requested payoff billed at that cut. `financedPrincipalForPeriod` releases at `paidOffAt` (`updatedAt` only for legacy rows without it) and the backfill (`plansAsOfCut`) keeps it. Migration backfill: automatic payoffs take the date of their `paid_off_by_transaction_id` payment; requested payoffs take the date of their final `INSTALLMENT` row (numbered `total_months`); a payoff closed without a row stays null (nothing left to release).
- **Missed installment — verified, no change needed.** C34 3.10: an unpaid installment rolls into the revolving balance (ordinary-interest base next period) and future installments cannot be accelerated before the credit is past due. Savy already does this: `currentMonth` advances at each cut, so the billed principal leaves `remainingPrincipal` and an unpaid installment stays in `account.balance` as revolving (PNGI, minimum, ADB); future installments are never accelerated.
- **Cancel / refund an MSI or MSCI purchase — shipped in PR #3 (`98de9c4`, `c0f7018`, `c954863`; migration `20261224120000_installment_plan_refunds`, applied).**
  - **No primary source** covers how banks treat billed vs unbilled installments or partial refunds of a plan. **Product decision (2026-12-24):**
    - **Full refund** (the cumulative refunds reach the purchase amount): the plan becomes `CANCELLED`, effective at the refund date (`InstallmentPlan.cancelledAt`), and stops billing installments and MSCI interest/IVA. Installments already billed stay on their statements; if they were paid, the difference ends up as saldo a favor. **MSCI interest already billed is not refunded.**
    - **Partial refund**: a credit to the card linked to the plan; the plan keeps billing unchanged (the credit behaves as saldo a favor). No schedule recomputation.
    - **Budgets**: the refund is an INCOME without a category, so it does not count in any budget. Installments already billed keep counting as spending of the purchase category (accepted).
  - Money: the purchase principal P is in `account.balance` from day one, and the unbilled principal R is excluded from revolving (ADB and PNGI) while the plan is ACTIVE. A full refund credits P and releases R on the same date, so revolving debt changes by −(P − R), the principal already billed.
  - Endpoint (`:id` = CreditCard id; generates the card's missing statements first): `POST /credit-cards/:id/installment-plans/:planId/refunds` with `{ amount, date?, description? }`.
    - `amount` > 0 in integer cents; previous refunds + `amount` ≤ purchase amount (400 otherwise).
    - `date` (ISO, default now): after the last generated cut (frozen statements never change), not in the future and not before the purchase (400).
    - The plan must be ACTIVE (400 otherwise: a refund of a finished plan is an ordinary INCOME on the card through `/transactions`); inactive card 400; plan not on the user's card 404.
    - Writes an INCOME on the card account (`refundedPlanId` = plan, no category, description `"<purchase> (refund)"` when none or an empty one is sent) and lowers `account.balance` like any INCOME into a card. On a full refund: `status = CANCELLED`, `cancelledAt` = latest refund date; a pending `payoffRequestedAt` is kept (generation ignores CANCELLED plans, and the request applies again if the plan reopens).
    - Concurrency: the plan row is locked (`SELECT ... FOR UPDATE`) and re-read before the refunds are summed, so concurrent refunds cannot exceed the purchase. Deleting a refund takes the same lock (after generating pending cuts, the same account-then-plan order) before the reopen check.
    - Response: `{ refund, plan }`; the plan DTO (also in `GET .../installment-plans`, which stays ACTIVE-only) now has `refundedAmount` and `cancelledAt`.
  - Auto payoff: like any INCOME into a card, a refund never triggers `payOffInstallmentPlans` (only PAYMENTs do), even if it leaves the balance ≤ 0. The other plans keep billing; the saldo a favor covers them.
  - Statements: generation does not bill CANCELLED plans; `financedPrincipalForPeriod` releases their principal at `cancelledAt` (`updatedAt` only for legacy CANCELLED rows without it). A refund before the previous due date counts as an on-time credit ("pagos y abonos") like any refund. Statement detail: a CANCELLED plan keeps its billed/paid counts, `remainingInstallments` and `remainingAmount` are 0, `status` = `CANCELLED`. Backfill: `plansAsOfCut` keeps a plan cancelled on or before the cut (released at `cancelledAt`); earlier cuts billed it as ACTIVE. 0 diffs for refunded and non-refunded plans.
  - Refund rows are system-managed: `PATCH /transactions/:id` returns 400. `DELETE /transactions/:id` is allowed only while no cut was generated on or after the refund date (pending cuts are generated first); it reverses the credit and reopens a plan it had cancelled (ACTIVE, `cancelledAt = null`; a payoff request pending at cancellation is billed again at the next cut). Deleting or editing (`PATCH`) the purchase of a plan with refunds returns 400 (delete the refunds first), and so does editing the purchase of a CANCELLED plan. `refundedPlanId` uses `onDelete: SetNull`, so a refund that loses its plan stays as an ordinary credit.
- **Reverting `PAID_OFF` — catch-up shipped in PR #5 (`9e3797a`, `8e5bc1c`; same migration `20261225120000_installment_plan_payoff_settings`, applied).** A plan reopened after its stamping payment is undone used to skip the installments of the cuts that passed while it was paid off, so it ended late.
  - On reopen (`reassignPaidOffPlans` → `reopenPaidOffPlans`), `InstallmentPlan.missedInstallments` = `max(eligible − billed, 0)`: eligible = the card's active, non-imported statements that should have billed the plan (cut on or after the purchase date, generated after the plan existed); billed = the plan's `INSTALLMENT` rows on those same statements. Catch-up rows live on the catch-up statement and the skipped ones stay empty, so counting "statements without a row" would bill them again on every later reopen (12-month MSI: S1 bills 1; payoff; S2, S3 skipped; reopen → 2; S4 bills 2-4; payoff; S5 skipped; reopen → 5 − 4 = 1, not 3). It is recomputed, not accumulated, so several payoff/reopen rounds and backdated payments never double-count. Capped at `totalMonths − currentMonth − 1` so the next cut's own installment still fits. `paidOffAt` and the stamp are cleared.
  - The next cut bills `1 + missedInstallments` rows (`periodCharges`), numbered `currentMonth + 1` onwards and never past `totalMonths`, each charged by its own number (FRENCH MSCI interest + IVA per installment, added to the debt per row), then resets `missedInstallments` to 0. The plan ends at its original final cut: the rows equal those of a plan never paid off. A due payoff request bills its single final row instead (it already settles the missed installments).
  - PNGI and the statement balance sum every row billed at the cut (`remainingBalance` stays the principal not billed before the cut, so each row counts once); `minPaymentWithInstallments`, the payment waterfall and budgets pick the rows up like any installment. Statement detail: one entry per row (`buildInstallmentDetail` already counts each row). Backfill: `plansAsOfCut` rebuilds `missedInstallments` as the plan's rows at that cut − 1 (0 diffs).
  - Cuts not generated yet when the payment is undone are not counted: the plan is ACTIVE again when they are generated, so they bill it normally.
  - Limitation kept: the backfill reconstructs the cuts that skipped a reopened plan as financed for the whole period (its `paidOffAt` is cleared on reopen), so recomputing them may lower their interest (never raises it).
- **Follow-up fixes — shipped in PR #4 (`59cfe93`, `6647fb1`, `166d5ae`, `8a23040`, `7b655ff`, `c10e34a`; no migration).**
  - Imported plans (`lastStatement.installmentPlans`): a `monthlyAmount` that pays the plan off before its last installment returns 400. FRENCH MSCI: the schedule balance after `totalMonths − 1` installments is 0. MSI bills the stored `monthlyAmount` every month, so it must match the purchase: `|monthlyAmount × totalMonths − originalAmount| > totalMonths × 1 cent` returns 400 (catches over- and under-billing, tolerates one cent of rounding per installment).
  - Billing guard: generation never creates an `INSTALLMENT` row of 0. A plan that owes nothing at a cut (legacy data) closes instead: `COMPLETED` (`PAID_OFF` for a due payoff) with `currentMonth = totalMonths`.
  - `msiRate` bounds (`0`–`9.9999`, 4 decimals) apply only when `msiType = MSCI`; for MSI it is ignored (never validated, never stored: `interestRate` stays null). A missing or 0 MSCI rate is still a 400 from the service.
  - `reassignPaidOffPlans` (undoing the PAYMENT that stamped an automatic payoff while the card stays cleared): plans are re-stamped only to the latest remaining PAYMENT into the card (only `paidOffByTransactionId` changes; `paidOffAt` keeps the original payoff date). It used to pick any credit, so an INCOME (even an installment refund) could become `paidOffByTransactionId`. With no PAYMENT left, the plans reopen (`ACTIVE`, stamp null), as when the card owes money again.
  - Editing the purchase of a plan (`PATCH /transactions/:id`; refund and CANCELLED rules unchanged). Financial fields are `amount`, `date`, `accountId` and `type`; `UpdateTransactionDto` has no `msiMonths` / `msiType` / `msiRate`, so the plan type and term can never change on edit (and installment fields cannot be removed). On a financial edit the card's pending cuts are generated first, then:
    - the type must stay `EXPENSE` (400);
    - if the plan already billed an installment (an `INSTALLMENT` row, or `currentMonth > importedMonths`), has a payoff request or is not `ACTIVE`: 400. Description, category and note stay editable;
    - a new `date` or `accountId` must leave the purchase after the latest generated cut (`periodEnd`) of the resulting card, the same rule as refunds; otherwise it would land in an already closed period: 400;
    - a `LEGACY_FLAT` plan cannot change its amount (it would silently switch to FRENCH): 400, delete and recreate the purchase;
    - otherwise the edit goes through and a new amount recomputes the plan in the same transaction, like creation (`installmentPlanTerms`): MSI `amount / totalMonths`, MSCI French payment at the plan's rate (`amortization = FRENCH`).
  - Tests added: a full 6-cut lifecycle of 12,000 / 24% / 6 through generation (fixed 2,142.31; due 2,180.71 → 2,149.03; Σ interest + IVA = 990.47 added to the debt; plan `COMPLETED` at 0), and a payment waterfall with LEGACY_FLAT (null IVA) and FRENCH MSCI rows on one statement (MSCI bucket = Σ amount + IVA).
- **Plans billed by their status at the cut — shipped in PR #6 (`f91d54f`, `a0d5d63`, `062460c`, `b69275a`; no migration).**
  - Bug: generation billed only plans whose CURRENT status was `ACTIVE`. Cuts are lazy (generated once their local day is over), and `POST /transactions` accepts a future `date`, so a PAYMENT recorded before a cut and dated after it (e.g. recorded Oct 10, dated Oct 20, cut Oct 15) cleared the card, `payOffInstallmentPlans` set `PAID_OFF` with `paidOffAt` = Oct 20, and the Oct 15 cut generated later skipped the plan: no installment row, the whole unbilled principal counted as revolving in PNGI and the minimum payment, and the plan lost an installment. Refunds cannot trigger it through the API (date not in the future, after the last cut, pending cuts generated first); the CANCELLED rule is defensive.
  - Fix (`isBillableAtCut`): at the cut ending `E`, plans `ACTIVE`, `PAID_OFF` with `paidOffAt > E` and `CANCELLED` with `cancelledAt > E` are billed exactly like `ACTIVE` ones (rows, FRENCH MSCI interest and IVA, balance increments, catch-up `missedInstallments`), count as `ACTIVE` in PNGI / revolving / minimum payment, and advance `currentMonth`. They keep their status while installments remain (undoing the payment or refund can still reopen them) and their `paidOffAt` / `cancelledAt`, so the principal left after this billing is released then (`financedPrincipalForPeriod` reads the post-billing `currentMonth`: nothing is counted twice). A due payoff request of such a `PAID_OFF` plan is written like on time: `paidOffAt = periodEnd`, stamp cleared. Rows without `paidOffAt` / `cancelledAt` (legacy) and closes on or before the cut keep the old rule (not billed). Manual payoff unchanged.
  - Backfill: `plansAsOfCut` marks every plan without a row at the cut `billedAtCut = false`, so statements generated before this fix (which skipped such plans) keep their figures; statements generated after it recompute with 0 figure diffs.
  - Last installment at a late cut: when such a cut bills the plan's last installment, the plan becomes `COMPLETED` like on time (`paidOffAt` / `cancelledAt` and the payment stamp stay as audit; `COMPLETED` is never released nor reopened). Before, it stayed `PAID_OFF` / `CANCELLED` with `currentMonth = totalMonths`, so deleting the payment or refund reopened it and the next cut billed an installment `N+1/N`. Defense in depth: `periodCharges` bills nothing once `currentMonth >= totalMonths` (a plan generation finds there just completes), and `reopenPaidOffPlans` / `reopenRefundedPlan` write `COMPLETED` instead of `ACTIVE` for such a plan.
  - `payOffInstallmentPlans` no longer resets `missedInstallments`: a reopened plan paid off by a payment dated after a cut not generated yet still bills its catch-up there (1 + missed rows). Nothing else reads it on a `PAID_OFF` plan: generation resets it after billing and a reopen recomputes it from the statements.
  - Root cause closed (`fix(transactions): reject card payments dated after today`): `POST /transactions` and `PATCH /transactions/:id` reject with 400 a `PAYMENT` into a `CREDIT` account dated after the end of today in the profile's timezone (`endOfLocalDay`; any time of today is valid, the current instant is not the limit). Edits are checked when the date, the destination or the type changes. `LOAN` destinations and other types are unchanged. Future-dated card payments already stored rely on the billable-at-cut rule above plus the backfill.
  - Known limits, not fixed here: an existing future-dated PAYMENT is not applied to the late cut it settles (`applyPaymentToStatement` ran before that statement existed; the backfill applies it). W2: a late FRENCH MSCI cut bills the installment interest + IVA on top of a balance the payment had already cleared, so a card the user saw at 0 can be left with that small debt (it is correct at the cut, but surprising).

### PR9 — Bank fidelity corrections

- **Variable rate.**
  - BBVA uses **TIIE de Fondeo + 52 points**, not TIIE 28. Support a reference series per card.
  - Banxico SIE series: SF331451 (TIIE de Fondeo), SF43783 (TIIE 28). IDs inferred from SIE metadata, not verified.
  - LTOSF 18 Bis 3: changes that follow the reference rate need no notice. The reset date within a period is unverified; use the value at cut (configurable).
- **Partial-PNGI interest mode — shipped in PR #8 (`d92d00b`, `7bb4377`, `97d2967`; migration `20261226120000_credit_card_partial_pngi_interest_mode`, applied).**
  - The earlier "per-issuer interest mode" premise was wrong: Nu charges interest on the whole period's daily balance, not from the due date. What varies is the treatment of a partial PNGI payment: interest on the whole ADB vs only on the unpaid part.
  - `CreditCard.partialPngiInterestMode` (enum `PartialPngiInterestMode`, default `WHOLE_BALANCE`, the previous behavior). Optional in `POST /credit-cards` and `PATCH /credit-cards/:id` (invalid value or `null` → 400), returned in every card response.
  - `WHOLE_BALANCE`: when the interest trigger fires, interest accrues on every daily balance of the period (unchanged, byte-identical figures).
  - `UNPAID_PORTION` (formula D): only when the trigger fires, the on-time credits (the same set the trigger sums: card credits dated after the previous cut up to the end of its due day) that fall inside the period, except installment plan refunds, are re-dated to the period start in the ADB walk (`shiftOnTimeCredits`, `src/card-statements/on-time-credit-shift.util.ts`). The shifted total is capped at the opening revolving balance of the walk (`startingBalance − financed opening`, floored at 0): credits move oldest first and the one crossing the cap is split, the remainder stays on its own date. New purchases, cash advances, fees, financed-principal moves, IVA and rounding are unchanged.
  - **Assumption:** no Mexican primary source documents the exact formula for a partial PNGI payment. D is an inference: it equals `WHOLE_BALANCE` when nothing is paid on time and gives no interest when the PNGI is fully paid on time (the trigger does not fire).
  - Comparison (values from the integration tests, interest + IVA, 36% annual):

| Scenario | `WHOLE_BALANCE` | `UNPAID_PORTION` |
|---|---|---|
| PNGI 3,500, 1,000 paid on time (Oct 25), 400 purchase on day 0, 31 days | 114.72 | 104.28 |
| PNGI 3,000, 2,000 paid on time (Oct 25), 31 days | 56.84 | 35.96 |
| PNGI 3,000 paid one day late | 69.60 | 69.60 |
| PNGI 3,000 paid on time | 0.00 | 0.00 |

  - Limitations:
    - Changing the mode affects statements generated afterwards. Running the backfill recomputes every past statement with the card's current mode (its whole history, not only the cuts after the change).
    - A due day after the next cut puts on-time credits outside the period's transactions: they cannot be shifted and keep their own date in the next period's walk.
    - Installment plan refunds (`refundedPlanId` set) are never shifted: the release of the plan's financed principal stays on the refund date, so shifting the credit alone would lower the revolving ADB without any revolving payment. They keep their own date and still count toward the trigger. Ordinary refunds (an `INCOME` to the card without `refundedPlanId`) are shifted like any payment.
- **Moratorium interest (low priority).** Base is only the unpaid minimum payments until the credit is past due (C34 3.11). Cannot coexist with the late fee in the same period (C22/2010 4.d). BBVA lists it as "No aplica"; Nu uses only a late fee.
- **Reconciliation — shipped on branch `feat/statement-reconciliation` (migration `20261227120000_statement_reconciliation`, not applied yet).**
  - New `StatementReconciliationModule` (`src/statement-reconciliation/`, own module because `TransactionsModule` imports `CardStatementsModule`) and table `statement_reconciliations`, one row per statement (`statementId` unique, cascade on statement delete). `isImported` is not reused: it drives the next statement's `isEstimated`, the plan reopen count and the import `paidAmount` reset.
  - Endpoints (`:id` = CardStatement id, owned by the profile, 404 otherwise):
    - `PUT /card-statements/:id/reconciliation` with `{ balance, noInterestPayment, minPayment, paymentDueDate, interestAmount?, interestIva?, fees?, notes? }` (CONDUSEF §5/§7/§13/§19/§20 fields). Only active generated statements (imported, inactive or manual → 400). `paymentDueDate` is `YYYY-MM-DD`, stored as the start of the local day in the profile timezone (generation's convention), after the cut and before the next cut (400). The first PUT snapshots the computed `balance`, `noInterestPayment`, `minPayment`, `paymentDueDate` and `interestAmount`; a replace keeps that snapshot and clears omitted optional figures. 400 while adopted (undo first).
    - `GET /card-statements/:id/reconciliation`: `bank`, `computed`, `differences` (bank − computed, numbers; `paymentDueDays` in local days; `interestAmount` = bank interest + bank IVA − computed interest, which already includes IVA, null when the bank interest was not entered), `isAdopted`, `adoptedAt`.
    - `POST /card-statements/:id/reconciliation/adopt`: generates the card's missing statements first (same transaction, card account row locked), then requires the statement to be the latest active one of its card (400 otherwise: later cuts were generated from the figures in place) and not already adopted. Copies the bank PNGI, minimum payment and due date onto the statement (balance and interest untouched), refreshes the snapshot from the statement right before adoption (so undo restores exactly what was replaced), sets `adoptedAt` and re-applies its payments from scratch (`TransactionsService.reapplyStatementPayments`: clears their breakdowns, `paidAmount` 0, re-applies the window oldest first with the payment routine, so `remainingBalance`, `isPaid` and the status follow the bank PNGI). The next period's interest trigger and late fee read the adopted figures from the stored statement.
    - `POST /card-statements/:id/reconciliation/undo-adopt`: same latest-statement rule; restores the snapshot figures, clears `adoptedAt`, re-applies the payments.
    - `DELETE /card-statements/:id/reconciliation`: 400 while adopted.
    - Validation: amounts are integer cents bounded to `Decimal(12, 2)` (±9,999,999,999 cents; payments ≥ 0), `minPayment` ≤ `noInterestPayment` (400; the PNGI may exceed the balance), and `interestIva` requires `interestAmount` (400). The due date's upper bound is the next active statement's cut when one exists (it may follow an older cut day), otherwise the next cut computed from the card's current cut day.
    - Concurrency: PUT and DELETE lock the card account row (`FOR UPDATE`, same lock as adopt/undo and every balance-moving write) before reading `adoptedAt`, so they never interleave with an adoption. A first PUT that loses the create race to a concurrent one (unique `statementId`, P2002) retries its whole transaction once — the failed insert aborts the Postgres transaction — and replaces the row instead of answering 500.
  - Statement responses (`GET /card-statements`, `/:id`, `PATCH`, `/activate`) add `isReconciled` and `reconciliation: { isAdopted, balanceDifference } | null`.
  - **The balance is never adjusted.** A balance difference caused by movements is fixed by recording the missing movement (a purchase, a payment, a fee); bank charges Savy did not compute stay as a shown difference (follow-up below).
  - Backfill: a statement with an adopted reconciliation is not recomputed (figures and `INTEREST_CHARGE` row frozen) and acts as the previous statement with its stored figures; its `paidAmount` restarts at 0 and its payments are re-applied like every other statement's. A reconciliation that is not adopted does not freeze anything: the statement is recomputed normally and the snapshot stays as recorded.
  - **Frozen by design.** An adopted statement that is later deactivated, or that is no longer the latest statement of its card, stays adopted: undo is only offered on the latest active statement, because later cuts were generated from the adopted figures. The backfill leaves an adopted statement's stored balance (and its other figures) untouched even when earlier statements change; the statement after it is recomputed from the ledger, so a balance drift shows up there and not in the frozen statement.
  - Expected mismatch causes: operation vs posting date, FX settlement, rounding per line, IVA basis (real vs nominal interest), provisional dispute credits.
  - **Follow-up: adjustment row for bank charges (interest/IVA/fees).** Let the user turn the interest, IVA or fee difference into a system commission row on the statement, so the debt matches the bank without editing the balance.

- **Saldo a favor (credit balance) — shipped on branch `feat/credit-balance` (no migration).**
  - Already correct before this branch: an overpayment leaves the card account balance negative and the statement math treats it as a 0% credit balance netted against the next charges (ADB clamped at 0, PNGI and minimum payment floored at 0, no interest and no late fee while it covers the balance). A cash advance only uses the credit line beyond the credit balance (`drawnFromCreditLine`), so only that part pays the cash-advance fee and interest.
  - Responses: card responses add `debt` (`max(balance, 0)`) and `creditBalance` (`max(−balance, 0)`), split with `splitLiabilityBalance` (`src/common/utils/net-worth.util.ts`, same rounding as `computeNetWorth`). `currentBalance` stays signed and `availableCredit` stays `creditLimit − balance`, uncapped: with a credit balance it is the limit plus the credit balance, because new charges consume it first. The list `info.totalDebt` is now Σ each card's debt (before, a card in favor offset another card's debt) and `info.totalCreditBalance` is added. Statements add `creditBalance` at the cut. The dashboard `creditCards[].available` equals `availableCredit` (before: the last cut's balance, or `|balance|` without statements, floored at 0, so a credit balance read as debt).
  - Refund: `POST /credit-cards/:id/credit-balance/refund` with `{ amount, destinationAccountId, description? }` (new `CreditBalanceModule`, `src/credit-balance/`). Active owned card (inactive → 400: reactivate first); destination an active DEBIT or CASH account of the profile (other type or inactive → 400, missing or foreign → 404). Locks the card account row, generates the card's pending statements, re-reads the balance and requires `amount ≤ creditBalance` (400). The refund is always dated at the current instant (a `date` field is rejected with 400 by `forbidNonWhitelisted`), or 1 ms after the card's latest movement when that one is not earlier (same-instant writes, a payment dated later today): the statement walk only counts movements at an earlier instant as "before" the refund, so the balance right before it equals the balance checked. A backdated refund could land before the overpayment in the walk and accrue cash-advance interest. Records a `TRANSFER` card → destination through `TransactionsService.createWithin` (same validations and balance helpers as `POST /transactions`, in the caller's transaction); since the amount never exceeds the credit balance, nothing is drawn from the credit line: no `CASH_ADVANCE` fee row and no cash-advance interest. Returns the transfer and the card figures after it (`currentBalance`, `debt`, `creditBalance`, `availableCredit`).
  - Closing: `DELETE /credit-cards/:id` and `DELETE /credit-cards/:id/permanent` return 400 while the card holds a credit balance, pointing to the refund endpoint. The check and the deactivate/delete run in one transaction that locks the card account row (`FOR UPDATE`) before reading the balance, so a concurrent payment or refund cannot slip in between. The check reads the current balance without generating pending statements (`CardStatementsModule` imports `CreditCardsModule`); generation only posts charges, so the current credit balance is never below the real one and a card in favor is never closed by mistake. Edge case: a pending cut whose fees consume the whole credit keeps blocking the close until generation runs (the dashboard, the statements list or a refund attempt run it; a refund attempt that fails rolls its generation back).
  - Out of scope: MSCI interest while the credit balance covers the principal (issuer-dependent); the cash-advance fee uses the card balance at recording time, not the balance on the advance's date (a backdated advance can be charged on a credit balance that did not exist yet, or vice versa).

- **Credit limit history — shipped on branch `feat/credit-limit-history` (migration `20261228120000_credit_limit_history`, not applied yet).**
  - Research: the minimum payment uses the limit in force at the cut (inference). LTOSF 18 Bis 1: an increase needs the client's acceptance, so a change is recorded when the user enters it, never inferred.
  - Table `credit_limit_changes` (`CreditLimitChange`: `creditCardId` cascade, `creditLimit` `Decimal(12, 2)`, `effectiveAt`, `createdAt`). The migration seeds one row per existing card with its current limit effective at the card's `createdAt` (the past limit is unknown). `POST /credit-cards` (with or without `lastStatement`) writes the initial row effective at creation; the imported statement keeps the user's figures.
  - `PATCH /credit-cards/:id` with a `creditLimit` different from the current one writes a row in the same transaction as the update, effective now. The transaction locks the card account row (`FOR UPDATE`) before reading the stored limit to decide whether it changed, so concurrent identical PATCHes write at most one row. Optional `creditLimitEffectiveDate` (`YYYY-MM-DD`, profile timezone, local midnight) records a change made earlier: 400 when the limit does not change, when the day is in the future, or when it is not after the latest active statement's cut (that frozen minimum used the limit in force then) and after the latest recorded change (a later row would shadow it), or after the card's `createdAt` when the card has no history rows. An unchanged limit writes nothing. `creditLimit` accepts only integer cents on create and update (400 otherwise).
  - `GET /credit-cards/:id/credit-limit-history`: `[{ creditLimit, effectiveAt }]`, oldest first (404 for a card of another profile).
  - Reads: `creditLimitAt(changes, instant, fallback)` (`src/credit-cards/calculations/credit-limit-at.util.ts`) returns the latest change with `effectiveAt ≤ instant`; a cut before the first row uses the earliest row (the limit recorded at creation, since the limit before it is unknown); without rows the card's `creditLimit`. Generation and the backfill load the history once per card (`CARD_FOR_GENERATION_INCLUDE`; `creditLimitChanges` is required on `CreditCardForGeneration`, so a query without the include does not compile) and `computePeriodFigures` uses it, so a cut generated late after a change, or recomputed by the backfill, keeps the limit of its cut.
  - Classification of every `creditLimit` use:
    - Cut-time (historical limit): the 1.25% term of `calculateMinimumPayment` in `computePeriodFigures` (generation and backfill). No other cut-time figure uses the limit; imported and reconciled statements keep their stored figures.
    - Now (current `creditLimit`): `availableCredit` and list totals (`CreditCardsService`, `BanksService`, `DashboardService`, the credit balance refund response) and the over-limit check on new transactions (`TransactionsService.validateOverLimit`).
  - Running the backfill after the migration changes nothing: every seeded history is flat (one row with the current limit).

### Backlog

- **Payment application order (deprioritized 2026-12-23).**
  - Banxico only mandates that the amount **above the minimum** goes first to the highest-rate revolving balance (C34 4.3, C13/2011 2.3). Below the minimum the order is contractual. Contracts: BBVA applies overdue before current, taxes → fees → interest → principal; Nu applies IVA → interest → fees → older balances → latest period.
  - Current waterfall: commissions → interest → revolving → MSCI → MSI. Suggested order (inference): fees, interest and IVA → revolving principal up to the minimum → this period's installments → remaining revolving, highest rate first → saldo a favor.
  - Why it is not urgent: the order only decides the stored `applied*` breakdown on PAYMENT rows. Statement status, the interest trigger, the late-fee cap and next period's revolving balance are all computed from totals (`paidAmount`, on-time credits, `account.balance`), and no response exposes the breakdown. A client paying exactly "minimum + installments" already keeps installments current in money terms. Rule 4.3 has nothing to order yet: each card has a single revolving rate.
  - Revisit when the breakdown gets a consumer (showing the user where a payment went) or when balances get different rates. Costs to plan for: `appliedPrincipal` / `appliedInstallments` merge buckets, edits and deletes do not replay later payments, and the backfill does not diff the breakdown.
- **CAT:** informational only. Store the value the user enters and display it; it is not part of any calculation.
- **IVA on interest:** LIVA art. 18-A taxes *real* interest (nominal minus UDI inflation); confirmed in law, but bank practice is unverified. We charge 16% on nominal interest. Prefer storing the statement's IVA during reconciliation.
- **Foreign currency purchases:** MXN ≤ USD amount × FIX × 1.005 (C34 2.10 Bis), using the latest FIX at authorization (or at settlement for two-step charges). Non-USD currencies convert to USD first. Store original amount, currency and FX rate.
- **Additional cards:** shared account and credit line; the titular is liable (additional holders are not); per-card amount caps; one statement with per-card sections for movements and plans.
- **Deferred-installment fees:** "meses con comisión" (one-time fee + IVA at acceptance; BBVA 5.5% / 7.0% for 3 / 6 months). Nu's 19–44% figures are unverified.
- **Disputes (aclaraciones):** 90 days to file; issuer answers in 45 days (180 for foreign operations); disputed amount withheld from required payments while open; if lost, only ordinary interest is owed.
- **Card cancellation:** no fee; pro-rata annual fee refund unless 30 or fewer days remain (C22/2010 §8.1); balance and MSI plans keep their schedule (inference).
- **Over-limit:** over-limit fees are banned (LTOSF 18 Bis 8). Savy's over-limit block on transfers and payments is a modeling choice; interest and fees must still be allowed to exceed the limit.
- **Shared timezone helpers:** `income-generation` and `recurring-expenses` still have private timezone helpers; move them to `src/common/utils/timezone.util.ts`.
- **Tests:**
  - A catch-up cap of 0.
  - MSI validation branches in the plan import.

### Known limitations (accepted)

- Statements whose due dates were stored before the timezone change end at 23:59:59.999Z. For those, a payment between 18:00 and midnight Mexico City time on the due date still counts as late.
- Imported statements: interest on the first statement after the import is estimated (`isEstimated`), because the daily balances before registration are unknown.
- Cash-advance interest is not reduced by repayments made within the same period. BBVA does reduce it (interest accrues on the daily unpaid cash balance), so this is a real fidelity gap, not just a simplification.
- Statements generated by the catch-up cap: skipped periods are never generated, so fees and interest for those periods are lost.
- Fees use the card's current settings when a catch-up period is generated.

---

## 3. Frontend (savy-web) work

| Area | Change needed |
|---|---|
| Card statements `PATCH` | Stop sending `paidAmount` / `isPaid`; they now return **400**. |
| Statement status | `partial` / `overdue` are now measured against `minPayment`, and `paid` means `paidAmount ≥ PNGI`. Review `getCardStatementHeaderStatus`. |
| Statement view | Show `minPaymentWithInstallments`, `isEstimated` ("approximate interest") and `isImported`. |
| Installment detail | Money fields are numbers (they were strings). Paid/billed counts include imported months. |
| Installment plans | List a card's active plans (`GET /credit-cards/:id/installment-plans`) with the payoff amount; request or cancel an early payoff (`PATCH .../:planId/pay-off`, `.../:planId/cancel-pay-off`). Show the pending request until the next cut and the `(N/N, payoff)` row in the statement. |
| Installment refunds | "Register refund" action on an active plan (`POST /credit-cards/:id/installment-plans/:planId/refunds`, `{ amount, date?, description? }`), capped at `purchaseAmount − refundedAmount`. Explain that a full refund cancels the plan (billed installments and MSCI interest stay) and a partial one is a credit. Show `refundedAmount`; show CANCELLED plans in the statement detail with 0 remaining. Refund rows (`refundedPlanId`) are not editable; deletion only before the next cut. |
| Card form | New fields: `cashAdvanceFeeRate`, `annualFee`, `annualFeeMonth` (required when `annualFee > 0`), `lateFee`, `autoPayOffPlans` (toggle, default on: "clearing the whole balance pays off my MSI/MSCI plans"), `partialPngiInterestMode` (select, default `WHOLE_BALANCE`: "interest on the whole balance" vs `UNPAID_PORTION`: "interest only on what I did not pay on time"; explain it is an estimate and affects statements generated afterwards; a backfill recomputes past ones with the current mode). |
| Card registration | Optional **last statement** section (`lastStatement`): cut date, saldo deudor total, PNGI, minimum payment, due date, amount paid, payment date, and the list of running MSI/MSCI plans. Warn the user not to also record the same payment as a separate transaction. |
| Transactions | Show the cash-advance fee row (read-only, `parentTransactionId`). Handle the over-limit 400 on transfers and payments drawn from a card. Card payments dated after today (profile timezone) now return 400; savy-web already caps the date picker at today, so only the error message needs handling. |
| Statement delete | Permanent delete of generated or imported statements now returns 400 ("deactivate it instead"). |
| Credit balance (saldo a favor) | Card responses add `debt` (`max(balance, 0)`) and `creditBalance` (`max(−balance, 0)`); `currentBalance` stays signed and `availableCredit` stays `creditLimit − balance` (limit + credit balance when in favor). The list `info` adds `totalCreditBalance`; `totalDebt` is now Σ each card's `debt` (a card in favor no longer offsets another's debt). Statements add `creditBalance`. Show "Saldo a favor" instead of a negative debt. List `info` totals are summed as decimals (no float drift). |
| Dashboard `creditCards[].available` (**contract change**) | Now equals the card's `availableCredit`: `creditLimit − current balance`, **uncapped**. It is **negative** when the card is over its limit and **above the limit** when the card holds a credit balance. Before it was derived from the last cut's balance (or `|balance|` without statements) and floored at 0. savy-web must stop assuming `0 ≤ available ≤ limit`: progress bars and "used %" must clamp for display, show over-limit when negative, and show the credit balance when above the limit. |
| Credit balance refund | "Refund credit balance" action when `creditBalance > 0` (`POST /credit-cards/:id/credit-balance/refund`, `{ amount, destinationAccountId, description? }`), amount capped at `creditBalance`, destination limited to active DEBIT/CASH accounts. No date picker: the refund is always dated now and sending `date` returns 400. Deactivating or deleting a card with a credit balance now returns 400: offer the refund first. |
| Statement reconciliation | "Compare with bank statement" form on a generated statement (`PUT /card-statements/:id/reconciliation`: saldo deudor total, PNGI, minimum payment, due date `YYYY-MM-DD`, optional interest, IVA, fees and notes); show the per-field differences (`GET .../reconciliation`) and the `reconciliation` summary of each statement. On the latest statement offer "Use the bank's figures" (`POST .../adopt`) and "Undo" (`POST .../undo-adopt`). Explain that the balance is never changed: record the missing movement instead. |
| Credit limit history | When the credit limit is edited, offer an optional "since" date (`creditLimitEffectiveDate`, `YYYY-MM-DD`, not in the future, after the latest cut; 400 otherwise) for a change the bank made earlier. Show the history (`GET /credit-cards/:id/credit-limit-history`, oldest first). Explain that past statements keep the minimum payment of their cut and only available credit changes now. |

---

## 4. Operations

- **Migrations:** `bunx prisma migrate deploy` uses `DIRECT_URL`. Check status first with `bunx prisma migrate status`.
- **Backfill:**
  - Run it with the API stopped or off-peak; even a dry-run locks each card's account row until its transaction ends.
  - Always run the dry-run first and review the diff, then `--apply`. A second dry-run must report 0 changes.
  - Since the timezone change it no longer needs `TZ=UTC`.
  - Imported statements and statements with adopted bank figures are never recomputed.
  - Known limitation: on cards with plans that were reopened after a payoff, the dry-run may show interest diffs on the cuts the plan skipped while paid off — always lower, never higher. The release date (`paidOffAt`) is cleared on reopen and not stored, so the backfill treats the principal as financed for those whole periods. These diffs are expected; review them and do not `--apply` them blindly.

```bash
bunx prisma migrate status
bunx prisma migrate deploy
bun run backfill:card-statements                  # dry-run
bun run backfill:card-statements -- --card <id>   # one card
bun run backfill:card-statements -- --apply       # persist
```

- **Deploy:** the server must run the current `main`. Any statement generated by older code uses the old math and has to be backfilled after the deploy.

---

## 5. References

- Banxico Circular 34/2010 (credit card rules), 13/2011 (minimum payment, non-bank issuers), 22/2010 (fees), 21/2009 (CAT).
- Banxico Circular 22/2008 (payment crediting): cash same day; SPEI and same-bank transfers same business day; other-bank cheques next business day before 16:00, otherwise the second; direct debit on the agreed or due date.
- CONDUSEF standardized credit card statement agreement (DOF 2022-12-29, mandatory since 2024-10-17).
- Ley para la Transparencia y Ordenamiento de los Servicios Financieros, art. 18 Bis and 23.
- Ley del IVA, art. 15-X-b and 18-A.
- Ley para Regular las Sociedades de Información Crediticia (LRSIC): bureau records kept 72 months.
- Research report: `docs/reports/Funcionamiento tarjetas de crédito México.md` (notes in `docs/research_notes/Funcionamiento tarjetas de crédito México/`).
- Engram topic: `research/mexico-credit-cards`.
