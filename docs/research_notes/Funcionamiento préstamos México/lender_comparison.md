# How Mexican lenders word their installment-loan contracts (as of Dec 2026)

Research notes for the Loans module rebuild. This file compares the contract terms that change how a schedule is computed: interest formula, payment frequency, prepayment, late charges, payment application order and acceleration. Sources are the adhesion contracts each lender registered with CONDUSEF's RECA registry, because most bank product pages block automated access.

## Quick answer

Every bank contract reviewed follows the same legal skeleton (Banxico Circular 16/2007 for prepayments), but four parameters differ by lender and must be configurable in Savy:

| Parameter | Range found | Engine setting |
|---|---|---|
| Interest day count | 30/360 fixed period (HSBC), 30.41/360 (Banorte), 30.4166-day periods with monthly rate /30 (Santander), actual days/360 on daily balance (Banamex, Scotiabank, BanCoppel) | `dayCount: FIXED_30_360 \| ACTUAL_360_DAILY_BALANCE` |
| Late charge | Moratorium **2× ordinary** (BBVA, Banorte), **1.2× ordinary** (Banamex), **2× TIIE de Fondeo** (HSBC), **0.5% per day** (Azteca Credimax); fixed fee only, no moratorium (Santander, Scotiabank, HSBC when the carátula says so) | `lateMode` + `moratoriumRateRule: MULTIPLE_OF_ORDINARY \| MULTIPLE_OF_TIIE \| FIXED_ANNUAL` |
| Prepayment effect | Default reduce payment; reduce term on request (Santander, Banamex, Banorte, Azteca, BanCoppel); client picks in the application (HSBC); **reduce payment only** (Scotiabank payroll) | `prepaymentModesAllowed[]`, `defaultMode` |
| Prepayment fee | None in all bank personal/payroll contracts reviewed, **except** Azteca Credimax: **6% on total prepayment** | `prepaymentFee` |

## Source index

All RECA files were downloaded from `https://registros.condusef.gob.mx/reca/` (the registry's public search, `busqueda.php`, and its document links). The RECA number printed on each document is quoted. Where the "vigente" version page had no documents attached, the documents come from the version reached through the registration number, noted as "(version …)".

- **[BNT-NOM]** Banorte *Crédito de Nómina*, RECA 0351-450-037773/03-01992-0826
  - Contract: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/143277c.pdf
  - Carátula: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/579903a.pdf
  - Amortization table: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/579905a.pdf
- **[SAN-CON]** Santander *Contrato Único de Crédito al Consumo* (Crédito Personal and Crédito Nómina Santander), RECA 0307-140-037850/04-01285-0525
  - Contract: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/134815c.pdf
  - Fee clause: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/530395a.pdf
  - Personal-loan carátula: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/530396a.pdf
  - Amortization table: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/530399a.pdf
- **[BMX-CP]** Banamex *Crédito Personal Banamex* (version 0300-140-000731/30-00405-0226; current RECA 0300-140-000731/31-02600-1026)
  - Contract: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/140042c.pdf
  - Amortization table: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/569222a.pdf
- **[HSBC-CP]** HSBC *Contratos de apertura de crédito simple y/o en cuenta corriente* (Crédito Personal / Nómina), RECA 0310-140-030613/07-01703-0725
  - Contract: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/135666c.pdf
  - Personal-loan carátula: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/535328a.pdf
  - Personal-loan table: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/535333a.pdf
- **[SCO-NOM]** Scotiabank *Préstamo de Nómina* (documents of version 0319-450-042115/02-02234-0825; current RECA 0319-450-042115/03-02562-1026)
  - Contract: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/136700c.pdf
  - Carátula: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/545955a.pdf
  - Amortization table: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/545953a.pdf
- **[AZT-CMX]** Banco Azteca *Credimax* (crédito simple con garantía prendaria; contract text shows RECA 0350-439-025311/12-01624-0625; current 0350-439-025311/13-02948-1226)
  - Contract: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/135515c.pdf
  - Carátula: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/534570a.pdf
  - Amortization table: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/534573a.pdf
- **[BCP-PM]** BanCoppel *Préstamo Más BanCoppel*, RECA 1654-140-034142/13-03172-1226
  - Contract: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/141527c.pdf
  - Carátula: https://registros.condusef.gob.mx/reca/admin/contratos_anexos/570255a.pdf
  - Rates and fees annex (blank template): https://registros.condusef.gob.mx/reca/admin/contratos_anexos/570257a.pdf
- **[BBVA]** BBVA PPI, payroll and auto contracts: see [prepayments_and_late_payments.md](./prepayments_and_late_payments.md) source index.
- **[C16-2007]** Banxico Circular 16/2007 (prepayments, banks) — https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-16-2007/%7B7360B198-99FB-54DC-E0AB-ED44DCFC39A8%7D.pdf
- **[C13-2007]** Banxico Circular 13/2007 (no interest in advance) — https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-13-2007/%7BD53DC2D1-3369-05F4-39A1-8174B4FB4B2B%7D.pdf
- **[LINFO]** Ley del Infonavit, last reform DOF 21-Feb-2025 — https://www.diputados.gob.mx/LeyesBiblio/pdf/LIFNVT.pdf

---

## Comparison table (verified from the contracts above)

| Lender / product | Ordinary interest formula | Frequency | Prepayment | Late charge | Payment application order |
|---|---|---|---|---|---|
| **BBVA** PPI / payroll / auto | See [interest_and_amortization.md](./interest_and_amortization.md) | See existing notes | Reduce payment; reduce term "cuando esta opción se encuentre habilitada" | PPI/payroll: moratorium 2× ordinary, /360, daily. Auto: fixed 670 MXN + IVA | Auto: late fee → legal costs → interest → principal |
| **Banorte** Nómina | `rate/360 × 30.41` per period on the unpaid balance; first period by actual days | Follows the client's payroll frequency | Reduce payment (option "A"); reduce term (option "B") where enabled; updated table and receipt | **Late fee**: % of the overdue balance + IVA, from the **6th calendar day** after the due date, for up to **3 consecutive missed payments**. **Moratorium** 2× ordinary, /360, actual days, from the day after the **3rd consecutive** missed payment. Never both in the same period | Taxes → fees → moratorium → insurance → overdue ordinary interest → overdue principal → current ordinary interest → principal not yet due |
| **Santander** Personal / Nómina | Level payment with monthly rate = annual/12; interest = balance × (monthly rate/30) × days; periods of 30.4166 days (monthly), 15.2083 (biweekly), 14 (catorcenal) | Monthly, biweekly, catorcenal, weekly (payroll) | Must be ≥ one installment "o múltiplos enteros de dicho importe". Reduce payment by default; reduce term if requested **in writing** | **No moratorium** ("Tasa de Interés Anual Moratoria No Aplica"). Fixed "Penalización Gastos de Cobranza" + IVA per event, max 3 consecutive months: personal 200 MXN (monthly); payroll 100 / 50 / 25 MXN (monthly / biweekly-catorcenal / weekly) | Taxes → fees → ordinary interest → principal |
| **Banamex** Crédito Personal | Daily: `rate/360 × unpaid balance × days between cut dates`; level payment formula with annual/12; rate cap 50% | Monthly | Defined as an **extra payment after the period's due amount is paid**. Reduce payment by default; reduce term if agreed. New table sent with the next statement | **Moratorium 1.2× ordinary**, /360, on overdue principal × days late. Once the credit is "vencido" or accelerated, moratorium runs on the **whole unpaid balance** | IVA of moratorium → moratorium → IVA of fees → fees → IVA of interest → interest → principal, by due-date order |
| **HSBC** Personal / Nómina (simple) | `rate/360 × 30 × unpaid balance` (fixed 30-day month) | Monthly or biweekly | Applied **"en orden inverso al vencimiento"** (to the last installments first), effective from the application date. Client picks reduce-payment or reduce-term **in the application** | Either moratorium (**2× TIIE de Fondeo**, on overdue amounts, or on the whole balance after acceleration) **or** late fee; the carátula says which. Personal-loan carátula: moratorium "No aplica", late fee **366 MXN** per event | Court costs → moratorium → ordinary interest → principal |
| **Scotiabank** Nómina | `rate × balance / 360 × actual days` | Weekly, biweekly or monthly per payroll (monthly via ATM) | **Reduce payment only**, same term; request at a branch; balance quote valid that day only | No moratorium on the carátula. Late fee **min(100 MXN, amount in default) + IVA** | Overdue first, then current; within each: IVA → fees → overdue interest → current interest → overdue principal → current principal |
| **Banco Azteca** Credimax (secured by the goods bought) | "Sobre saldos globales": capital × rate / 360 × days of the term (see inference below) | Weekly, biweekly or monthly | Reduce payment or reduce term. **Carátula: "Prepago: 6% – Penalización por pago anticipado de crédito; total"** | Moratorium **0.5 × 360 = 180% annual** (0.5% per day) on the unpaid amount + IVA; no late fee | IVA of moratorium → moratorium → accessories → IVA of interest → interest → IVA of fees → fees → principal |
| **BanCoppel** Préstamo Más | Daily balance × rate / 360 × actual days | Monthly | Reduce payment by default; reduce term if agreed. Total payoff = unpaid balance **plus interest and accessories to that date** | Moratorium on the overdue amount /360 × days late, **"con independencia de los intereses ordinarios que se generen"**. Rate in an annex (blank in RECA) | IVA fees → fees → IVA moratorium → moratorium → IVA overdue interest → overdue interest → IVA current interest → current interest → overdue principal → current principal |

Common pattern in the contracts read: interest only in arrears (no advance interest; Banxico Circular 13/2007 requires it), due dates on non-business days roll to the next business day without charges, acceleration (vencimiento anticipado) allowed on any missed installment, and the "pago adelantado" signed legend for advances above one installment (Circular 16/2007 §2.2).

### Extra details worth modeling

- **Banamex grace extension:** if the client is current, the due date "se extenderá, para el periodo en curso, hasta por 6 (seis) días naturales". — [BMX-CP]
- **Banamex and Santander last installment:** the last fixed payment "podrá diferir del resto" (Banamex, because of first-period stub interest) and "podrá ser inferior al importe del resto" (Santander). — [BMX-CP], [SAN-CON]
- **Banorte:** BBVA-style signed legend for advances; the updated table is delivered for each prepayment; "En los estados de cuenta se informarán las nuevas condiciones del saldo insoluto o plazo restante". — [BNT-NOM] cl. 11
- **Fees on opening:** Santander "Disposición del Crédito Efectivo" **1.75%** (personal) and up to **12.00%** (payroll) + IVA, on the amount disbursed; the bank may charge less. — [SAN-CON] fee clause. Banorte "Contratación – Crédito" fixed amount + IVA. — [BNT-NOM] carátula. HSBC "Contratación – Crédito" % per disposition. — [HSBC-CP]
- **Insurance:** Banorte payroll requires life insurance (unemployment optional). Santander requires an insurance scheme (life, disability, unemployment variants) and may contract it on the client's behalf. Scotiabank tables show financed life + unemployment premiums. — [BNT-NOM], [SAN-CON], [SCO-NOM]

### Inferences

- **Azteca Credimax interest may be add-on (flat):** "sobre saldos globales… multiplicando el saldo de capital del crédito por la tasa fija… entre 360… por los días que correspondan al plazo". Read literally, interest is computed once on the original capital for the whole term and spread over installments. The RECA table template is blank, so this is **not confirmed**. Savy should support `interestMethod: FLAT` for this lender type and warn that its CAT is much higher than the nominal rate.
- **Fixed-period vs. daily accrual** matters for the simulator only at the first period and after mid-period prepayments. For fixed-period contracts (HSBC, Banorte, Santander), a level-payment schedule with `rate/12` (or `rate × 30.41/360`) reproduces the bank table. For daily-balance contracts (Banamex, Scotiabank, BanCoppel), use actual days between cut dates.
- **Late-charge templates for the UI** (user picks one, values editable):
  - `BBVA_LIKE`: moratorium 2× ordinary on overdue principal.
  - `BANORTE_LIKE`: % fee on overdue balance from day 6 for 3 missed payments, then moratorium 2×.
  - `BANAMEX_LIKE`: moratorium 1.2× ordinary; whole balance after acceleration.
  - `FIXED_FEE`: Santander / Scotiabank / HSBC personal.
  - `TIIE_BASED`: HSBC 2× TIIE de Fondeo.

---

## Infonavit and Fovissste (brief)

### Verified

- Infonavit credits: term "no mayor de treinta años"; they accrue interest on the adjusted balance at the rate set by the Board. Since the reform of DOF 21-Feb-2025, art. 44 says: "Estará prohibida la actualización del saldo, el pago por concepto de amortización o los accesorios de los créditos" granted to workers under art. 42 II. — [LINFO] art. 44
- When a borrower loses salaried income, Infonavit grants payment extensions (prórrogas) of principal and ordinary interest, retroactive to the loss of income, and "Durante dichas prórrogas no se generarán intereses ordinarios". — [LINFO] art. 41
- Infonavit credits carry Institute-paid insurance for total permanent disability or death that releases the debt. — [LINFO] art. 51
- Minimum-wage (VSM) indexation: under the 2016 desindexation reform, Infonavit could keep granting credits referenced to the minimum wage for 720 days, and existing contracts that use the minimum wage "no se modificarán por la Unidad de Medida y Actualización, salvo que las partes acuerden expresamente lo contrario". — [LINFO] transitorios of the DOF 27-Apr-2016 decree

### Inferences

- For Savy, Infonavit loans need two modes: **legacy VSM** (balance in VSM, converted at the current minimum wage; the payment changes yearly) and **pesos** (fixed). The Feb-2025 prohibition on "actualización del saldo" suggests no new indexed balances, but how it applies to legacy VSM credits was **not verified**.
- Payroll deduction (descuento vía nómina) makes Infonavit payments behave like payroll loans: no late fee while employed; extensions on unemployment.

### Gaps

- Infonavit's current interest rates, the VSM→pesos conversion programs, and the effect of the 2025 art. 44 reform on legacy VSM balances: not retrieved.
- Fovissste (Ley del ISSSTE) credit terms: not retrieved.
- Coppel retail credit (Coppel S.A. de C.V., not BanCoppel) is not a bank product and has no RECA contract in the search results; see [fintech_and_bnpl.md](./fintech_and_bnpl.md).
- Auto-loan contracts for Banorte, Santander, Scotiabank and Azteca are registered in RECA (e.g., Banorte *Autoestrene*, Santander *Súper Auto*, Scotiabank *Crediauto*) but were not read.
- Mortgage contracts (HSBC, Santander, Banorte) and their prepayment fees: not read.
