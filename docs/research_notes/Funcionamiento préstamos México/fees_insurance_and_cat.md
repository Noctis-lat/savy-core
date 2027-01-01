# Fees, insurance and CAT on Mexican installment loans (as of Dec 2026)

Research notes for the Loans module rebuild. Covers CAT (definition, Banxico formula, simulator algorithm) and the fees and insurance that feed it. For interest and IVA see [interest_and_amortization.md](./interest_and_amortization.md).

## Quick answer

| Topic | Rule for Savy | Confidence |
|---|---|---|
| CAT definition | Annual % that "para fines informativos y de comparación" includes all costs inherent to the credit | Verified (LTOSF, Banxico) |
| CAT formula | Solve `i` in `Σ A_j/(1+i)^t_j = Σ B_k/(1+i)^s_k`; t and s in years with uniform periods (12, 24, 26, 52 per year) | Verified (Circular 21/2009) |
| CAT includes | Principal, ordinary interest, opening / admin / analysis fees, **required** insurance premiums, cash guarantees, other required costs, cash-vs-credit price difference | Verified |
| CAT excludes | **IVA**, late / prepayment / default charges, notary/registry costs, tax deductions | Verified |
| CAT display | One value, rounded to **one decimal**, followed by "**Sin IVA**" | Verified |
| CAT use | Informational only. Never use it to compute charges | Verified |
| Opening fee (comisión por contratación) | One-time % of the amount, + IVA. Either paid/deducted at disbursement or financed. Both count in CAT | Verified (BBVA) |
| Required insurance | Life (and unemployment) on payroll loans; auto damage insurance on auto loans. Either one-time upfront or financed into the balance | Verified (BBVA) |
| Late fee | Fixed per event + IVA (BBVA auto MXN 670 + IVA). Mortgage: min(70 UDIS, unpaid amount) + IVA | Verified (BBVA) |
| Fees on fixed-term loans | Cannot be added or raised during the loan unless restructured with express consent | Verified (CONDUSEF) |
| CAT from 16-Nov-2027 | Same formula. Advertised CAT becomes "CAT de publicidad" = **66th percentile** of contract CATs (no longer a weighted average). Cash guarantees costed at TIIE de Fondeo. Bank simulators must include every cost | Verified (Circular 14/2026, DOF) |
| Late fee by bank | Fixed: BBVA auto 670, HSBC 366, Santander 200 (personal) / 100–25 (payroll), Scotiabank min(100, default); % of overdue balance: Banorte payroll; all + IVA | Verified (RECA carátulas) |

## Source index

- **[LTOSF]** Ley para la Transparencia y Ordenamiento de los Servicios Financieros, last reform DOF 14-Nov-2025 — https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf
- **[C21]** Banxico Circular 21/2009, *Disposiciones… metodología de cálculo, fórmula, componentes y supuestos del CAT*, compiled text incl. Circulars 27/2009, 9/2015 and 15/2015. It flags that **Circular 14/2026** (DOF 13-Nov-2026) changes several numerals **from 16-Nov-2027**. — https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-21-2009/%7B29285862-EDE0-567A-BAFB-D261406641A3%7D.pdf
- **[BX-CAT]** Banxico CAT calculator pages — https://www.banxico.org.mx/CAT/ and https://www.banxico.org.mx/CAT/Explicaciones.html
- **[C22-2010]** Banxico Circular 22/2010, fee prohibitions and limits, compiled (last change Circular 24/2020) — https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-22-2010/%7B0D531F59-1001-4D67-D7B4-D5854DD07A58%7D.pdf
- **[CDT-IC]** CONDUSEF transparency rules for banks and SOFOM E.R. (DOF 30-Oct-2014) — https://www.condusef.gob.mx/documentos/marco_legal/disposiciones-transparencia-if-sofom.pdf
- **[CDT-ENR]** CONDUSEF transparency rules for SOFOM E.N.R. (DOF 11-Aug-2015) — https://www.condusef.gob.mx/documentos/marco_legal/disp-transp-sociedades-financieras-no-reguladas.pdf
- **[LIVA]** Ley del IVA — https://www.diputados.gob.mx/LeyesBiblio/pdf/LIVA.pdf
- **[BBVA-PPI-K] / [BBVA-PPI-W]** BBVA *Préstamo Personal Inmediato* contract and page — https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/prestamos-personales/ppi/Contrato_PPI.pdf, https://www.bbva.mx/personas/productos/creditos/prestamos-personales/prestamo-personal-inmediato.html
- **[BBVA-NOM-K] / [BBVA-NOM-C] / [BBVA-NOM-F] / [BBVA-NOM-W]** BBVA payroll loan with life + unemployment insurance: contract, carátula, product sheet (dated 23-Jul-2026), page — https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/prestamos-personales/credito-de-nomina/contrato_nomina_con_seguro_de_vida_y_desempleo_0425.pdf, …/caratula_nomina_con_seguro_de_vida_y_desempleo_0425.pdf, …/ficha_nomina_con_seguro_de_vida_o_vida_y_desempleo.pdf, https://www.bbva.mx/personas/productos/creditos/prestamos-personales/prestamo-nomina.html
- **[BBVA-AUTO-K] / [BBVA-AUTO-W] / [BBVA-AUTO-AV]** BBVA auto loan contract, page, and fee-renaming notice (19-Mar-2025) — https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/credito-auto/contrato-credito-auto-Consumer-Finance.pdf, https://www.bbva.mx/personas/productos/creditos/credito-auto.html, https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/credito-auto/Conceptos-costos-comisiones-credito-auto.pdf
- **[BBVA-TAR]** BBVA tariff schedule (Oct-2026) — https://www.bbva.mx/content/dam/public-web/mexico/documents/tarifario-general/Tarifario.pdf
- **[CMP-G]** Compartamos *Crédito Grupal* page — https://www.compartamos.com.mx/credito/credito-grupal
- **[C14-2026]** Banxico Circular 14/2026, *Modificaciones a la Circular 21/2009 (CAT)*, DOF 13-Nov-2026, signed 3-Nov-2026, in force **16-Nov-2027** — https://www.dof.gob.mx/nota_detalle.php?codigo=5803779&fecha=13/11/2026
- **RECA bank contracts** (Banorte, Santander, Banamex, HSBC, Scotiabank, Banco Azteca, BanCoppel): URLs and tags in [lender_comparison.md](./lender_comparison.md).

---

## Q3. CAT (Costo Anual Total)

### Takeaway

CAT is the annualized internal rate of return that equates what the client receives with everything the client must pay as a condition of the credit, **excluding IVA**. Banxico fixes the formula in Circular 21/2009. A simulator can reproduce it exactly with an IRR solver over uniform periods, then compound to an annual rate. It is a comparison metric, not a pricing input.

### Cited findings

**Definition and scope**
- LTOSF art. 3 VI: "CAT: al costo anual total de financiamiento expresado en términos porcentuales anuales que, para fines informativos y de comparación, incorpora la totalidad de los costos y gastos inherentes a los créditos…". Art. 8: Banxico sets the formula, components and methodology. — [LTOSF]
- Applies to credits below **900,000 UDIS**, and to home-guaranteed credits of any amount. Exempt: leasing, factoring, developer loans and similar. — [C21] §3

**Formula (§4.1).** CAT is the value of `i` such that `Σ_{j=1..M} A_j/(1+i)^{t_j} = Σ_{k=1..N} B_k/(1+i)^{s_k}`. — [C21]
- `A_j` = disbursements. Any amount the lender adds to finance fees or other costs counts as a disbursement (§4.2).
- `B_k` = payments.
- `t_j`, `s_k` = years and fractions of a year from the contract's effective date.
- If there are several solutions, or a negative or indeterminate one, take the positive value closest to zero.

**What `B_k` includes (§4.2)**
- a) Principal, including any financed insurance premiums and fees.
- b) Ordinary interest.
- c) Fees for investigation, analysis, granting, **opening**, administration and risk coverage.
- d) Life, disability, **unemployment**, damage, theft and other insurance premiums the lender **requires**.
- d Bis) Required cash guarantees: positive when posted, negative when released.
- d Ter) Optional fees required to get a preferential rate.
- e) Any other required cost.
- f) The difference between credit price and cash price.
- g) Discounts or rebates for on-time payment (non-revolving credits).

**What `B_k` excludes (§4.2)**
- h) Costs that cash buyers also pay (notary, registry).
- i) "**El impuesto al valor agregado** que, en su caso, corresponda a las Comisiones, primas, gastos e intereses ordinarios".
- j) Tax deductions, and rate or fee reductions outside the client's control.

**Assumptions (§5.1)**
- a) The client pays on time. No prepayment, late or default charges are included.
- b) Variable rates and indices are taken at the value on the calculation date and held constant.
- d) Fees with no contractual date, or paid before signing, are treated as paid at signing.
- f) Periods are uniform: a year has "2 semestres, 4 trimestres, 12 meses, 24 quincenas, 26 catorcenas, 36 decenas ó 52 semanas". For a single bullet payment, the exponent is days ÷ 360.

**Other rules**
- §5.5 Housing: government subsidies and Infonavit employer contributions that amortize the credit count as payments. The CAT for the remaining life of a mortgage uses the current balance, remaining term and remaining payments.
- §6: the lender must estimate the **Monto Total a Pagar** = sum of all `B_k`. It goes on the carátula.
- §7 Display: a single value, "redondeado con un decimal", followed by "**Sin IVA**". In advertising, add "PROMEDIO" and the offer validity. Credits in UDIS, salary units or foreign currency add the unit name.
- Banxico calculator: the CAT "debe calcularse sin considerar el IVA de comisiones ni de intereses" since 17-Nov-2009. If the user enters payments with IVA, the result includes the tax. — [BX-CAT]
- Circular 14/2026 (DOF 13-Nov-2026) amends definitions, §4.1, §4.2, §5.1, §5.2, §5.4, §5.5, §6, §7 and §8. **Effective 16-Nov-2027.** Full text read in the DOF. — [C14-2026]

**What Circular 14/2026 changes (from 16-Nov-2027)** — [C14-2026]

| Area | Before (C21 as compiled) | After |
|---|---|---|
| Scope ("Entidades") | Not compared in detail | Lists banks, SOFOM E.R. and E.N.R., SOFIPO, SOFINCO, savings cooperatives, credit unions, lending trusts, **crowdfunding debt platforms (IFC)** and "sociedades que, de manera habitual, otorguen créditos" |
| Formula §4.1 | `Σ A_j/(1+i)^t_j = Σ B_k/(1+i)^s_k`; if several or negative solutions, take the positive value closest to zero | Same equation. The "closest positive to zero" paragraph and its incisos a) b) are **repealed** |
| Financed costs §4.2 a) | Financed premiums/fees are part of principal | Same, plus: any financed cost is recorded "como pago en una sola exhibición a la firma del Contrato o en el momento que el referido monto sea exigible de contado" |
| Fees §4.2 c) | Investigation, analysis, opening, admin… | "Comisiones por contratación, disposición del crédito, administración, gastos de preoriginación… o cualquier otra Comisión equivalente… aun cuando tengan denominación distinta" |
| Fee amounts (new ¶) | — | Must equal the amount **registered** with the authority; may be lower (even zero) only if a promotion sets it in the contract |
| Cash guarantees §4.2 d Bis) | Guarantee amount as outflow when posted, inflow when released | Cost = interest the client would earn on the guarantee at **TIIE de Fondeo** (simple interest, same periodicity as the loan), minus any yield paid by the lender. New legend after the CAT: "El CAT refleja el costo asociado a la garantía en efectivo exigida" |
| Exclusions §4.2 j) | Tax deductions; rate/fee cuts outside the client's control | Same, with an exception for revolving-statement CAT (§5.4.3.3) |
| Unknown values §5.1 c) | Estimate them and keep evidence | Estimates must follow board-approved policies or registered contracts and market data; keep evidence **3 years** |
| Periods §5.1 f) | 2, 4, 12, 24, 26, 36 or 52 per year | Adds **13 periods of 28 days** |
| Insurance §5.1 g) (new) | — | Estimate premiums with available information; **on request, the lender must recompute the CAT with the premium of an insurer the client brings** |
| Advertising §5.2 | First year: estimate; then weighted average of the last 12 months' CATs (on-time, non-restructured) | "**CAT de publicidad**" = **66th percentile** of contract CATs of the specific product over the last 6 months (≥ 100 contracts) or of the projected distribution (< 100 contracts). Excludes employees, related parties, restructurings and promotional loans |
| Display §7 | One value, one decimal, "Sin IVA"; ads add "PROMEDIO" | One value, one decimal, "Sin IVA"; ads say "CAT **de publicidad**" plus offer validity. Pre-approved or targeted offers show the **specific** CAT. Card ads also show the ordinary rate and the admin fee |
| Simulators §7 (new ¶) | — | Online/app simulators must compute the CAT "conforme a las características específicas del Crédito que se simule, sin omitir elemento de costo alguno" |
| Revolving lines with fixed-term draws §5.4.3.4–5 | — | Each fixed-term draw gets its own fixed-term CAT and, for banks, the Circular 16/2007 amortization table |
| Housing §5.5 | Subsidies/Infonavit contributions count as payments | Same; the remaining-term CAT rule stays. The second paragraph is repealed |

### Inferences (Circular 14/2026)

- **Savy's CAT engine needs no formula change**: uniform-period IRR, IVA excluded. Add `ppy = 13` (28-day periods).
- Implement the "positive root closest to zero" rule only as a solver safeguard; the repealed paragraph mainly covered negative/multiple roots from cash guarantees, which now become an interest-cost item.
- Label any advertised CAT the user types in as "CAT de publicidad" (after 16-Nov-2027) or "CAT promedio" (before), and explain it is a 66th-percentile figure: two-thirds of borrowers get that CAT or lower.
- For loans with a cash guarantee (e.g., group microcredit savings), model the guarantee cost as `guarantee × TIIE_Fondeo × days/360` per period, not as principal flows.

### Inferences

**CAT algorithm for the simulator.**
1. Build cash flows on a uniform grid with `ppy` periods per year (12, 24, 26 or 52).
2. Inflow at t=0: `amount − upfrontFees − upfrontRequiredInsurance`, all without IVA.
   - Financed fees/insurance: inflow = amount actually received, with the larger principal in the payments.
3. Outflows `B_k` = principal + interest + periodic fees + periodic required insurance, all **without IVA**.
4. Solve for the period rate `i_p` (bisection or Newton). Then `CAT = (1 + i_p)^ppy − 1`.
5. Display rounded to 0.1% with "sin IVA".
6. Also report `montoTotalAPagar = Σ B_k + upfront items` (without IVA). Show a separate "total with IVA" for the user.

**Advertised vs computed CAT.** Advertised "CAT promedio" is a weighted average over the lender's last-12-month book (§5.2). A user's contract CAT (§5.3) will differ.

### Worked example B (test fixture): CAT for Example A

Loan 100,000 MXN, 36 monthly payments of **4,245.16** (30% annual, payment before IVA), `ppy = 12`.

| Scenario | Inflow at t0 | Payments | CAT (2 dp) | CAT displayed |
|---|---:|---|---:|---|
| B1. No fees, no insurance | 100,000.00 | 36 × 4,245.16 | 34.49% | **34.5% sin IVA** (= 1.025^12 − 1) |
| B2. Opening fee 2.75% (BBVA PPI level) deducted at disbursement | 97,250.00 | 36 × 4,245.16 | 37.37% | **37.4% sin IVA** |
| B3. B2 + upfront life & unemployment insurance (BBVA formula: 100,000 × 36 × 0.0007489 = **2,696.04**) | 94,553.96 | 36 × 4,245.16 | 40.38% | **40.4% sin IVA** |
| B4. Fee financed (principal 102,750; client receives 100,000) | 100,000.00 | 36 × 4,361.90 | 37.29% | **37.3% sin IVA** |
| ✗ Wrong: payments including IVA on interest | 100,000.00 | Example A totals per row | 40.92% | Not a valid CAT |

Notes:
- The IVA on the opening fee (2,750 × 16% = 440) is paid by the client but excluded from CAT.
- B4 differs from B2 because financing the fee adds interest on it.
- The ✗ row shows why IVA must be excluded: it inflates CAT by about 6.4 points here.

**Weekly microcredit cross-check (Compartamos).** 8,663.56 MXN, 16 weeks, 72.43% annual:
- Period rate `0.7243 × 7/360` → payment 608.56, computed CAT **106.94%**.
- Period rate `0.7243/52` → payment 607.80, computed CAT **105.31%**.
- Compartamos advertises **109.3% sin IVA** ([CMP-G]). The 2–4 point gap means the advertised figure includes a component or convention not visible on the page (e.g., a required guarantee or savings, a different day count, or weighted-average effects). **Unexplained; do not use as a test fixture.**

### Gaps

- **Resolved:** Circular 14/2026 wording read in the DOF (table above). Still open: Banxico's compiled C21 text incorporating it (not yet published as of the compiled PDF read), and whether Banxico issues FAQs on the P66 method.
- The DOF HTML rendering elides unchanged text with "…"; for exact numbering, check the DOF PDF edition of 13-Nov-2026.
- Whether lenders compute `t_j`/`s_k` on the uniform grid (§5.1 f) even when actual dates are irregular (stub first period): the rule says uniform periods. Implement uniform.

---

## Q4. Fees (comisiones) and insurance

### Takeaway

Retail installment loans carry few fees in practice:
- **Opening fee** (renamed "Comisión por Contratación – crédito"): 0%–3% + IVA.
- **Late fee** (renamed "Penalización por pago tardío"): fixed per event + IVA.
- For mortgages: approval costs, appraisal, and a monthly administration %.

Prepayment penalties are rare. BBVA consumer loans advertise none. BBVA's *Hipoteca Creciente* charges 2%.

Banks may not:
- charge for receiving payments through their own channels;
- charge a late fee in a period where moratorium interest is charged;
- charge a late fee above the lower of the unpaid amount and the registered fee;
- add or raise fees on fixed-term loans except by restructuring with consent.

Required insurance (life, unemployment, auto damage) is either charged once upfront or financed into the loan. The client may buy it from another insurer.

### Cited findings

**Fee naming**
- Banxico updated the fee catalog (Circular 36/2010 as amended 2023). BBVA's statement concepts from 19-Mar-2025:
  - "Comisión Contratación o Apertura" → **"Comisión por Contratación – crédito"**
  - "Gastos de Cobranza" → **"Penalización por pago tardío"**
  — [BBVA-AUTO-AV]

**Opening fee**
- BBVA PPI: "Comisión por Contratación - crédito **2.75% + IVA** respecto del monto del crédito. Se cobrará por única vez al contratar el crédito." — [BBVA-PPI-W]
- BBVA payroll: commission $0. — [BBVA-NOM-W]
- BBVA auto: up to 3% of the credit, paid once "directamente al 'PROVEEDOR'" (the dealer), shown on the statement and not refundable. — [BBVA-AUTO-K] cl. Cuarta III; tariff shows 3% across auto brands. — [BBVA-TAR]
- BBVA mortgage: 1.00% (0.50% with Infonavit support) on the financed amount, one-time at signing.
  - Approval costs MXN 672.41 + IVA per applicant.
  - Appraisal by property-value band (e.g., MXN 2,500 up to 500,000; 3,700 up to 1,000,000).
  - Monthly "Administración – autorización de crédito diferido" 0.015%–0.030% + IVA of the financed amount.
  — [BBVA-TAR]

**Late fee**
- BBVA auto: "Penalización por pago tardío, importe fijo de **$670**… más IVA… por evento… cuando no se reciba uno de los pagos mensuales en la fecha indicada". Defined as a payment after the due date and before the next cut. — [BBVA-AUTO-W], [BBVA-AUTO-K]
- BBVA mortgage late fee: "La cantidad que resulte menor entre el importe en pesos… equivalente a **70 UDIS** y el importe equivalente al monto del incumplimiento más IVA". — [BBVA-TAR]
- C22/2010 §4 (banks and SOFOM E.R.). No fee:
  - c) for receiving periodic payments at own branches, ATMs, transfers or domiciliation;
  - d) for late payment "cuando se cobren intereses moratorios durante el mismo período";
  - e) for missed payment unless it is ≤ min(amount missed, amount registered with Banxico);
  - h) for late payment if the institution failed to credit the payment on time;
  - j) for receiving payments of other institutions' credits.
  — [C22-2010]
- C22/2010 §4 a): when a fee can be computed by several formulas, only the lowest may be charged. — [C22-2010]

**Prepayment fee**
- C22/2010 §4, last paragraph (Circular 8/2016): home mortgage lenders that allow prepayment may charge a prepayment fee **only if**, at signing, the client chose between (i) a product with a registered "Comisión por pago anticipado" and (ii) an alternative product without it. The choice must be recorded in the contract. — [C22-2010]
- BBVA tariff: "Penalización por pago anticipado de crédito; parcial / total" is **N/A** on most BBVA mortgages and **2.00% / 2.00%** on *Hipoteca Creciente*. Auto: "Pago anticipado: N/A". — [BBVA-TAR]
- BBVA payroll and PPI: "Sin penalización por pagos anticipados". — [BBVA-NOM-W], [BBVA-PPI-W]

**Fee changes during the loan**
- In adhesion contracts for fixed-term credits and home loans, the entity cannot "establecer nuevas Comisiones, incrementar su monto, ni modificar las tasas de interés salvo en el caso de reestructuración previo consentimiento expreso". — [CDT-IC] art. 19 II; [CDT-ENR] art. 18 II
- BBVA PPI: the bank "no modificará la referida comisión o establecerá ninguna otra durante la vigencia del crédito, salvo el caso de la reestructuración". — [BBVA-PPI-K] cl. Décima Primera

**Fee refund on cancellation**
- C22/2010 §8.1: on cancellation, prepaid periodic fees are refunded pro rata (remaining days / period days × fee), unless ≤ 30 days remain. — [C22-2010]
- LTOSF art. 11 Bis 1: 10 business days to cancel an adhesion contract without any fee (except home-guaranteed credits), if the product was not used. — [LTOSF]

**Insurance**
- BBVA payroll with life + unemployment: insurance is **obligatory**. The client may contract it with BBVA Seguros or another insurer (with BBVA as preferential, irrevocable beneficiary) and deliver the policy within 30 days. If not, BBVA may contract it at the client's cost. — [BBVA-NOM-C], [BBVA-NOM-K] cl. Décima Sexta
- If bought through BBVA, the premium "se cobrará **por única vez** al momento de la contratación del 'CRÉDITO', por el importe señalado en la Tabla de Amortización". It is charged to the client's account after disbursement. — [BBVA-NOM-K]
- Premium formulas ([BBVA-NOM-F]):
  - Life + unemployment = amount × term in months × **0.0007489**.
  - Life only = amount × term in months × **0.0003630**.
  - Coverage: debt cancelled on death; **four months of payments** covered on unemployment.
- BBVA auto: the bank may pay annual auto-insurance renewals "con cargo al 'CRÉDITO'", increasing the unpaid balance. The credit amount may grow by premiums and IVA paid for the client, and monthly payments rise proportionally. — [BBVA-AUTO-K] cl. Primera, insurance clause
- PPI carátula: "Seguro: NO APLICA". PPI contract: debt released on death ("Liberación del saldo insoluto por fallecimiento"). — [BBVA-PPI-C], [BBVA-PPI-K] cl. Décima Sexta
- CONDUSEF: the amortization table must include premiums of required life, disability, unemployment, damage and theft insurance whose purpose is to guarantee repayment. — [CDT-ENR] art. 11 III f)
- IVA: life insurance premiums are IVA-exempt (LIVA 15 IX). Damage insurance is taxed (general rule). — [LIVA]

**Compartamos group credit:** "Sin comisiones por apertura y administración." — [CMP-G]

**Fees in other banks' registered contracts** (RECA; amounts before IVA)

| Bank / product | Opening fee | Late charge | Prepayment |
|---|---|---|---|
| Banorte Nómina | "Contratación – Crédito" fixed $ + IVA, once; "Disposición del Crédito vía línea de crédito" on later draws | "Penalización por Pago tardío": X% of the overdue balance + IVA per event, from day 6, up to 3 missed payments, never in the same period as moratorium | None stated |
| Santander Personal / Nómina | "Disposición del Crédito Efectivo" **1.75%** / **12.00%** of the amount (bank may charge less) | "Penalización Gastos de Cobranza" per event, max 3 consecutive months: personal 200; payroll 100 (monthly), 50 (biweekly/catorcenal), 25 (weekly) | "Prepago: No aplica" |
| HSBC Personal | "Contratación – Crédito" % per disposition | 366 per event (personal carátula) | None |
| Scotiabank Nómina | "Contratación – crédito" X.XX% + IVA of the amount | min(100, amount in default) + IVA | "sin penalización alguna" |
| Banco Azteca Credimax | "Apertura: No aplica" | "Pago tardío (mora): No aplica" (moratorium instead) | **6% on total prepayment** |
| BanCoppel Préstamo Más | "Cargo por apertura $0.00" | Moratorium (rate in annex) | None stated |

Sources: [lender_comparison.md](./lender_comparison.md) (RECA URLs).

- The Santander and Banorte late fees are **capped in count** (3 events), which bounds the worst case. Scotiabank's matches C22/2010 §4 e) literally (lower of the registered amount and the default).
- "Monto del incumplimiento" in Scotiabank's carátula is "el importe del incumplimiento", i.e., the unpaid amount of the missed payment (inference; supports reading C22/2010's cap as the shortfall).

### Inferences: fee and insurance data model

```
LoanCharge {
  kind: OPENING | ADMIN_PERIODIC | APPROVAL | APPRAISAL | LATE_FEE | PREPAYMENT_FEE | INSURANCE | OTHER
  amountType: FIXED | PCT_OF_PRINCIPAL | PCT_OF_BALANCE | FORMULA
  value: number                 // 0.0275, 670, 0.0007489
  timing: UPFRONT | FINANCED | PER_PERIOD | PER_EVENT
  ivaApplies: boolean           // false for life insurance, mortgage origination fees
  requiredForCredit: boolean    // drives inclusion in CAT (C21 §4.2 c–e)
  capRule?: MIN_OF_REGISTERED_AND_UNPAID   // late fees (C22/2010 §4 e)
}
```

**Validation rules (banks / SOFOM E.R.):**
- No late fee in a period with moratorium interest.
- Late fee ≤ unpaid amount.
- No fee for receiving payments.
- Prepayment fee only for mortgages with the documented choice.

Show these as warnings, not hard blocks: the user records what the lender actually charged.

**Disbursement math.**
- Fee **deducted**: `netReceived = principal − fee − ivaOnFee`.
- Fee **paid separately**: `netReceived = principal`, with an upfront cash outflow.
- Fee **financed**: `principal = requested + fee (+ IVA?)`.
- Whether IVA on a financed fee is also financed: BBVA auto says the credit "podrá ser ampliado" for "pago del impuesto al valor agregado", which suggests yes for that product. Make it configurable.

### Gaps

- **Partially resolved:** carátula-level fees for Banorte, Santander, HSBC, Scotiabank, Banco Azteca and BanCoppel come from their RECA filings (see the table below and [lender_comparison.md](./lender_comparison.md)). RECA templates leave most amounts blank (Banorte, BanCoppel), so actual percentages are per-client. Compartamos, Infonavit and Fovissste: not retrieved.
- Banxico's Registro de Comisiones (registered late-fee amounts per institution): not accessed.
- Whether C22/2010 limits apply to SOFOM E.N.R. and retailers (Coppel): C22/2010 defines "Entidades Financieras" as banks and SOFOM E.R. only. The equivalent rules for E.N.R. were not checked.
- Whether "monto del incumplimiento" in the late-fee cap means the whole installment or only the unpaid shortfall: not defined in regulation; Scotiabank's wording ("importe del incumplimiento") suggests the unpaid amount (inference).
