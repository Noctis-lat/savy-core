# Fintech loans and BNPL in Mexico: product mechanics — as of 31 Dec 2026

Question: how do Kueski, Aplazo, Mercado Pago / Mercado Crédito, Coppel, DiDi and similar fintechs actually work (entity, disbursement, schedule, cost model, fees, late payment, line restoration, statements), so Savy can decide where they belong (Loans, Credit cards, or a third type)?

The classification itself is in [`loan_vs_credit_classification.md`](./loan_vs_credit_classification.md). This file is the evidence.

Evidence labels used below: **Verified** = read in a primary source (contract, RECA filing, regulator registry, issuer T&C or help center, securities prospectus). **Inference** = derived by calculation or reasoning from verified facts. **Gap** = not found.

## Verdict (one line per product)

| Product | Entity / supervisor | Shape | Cost model | Statement / cut? | Confidence |
|---|---|---|---|---|---|
| Kueski Préstamo (pago único) | SOFOM ENR, CNBV art. 56 LGOAAC only; in SIPRES | Cash once, single bullet payment | Fixed annual rate ÷ 360 × actual days, + IVA | Per-loan statement only | High |
| Kueski Préstamo en quincenas | same | Cash once, 2–12 quincenal installments | Same daily formula on the outstanding balance, + IVA | Per-loan quincenal statement | High |
| Kueski Pay (BNPL) | same | **One crédito simple per purchase**, paid to merchant; next purchase needs the previous one paid | Same daily formula (rate or 0% promo), + IVA; no moratorio | Per-loan quincenal statement, no minimum payment | High |
| Aplazo (BNPL) | Aplaz, S.A. de C.V.; **not in SIPRES**, no RECA filing | **Credit line**; each purchase its own plan, 1–12 quincenas, or 3/6/9/12 months > $5,000 | **Flat commission + IVA on the commission**; 8%–34% at 5 quincenas; 14.3/25.5/51.1% at 3/6/12 months | No | High |
| Aplazo Crédito en Efectivo | same | Cash drawdown on the same line, one at a time, 5 installments | Flat 25% + IVA (FAQ) or 29% + IVA (help center) — **conflicting** | No | Medium |
| Mercado Crédito ("Meses sin Tarjeta") | Mercado Lending, S.A. de C.V., unregulated lender (art. 87-B LGOAAC); not in SIPRES or RECA | **Credit line**; each purchase a crédito simple with fixed monthly amortizations | Fixed rate up to 149%/yr; no fees; moratorio ≤ 2× ordinary | No | High |
| Mercado Pago préstamo personal | Mercado Lending | Crédito simple, cash to MP wallet; draws on the same line limit | Fixed rate up to 149%/yr; no fees; moratorio ≤ 2× | No | High (prospectus) |
| Mercado Pago credit card | Mercado Lending | Revolving "cuenta corriente" card | Rates 58/64/79%; CAT promedio 144.9% s/IVA | **Yes** (pago mínimo, pago para no generar intereses) | High |
| DiDi Préstamos | Regigold / DiDi Pay, S.A. de C.V.; PROFECO only | **Revolving cash line**, quincenal installments, up to 180 days | 3.5–18% monthly; CAT 312% | No | Medium |
| DiDi Paga Después | same | BNPL on a limit, up to 12 monthly installments | 48–300%/yr or 0% promos | No | Medium-low |
| DiDi Card | same (PROFECO) | Credit card with MSI and deferrals | CAT 133.9%, rate 86.83% | Yes (card) | Medium |
| Coppel crédito (store) | **Coppel, S.A. de C.V.**, contract filed with **PROFECO** (not a bank) | **Hybrid line**: furniture = independent sub-account per purchase; clothing = one revolving account | Interest from day 1, waived if paid in 30 days; loans flat add-on 45/67.5/92% for 12/18/24 months | **Yes**: monthly statement, cut on the 20th | Medium-high |
| BanCoppel (bank) | BanCoppel, S.A., IBM | Separate cards and loans (Préstamo Más BanCoppel etc.) | Bank products (e.g. 48% fixed) | Card: yes | High (entity) |
| Nu préstamo personal | Nubank, S.A., IBM (bank) | Cash once, monthly | 23.4–155.4% annual s/IVA; $0 fees | No | High |
| Klar préstamo personal | Klar Technologies, S.A. de C.V., S.F.P. (SOFIPO) | Cash once, monthly, 3–36 months | From 3.5% monthly fixed | No | High |
| Stori | Stori México, S.A. de C.V., SOFIPO | Credit card | — | Yes (card) | High (entity) |
| Banco Azteca Credimax Efectivo / Consumo (Elektra) | Banco Azteca, S.A., IBM | Cash once / goods once, **weekly** (or quincenal) fixed payments | 48.17% / 42.63% annual; CAT 85.5% / 63.9% | No | High |
| Baubap | Baubap, S.A.P.I. de C.V., SOFOM ENR | Cash once, 90 days–24 months | Daily rate on **original** principal (inferred), APR max 300% | No | Medium |

Key takeaways for modeling:

1. **No BNPL line has a card-style cycle** (cut, minimum payment, revolving interest, PNGI). Kueski's contracts do define a quincenal "fecha de corte" and statement, but it is a per-loan statement of a fixed schedule. Coppel's clothing account and the DiDi / Mercado Pago cards are the only card-like cycles in this set.
2. **Three schedule anchors:** every 15 days from purchase (Aplazo default), fixed calendar 15th / end of month (Kueski; optional "15 y 30" at Aplazo), and day of month of the purchase or a chosen day (Mercado Crédito, Coppel furniture, Nu, Klar).
3. **Four cost models:** (a) daily rate on the outstanding balance + IVA (Kueski, Mercado Lending, Nu, Klar, Azteca); (b) flat fee % of the purchase + IVA on the fee (Aplazo); (c) flat add-on interest for the whole term (Coppel loans, Baubap inferred); (d) 0% promos.
4. **Line restoration differs:** per on-time installment for "revolvente" users (Aplazo), when the whole plan is paid (Aplazo non-revolving users, Mercado Crédito), or "pay it off before the next one" (Kueski, Klar, Aplazo cash).

---

## 1. Kueski

### 1.1 Entity and products

- **Verified.** Kueski, S.A.P.I. de C.V., SOFOM, E.N.R., "en operación", sector Sociedades Financieras de Objeto Múltiple E.N.R., SIPRES registry 694080 (CONDUSEF SIPRES search, queried 31 Dec 2026: https://webapps.condusef.gob.mx/SIPRES/jsp/pub/index.jsp). Footer: supervised by the CNBV "únicamente para efectos de lo dispuesto por el artículo 56 de la LGOAAC" (https://kueski.com/).
- **Verified.** CONDUSEF RECA lists four Kueski "Crédito simple" products (RECA search https://registros.condusef.gob.mx/reca/, queried 31 Dec 2026):

| Product | Current RECA number | Note |
|---|---|---|
| KUESKI PAY | 13093-439-038339/09-02845-1126 | New revision (Nov 2026). The Kueski CAT page still shows `/08-00298-0226` |
| PRÉSTAMO EN QUINCENAS | 13093-439-038340/09-02773-1126 | Nov 2026 revision; the RECA product page did not load |
| PRÉSTAMO KUESKI | 13093-439-042611/04-01281-0626 | |
| PRÉSTAMO PERSONAL | 13093-439-038341/08-01282-0626 | |

- **Verified.** Each Kueski Pay purchase is its own contract: "En éste acto 'KUESKI' otorga un crédito simple… por la cantidad de $…", destined "única y exclusivamente para la adquisición del producto y/o servicio" of the named merchant, disposed by transfer to the merchant (Kueski Pay contract, cl. 1–2, https://registros.condusef.gob.mx/reca/admin/contratos_anexos/144982c.pdf).

### 1.2 Rates, CAT and fees

Source: "CAT promedio" (calculated 20 Oct 2026, valid to 20 Apr 2027) https://preguntas.frecuentes.kueski.com/hc/es/articles/12325086556059-CAT, cross-checked with the RECA contracts.

| Product | Fixed annual rate | Late fee | CAT promedio (s/IVA) |
|---|---|---|---|
| Kueski Pay | 288% (ceiling) | On unpaid **capital** of the period: ≤$150 → $50; $150.01–300 → $100; $300.01–700 → $150; >$700 → $200 (+IVA). Once per event, after **1 business day** of tolerance (contract cl. 7). **No moratorio interest** (cl. 6: "Este contrato no contempla el cobro de intereses moratorios") | 308.62% |
| Préstamo Personal | 486% | "Sin comisión" | 4,228.90% |
| Préstamo Kueski | 486% | By loan amount: <$1,000 → $50; $1,000–4,999 → $270; $5,000–9,999 → $750; >$10,000 → $1,200 (+IVA), plus **gastos de cobranza** after 4 calendar days (contract cl. 9, https://registros.condusef.gob.mx/reca/admin/contratos_anexos/141875c.pdf) | 4,228.90% |
| Préstamo en quincenas | 435.60% | On unpaid principal: ≤$250 → $50; $250.01–500 → $100; $500.01–1,000 → $150; >$1,000 → $200 (+IVA) | 1,690.35% |

- Kueski Pay plans: 2, 4, 6, 8, 10, 12 quincenas; 0% promos at 2 and 4 quincenas (https://www.kueskipay.com/para-ti/que-es-kueski-pay). Amounts $60–$26,500.

### 1.3 Interest formula (resolved)

**Verified** in the Kueski Pay contract, cl. 5 (same wording in the Préstamo Kueski contract, cl. 6):

> intereses ordinarios… a una tasa de interés ordinario anual fija del ___% … más el respectivo impuesto al valor agregado; los intereses se calcularán sobre el saldo insoluto del crédito. … 1) la tasa anual… se dividirá entre 360 días naturales, obteniéndose una tasa diaria; 2) La tasa diaria, se multiplicará por el número de días naturales que integren el periodo… 3) La tasa resultante, se multiplicará por el monto del saldo insoluto.

So: `interest_k = balance_k × (annualRate / 360) × days_k`, `IVA_k = 0.16 × interest_k`, payments applied late fee → interest → IVA → capital (cl. 4). The amortization table template has columns Saldo insoluto / Capital / Intereses / IVA de intereses / Total a pagar and a frequency of "semanal, quincenal o mensual" (https://registros.condusef.gob.mx/reca/admin/contratos_anexos/590296a.pdf).

**The $1,101.87 example.** Footer: "Por $1,000 pagarías $1,101.87 incluyendo IVA… tasa de interés diaria del 0.19%, y un plazo de 5 quincenas… calculado al 02 de marzo del 2026" (https://www.kueskipay.com/).

| Recomputation (level installment, interest per formula above) | Total |
|---|---|
| 0.19% × 15 days, five equal periods | 1,101.33 |
| 0.19% with actual days from 2 Mar 2026 (13, 16, 15, 15, 15) | 1,098.47 |
| 0.19% with actual days from 1 Mar 2026 (14, 16, 15, 15, 15) | 1,100.84 |
| Daily rate solved to hit 1,101.87 with 15-day periods | **0.19099%/day = 68.76%/yr** |

**Inference:** the formula is the contract's; the $0.54 gap comes from the published daily rate being **rounded** (0.191% → "0.19%") and/or from the day count of the first period. Without a filled-in carátula, the exact origination date and rate cannot be pinned. Impact for Savy: none on the model (daily rate × actual days on the balance + IVA); amounts must stay user-overridable.

### 1.4 Term inconsistency (explained, not reconciled)

- **Verified.** T&C: "La vigencia podrá ser… desde 7 y hasta 180 días" (https://preguntas.frecuentes.kueski.com/hc/es/articles/14918251859355).
- **Verified.** Footer: "Periodo mínimo y máximo de repago podrá ser de 99 hasta 180 días en 1 o 12 cuotas… APR mínima 0% y máxima de 486%. Un ejemplo representativo…" (https://kueski.com/, https://www.kueskipay.com/).
- **Verified.** Google Play requires personal-loan apps to disclose "Minimum and maximum period for repayment", "Maximum Annual Percentage Rate" and "A representative example", and bans loans repayable "in full in 60 days or less" (https://support.google.com/googleplay/android-developer/answer/9876821).
- **Inference:** the footer is app-store disclosure boilerplate, not a product rule. Its own example (5 quincenas ≈ 75 days) is below its stated 99-day minimum. The **contract/T&C range (7–180 days) is the one to use**.

### 1.5 Schedule, prepayment, concurrency, statements

| Topic | Rule | Source |
|---|---|---|
| First due date (quincenas and Kueski Pay) | Day 1–7 → 15th of the month; day 8 to before the last 8 days → last day of the month; last 8 days → 15th of next month. Then 15th / last day | https://preguntas.frecuentes.kueski.com/hc/es/articles/59257896173595 |
| First-period interest | "Los intereses del primer pago corresponden a los días que pasan desde que solicitaste el préstamo" | same |
| Prepayment (contract) | Prepayments go "en forma exclusiva al Saldo Insoluto de Capital" and **reduce the remaining installments**, unless agreed to shorten the term (cl. 9). "Pagos adelantados" to cover the next installments need a signed letter if above the next installment (cl. 10) | Kueski Pay contract, cl. 9–10 |
| Prepayment (FAQ) | "Si adelantas un pago, el dinero se aplicará a tus últimas quincenas pendientes" — **conflicts with the contract default** | https://preguntas.frecuentes.kueski.com/hc/es/articles/57316324892315 |
| Concurrency | "El requisito para una nueva solicitud es haber liquidado el préstamo o la compra anterior, y que ese pago ya esté reflejado en tu cuenta" | https://kueski.com/ FAQ "¿Cuántas veces puedo usar Kueski?" (fetched 31 Dec 2026) |
| Credit limit | "una referencia de cuánto podrías solicitar para una compra. Cada solicitud se evalúa antes de aprobarse" | https://preguntas.frecuentes.kueski.com/hc/es/articles/59257896503835 |
| Statements | "estados de cuenta… con una periodicidad quincenal"; "Fecha de Corte" = end of each quincenal period; carátula: "Los cortes posteriores se realizan al terminar cada período quincenal" | Kueski Pay contract, statement clause; carátula https://registros.condusef.gob.mx/reca/admin/contratos_anexos/590295a.pdf |

**Kueski Pay concurrency: resolved as "one open credit at a time"** (issuer FAQ, current), with the contract showing there is no master line: each purchase is a fixed-amount crédito simple. The contract itself does not state the one-at-a-time rule; it is an underwriting policy that could change.

### 1.6 Worked examples

Example A — Kueski Préstamo en quincenas, $1,000, 5 quincenas, 0.19%/day, 15-day periods (see §1.3 for the formula):

| Quincena | Opening balance | Interest | IVA | Capital | Installment |
|---|---|---|---|---|---|
| 1 | 1,000.00 | 28.50 | 4.56 | 187.21 | 220.27 |
| 2 | 812.79 | 23.16 | 3.71 | 193.39 | 220.27 |
| 3 | 619.40 | 17.65 | 2.82 | 199.79 | 220.27 |
| 4 | 419.61 | 11.96 | 1.91 | 206.39 | 220.27 |
| 5 | 213.22 | 6.08 | 0.97 | 213.22 | 220.27 |

Total 1,101.33. Effective annual cost: `(1.0285)^24 − 1 = 96.3%` without IVA, 118.3% with IVA. The published CAT promedio 153.31% is a portfolio average, not this loan's CAT.

Example B — Préstamo Kueski pago único, $2,000, 30 days, 486%: `interest = 2,000 × 4.86/360 × 30 = 810.00`; IVA 129.60; total 2,939.60. The actual/360 day count is now **verified** (contract cl. 6). Back-solving the CAT promedio (4,228.90%) gives ~47 days average term (**inference**).

Example C — Kueski Pay $3,000, 6 quincenas: at the CAT-implied 6.04%/quincena (+IVA 7.01%) the installment is $629.52 (total $3,777.13); at the 288% ceiling it is $769.78 (total $4,618.70); 0% promos exist only at 2 and 4 quincenas.

---

## 2. Aplazo

### 2.1 Entity and registration (resolved)

- **Verified.** Aplaz, S.A. de C.V.: "Aplazo actuará como acreditante" and grants credit to buy at affiliated merchants (general T&C, last update 24 Nov 2026, https://aplazo.mx/terms-and-conditions).
- **Verified.** SIPRES search for "Aplazo" and "Aplaz" returns only unrelated investment funds (Bursaplazo, Fondo Ilaplaz); **no Aplaz entity is registered** (https://webapps.condusef.gob.mx/SIPRES/jsp/pub/index.jsp, queried 31 Dec 2026). RECA search "Aplazo" returns no Aplaz contracts.
- **Inference:** Aplazo is not a SOFOM (a SOFOM ENR must be in SIPRES, as Kueski and Baubap are) and its per-purchase contract is not a registered contrato de adhesión (the T&C say it "no constituye un contrato de adhesión"). It operates as a commercial lender outside CNBV/CONDUSEF registration. No regulator is named on the site.
- **Verified.** The virtual / recargable cards are issued by a "Banco Aliado" (T&C §V); the recargable card works on "cualquier tienda que acepte Mastercard" (https://aplazo.kustomer.help/es/cmo-funciona-la-tarjeta-virtual-recargable-de-aplazo-Sy7dmF0EMx).

### 2.2 Commission per plan (resolved as ranges; IVA confirmed)

| Plan | Commission | IVA | Source |
|---|---|---|---|
| Quincenas, 5 plazos | "**entre 8% al 34% + IVA**; a más de 5 plazos puede ser mayor" | Yes, on the commission | https://aplazo.kustomer.help/es/cunto-cuesta-la-comisin-por-pagar-a-plazos-con-aplazo-BJyUmPb1me |
| Quincenas, any plan | Varies "según el monto, la tienda y el tipo de producto… siempre verás el desglose completo (comisión + IVA + total)" | Yes | https://aplazo.kustomer.help/es/cunto-cobra-aplazo-de-comisin-SkCZI1lHGg |
| Why the total is higher | "el total incluye la comisión y el IVA de esa comisión… se suma al monto y se reparte en los pagos del plan" | Yes | https://aplazo.kustomer.help/es/por-qu-mi-total-es-mayor-que-el-precio-del-producto-S1BLYVTsGx |
| 3 quincenas, **Aplazo+ member** | **0% guaranteed** (BNPL in physical and online stores; not virtual card, services, Walmart, cash, long tenure) | — | T&C §VII g-iii; https://aplazo.kustomer.help/es/antes-de-ser-miembro-ya-tenia-0-de-comision-en-3-quincenas-que-diferencia-hay-ryMKS5y0fl |
| 3 quincenas, non-member | 0% only for some purchases, not guaranteed | — | same |
| Compra a meses (> $5,000) | **Fixed: 3 months 14.3%, 6 months 25.5%, 12 months 51.1%**; "no disminuye aunque pagues antes" | Not stated for this table | https://aplazo.kustomer.help/es/qu-comisin-se-cobra-por-pagar-a-meses-B1kjSMWDGe |
| Crédito en Efectivo | "25% + IVA" (FAQ) vs "tasa del 29% más IVA y se paga en 5 cuotas" (help center, 12 Nov 2026) | Yes | https://aplazo.mx/preguntas-frecuentes; https://aplazo.kustomer.help/es/cuanto-cuesta-el-prestamo-de-efectivo-y-como-lo-pago-SycAp6X0Ml |
| Membership Aplazo+ | $99/month IVA incluido; "no cambia las condiciones de otros productos" | incl. | https://aplazo.kustomer.help/es/cuanto-cuesta-la-membresia-aplazo-Hk2GGckCMg |

Other plan facts (**verified**):

- Checkout offers "2, 3, 5, 8 o hasta 12" plazos and shows "monto de cada plazo, comisión, IVA y total a pagar" plus "**la tasa anual simple** de la operación"; the first plazo is charged immediately (https://aplazo.kustomer.help/es/cmo-funciona-el-checkout-de-aplazo-HkGgWJlSGe). **Inference:** Aplazo discloses a simple annual rate at checkout, but no public CAT.
- Compra a meses: 3, 6, 9 or 12 monthly payments for purchases > $5,000; "en algunas compras la primera mensualidad se paga al momento" (https://aplazo.kustomer.help/es/cmo-funciona-la-compra-a-meses-en-aplazo-HJXCXPZyml). The commission table lists only 3/6/12.
- Date option: "En 15 días naturales" (default) or "El 15 y 30 de cada mes" (30th in 31-day months, 28th in February), same commission (https://aplazo.kustomer.help/es/me-apareci-la-opcin-de-elegir-la-fecha-de-mi-siguiente-pago-cmo-funciona-BkNSn4aiMe).
- "0 Enganche": some purchases charge nothing at checkout; the first payment is 15 days later; total unchanged (https://aplazo.kustomer.help/es/por-qu-no-me-pidi-pago-inicial-al-hacer-mi-compra-rJtZhHqtGg).

**Inference — what the meses commissions are.** Treating 14.3% / 25.5% / 51.1% as the total interest of a level-payment loan gives ~7.0% per month in all three cases (French at 7%/month: 3 → 14.3%, 6 → 25.9%, 12 → 51.1%). Aplazo's month plans are a ~84% nominal annual rate (~125% EAR, no IVA, no down payment) packaged as a flat fee.

### 2.3 Late fee and line restoration (resolved)

- **Verified.** T&C: 7 calendar days of grace, then "Tarifa por Retardo del 40%" on each overdue amortization, "sin perjuicio de los intereses legales" (https://aplazo.mx/terms-and-conditions). Help center for month plans: "si un pago llega a 8 días o más de atraso, se genera un cargo moratorio de **hasta** el 40% sobre el pago atrasado" (https://aplazo.kustomer.help/es/cmo-funciona-la-compra-a-meses-en-aplazo-HJXCXPZyml). The two agree (day 8 = after 7 days of grace); "hasta" suggests 40% is a ceiling.
- **Verified.** Line restoration: "El crédito revolvente es un beneficio para usuarios seleccionados: cada cuota que pagas a tiempo libera ese monto… **Si tu crédito no es revolvente, el monto de una compra se libera cuando terminas de pagar todas sus quincenas.**" Aplazo+ membership includes revolvente (https://aplazo.kustomer.help/es/qu-es-el-crdito-revolvente-de-aplazo-y-por-qu-el-mo-lo-es-o-no-ry_ja81me).
- **Verified.** A cuota paid ≥1 day late, or whose automatic charge failed for lack of funds, "deja de ser revolvente y su saldo se recupera al terminar de pagar la compra" (https://aplazo.kustomer.help/es/pagu-a-tiempo-por-qu-mi-crdito-revolvente-no-liber-saldo-Bkif0IWJ7x).
- **Verified.** The line must cover purchase **plus commission** ("tu línea debe cubrir el monto de la compra más la comisión"), and prepaying does not reduce the commission (meses article above).
- **Verified.** Tarjeta Virtual Recargable: each recharge "genera su propio plan de pagos"; recharged balance "no se ajusta ni regresa a la línea de crédito" (recargable article above).

### 2.4 Worked example D: $3,000 in 5 quincenas, first payment at checkout, IVA on the commission

```
total T = P · (1 + c · 1.16); installment A = T / 5; financed = P − A
solve i: financed = Σ_{k=1..4} A / (1+i)^k;  EAR = (1+i)^24 − 1
```

| Commission c (published band) | Total | Installment | Financed | i per quincena | EAR |
|---|---|---|---|---|---|
| 8% (floor) | 3,278.40 | 655.68 | 2,344.32 | 4.64% | 197.3% |
| 15% | 3,522.00 | 704.40 | 2,295.60 | 8.73% | 645.6% |
| 34% (ceiling) | 4,183.20 | 836.64 | 2,163.36 | 20.06% | 7,946% |

Late fee example: installment 3 ($704.40 at c = 15%) unpaid 7 days after its due date → up to 40% × 704.40 = **$281.76**.

---

## 3. Mercado Pago / Mercado Crédito

### 3.1 Entities and bank-license status (resolved)

- **Verified.** Credit is granted by Mercado Lending, S.A. de C.V., "una entidad comercial que no presta servicios que requieran de autorización de las autoridades financieras mexicanas" (footer, https://www.mercadopago.com.mx/, fetched 31 Dec 2026).
- **Verified.** Its activity is "el otorgamiento habitual y profesional de crédito conforme al artículo 87-B de la LGOAAC, sin requerir autorización del Gobierno Federal" (Mercado Lending CEBURES prospectus, dated 30 Jun 2026, p. 20, https://http2.mlstatic.com/storage/cx-support-fcm-api/fcm-pub-os-prod/content-hub/osales/prospecto_definitivo_mercado_lending_2026.pdf, linked from https://www.mercadopago.com.mx/ayuda/54330).
- **Verified.** Bank license: Mercado Pago Wallet "ingresó una solicitud ante la CNBV para efectos de obtener autorización para operar como institución de banca múltiple, misma que se encuentra en proceso de revisión". If granted, Mercado Lending may merge into it (prospectus, risk factors and p. 61).
- **Verified.** SIPRES lists "MercadoLibre, S.A. de C.V., Institución de Fondos de Pago Electrónico" (Mercado Pago Wallet), en operación, last update 12/08/2026; Mercado Lending is not listed; no MP bank appears (SIPRES search, 31 Dec 2026). RECA has no Mercado Lending contracts.
- **Status as of 31 Dec 2026 (inference from the above):** no Mexican bank license is evidenced; lending remains in the unregulated Mercado Lending.

### 3.2 Product terms (prospectus, p. 21–23; verified)

| Product | Legal form | Rate | Amount / term | Fees / late |
|---|---|---|---|---|
| Préstamos Personales | "crédito simple… quirografario", pre-approved offer, cash to the MP wallet | "Tasa de Interés Ordinaria Fija: De hasta el 149% anual" | $200–$100,000; **1–18 months** | "**Sin comisiones por apertura, administración o retraso de pago**"; "Tasa Moratoria: Hasta el doble de la ordinaria"; prepayment "en cualquier momento sin penalización" |
| Líneas de Crédito (BNPL) — Mercado Crédito | "créditos simples quirografarios" | "De hasta el 149% anual" | $200–$100,000; "De 1 a 18 meses con **amortizaciones mensuales fijas**" | Moratorio as the collection tool |
| Tarjeta de Crédito | "apertura de crédito en cuenta corriente" (revolving) | "58%, 64% y 79% anual" by risk | Limits $400–$100,000 | "Pago Mínimo" and "Pago para no generar intereses"; moratorio ≤ 2×; commissions for collection, card replacement, ATM cash |

- **Verified.** Help center: "Las tasas de financiamiento son personalizadas y dependen de tu score"; conditions per purchase/loan under "Condiciones del crédito" (https://www.mercadolibre.com.mx/ayuda/22427).
- **Verified.** Shared limit: the line limit returns "al pagar la última mensualidad… de la compra, pago o **préstamo** que solicitaste" (https://www.mercadolibre.com.mx/ayuda/33555). Together with the prospectus: **the personal loan is a separate crédito simple that draws on the same Mercado Crédito limit.**
- **Verified.** Landing: "Compras y pagos en hasta 24 mensualidades"; "Las tasas de interés varían según la cantidad de mensualidades" (https://www.mercadopago.com.mx/mercado-credito). **Conflict:** prospectus says 1–18 months. Treat 24 as a promotional maximum.
- Card CAT promedio 144.9% s/IVA, average rate 89% (https://www.mercadopago.com.mx/ayuda/38916).

**Pricing model (inference):** a fixed rate applied to a level monthly amortization (the prospectus says "amortizaciones mensuales fijas" and "intereses… ordinarios y moratorios"), not a flat fee. Whether IVA is added on interest is **not stated** in the public sources (gap). The old "recargos" wording in help articles is outdated against the prospectus's "sin comisiones por… retraso"; the late cost is moratorio interest.

---

## 4. Coppel (resolved: two different lenders)

| Item | Coppel, S.A. de C.V. ("Crédito Coppel", store credit) | BanCoppel, S.A., IBM (bank) |
|---|---|---|
| Registration | Contract "registrado ante la **PROFECO**"; not in SIPRES as a lender (only BanCoppel, Afore and Siefores appear) | SIPRES 40137, en operación; RECA filings |
| Products | Store line for Coppel stores, Coppel.com, **Coppel Pay** (third-party stores and marketplace), **Préstamos Personales Coppel** | Cards (Oro, Platinum, Infinite, Grupo Coppel…), Préstamo Personal 12/18/24 m, Préstamo Digital, nómina advances (RECA 1654-999-037863, https://registros.condusef.gob.mx/reca/tarjeta_nueva.php?pidact=145627) |
| Source | https://www.coppel.com/inf/terminos-y-condiciones; https://www.coppel.com/ayuda/credito-coppel-abonos-y-prestamos | RECA; Préstamo Más BanCoppel annex: fixed 48.0%, moratorio 5.0% (https://registros.condusef.gob.mx/reca/admin/contratos_anexos/570257a.pdf) |

Crédito Coppel mechanics (**verified**, T&C and help center above):

| Topic | Rule |
|---|---|
| Structure | **Furniture / electronics / motos:** "cada adquisición como una subcuenta independiente sujeta a un esquema de amortización específico". **Clothing / shoes / perfume:** "consolidan… en una sola cuenta de naturaleza revolvente" |
| Terms | Furniture 12–24 months (24–48 quincenas), up to 36 months (72 quincenas) for "Cliente Puntual"; clothing up to 8 months (16 quincenas) or 12 fixed months. Help center: 12 and 18 months furniture, 12 months clothing |
| Down payment | Displayed quincenal amounts assume 10%; actual 10%–20% by risk |
| Interest-free window | Pay within **30 calendar days** → cash price, no interest. Per purchase for furniture; for clothing only if the account had no prior balance, and the 30 days do not restart with new purchases. Not for loans, Coppel Pay or marketplace |
| Statement and due dates | "Tu deuda total: Hace corte el **día 20** de cada mes." Furniture, loans, electronics: paid "el mismo día en que hiciste tu compra, pero del mes siguiente". Clothing: "antes del día 20 de cada mes" |
| Frequency | Site prices shown as "abonos quincenales"; help center describes monthly due dates and monthly domiciliation ("el abono mensual de la cuenta"). **Conflict; inference:** monthly due dates, with quincenal figures used for marketing |
| Personal loan cost | 12 m: 45%; 18 m: 67.5%; 24 m: 92% — "**El interés es por el plazo elegido**" (flat add-on, not annual). Moratorio: "2% mensual del abono vencido… a partir de un día de incumplimiento" |
| Loan concurrency | Up to 4 loans in 30 days, but "solamente podrás tener una cuenta de préstamo": a new loan is added to the current one and the payment recalculated |
| Marketplace via Coppel Pay | 12 months (24 quincenas), "generación de intereses diarios desde el primer día"; early payoff gives a rebate of unearned interest |

**Inference (Coppel personal loan, flat add-on):** $10,000 at 12 months → total $14,500, $1,208.33/month, IRR 6.24%/month, **EAR 106.7%** (no IVA). If IVA is added on the interest: $15,220, EAR 128.7%. Whether IVA is included is not stated (gap). Store-credit rate and CAT for merchandise were **not published** (gap).

---

## 5. DiDi (partially resolved)

| Product | Shape | Pricing | Source |
|---|---|---|---|
| DiDi Préstamos | "servicio de **crédito revolvente**… Lo usas, lo pagas y puedes volver a disponer del dinero sin aplicar de nuevo"; cash to bank account; "podrás decidir en cuántas quincenas quieres pagar"; SPEI or OXXO; "plazos… de hasta los 180 días" | Monthly 3.5–18%; annual 48–300% "brutos"; CAT promedio 312% (312.9% on Google Play) s/IVA (30 Apr 2026). Example: $2,000, 3 months, quincenal → $2,429 | https://web.didiglobal.com/mx/prestamos/; https://play.google.com/store/apps/details?id=com.didiglobal.cashloan&hl=es&gl=MX |
| DiDi Paga Después | BNPL on a limit ("usa tu límite disponible"), "hasta 12 mensualidades, que pueden ser con o sin intereses" | 48–300% sin IVA; CAT 312.9% | Google Play listing above |
| DiDi Card | Credit card, no annual fee, MSI, deferral "a 2 o hasta 12 meses con una tasa de interés fija" | CAT promedio 133.9% s/IVA (31 Aug 2026); weighted rate 86.83% | https://web.didiglobal.com/mx/tarjeta-de-credito/ |
| Entity | Regigold, S.A. de C.V. and DiDi Pay, S.A. de C.V., "reguladas por la PROFECO". DiDi Cuenta (deposits) is J.P. Sofiexpress, S.A. de C.V., S.F.P. (RECA 3179-003-041854) | — | footers; RECA search |

- **Inference:** the $2,000 → $2,429 example is 6 × $404.83. As an amortizing loan that is 5.85%/quincena (EAR 291.5%). As a flat add-on it is 7.15%/month with IVA or 6.16%/month without. Both fall inside the published 3.5–18% monthly band, so the formula cannot be identified from public data (gap).
- **Gap:** contracts (the `/contratos` link on the DiDi site returns 404), late fees, and how revolving availability restores.

---

## 6. Brief profiles (unchanged from the 30 Dec pass)

| Product | Entity | Mechanics | Cost / CAT | Prepay / late | Source |
|---|---|---|---|---|---|
| **Nu préstamo personal** | Nubank, S.A., IBM | Monthly installments, chosen pay date, deposited to Cuenta Nu | 23.4–155.4% s/IVA; $0 fees; CAT 97.5% (calc 24 May 2026, **expired**) | Prepay any time | https://nu.com.mx/prestamo-personal/, https://cdn.nubank.com.mx/mex/costos-y-comisiones.pdf |
| **Klar préstamo** | Klar Technologies, S.A. de C.V., S.F.P. | Monthly, 3–36 months, up to $80,000; one active loan at a time | From 3.5% monthly fixed | Free prepayment | https://www.klar.mx/prestamo-personal |
| **Stori** | Stori México, S.A. de C.V., S.F.P. | Credit card | Not fetched | — | https://www.storicard.com/ |
| **Banco Azteca Credimax Efectivo** | Banco Azteca, S.A., IBM | $2,000–$200,000, weekly or quincenal, 4–154 weeks | 48.17% s/IVA; CAT 85.5% (31 Aug 2026) | Prepay "sin penalización" | https://www.bancoazteca.com.mx/productos/prestamos/prestamos-personales.html |
| **Banco Azteca Credimax Consumo** | same | Goods at Elektra, weekly, 4–198 weeks | 42.63% s/IVA; CAT 63.9% | same | https://www.bancoazteca.com.mx/productos/prestamos/prestamo-al-consumo.html |
| **Baubap** | Baubap, S.A.P.I. de C.V., SOFOM ENR (in SIPRES) | Cash, 90 days–24 months | APR max 300%; $500 → $874 + IVA at 0.83%/day, 90 days (`500 × 0.83% × 90 = 373.50`, flat on principal, **inference**) | — | https://baubap.com/ |

---

## Remaining gaps

| Gap | What was tried | Impact |
|---|---|---|
| Kueski exact $1,101.87 reproduction | Contract formula verified; carátula is a blank template | None for modeling |
| Kueski prepayment rule | Contract (reduce installments) vs FAQ (apply to last quincenas) disagree | Savy should support both modes |
| Aplazo commission per plan beyond 5 quincenas | Only "may be higher" is published | Use the actual checkout figures |
| Aplazo cash product price | 25% + IVA (FAQ) vs 29% + IVA (help center) | User enters the real figure |
| Mercado Lending IVA on interest, exact amortization formula, late fee in old help articles | Prospectus gives rate caps and structure only; no RECA (unregulated) | Plan-level override |
| Coppel merchandise rate / CAT, IVA on loan interest | PROFECO contract not located; centrodeayuda.coppel.com returned "Service Unavailable" | Flat add-on assumption for loans only |
| DiDi formula, late fees, contracts | `/contratos` 404; no RECA | Plan-level override |
| Banco Azteca amortization convention | Folletos not fetched | Low |
