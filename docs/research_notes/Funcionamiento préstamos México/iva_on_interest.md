# IVA on loan and credit-card interest: nominal or real base? (as of 30 Dec 2026)

**Verdict.** The law says **real** interest for banks, financial-system lenders and every card issuer (LIVA art. 18-A). What lenders actually bill could not be confirmed: no real statement, contract clause or SAT rule was found that states the method. Every forward-looking figure that was found is computed as **16% of nominal interest**: the Banamex simulator, Kueski's sample loan and the statement simulation formula that CONDUSEF requires. Savy keeps **nominal as the default** for projections, treats the IVA printed on the statement as the source of truth, and adds an optional `REAL_18A` mode.

## Quick answer

| Lender / product | Base set by law | Billing practice | What Savy does |
|---|---|---|---|
| Banks (instituciones de crédito): personal, payroll, auto, cards | **Real** (18-A, via LISR art. 7) | Not verified. All published projections use nominal | Default `NOMINAL`, option `REAL_18A`, statement overrides |
| SOFOM (E.R. or E.N.R.) that passes the LISR 70% test (e.g., Kueski) | **Real** | Not verified. Kueski's sample matches nominal (an ex-ante figure, so weak evidence) | Same |
| SOFIPO, uniones de crédito, arrendadoras financieras | **Real** | Not verified | Same |
| Any **card** issued by the creditor (department stores such as Liverpool or Coppel, fintech cards) | **Real**, even when the issuer is not a financial institution (second clause of 18-A) | Not verified | Same |
| Lenders outside 18-A with no card (SOFOM failing the 70% test, PROFECO-registered lenders, SOCAPs, merchant installment sales, private loans) | **Nominal** (LIVA art. 18, last paragraph) | Nominal | `NOMINAL` |
| Home mortgage of an individual | **Exempt** (15 X d) | Exempt | IVA off |
| Credit to a business individual or company from a financial institution | **Exempt** (15 X b), **except cards** | — | IVA off, toggle on for cards |

**Confidence:**
- High on what the law says.
- Low to medium on billing practice, either way.
- High that a nominal default matches what users see **before** a charge (simulators, carátulas, the CONDUSEF projection).

## Why this matters: worked comparison

Inputs: 100,000 MXN balance, 30% annual, 30-day month (`r = 0.30/360 × 30 = 2.5%`), IVA 16%. Inflation comes from Banxico UDI values (series SP68257, table CP150), using the 18-A formula `UDI(last day) / UDI(day before the first day) − 1`.

| Month (2026) | UDI start → end | Period inflation | Interest | IVA nominal | IVA real (18-A) | IVA ÷ interest |
|---|---|---|---|---|---|---|
| Jun (deflation) | 8.838844 → 8.815225 | −0.2672% | 2,500.00 | 400.00 | **442.75** | 17.71% |
| Sep | 8.810483 → 8.834094 | 0.2680% | 2,500.00 | 400.00 | **357.12** | 14.28% |
| Nov | 8.874953 → 8.948556 | 0.8293% | 2,500.00 | 400.00 | **267.31** | 10.69% |

Sensitivity:

| Case | Interest | IVA nominal | IVA real | Gap as % of interest + IVA |
|---|---|---|---|---|
| Card 20,000 at 60%, Oct 2026 (31 days, inflation 0.4625%) | 1,033.33 | 165.33 | 150.53 | 1.2% |
| Auto loan 100,000 at 12%, Nov 2026 | 1,000.00 | 160.00 | 27.31 | 11.4% |

Takeaways:

- At **card rates** (60–90%) the two bases differ by about 1% of the period charge. The current nominal model is close enough, and reconciliation absorbs the rest.
- At **low loan rates** (auto, payroll at 12–25%) the gap is large. Here the mode matters, and the user's statement must win.
- In **deflation months** real-base IVA is **above** 16% of interest. If a statement shows IVA ÷ interest that changes month to month (and sometimes exceeds 0.16), the lender uses 18-A. A ratio that is always exactly 0.16 (± cent rounding) means nominal. Reconciliation can detect this.
- Over all of 2026, UDI went from 8.665387 (31 Dec 2025) to 9.023079 (31 Dec 2026), or **4.13%**. On a 30% loan, real-base IVA therefore averages about `0.16 × (30 − 4.13) / 30` ≈ **13.8% of nominal interest**.

## Evidence

Strength: **P** = primary law or regulation, **L** = lender document, **S** = secondary.

| # | Source | Strength | What it shows | Points to |
|---|---|---|---|---|
| E1 | LIVA art. 18-A — https://www.diputados.gob.mx/LeyesBiblio/pdf/LIVA.pdf | P | "Se considerará como valor… el valor real de los intereses devengados cuando éstos deriven de créditos otorgados por las instituciones del sistema financiero a que se refiere el artículo 7o. de la LISR; en créditos otorgados a través de contratos de apertura de crédito o cuenta corriente en los que el acreditado… pueda disponer del crédito mediante el uso de tarjetas expedidas por el acreedor; y de operaciones de arrendamiento financiero." Real rate = period rate − UDI inflation. No IVA when rate ≤ inflation. Moratorium interest is part of the interest | **Real** (law) |
| E2 | LISR art. 7 (last reform DOF 13-11-2026) — https://www.diputados.gob.mx/LeyesBiblio/pdf/LISR.pdf | P | The financial system includes "instituciones de crédito… arrendadoras financieras, uniones de crédito, sociedades financieras populares…" and SOFOMs whose credit assets or income are ≥ 70% of the total | Scope of 18-A |
| E3 | RLIVA art. 16 (DOF 25-09-2014) — https://www.diputados.gob.mx/LeyesBiblio/regley/Reg_LIVA_250914.pdf | P | Financial-system taxpayers may include in their creditable-IVA proportion "la parte de los intereses sobre la cual no paguen el impuesto en los términos del artículo 18-A". The regulation assumes part of the interest goes untaxed | **Real** (law) |
| E4 | LIVA art. 17 | P | IVA on 18-A interest is due "conforme éstos se devenguen" (on accrual), not when paid | Per-period IVA |
| E5 | CONDUSEF, *Acuerdo… estado de cuenta* (DOF 29-12-2022), p. 625 of the DOF edition (formula image on PDF p. 12) — https://www.condusef.gob.mx/documentos/marco_legal/Acuerdo_estado_de_cuenta.pdf | P (regulator) | The mandatory payment-scenario table on every card statement projects `Monto de intereses_i = Saldo revolvente_i × Tasa de interés mensual ordinaria` and **`IVA de intereses_i = Monto de intereses_i · Tasa IVA aplicable`**. It also tells issuers to "estimar los valores que no se conozcan" and hold them constant | **Nominal** for projections (the regulator's own model) |
| E6 | Banamex "Pagos Fijos" calculator code and FAQ — see [msci_iva_placement.md](../Funcionamiento%20tarjetas%20de%20cr%C3%A9dito%20M%C3%A9xico/msci_iva_placement.md) E1–E3 | L | `IVA_k = 0.16 × interest_k`, labelled "IVA (16%)". Disclaimer: "el monto que te mostramos es aproximado" | **Nominal** (ex-ante) |
| E7 | Kueski sample loan: "Por $1,000 pagarías $1,101.87 incluyendo IVA de los intereses" — see [fintech_and_bnpl.md](./fintech_and_bnpl.md) | L | A 16%-nominal model gives 1,101.33. A real base (≈0.3% inflation per quincena in Mar–May 2026) would land about 1.3 MXN **lower**, further from the published figure | **Nominal** (ex-ante, weak) |
| E8 | BBVA card contract (Tarjeta Azul) — https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/tarjetas/TDC_Azul.pdf | L | "El importe del 'IMPUESTO AL VALOR AGREGADO' que cause el monto total de los intereses y comisiones…"; fees "no incluyen el IVA que deba trasladarse… conforme a la legislación fiscal aplicable" | Neutral (defers to the law) |
| E9 | Nu card contract — https://cdn.nubank.com.mx/mex/credito/contrato.pdf | L | "El monto de los intereses… causará IVA". Payments go to IVA first | Neutral |
| E10 | BBVA PPI, payroll and auto contracts (URLs in [interest_and_amortization.md](./interest_and_amortization.md)) | L | Rates "sin IVA", "intereses (más IVA)". No base stated | Neutral |
| E11 | CONDUSEF statement template — https://nuevoestadodecuentadetdc.condusef.gob.mx/pdf/Estado%20de%20Cuenta%20Universal.pdf | P (regulator) | Separate "IVA de intereses y comisiones" and per-plan "IVA de intereses del periodo" fields. The amount is reported, not derived | Neutral; enables reconciliation |

### Why the ex-ante evidence does not settle it

Simulators, carátulas and the CONDUSEF projection cannot know future UDI values, so they must use either a flat rate or an inflation guess. CONDUSEF chose the flat rate. This shows what users are **shown** before a charge. It does not prove what is **billed** at the cut. At the cut date the UDI is already published (Banxico publishes UDI values weeks ahead; on 30 Dec 2026 the table already ran to 10 Jan 2027), so an issuer could apply 18-A exactly.

## Side questions

| Question | Answer | Source / confidence |
|---|---|---|
| (a) 8% border IVA on interest? | **Possibly.** The north decree's IVA stimulus (art. Décimo Primero) covers "prestación de servicios independientes… en los locales o establecimientos ubicados dentro de la región", with delivery in the region. Its exclusions (art. Décimo Tercero) do **not** list financial institutions; the financial-institution exclusion (art. Sexto) applies only to the ISR credit. Extended to 31-12-2027 (DOF 28-12-2026). No bank was found to apply 8% on interest | Decree, north: https://dof.gob.mx/nota_detalle.php?codigo=5547485&fecha=31/12/2018 ; extension: https://www.elcontribuyente.mx/2026/12/frontera-norte-y-sur-iva-de-8-y-estimulo-del-isr-siguen-en-2027/ (S; its "excluye… instituciones financieras" line refers to ISR). Medium on the law, unknown in practice |
| (b) Moratorium interest base | Moratorium interest **is** interest for 18-A ("excepto los intereses moratorios"), so it takes the same base as ordinary interest. Late **fees** are taxed on the full amount | LIVA 18-A ¶2. High |
| (c) Business borrowers | Interest received by banks, SOFOMs in the financial system, SOFIPOs, SOCAPs etc. is **exempt** unless the borrower is an individual without business activity. Business individuals are exempt only for capital goods, refaccionario or avío credits, and must be in the RFC. **Cards are never exempt** (15 X b, last paragraph) | LIVA 15 X b). High |
| (d) Home mortgage | Interest exempt (15 X d; RLIVA 39-A extends it to refinancing housing debt). Origination fees exempt (15 I). SCJN 1st Chamber, ADR 3721/2024 (Nov 2024): the 15 I exemption is for **individuals only** | LIVA; RLIVA; https://www.elcontribuyente.mx/2024/11/scjn-exencion-de-iva-en-creditos-hipotecarios-es-solo-para-personas-fisicas-no-empresas/ (S). High |
| Foreign-currency credit to the public | Lender may elect nominal per credit (18-A, last paragraph) | LIVA. High |

## Implications for Savy

1. **Keep `NOMINAL` as the default** in both modules (`ivaBase: NOMINAL | REAL_18A`, per credit card and per loan). It matches every figure users see before a charge, including the CONDUSEF-mandated projection.
2. **Statement IVA is the source of truth.** Cards already store bank IVA in reconciliation. Loans should store the lender-reported IVA per payment and never recompute it after the user enters it.
3. **`REAL_18A` mode** (optional, mainly for low-rate loans): `ivaBase = max(0, principalBase × (periodRate − (UDI_end / UDI_dayBeforeStart − 1)))`. If the end-day UDI is not yet published, use the previous period of equal length (18-A). This needs a daily UDI feed (Banxico SIE SP68257; the REST API needs a token).
4. **Auto-detect hint:** after 2–3 reconciled periods, compute `bankIva / bankInterest`. If it is constant at 0.16, keep `NOMINAL`. If it drifts with inflation, suggest `REAL_18A`.
5. **`ivaRate` stays configurable** (0.16 default, 0.08 for border users if they confirm their lender applies it).
6. **Credit-card module:** no change needed now. The current 16%-nominal charge differs from 18-A by about 1% of interest + IVA at card rates, and statement reconciliation already lists "IVA basis (real vs nominal interest)" as an expected mismatch. MSCI plans at low promotional rates show a larger gap (same math as the auto row). Those rows rely on the statement override.

## Gaps

- **No real statement or lender-side rule found.** Web search was blocked or unusable during this session (DuckDuckGo, Brave, Startpage, Yahoo, Reddit, Wayback CDX, SCJN SJF all bot-blocked; Bing returned off-topic results). SAT RMF/Anexo 7 criteria, IDC and the big-four tax firms were not reached.
- Not checked: Santander, Banorte, HSBC, Scotiabank, Inbursa, Hey Banco, Banco Azteca, Coppel, Liverpool, Mercado Pago, Klar and Stori contracts (the Stori PDF URL now returns HTML).
- Cheapest way to close it: one real statement from any issuer in a month with high UDI inflation (e.g., Nov 2026: real-base IVA would be about 10.7% of interest at 30%). Compare `IVA ÷ interest` with 0.16.
- 8% border rate on interest: law reading only; no bank confirmation.
- SOCAP card or loan interest: SOCAPs are not in the LISR art. 7 list, so 18-A applies to them only through the card clause. Not confirmed.

## Next step

Add `ivaBase` to the loan schema design ([interest_and_amortization.md](./interest_and_amortization.md) Q2) and to the credit-card backlog. Ask a user for one high-inflation-month statement to settle practice.
