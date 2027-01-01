# Interest, amortization and IVA on Mexican installment loans (as of Dec 2026)

Research notes for the Loans module rebuild. Scope: traditional loans (personal, payroll/nómina, auto, mortgage, group microcredit). Covers interest calculation, amortization systems, payment frequency, and IVA. CAT is covered in [fees_insurance_and_cat.md](./fees_insurance_and_cat.md).

## Quick answer

| Topic | What to implement | Confidence |
|---|---|---|
| Interest base | `interest = unpaidPrincipal × annualRate / 360 × actualDaysInPeriod` | Verified in BBVA personal, payroll and auto contracts |
| Amortization system | French (constant payment) is the market default. German (constant principal) is a valid option, but no Mexican retail contract was found using it | French verified; German = assumption |
| What is "fixed" | BBVA fixes the payment **before IVA**. Capital + interest stay constant and IVA is added on top, so the total paid goes down a little each period | Verified (BBVA) |
| First payment | Often irregular: interest-only (+IVA) for the stub from disbursement to the first cut | Verified (BBVA) |
| Frequency | Monthly, biweekly (quincenal), weekly/biweekly for microcredit. The period rate is `annualRate / 360 × days` | Verified (BBVA, Compartamos) |
| Rate type | Retail consumer loans are fixed-rate. A fixed-term loan's rate cannot change except in a restructuring the client expressly accepts | Verified (CONDUSEF rule + BBVA) |
| IVA | 16% on interest (ordinary and moratorium) for loans to individuals without business activity. **Exempt** for mortgage loans for a home (casa habitación) | Verified (LIVA) |
| IVA base | By law (LIVA 18-A), banks, financial-system lenders and all card issuers owe IVA on **real** interest. All ex-ante figures found, including the CONDUSEF-mandated projection, use 16% of nominal. Default `NOMINAL`, optional `REAL_18A`, lender-reported IVA overrides. See [iva_on_interest.md](./iva_on_interest.md) | Law verified; billing practice unverified |

## Source index

- **[LTOSF]** Ley para la Transparencia y Ordenamiento de los Servicios Financieros, last reform DOF 14-Nov-2025 — https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf
- **[LIVA]** Ley del IVA, last reform DOF 12-Nov-2021 — https://www.diputados.gob.mx/LeyesBiblio/pdf/LIVA.pdf
- **[CDT-IC]** CONDUSEF, *Disposiciones de carácter general en materia de transparencia aplicables a las instituciones de crédito y SOFOM E.R.* (DOF 30-Oct-2014; PDF is the published text, later amendments not merged) — https://www.condusef.gob.mx/documentos/marco_legal/disposiciones-transparencia-if-sofom.pdf
- **[CDT-ENR]** CONDUSEF, same rules for SOFOM E.N.R. (DOF 11-Aug-2015) — https://www.condusef.gob.mx/documentos/marco_legal/disp-transp-sociedades-financieras-no-reguladas.pdf
- **[BBVA-PPI-K]** BBVA, *Préstamo Personal Inmediato* contract (RECA 0305-140-028344/10-00033-0125) — https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/prestamos-personales/ppi/Contrato_PPI.pdf
- **[BBVA-PPI-W]** BBVA PPI product page (CAT calculated 10-Jul-2026) — https://www.bbva.mx/personas/productos/creditos/prestamos-personales/prestamo-personal-inmediato.html
- **[BBVA-NOM-K]** BBVA *Creditón Nómina con Seguro de Vida y Desempleo* contract — https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/prestamos-personales/credito-de-nomina/contrato_nomina_con_seguro_de_vida_y_desempleo_0425.pdf
- **[BBVA-NOM-W]** BBVA payroll loan page — https://www.bbva.mx/personas/productos/creditos/prestamos-personales/prestamo-nomina.html
- **[BBVA-AUTO-K]** BBVA *Consumer Finance* auto loan contract — https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/credito-auto/contrato-credito-auto-Consumer-Finance.pdf
- **[BBVA-TAR]** BBVA *Tarifas y comisiones* (updated Oct-2026) — https://www.bbva.mx/content/dam/public-web/mexico/documents/tarifario-general/Tarifario.pdf
- **[CMP-G]** Compartamos Banco, *Crédito Grupal* page (CAT calculated 30-Sep-2026) — https://www.compartamos.com.mx/credito/credito-grupal
- **[LINF]** Ley del Infonavit, last reform DOF 21-Feb-2025 — https://www.condusef.gob.mx/documentos/marco_legal/LIFNVT-21022025.pdf

Not retrieved: Banorte (JS-only pages), Santander (HTTP 403), Banamex, HSBC, Banco Azteca (SPA, no server HTML), Coppel, Infonavit portal (HTTP 403), Fovissste. See Gaps.

---

## Q1. Interest calculation

### Takeaway

Mexican bank installment loans charge simple interest on the unpaid principal at `annualRate / 360 × actual calendar days` per period. Payments are computed as a French annuity, with the payment "fixed before IVA". Rates are annual and fixed for retail products. A fixed-term contract cannot raise its rate or add fees unless the loan is restructured and the client expressly consents.

### Cited findings

**Day count**
- BBVA personal loan (PPI): "la tasa anualizada de interés aplicable se dividirá entre 360 (TRESCIENTOS SESENTA) y el resultado se multiplicará por el número de los días naturales que integren el 'PERIODO DE INTERESES'… La tasa resultante se multiplicará por el saldo insoluto del 'CRÉDITO'." — [BBVA-PPI-K] cl. Novena. The same text appears in [BBVA-NOM-K].
- BBVA auto: interest = unpaid balance × annual rate ÷ 360 × "número de días efectivamente transcurridos durante cada 'PERÍODO DE INTERESES'". The interest period is one calendar month. — [BBVA-AUTO-K] cl. Cuarta I.
- Interest is charged only for elapsed periods: "no podrán cobrarse por adelantado y únicamente se cobrarán por periodos vencidos." — [BBVA-PPI-K]. This mirrors LTOSF art. 10: interest "no podrá ser exigido por adelantado, sino únicamente por períodos vencidos", for the credit types Banxico designates. — [LTOSF]

**Payment structure**
- BBVA PPI and payroll loans: "Pagos fijos quincenales o mensuales antes de IVA… El pago incluye capital, intereses e IVA. El primer pago será irregular y en el que únicamente se pagarán intereses (más IVA)." — [BBVA-PPI-W], [BBVA-NOM-W]
- Contract wording: principal is repaid in successive installments whose "importes serán iguales, en el entendido de que el primer pago será irregular y en el que únicamente se pagarán intereses (más IVA)." — [BBVA-PPI-K] cl. Sexta
- BBVA auto: "PAGO IRREGULAR" = the first interest + IVA payment, with no principal. "PAGO MENSUAL" = installment that includes amortization, interest and IVA. — [BBVA-AUTO-K]

**Frequency and interest periods**
- BBVA payroll and PPI: biweekly periods run from day 17 to day 1 of the next month, then from day 2 to day 16 (depending on the cut date). The first period starts on the disbursement date. — [BBVA-PPI-K] definition "PERIODO DE INTERESES"
- Compartamos group credit: weekly or biweekly payments, terms of 3–7 months, "tasa fija individualizada". Advertised annual fixed rate in weekly term: **72.43% before taxes**. CAT promedio **109.3% sin IVA** at 16 weeks for MXN 8,663.56. — [CMP-G]

**Fixed vs variable rate**
- LTOSF art. 9: ordinary and moratorium rates must be stated in **annual terms**. When a reference rate is agreed, substitute reference rates must also be agreed. — [LTOSF]
- CONDUSEF art. 19 II (banks) / art. 18 II (SOFOM ENR): in adhesion contracts for fixed-term credits and home loans, the entity cannot add fees, raise fees, or change interest rates "salvo en el caso de reestructuración previo consentimiento expreso del Usuario." — [CDT-IC], [CDT-ENR]
- BBVA PPI: "tasa anualizada fija… no será modificada durante la vigencia… salvo en caso de reestructuración, previo consentimiento expreso". Range 25.75%–39.95% sin IVA (PPI); 23.75%–37.45% sin IVA (payroll). — [BBVA-PPI-K], [BBVA-PPI-W], [BBVA-NOM-W]
- BBVA mortgages are fixed. *Hipoteca Creciente* uses pre-agreed **step rates**: 10.40% in years 1–3, 11.20% in years 4–6, 12.00% from year 7. — [BBVA-TAR]

**Infonavit**
- Ley del Infonavit art. 44 (reformed DOF 21-Feb-2025): "Estará prohibida la actualización del saldo" of worker housing credits. Credits accrue interest on the adjusted balance at the rate set by the Board. Maximum term 30 years. — [LINF]

### Inferences

**1. Period rate.** The engine should use `periodRate = annualRate × days / 360`, with `days` = actual days between period boundaries.
- Monthly: 28–31 days. For a 30% annual rate, interest on 100,000 is 2,333.33 (28 d), 2,500.00 (30 d) or 2,583.33 (31 d).
- Biweekly: 14–16 days.
- Weekly: 7 days → `0.30 × 7/360 = 0.5833%`. This is slightly more than `0.30/52 = 0.5769%`.

**2. Fixed payment vs actual days.** The payment is computed once from a nominal period rate (monthly `r = annualRate/12`, biweekly `annualRate/24`). Real interest then uses actual days. Any drift lands in the last payment.
- This is how a fixed "pago fijo" coexists with actual/360 interest.
- Assumption: no contract states how drift is settled. Model it as a last-payment adjustment.

**3. Stub (irregular) first period.** If disbursement falls mid-period, the first payment is `principal × rate/360 × stubDays` plus IVA. Principal amortization starts on the next payment.

**4. Variable rates.** No retail consumer loan with a variable rate was found among the sources fetched. Support `rateType: FIXED | STEPPED (schedule of rates by period range) | VARIABLE (reference + spread)`. For VARIABLE, the period rate is taken at the reset date (unverified convention; see Gaps).

**5. Infonavit.** The 2025 reform means newer Infonavit credits are no longer indexed (VSM/UMA updates). Legacy credits in VSM/UMA exist, and their balances were updated by index. Model legacy Infonavit as "balance in units × unit value", or let the user enter the pesos balance from the statement. Low priority.

### Gaps

- The Banxico rule that governs pagos anticipados and amortization tables **for banks** was not located: CONDUSEF [CDT-IC] art. 12 defers to "las disposiciones que al efecto emita el Banco de México", and banxico.org.mx blocks directory browsing.
- No retail contract found that uses German (constant principal) amortization or 365-day interest.
- No variable-rate consumer loan contract retrieved (variable mortgages, if any, unverified).
- Infonavit and Fovissste rate tables, the VSM→pesos conversion program, and UMA rules: not retrieved (Infonavit portal HTTP 403).

---

## Q1b. French vs German amortization: formulas

### Takeaway

French (constant payment) is what users will see on Mexican bank schedules. German (constant principal) gives lower total interest and higher early payments. The simulator should offer both, with French as the default.

### Formulas

| System | Payment k (before IVA) | Interest k | Principal k |
|---|---|---|---|
| French | `A = P·r / (1 − (1+r)^−n)` (constant) | `I_k = B_{k−1}·r` | `C_k = A − I_k` |
| German | `C + I_k` (declines) | `I_k = B_{k−1}·r` | `C = P / n` (constant) |
| French, fixed **with** IVA | `A' = P·r' / (1 − (1+r')^−n)`, where `r' = r·1.16` | `I_k = B_{k−1}·r` | `C_k = A' − I_k − 0.16·I_k` |

Here `B_k = B_{k−1} − C_k`, and `IVA_k = 0.16 · I_k` when IVA applies.

**"Fixed before IVA" vs "fixed with IVA"**
- BBVA states "pagos fijos… antes de IVA" ([BBVA-PPI-W]). The first row of the table is therefore the bank-verified variant.
- The "fixed with IVA" variant is common in simulators (assumption). It is included so a user can match a lender whose total payment never changes.

---

## Worked example A (test fixture): 100,000 MXN, 36 months, 30% annual, IVA 16%

**Assumptions:** monthly periods of 30/360 (`r = 0.30/12 = 0.025`), no fees, no insurance, payment fixed before IVA (BBVA-style). Amounts are rounded half-up to cents each period, and the last payment absorbs the residual.

**Payment:** `A = 100,000 × 0.025 / (1 − 1.025^−36) = 4,245.157674…` → **4,245.16**

| k | Principal | Interest | IVA (16%) | Total paid | Balance after |
|---|---:|---:|---:|---:|---:|
| 1 | 1,745.16 | 2,500.00 | 400.00 | 4,645.16 | 98,254.84 |
| 2 | 1,788.79 | 2,456.37 | 393.02 | 4,638.18 | 96,466.05 |
| 3 | 1,833.51 | 2,411.65 | 385.86 | 4,631.02 | 94,632.54 |
| … | | | | | |
| 12 | — | — | — | — | 75,924.54 |
| 13 | 2,347.05 | 1,898.11 | 303.70 | 4,548.86 | 73,577.49 |
| … | | | | | |
| 35 | 4,040.61 | 204.55 | 32.73 | 4,277.89 | 4,141.45 |
| 36 | 4,141.45 | 103.54 | 16.57 | 4,261.56 | 0.00 |

**Totals:** interest **52,825.59**, IVA **8,452.09**, total paid **161,277.68**.

### Variant A2: payment fixed including IVA

`r' = 0.029`, so `A' = 4,512.29` every month (last payment 4,512.46).
- Row 1: interest 2,500.00, IVA 400.00, principal 1,612.29.
- Totals: interest **53,829.83**, IVA **8,612.78**, paid **162,442.61**.
- Principal amortizes more slowly in the early months, so total interest is higher than in Model A.

### Variant A3: German (constant principal)

Principal **2,777.78** each month.
- Row 1: 2,777.78 + 2,500.00 + 400.00 = **5,677.78**
- Row 2: 2,777.78 + 2,430.56 + 388.89 = **5,597.23**
- Row 36: 2,777.78 + 69.44 + 11.11 = **2,858.33**
- Totals: interest **46,250.00**, IVA **7,400.00**, paid **153,650.00**.

### Variant A4: actual-day interest and stub period

- Period of 31 days on 100,000: interest `100,000 × 0.30/360 × 31` = **2,583.33**, IVA **413.33**. Compare 2,500.00 on 30/360.
- Irregular first payment after a 10-day stub: interest **833.33**, IVA **133.33**, no principal.

### Variant A5: biweekly (quincenal), 72 payments

`r = 0.30/24 = 0.0125` → `A` = **2,114.50** before IVA. Total interest ≈ 52,244.10 (before IVA).

### Test assertions to encode

- `A(100000, 0.025, 36) = 4245.16`
- Row 1: interest 2,500.00 / IVA 400.00 / principal 1,745.16
- Balance after payment 12 = 75,924.54
- `sum(interest) = 52,825.59` with half-up cent rounding per row and a last-row residual adjustment
- With-IVA fixed payment = 4,512.29

---

## Q2. IVA on interest

### Takeaway

- **Consumer loans** (personal, payroll, auto, group) to individuals without business activity: 16% IVA on interest, including moratorium interest. It is added to each installment.
- **Mortgage loans for a home:** interest is IVA-exempt. Fees charged at origination of such loans are also exempt.
- **Life insurance** premiums and credit-to-housing insurance are exempt.
- **Other fees:** 16% IVA.
- By statute, banks, financial-system lenders and card issuers compute IVA on **real** interest (nominal minus UDI inflation). Lenders outside 18-A use nominal. Billing practice is unverified. Full analysis, evidence and worked comparison: [iva_on_interest.md](./iva_on_interest.md).

### Cited findings

- LIVA art. 1: rate **16%**, and IVA is never part of the taxed value. — [LIVA]
- LIVA art. 15 X b): interest received by banks and regulated financial entities is exempt, but "no será aplicable… tratándose de créditos otorgados a personas físicas que no desarrollen actividades empresariales, o no presten servicios personales independientes, o no otorguen el uso o goce temporal de bienes inmuebles." Consumer loans to individuals are therefore taxed. — [LIVA]
- LIVA art. 15 X b), second paragraph: loans to individuals with those activities are exempt when they finance capital goods (bienes de inversión), or are refaccionario / habilitación o avío credits, and the borrower is in the RFC. — [LIVA]
- LIVA art. 15 X d): exempt interest that comes "de créditos hipotecarios o con garantía fiduciaria para la adquisición, ampliación, construcción o reparación de bienes inmuebles destinados a casa habitación." — [LIVA]
- LIVA art. 15 I: fees and other charges the borrower pays the lender for granting such mortgage credits are exempt, "salvo aquéllas que se originen con posterioridad a la autorización del citado crédito o que se deban pagar a terceros." — [LIVA]
- LIVA art. 15 IX: exempt insurance includes "los seguros de crédito a la vivienda que cubran el riesgo de incumplimiento de los deudores de créditos hipotecarios" and "los seguros de vida ya sea que cubran el riesgo de muerte u otorguen rentas vitalicias o pensiones". — [LIVA]
- LIVA art. 18-A: for credits from financial-system institutions, the taxable value is "el valor real de los intereses devengados". Real rate = period rate − period inflation, with inflation = UDI(last day) / UDI(day before the first day) − 1. No IVA is due when the period rate ≤ inflation. Fees and penalties are not part of the interest, "excepto los intereses moratorios". — [LIVA]
- BBVA states rates "sin IVA" and payments "antes de IVA", and says the payment "incluye capital, intereses e IVA". The first stub payment is "intereses (más IVA)". Fees are "+ IVA". — [BBVA-PPI-W], [BBVA-NOM-W], [BBVA-AUTO-W]
- BBVA mortgage fees in the tariff schedule are mostly "más IVA" (e.g., approval costs MXN 672.41 + IVA; monthly administration 0.015%–0.030% + IVA). The origination fee (1.00% / 0.50%) is shown with no "+ IVA". — [BBVA-TAR]

### Inferences

**Model per loan:**
- `ivaOnInterest: boolean`: default `true` for PERSONAL / PAYROLL / AUTO / GROUP, `false` for MORTGAGE (home).
- `ivaRate = 0.16`.

**IVA on fees** is a separate flag:
- Default `true`.
- Mortgage origination fees: `false`.
- BBVA charges IVA on some later mortgage fees. This is consistent with LIVA 15 I ("con posterioridad a la autorización").

**Real-interest IVA (18-A).** Example with Banxico UDI, Nov 2026 (inflation 0.8293%): 2.5% monthly on 100,000 gives `IVA = 0.16 × 100,000 × (0.025 − 0.008293)` = **267.31**, versus 400.00 on nominal interest. More months and cases are in [iva_on_interest.md](./iva_on_interest.md).
- Bank marketing ("+IVA", "pagos fijos antes de IVA"), the Banamex simulator and the CONDUSEF statement projection formula all use nominal.
- Default `ivaBase: NOMINAL`, with an optional `REAL_18A` mode. Store the IVA the lender actually reports when the user records a real payment.

**Border zone.** The 8% rate comes from a decree, not LIVA art. 1. The decree's IVA stimulus does not exclude financial institutions, but no lender was found applying it to interest. Keep `ivaRate` configurable and default to 16%. See [iva_on_interest.md](./iva_on_interest.md).

### Gaps

- No real statement, lender document or SAT rule (RMF) found that shows whether lenders bill IVA on nominal or real interest. See the gaps in [iva_on_interest.md](./iva_on_interest.md).
- Border-region IVA on interest: law reading only, no lender confirmation.
- A SOFOM ENR is in the financial system (so 18-A applies) only if it passes the LISR art. 7 70% test. Their consumer loans to individuals are taxed either way per the "personas físicas" carve-out.

---

## Q3. CAT pointer

See [fees_insurance_and_cat.md](./fees_insurance_and_cat.md) for the CAT definition, formula (Banxico Circular 21/2009) and simulator algorithm. The key facts for this file:
- CAT excludes IVA.
- It uses uniform periods (12 per year for monthly loans, 24 for biweekly, 52 for weekly).
- It is informational and never drives charges.

## Next step

Feed Worked Example A into unit tests for the amortization engine (`French` and `German`, `ivaMode: BEFORE_IVA_FIXED | WITH_IVA_FIXED`). Then continue with [prepayments_and_late_payments.md](./prepayments_and_late_payments.md) for dynamic recalculation.
