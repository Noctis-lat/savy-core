# Loan vs credit card vs credit line: where Kueski, Aplazo, Mercado Pago, Coppel and DiDi belong — as of 31 Dec 2026

Decision needed: in Savy, should fintech products such as Kueski, Aplazo and Mercado Crédito be modeled as **Loans**, as **Credit cards** (reusing installment plans), or as a **third type**?

Evidence for every product claim is in [`fintech_and_bnpl.md`](./fintech_and_bnpl.md). Claims there carry URLs; this file only reasons from them. The 31 Dec pass added primary sources: Kueski RECA contracts, Aplazo's help center, the Mercado Lending securities prospectus, Coppel's T&C and help center, CONDUSEF SIPRES queries, and DiDi's Google Play listing.

## Recommendation

| # | Decision | Confidence (30 Dec → 31 Dec) | What changed |
|---|---|---|---|
| 1 | **Do not model BNPL / fintech lines as credit cards.** None has a minimum payment, PNGI or revolving interest on an average daily balance. | 0.85 → **0.85** | Kueski contracts define a quincenal "fecha de corte" and statement, but per loan, over a fixed schedule. Coppel has a monthly cut (day 20), but its installment due dates follow each purchase date, not the cut |
| 2 | **Build one schedule engine for every installment debt** (frequency, anchor, cost model, IVA placement, day count, first payment at origination). Loans use it directly. | 0.8 → **0.85** | Cost models are now verified in contracts and help centers, not only inferred |
| 3 | **Add a third type, "Credit line"**: a limit plus N child plans, each plan a schedule from #2, with an explicit availability rule. Ship after Loans: v1 Loans with the generalized schedule; v2 the parent line. | 0.65 → **0.75** | Aplazo (revolving and non-revolving rules), Mercado Crédito (loan and purchases share one limit, each a crédito simple), DiDi Préstamos / Paga Después and Coppel sub-accounts all verified as "limit + independent plans" |
| 4 | Single-disbursement products whose next credit requires paying off the current one (Kueski Préstamo, **Kueski Pay**, Klar, Nu, Baubap, Banco Azteca) are **Loans**, even when the app shows a "límite". | 0.7 → **0.8** | Kueski Pay contract: one crédito simple per purchase; issuer FAQ: a new request requires the previous one paid. Kueski calls its límite "una referencia" |

In construction terms: a credit card is a building with a monthly utility bill (the statement). A credit line is a plot of land (the limit) on which each purchase builds its own small house with its own mortgage schedule. A loan is one house with no land around it. Coppel is a plot with one shared utility meter for the clothing wing.

---

## 1. Distinguishing dimensions

| Dimension | Values seen in the market | Why it matters for Savy |
|---|---|---|
| **D1. Disbursement** | Cash to the user (Kueski Préstamo, Nu, Klar, DiDi, Azteca Efectivo, MP préstamo, Aplazo efectivo, Coppel préstamo) vs paid to the merchant (Kueski Pay, Aplazo, Mercado Crédito, Azteca Consumo, Coppel, DiDi Paga Después) | Cash → transfer into an asset account. Merchant → the purchase is an EXPENSE financed by the debt. The schedule does not change |
| **D2. Contract granularity** | One crédito simple per disbursement, no master line (Kueski incl. Kueski Pay, Azteca, Nu, Klar) vs master limit with per-drawdown contracts (Mercado Lending: "créditos simples" under one line; Aplazo: per-purchase Contrato de Crédito on one line; Coppel: one account with sub-accounts) vs revolving account (cards, Coppel clothing) | Decides whether a parent object (line) exists |
| **D3. Availability rule** | None: pay off first (Kueski, Klar, Aplazo efectivo). Whole plan paid (Mercado Crédito; Aplazo non-revolving users). Per installment paid **on time** (Aplazo "revolvente"; a late cuota loses it until the plan ends). Revolving per payment (cards, DiDi Préstamos). Limit must cover principal **plus** fee (Aplazo) | Needs `available = limit − held amount (by rule)` only when a line exists |
| **D4. Statement / cut** | Card cycle with minimum payment (cards, MP card, DiDi Card). Account statement with a monthly cut but per-purchase due dates (Coppel, cut on the 20th). Per-loan informational statement (Kueski, quincenal). None (Aplazo, Mercado Crédito) | The card engine (cuts, PNGI, minimum payment, catch-up) fits only the first group |
| **D5. Cost model** | (a) Daily rate × actual days / 360 on the outstanding balance, + IVA on interest (Kueski, **verified in contract**; Mercado Lending, Nu, Klar, Azteca). (b) Flat fee % of the purchase **+ IVA on the fee** (Aplazo, **verified**; month plans ≈ 7%/month amortizing equivalent). (c) Flat add-on for the whole term (Coppel loans 45/67.5/92%, **verified**; Baubap inferred). (d) 0% promos (Kueski Pay 2/4 quincenas, Aplazo+ 3 quincenas, Coppel 30-day cash price) | The schedule engine needs a `costModel` enum, not just an `interestRate` |
| **D6. Frequency** | Weekly (Azteca), quincenal (Kueski, Aplazo, DiDi), monthly (Nu, Klar, Mercado Crédito, Aplazo meses, Coppel), single bullet (Kueski pago único) | `Loan.termMonths` / `monthlyPayment` cannot express these |
| **D7. Schedule anchor** | Every 15 days from origination (Aplazo default). Calendar 15th / end of month (Kueski; optional "15 y 30" at Aplazo, 28th in February). Same day next month as purchase (Coppel furniture). Fixed day before the 20th (Coppel clothing). User-chosen day (Mercado Crédito, Nu, Klar) | The engine needs an anchor strategy |
| **D8. First payment timing** | At origination (Aplazo, except "0 Enganche" and cash). Next anchor date (Kueski, Mercado Crédito "hasta en 40 días", Coppel). Down payment 10–20% (Coppel) | Changes the effective cost: only P − A (or P − down payment) is financed |
| **D9. Late payment** | Flat tiered fee after 1 business day, no moratorio (Kueski Pay). % of the overdue installment after grace (Aplazo: up to 40% after 7 days). Moratorio = multiple of the ordinary rate, no fees (Mercado Lending ≤ 2×). % per month of the overdue installment (Coppel: 2%/month from day 1) | A late-fee rule per product, recorded as a typed EXPENSE (reuse `CommissionType.LATE_PAYMENT`) |
| **D10. Prepayment** | Reduce remaining installments (Kueski contract default) vs shorten the term (Kueski FAQ, Azteca). Fee not refunded on prepayment (Aplazo). Rebate of unearned interest (Coppel Pay). Free prepayment (Nu, Klar, Mercado Lending) | Both prepay modes, and a "fee is sunk" flag for flat-fee plans |

**The dimensions that actually separate the types are D2 + D3 (is there a reusable limit?) and D4 (is there a card cycle with a minimum payment?).** D5–D10 are properties of each plan and apply to loans and line drawdowns alike.

## 2. Proposed taxonomy for Savy

| Type | Definition | Has limit? | Card cycle (cut + minimum payment)? | Unit of repayment |
|---|---|---|---|---|
| **Loan** | One disbursement (cash or merchant) with its own fixed schedule. A new one requires a new contract | No (an app-side "limit" is an offer ceiling) | No (a per-loan statement may exist) | The loan's schedule |
| **Credit card** | Revolving account + monthly statement (cut, PNGI, minimum payment, interest on average daily balance), with card installment plans **billed at the cut** | Yes | **Yes** | The statement |
| **Credit line** | Reusable limit. Every drawdown (purchase, bill, cash) becomes its own plan with its own schedule, cost and due dates. Optional informational statement; no minimum payment, no revolving interest | Yes | **No** | Each plan's schedule |

## 3. Product mapping

| Product | D1 | D2 | D3 | D4 | D5 | D6 | → Savy type | Certainty |
|---|---|---|---|---|---|---|---|---|
| Kueski Préstamo pago único | Cash | Per loan | Pay off first | Per-loan stmt | Daily rate, actual/360 | Single | **Loan** | High |
| Kueski Préstamo en quincenas | Cash | Per loan | Pay off first | Per-loan stmt | Daily rate on balance + IVA | Quincenal, 15/EOM | **Loan** | High |
| Kueski Pay | Merchant | **Per purchase, no master line** | Pay off first (FAQ) | Per-loan stmt | Daily rate or 0% | Quincenal, 15/EOM | **Loan** (merchant-funded) | **High** (was Medium) |
| Aplazo purchase | Merchant | Per purchase on **one line** | Per on-time cuota (revolvente users) or per plan | No | Flat fee + IVA | 15 days from purchase, or 15/30; monthly > $5,000 | **Credit line** | High |
| Aplazo virtual / recargable card | Merchant (Mastercard) | Same line; each recharge its own plan | Same | No | Flat fee + IVA | Quincenal | **Credit line** (drawdown channel, not a card) | High |
| Aplazo Crédito en Efectivo | Cash | Same line, one at a time | Same | No | Flat 25–29% + IVA | 5 installments | **Credit line** (cash drawdown) | Medium-high |
| Mercado Crédito | Merchant / bills | One line; each purchase a crédito simple | Whole plan paid | No | Fixed rate ≤149%, level monthly | Monthly | **Credit line** | High |
| Mercado Pago préstamo personal | Cash | Crédito simple **on the same line limit** | Whole plan paid | No | Fixed rate ≤149%, no fees | Monthly, 1–18 m | **Credit line** (cash drawdown); plain Loan acceptable if the user tracks nothing else on MC | **High** (was Medium-low) |
| Mercado Pago credit card | Merchant | Revolving cuenta corriente | Per payment | **Yes** (pago mínimo, PNGI) | Revolving 58–79% | Monthly stmt | **Credit card** | **High** (was Medium) |
| DiDi Préstamos | Cash | Revolving line | Revolving | No | 3.5–18%/month (formula unknown) | Quincenal, ≤180 days | **Credit line** | Medium |
| DiDi Paga Después | Merchant | Limit | Unknown | No | 48–300% or 0% | Monthly, ≤12 | **Credit line** | Medium-low |
| DiDi Card | Merchant | Card | Per payment | Yes | Revolving 86.83% avg | Statement | **Credit card** | Medium |
| Coppel crédito — furniture, electronics, motos | Merchant | One account, **independent sub-account per purchase** | Unknown (margen) | Monthly cut on the 20th, but due dates per purchase | Interest from day 1, waived if paid in 30 days | Monthly (quincenal shown in marketing) | **Credit line** | **Medium-high** (was Low) |
| Coppel crédito — clothing / shoes | Merchant | One **revolving** account | Revolving | Cut on the 20th, pay before the 20th | Unknown rate | Monthly | **Credit line with one consolidated plan**; a Credit card only if Savy wants to model its statement (no minimum payment documented) | Medium |
| Coppel Préstamo Personal | Cash | One loan account per customer (new loans are merged) | Margin of the store line | Same stmt | **Flat add-on** 45/67.5/92% per term | Monthly, 12/18/24 | **Credit line** (cash drawdown), or **Loan** if tracked alone | Medium-high |
| BanCoppel cards / loans | — | Bank products | — | Cards: yes | Bank rates | — | **Credit card** / **Loan** | High |
| Nu / Klar préstamo personal | Cash | Per loan (Klar: one at a time) | Pay off first | No | Rate on balance | Monthly | **Loan** | High |
| Nu / Klar / Stori cards | Merchant | Card | Per payment | Yes | Revolving | Statement | **Credit card** | High |
| Banco Azteca Credimax Efectivo | Cash | Per loan | — | No | Rate on balance (assumed) | **Weekly** or quincenal | **Loan** | High |
| Banco Azteca Credimax Consumo | Merchant | Per purchase | — | No | Rate | Weekly | **Loan** (merchant-funded) | High |
| Baubap | Cash | Per loan | — | No | Flat daily on principal (inferred) | 90 d–24 m | **Loan** | Medium |

## 4. Modeling options for BNPL

| Option | How | Pros | Cons | Verdict |
|---|---|---|---|---|
| **(a) Model as Loans** | Each Aplazo / Mercado Crédito purchase is a `Loan` with a merchant-funded disbursement | Reuses the Loans rebuild. Each purchase already has its own schedule, so the fit per purchase is exact | No shared limit or available credit. Six Aplazo purchases look like six unrelated loans. Availability rules (per on-time cuota, whole plan, revolving) cannot be shown | **Good v1 / fallback** |
| **(b) Model as Credit cards, reusing `InstallmentPlan`** | Aplazo as a card with `cutDay`; each purchase an MSI/MSCI-like plan | Limit and available credit for free | `InstallmentPlan` is cut-bound and monthly-only. Aplazo's 15-day anchor, payment at checkout and flat fee + IVA cannot be expressed. The engine would invent minimum payments, PNGI and revolving interest. Coppel's per-purchase due dates would be forced onto the cut | **Reject** |
| **(c) Own type "Credit line"** | `CreditLine` (limit, availability rule, optional statement cut) → child plans from the generalized schedule engine | Matches every verified line: Aplazo, Mercado Crédito + MP loan, DiDi, Coppel. Cash drawdowns fit naturally | One more account type, UI and endpoints; the schedule engine must be decoupled from `Loan` first | **Target (v2)** |

Why (c) builds on (a): if the schedule engine is "a plan" (principal, cost model, frequency, anchor, n, day count, IVA placement, first payment at origination), then a Loan is a plan with no parent and a line drawdown is a plan with a parent. Moving from v1 to v2 is additive.

## 5. What the Loans rebuild must support (derived requirements)

| Requirement | Driven by (verified unless noted) | Current schema gap (`prisma/schema.prisma` `Loan`) |
|---|---|---|
| `paymentFrequency`: WEEKLY, BIWEEKLY, MONTHLY, SINGLE | Azteca, Kueski, Aplazo, Nu | Only `termMonths`, `monthlyPayment` |
| `termPeriods` separate from frequency | All | `termMonths` |
| Schedule anchor: EVERY_N_DAYS_FROM_START, CALENDAR_15_EOM (with "30th / 28th Feb" variant), SAME_DAY_NEXT_MONTH, DAY_OF_MONTH | Aplazo, Kueski, Aplazo "15 y 30", Coppel, MC/Nu/Klar | `startDate` only |
| `firstPaymentAtOrigination` and optional down payment % | Aplazo (incl. "0 Enganche" exception), Coppel 10–20% | — |
| `costModel`: AMORTIZING_DAILY (rate/360 × actual days on balance), AMORTIZING_PERIODIC, FLAT_FEE (% of principal), FLAT_ADD_ON (% for the whole term), ZERO | Kueski, MC/Nu/Klar, Aplazo, Coppel loans, promos | Single `interestRate` |
| Day count (ACTUAL_360 default) | Kueski contract cl. 5 | — |
| IVA placement: on interest (inside the installment), on the fee, none | Kueski, Aplazo, Coppel (unknown) | — |
| Rates and CATs above 999.99% | `Decimal(5,4)` holds up to 9.9999 (999.99%): Kueski's 486% rate (4.8600) fits; its 4,228.90% CAT (42.2890) and Aplazo EARs do not | Use a wider decimal if CAT or EAR is stored |
| Disbursement target: CASH vs MERCHANT | Kueski Pay, Aplazo, Coppel, Azteca Consumo | — |
| Late-fee rule: TIERED_FLAT (by unpaid capital, after N business days), PERCENT_OF_INSTALLMENT (after N grace days, with cap), MORATORIO_MULTIPLE (× ordinary rate), MONTHLY_PERCENT_OF_INSTALLMENT | Kueski, Aplazo, Mercado Lending, Coppel | Card `LATE_PAYMENT` commission can be the ledger entry |
| Prepayment mode: REDUCE_INSTALLMENT vs SHORTEN_TERM; `feeRefundableOnPrepay` | Kueski contract vs FAQ; Aplazo (fee sunk), Coppel Pay (interest rebate) | — |
| User overrides of any computed installment (the contract is the source of truth) | Every product: published examples are rounded (Kueski $0.54 gap) | — |
| (v2) Line availability rule: PAY_OFF_FIRST, ON_PLAN_PAYOFF, PER_ONTIME_INSTALLMENT, REVOLVING; limit consumption = principal or principal + fee | Kueski, MC / Aplazo, Aplazo revolvente, DiDi; Aplazo fee | — |

## 6. Worked comparison: the same $3,000 under the three types

Purchase: $3,000 on 2 Jan 2027.

| Type | Example | Schedule | Total paid | EAR |
|---|---|---|---|---|
| Credit line (flat fee + IVA) | Aplazo, 5 quincenas, 15% fee + IVA (inside the published 8–34% band) | $704.40 × 5 on 2 Jan, 17 Jan, 1 Feb, 16 Feb, 3 Mar | $3,522.00 | **645.6%** (on $2,295.60 actually financed) |
| Credit line (flat fee, band floor) | Aplazo, 5 quincenas, 8% + IVA | $655.68 × 5, same dates | $3,278.40 | 197.3% |
| Loan (merchant-funded, amortizing) | Kueski Pay, 6 quincenas, CAT-implied 6.04%/quincena + IVA | $629.52 × 6 on 15th / EOM dates | $3,777.13 | 308.6% without IVA; 408% with IVA |
| Credit card MSI | Bank card, 3 MSI, paid in full each statement | $1,000 at each of 3 cuts | $3,000 | 0% |

Formulas: flat fee `A = P·(1 + c·1.16)/n`. Amortizing `A = P·r/(1−(1+r)^−n)`. Effective period rate `i` solves `financed = Σ A/(1+i)^k`; `EAR = (1+i)^24 − 1`. Derivations: `fintech_and_bnpl.md` §1.6 and §2.4.

The headline percentage misleads in both directions. A "15%" fee on a 2-month plan costs more per year than "6% per quincena" on a 3-month plan, because the fee is charged on the full price while installment 1 is paid at checkout and the balance falls every 15 days. Savy should show the EAR or CAT, not the headline number.

## 7. Uncertainties

| Item | Status (31 Dec) | Impact on the decision |
|---|---|---|
| Kueski Pay concurrency | **Resolved**: issuer FAQ requires the previous purchase paid; contract is one crédito simple per purchase, no master line | Kueski Pay stays a Loan. Reclassify only if Kueski starts allowing concurrent purchases |
| Aplazo line restoration | **Resolved**: per on-time cuota for "revolvente" users (members included); per whole plan otherwise; a late cuota stops being revolving | Availability rule enum, not the type |
| Aplazo regulatory status | **Resolved**: not in SIPRES, no RECA contract; commercial lender | User-facing copy only |
| Mercado Crédito cost model and late fees | **Resolved in structure**: fixed rate ≤149%, level monthly amortization, no late fees, moratorio ≤ 2×. IVA on interest still unstated | Plan `costModel` = AMORTIZING; no effect on type |
| MP préstamo personal on the MC line | **Resolved**: separate crédito simple that draws on the same limit (help article + prospectus) | Credit line cash drawdown |
| MP bank license | **Resolved as "pending"**: Mercado Pago Wallet's CNBV application "en proceso de revisión" (prospectus, 30 Jun 2026); SIPRES still lists it as an IFPE | None for modeling |
| Coppel mechanics | **Resolved**: Coppel, S.A. de C.V. (PROFECO), sub-accounts + revolving clothing account, cut on the 20th, flat add-on loans | Credit line; clothing account is the one card-like edge case |
| Coppel merchandise rate / CAT; DiDi formula and contracts | **Open** | Plan-level overrides |
| Kueski amortization detail | **Formula resolved** (actual/360 on balance + IVA); the published example is rounded | Users must be able to override installment amounts |

## Next step

Ship v1 Loans with the generalized schedule engine from section 5 (option a), so a single BNPL purchase can already be tracked. Keep the plan model parent-agnostic so the `CreditLine` parent (option c) is additive in v2; its first customers are Aplazo, Mercado Crédito (+ MP loan), DiDi and Coppel.
