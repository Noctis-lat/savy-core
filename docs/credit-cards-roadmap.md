# Credit Cards — Status and Remaining Work

Plan to make the credit card module behave like a real Mexican credit card (Banxico, CONDUSEF, LTOSF, LIVA).
This document tracks what has shipped and what is left.

Last updated: 2026-12-18 · `main` @ `3d1f203`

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

All migrations are applied to the Supabase database. The backfill was run with `--apply` after PR3. A dry-run after every later step reported 0 diffs.

---

## 2. Remaining backend work

### PR8 — Installment plans (next)

- **Cancel / refund an MSI or MSCI purchase.**
  - `InstallmentPlanStatus.CANCELLED` exists, but no code path sets it.
  - Define what a refund does: remove the pending principal, decide what happens to installments already billed, and handle partial refunds.
  - Release the plan from the financed principal from that day on (`financed-principal.util.ts` already supports CANCELLED via `updatedAt`).
- **Early payoff of a single plan.** Today plans only become `PAID_OFF` when the whole card balance reaches 0 or less (`payOffInstallmentPlans`). Add an explicit payoff for one plan (endpoint or payment option) that bills the remaining principal.
- **MSCI amortization.**
  - `calculateMsciMonthlyAmount` uses `P/n + P·rate/n`, which treats the rate as a total rate instead of an annual one.
  - Replace it with a proper annual-rate amortization (French method or the bank's flat method). Decide which and document it.
  - Existing MSCI plans keep their stored `monthlyAmount`.
- **Reverting `PAID_OFF`:** a plan reopened after a payment is deleted does not catch up on installments for the cuts that passed while it was paid off.

### PR9 — Bank fidelity

- **Variable rate:** TIIE 28 + points. This needs a TIIE source (Banxico SIE API) and the rate in effect at each cut.
- **Per-issuer interest mode:**
  - Some issuers (for example Nu) charge interest only from the due date, not from the cut.
  - Add a card setting and use it in `computePeriodFigures`.
- **Reconciliation:**
  - Let the user enter the real bank statement figures for a cut.
  - Store the difference against the computed figures.
  - Optionally adopt the bank's figures for that statement, as with imported statements.
- **Moratorium interest (optional):** it cannot be charged in the same period as the late fee (Banxico C22/2010 4.d).

### Backlog

- **CAT:** informational only. Store the value the user enters and display it; it is not part of any calculation.
- **IVA on interest:** LIVA art. 18-A taxes *real* interest (nominal minus UDI inflation). We charge 16% on nominal interest, which is an approximation.
- **Foreign currency purchases:** USD charge ≤ amount × FIX × 1.005 (Banxico C34 2.10).
- **Additional cards:** several plastics sharing one credit line.
- **Deferred-installment fees:** "meses con comisión" (deferral fee charged once at purchase).
- **Shared timezone helpers:** `income-generation` and `recurring-expenses` still have private timezone helpers; move them to `src/common/utils/timezone.util.ts`.
- **Tests:**
  - CANCELLED-plan boundaries in `financed-principal.util`.
  - A catch-up cap of 0.
  - MSI validation branches in the plan import.
  - Pre-existing failure: `accounts.service.spec.ts` › `QueryAccountsDto` "rejects an invalid type value". `SAVINGS` is now a valid type, so the test is stale.

### Known limitations (accepted)

- Statements whose due dates were stored before the timezone change end at 23:59:59.999Z. For those, a payment between 18:00 and midnight Mexico City time on the due date still counts as late.
- Imported statements: interest on the first statement after the import is estimated (`isEstimated`), because the daily balances before registration are unknown.
- Cash-advance interest is not reduced by repayments made within the same period.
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
| Card form | New fields: `cashAdvanceFeeRate`, `annualFee`, `annualFeeMonth` (required when `annualFee > 0`), `lateFee`. |
| Card registration | Optional **last statement** section (`lastStatement`): cut date, saldo deudor total, PNGI, minimum payment, due date, amount paid, payment date, and the list of running MSI/MSCI plans. Warn the user not to also record the same payment as a separate transaction. |
| Transactions | Show the cash-advance fee row (read-only, `parentTransactionId`). Handle the over-limit 400 on transfers and payments drawn from a card. |
| Statement delete | Permanent delete of generated or imported statements now returns 400 ("deactivate it instead"). |

---

## 4. Operations

- **Migrations:** `bunx prisma migrate deploy` uses `DIRECT_URL`. Check status first with `bunx prisma migrate status`.
- **Backfill:**
  - Run it with the API stopped or off-peak; even a dry-run locks each card's account row until its transaction ends.
  - Always run the dry-run first and review the diff, then `--apply`. A second dry-run must report 0 changes.
  - Since the timezone change it no longer needs `TZ=UTC`.
  - Imported statements are never recomputed.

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

- Banxico Circular 34/2010 (credit card rules), 13/2011 (minimum payment), 22/2010 (fees), 22/2008 (payment crediting), 21/2009 (CAT).
- CONDUSEF standardized credit card statement agreement (DOF 2022-12-29).
- Ley para la Transparencia y Ordenamiento de los Servicios Financieros, art. 18 Bis.
- Ley del IVA, art. 15-X-b and 18-A.
- Research notes: Engram topics `research/mexico-credit-cards` and `discovery/credit-card-gap-analysis`.
