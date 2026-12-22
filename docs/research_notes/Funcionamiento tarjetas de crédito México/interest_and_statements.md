# Interest, statements and rates on Mexican consumer credit cards (as of Dec 2026)

Researcher notes. Primary sources were downloaded and their text extracted (Banxico compiled circulars, DOF/CONDUSEF agreement, Cámara de Diputados law texts, Nu México adhesion contract). Web search was rate-limited after the first queries, so coverage of issuer contracts other than Nu is thin (see Gaps).

Source index (with publication / last-reform dates):
- [B34] Banxico, Circular 34/2010 "Reglas de Tarjetas de Crédito", compiled text incl. Circulars 43/2010, 10/2011, 13/2014, 9/2018, 13/2018 (DOF 12-Nov-2010; last change DOF 3-Oct-2018). Applies to banks (banca múltiple) and regulated SOFOMs linked to banks — https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/{0C55B906-6DB4-6B88-FED0-67987E9FB3CC}.pdf (index page: https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/reglas-tarjetas-credito-dispo.html)
- [B13] Banxico, Circular 13/2011 "Disposiciones para la determinación del pago mínimo para tarjetas de crédito", compiled with Circular 14/2014 (DOF 3-Jun-2011; amended DOF 28-Jul-2014, in force 22-Dec-2014). Applies to NON-bank issuers (unregulated SOFOMs, SOFIPOs, cooperatives level IV, trusts, development banks) — https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-13-2011/{BA4CBC28-A468-16C9-6F17-9EA9D7B03318}.pdf
- [B22] Banxico, Circular 22/2010 (fees: prohibitions and limits), compiled incl. Circulars 1/2012, 5/2013, 16/2014, 8/2016, 2/2017, 24/2020 (DOF 26-Jul-2010; last change DOF 5-Jun-2020) — https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-22-2010/{0D531F59-1001-4D67-D7B4-D5854DD07A58}.pdf
- [CEDC] CONDUSEF, "ACUERDO por el que se da a conocer ... el formato de estado de cuenta estandarizado de tarjeta de crédito para personas físicas, así como su guía de llenado" (DOF 29-Dec-2022; mandatory from 17-Oct-2024) — https://www.condusef.gob.mx/documentos/marco_legal/Acuerdo_estado_de_cuenta.pdf (consumer guide: https://nuevoestadodecuentadetdc.condusef.gob.mx/)
- [LTOSF] Ley para la Transparencia y Ordenamiento de los Servicios Financieros, last reform DOF 14-Nov-2025 — https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf
- [LIVA] Ley del IVA, last reform DOF 12-Nov-2021 — https://www.diputados.gob.mx/LeyesBiblio/pdf/LIVA.pdf
- [NU] Nubank México, "Contrato Único de Tarjetas de Crédito Nu", RECA 17455-999-044118/02-02363-0926 (downloaded Dec 2026; mentions direct-debit enablement from 10-Jan-2027, so it is a current version) — https://cdn.nubank.com.mx/mex/credito/contrato.pdf
- [RIB] Banxico, "Indicadores Básicos de Tarjetas de Crédito. Datos a diciembre de 2025" — https://www.banxico.org.mx/publicaciones-y-prensa/rib-tarjetas-de-credito/{A9145143-BE61-345F-C1B9-8F4DD6993005}.pdf
- [SIE] Banxico SIE table CF111 (money-market rates) — https://www.banxico.org.mx/SieInternet/consultarDirectorioInternetAction.do?sector=18&accion=consultarCuadro&idCuadro=CF111&locale=es
- [BBVA-EDU] BBVA México, "Calcula los intereses de tu tarjeta de crédito" (education page, undated) — https://www.bbva.mx/educacion-financiera/creditos/tarjeta-de-credito/como-calcular-los-intereses-de-mi-tarjeta-de-credito.html

---

## Q1. Ordinary interest: method, day-count, when interest starts, grace-period loss, issuer differences

### Takeaway
The regulated method is: interest = (average of daily unpaid revolving balances over the statement period) × (annual rate / 360) × (days in the period); law only allows interest on daily unpaid balances inside the statement's interest period. Interest is effectively waived only if the PNGI is paid in full by the due date; regulators and Nu's contract describe what happens when it is not, but no primary source found states explicitly whether a partial PNGI payment triggers interest on the whole period's average daily balance (the dominant reading of Nu's contract is yes).

### Cited Findings
- LTOSF art. 18 Bis 6: on revolving card credit "sólo podrá cobrarse intereses sobre los saldos diarios insolutos comprendidos dentro del período de cálculo de intereses del estado de cuenta de que se trate" (interest only on daily unpaid balances within that statement's interest period). Added DOF 25-Jun-2009. — [LTOSF](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)
- CONDUSEF standardized statement, "Saldo base para cálculo de los intereses": for "Ordinarios (calculados sobre saldo promedio diario)" the base is the average of the daily unpaid balances of the revolving part of the line: ADB = (Σ_{i=1..n} S_i) / n, where i is each day of the statement period, n the number of days in the period, S_i the unpaid revolving balance on day i. Moratorium interest base is "saldo vencido" per Banxico rules. — [CEDC](https://www.condusef.gob.mx/documentos/marco_legal/Acuerdo_estado_de_cuenta.pdf)
- CONDUSEF mandatory footnote 12: "Los intereses del periodo se calculan usando la tasa de interés aplicable a los días del periodo, la cual se obtiene dividiendo la tasa de interés anual aplicable ... (ya sea ordinaria, moratoria, preferencial, de cargos y compras diferidas a meses, por disposiciones de efectivo u otras), entre 360 días y multiplicando el resultado por el número de días del periodo." → 360-day year is the standardized convention on every statement line. — [CEDC](https://www.condusef.gob.mx/documentos/marco_legal/Acuerdo_estado_de_cuenta.pdf)
- CONDUSEF: "Número de días en el periodo" = total days counted from the start date to the end date of the statement. "Fecha de corte" = last day of the billing period, when the period's interest and the minimum payment, minimum + installments, and PNGI are calculated. — [CEDC](https://www.condusef.gob.mx/documentos/marco_legal/Acuerdo_estado_de_cuenta.pdf)
- CONDUSEF glossary: "Tasa de interés ordinaria: tasa de interés anual que se aplica a los saldos no pagados de cada periodo, siempre y cuando se pague al menos el pago mínimo"; "Tasa de interés moratoria: ... se aplica a los saldos vencidos cuando no se paga al menos el pago mínimo". — [CEDC](https://www.condusef.gob.mx/documentos/marco_legal/Acuerdo_estado_de_cuenta.pdf)
- Nu contract cl. I.2.9: "En caso de no cubrir el Saldo Insoluto del periodo mensual respectivo a más tardar en la Fecha Límite de Pago, y optes en cubrir el Pago Mínimo ... se generarán intereses ordinarios sobre los saldos promedio diarios insolutos a tu cargo ... multiplicando el promedio de Saldos Insolutos diarios por la tasa de interés anual pactada ..., por el número de días naturales efectivamente transcurridos durante cada mes calendario y dividiendo el resultado entre 360." Interest is charged only for elapsed periods (not in advance), causes IVA, and unpaid accrued interest may be capitalized into the balance. — [NU](https://cdn.nubank.com.mx/mex/credito/contrato.pdf)
- Nu contract, definition "Fecha de Corte": the day each month when the registration period of operations closes, taxes are accrued, "se calculan los intereses ordinarios que se devenguen", and the next monthly period begins. — [NU](https://cdn.nubank.com.mx/mex/credito/contrato.pdf)
- Nu contract cl. I.2.10 payment allocation order: (i) IVA, (ii) ordinary interest, (iii) accrued fees, (iv) balance from periods before the last one, (v) balance of the last period. — [NU](https://cdn.nubank.com.mx/mex/credito/contrato.pdf)
- Nu contract cl. I.2.8: payments made before the cut date are "pagos anticipados" applied exclusively to the outstanding balance. — [NU](https://cdn.nubank.com.mx/mex/credito/contrato.pdf)
- BBVA education page: average daily balance is obtained by dividing the period balance by the number of days between one cut date and the next, then multiplied by the monthly ordinary rate shown on the statement; BBVA app has a "calcular intereses" simulator by planned payment amount. (Simplified consumer explanation; not a contract.) — [BBVA-EDU](https://www.bbva.mx/educacion-financiera/creditos/tarjeta-de-credito/como-calcular-los-intereses-de-mi-tarjeta-de-credito.html)
- Banxico Circular 34/2010 rule 4.3 (added by Circular 13/2014): when the payment exceeds the minimum and the line has differentiated rates, the excess must be applied first to the revolving balance with the highest rate. — [B34](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/{0C55B906-6DB4-6B88-FED0-67987E9FB3CC}.pdf); same rule 2.3 for non-banks — [B13](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-13-2011/{BA4CBC28-A468-16C9-6F17-9EA9D7B03318}.pdf)
- Market context: for Dec 2025, the balance-weighted effective rate (TEPP) over all cards (26.7 M cards) was 23.0%; Platinum 18.6%; total-payer ("totalero") clients have an effective rate of zero. — [RIB](https://www.banxico.org.mx/publicaciones-y-prensa/rib-tarjetas-de-credito/{A9145143-BE61-345F-C1B9-8F4DD6993005}.pdf)

### Inferences
- Implementable formula (standard across Mexican statements): `ordinaryInterest = ADB × (annualRate / 360) × daysInPeriod`, with `ADB = Σ dailyRevolvingBalance / daysInPeriod`. Algebraically this equals `Σ dailyBalance × annualRate / 360`, i.e. daily-simple interest on each day's balance. `daysInPeriod` = actual calendar days from day after previous cut through current cut (inclusive).
- Daily balance accrues from the posting date of each charge (not from the cut date): because the ADB includes every day of the period, a purchase made on day 5 contributes from day 5. When PNGI is paid in full, the issuer simply does not charge this interest (grace period). When it is not, Nu's text says interest is generated on the average daily unpaid balances — i.e. the purchase-date-based ADB, not only the unpaid remainder after the due date.
- Installment plans (MSI) are excluded from the revolving balance base; MCI (with interest) carry their own fixed per-installment interest shown in a separate section (CONDUSEF footnote 13: "El pago requerido de compras o cargos a meses con intereses ya incluye los intereses pactados al momento de la compra").
- Worked example (constructed by researcher, not from a source): 31-day period, previous-period balance fully paid; purchase $10,000 posted day 11 (21 days on the books). ADB = 10,000×21/31 = $6,774.19. Rate 60% annual: interest = 6,774.19 × 0.60/360 × 31 = $350.00 (= 10,000 × 0.60/360 × 21). IVA 16% = $56.00. If the PNGI ($10,000) is paid by the due date, both are $0 on the next statement.
- Because 18 Bis 6 restricts interest to daily balances "within the interest period of that statement", interest for the days between cut and due date of the previous statement is accrued in the following statement's period (its ADB covers those days).

### Gaps
- No primary source found that explicitly states, for a partial PNGI payment, whether the issuer charges interest on (a) the whole ADB of the period including the paid part (traditional "trailing interest" / loss of grace), or (b) only the unpaid portion. Nu's wording supports (a); CONDUSEF's "saldos no pagados" wording is ambiguous. Treat as issuer-specific and configurable.
- Not verified (contracts not retrieved due to search blocking): Stori (contract URL returned HTML, not PDF: https://www.stori.mx/files/contrato-multiple-credito.pdf), Klar, Hey Banco, BBVA, Banamex, Santander, Banorte. Santander's education page returned HTTP 403.
- Whether any issuer uses 365-day basis: none found; CONDUSEF's mandatory note fixes 360 for the statement disclosure.
- Whether interest on cash withdrawals (disposiciones de efectivo) starts on the withdrawal date with no grace: CONDUSEF states PNGI "no considera ... los intereses que en su caso se devenguen por disposiciones de efectivo" ([CEDC] glossary), implying cash advances accrue interest regardless, but the exact rule was not found in a contract.

---

## Q2. PNGI and minimum payment: exact formulas and installments

### Takeaway
Minimum payment = max( 1.5% × revolving balance at cut excluding period interest and IVA + period interest incl. IVA , 1.25% × credit limit ), capped at the revolving balance; same formula for banks (Circular 34/2010 rule 4.1) and non-banks (Circular 13/2011 rule 2.1). The statement then shows "Pago mínimo + compras y cargos diferidos a meses" (minimum + the period's installments) and the PNGI, which excludes not-yet-due installment balances.

### Cited Findings
- Circular 34/2010 rule 4.1 (banks): "El Pago Mínimo será el monto que resulte mayor conforme a los incisos siguientes: a) La suma de: i) 1.5 por ciento del saldo insoluto de la parte revolvente de la línea de crédito al corte del periodo, sin tomar en cuenta los intereses del periodo ni el impuesto al valor agregado (I.V.A.), mas ii) los referidos intereses y el I.V.A., y b) El 1.25 por ciento del límite de la línea de crédito. En el evento de que el Pago Mínimo sea mayor que el saldo insoluto de la parte revolvente de la línea de crédito al corte del periodo, las Emisoras deberán cobrar éste último." Rule 4.2: issuers may set a higher minimum. — [B34](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/{0C55B906-6DB4-6B88-FED0-67987E9FB3CC}.pdf)
- Circular 13/2011 rule 2.1 (non-banks): identical text; phase-in: 0.5% (1-Sep-2011 to 3-Jan-2012), 1.0% (4-Jan-2012 to 3-Jan-2013), 1.5% from 4-Jan-2013; the 1.25%-of-limit floor in force from 4-Jan-2013. — [B13](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-13-2011/{BA4CBC28-A468-16C9-6F17-9EA9D7B03318}.pdf)
- LTOSF art. 18 Bis 7: Banxico sets the minimum payment and must ensure no negative amortization and that debts are paid in a reasonable period. — [LTOSF](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)
- Nu contract cl. I.2.7 reproduces the formula ("calcula en la Fecha de Corte"; 1.5% of revolving balance excluding interest and IVA + interest incl. IVA vs 1.25% of limit; if result > revolving balance, the balance is charged). If the minimum is not paid by the due date, Nu blocks the card within 3 business days until paid. — [NU](https://cdn.nubank.com.mx/mex/credito/contrato.pdf)
- CONDUSEF statement fields (section 5 "TU PAGO REQUERIDO ESTE PERIODO"):
  - "Pago para no generar intereses": amount to pay by the due date so that no ordinary or moratorium interest nor late/non-payment fees are charged in the next period; "en caso de contar con cargos o compras diferidos a meses con intereses, los saldos pendientes de estos no deberán incluirse en este monto". Glossary: PNGI "No considera el saldo pendiente de compras y cargos diferidos a meses sin intereses y con intereses que no sean exigibles en el periodo actual, tampoco consideran los intereses que en su caso se devenguen por disposiciones de efectivo."
  - "Pago mínimo + compras y cargos diferidos a meses": "Monto que se obtiene al adicionar al pago mínimo, la cantidad que se requiere al Usuario para el pago parcial de sus cargos y compras diferidos a meses con o sin intereses" (also includes amounts due from additional credit lines). Glossary: if not paid, "el pago periódico de dichas secciones pasará a formar parte del saldo sobre el que se calcularán los intereses ordinarios (y en su caso, moratorios) del siguiente periodo."
  - If balance at cut is zero or in favor, PNGI, Pago mínimo + meses and Pago mínimo must all show $0.00.
  - Mandatory note: "El saldo deudor total es la suma del pago para no generar intereses y el saldo pendiente a meses".
  — [CEDC](https://www.condusef.gob.mx/documentos/marco_legal/Acuerdo_estado_de_cuenta.pdf)
- Circular 34/2010 rule 3.10: on missing the minimum, the issuer may not accelerate not-yet-due MSI/MCI installments until the credit is considered past due for accounting purposes (CNBV rules). — [B34](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/{0C55B906-6DB4-6B88-FED0-67987E9FB3CC}.pdf)
- LTOSF art. 18 Bis 4: consumer-credit statements must show the payment due date and conditions, state that if the due date is a non-business day payment may be made the next business day, and show how long it would take to pay off the debt paying only the minimum. — [LTOSF](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)
- Banxico's RIB quotes the 34/2010 rule 4.1 text verbatim as current (Dec 2025 report). — [RIB](https://www.banxico.org.mx/publicaciones-y-prensa/rib-tarjetas-de-credito/{A9145143-BE61-345F-C1B9-8F4DD6993005}.pdf)

### Inferences
- Implementable formulas:
  - `revolvingPrincipal = revolvingBalanceAtCut − periodInterest − periodIVA` (fees are part of principal for this purpose — rule does not exclude them).
  - `minA = 0.015 × revolvingPrincipal + periodInterest + ivaOnInterest`
  - `minB = 0.0125 × creditLimit`
  - `minimumPayment = min(max(minA, minB), revolvingBalanceAtCut)`; issuer may round up / set higher.
  - `minimumPlusInstallments = minimumPayment + Σ installmentsDueThisPeriod (MSI capital + MCI installment incl. its interest/IVA)`.
  - `PNGI = revolvingBalanceAtCut (incl. interest, fees, IVA) + Σ installmentsDueThisPeriod` (excludes future installments). CONDUSEF's statement summary computes PNGI as: previous balance + regular charges + installment charges (capital) + interest + fees + IVA − payments.
- Worked example (constructed): limit $30,000; revolving balance at cut $8,000 of which interest $200 + IVA $32. minA = 0.015×7,768 + 232 = 116.52 + 232 = $348.52; minB = $375.00 → minimum $375.00. With MSI installment due $1,000 → "Pago mínimo + meses" = $1,375.00; PNGI = 8,000 + 1,000 = $9,000.00.
- "Saldo insoluto de la parte revolvente" excludes the unbilled remaining balances of MSI plans (they are a separate section); the source wording supports this but does not define it explicitly.

### Gaps
- Exact rounding rules (centavos, peso rounding) are not specified in the circulars.
- Whether annual fee/other fees charged in the period are part of the 1.5% base: rule only excludes "intereses del periodo" and IVA; IVA on fees is not mentioned separately (ambiguous whether IVA on fees is excluded from the base). Treat IVA on fees as inside the 1.5% base or confirm with an issuer contract.
- CONDUSEF online minimum-payment calculator exists (https://phpapps.condusef.gob.mx/condusef_pagomin/index.php) but was not inspected.

---

## Q3. IVA on interest: nominal vs real interest

### Takeaway
By law (LIVA art. 18-A), the IVA base for interest on credit cards is the REAL interest (nominal rate minus UDI-measured inflation of the period, applied to the same base); if the period rate ≤ inflation, no IVA. Contracts and statements just say interest "causará IVA" and show a single "IVA de intereses" line; no primary source found showing whether banks display the real-interest computation.

### Cited Findings
- LIVA art. 18-A: the value for computing IVA is "el valor real de los intereses devengados" when derived from financial-system credits and "créditos otorgados a través de contratos de apertura de crédito o cuenta corriente en los que el acreditado ... pueda disponer del crédito mediante el uso de tarjetas expedidas por el acreedor". Fees (including cash-withdrawal fees) and penalties are not part of interest, "excepto los intereses moratorios" (moratorium interest IS treated as interest). — [LIVA](https://www.diputados.gob.mx/LeyesBiblio/pdf/LIVA.pdf)
- LIVA 18-A fr. I: real interest = base on which interest was computed × real rate; real rate a) = period interest rate − period inflation; inflation = UDI(last day of period) / UDI(day immediately before the first day of period) − 1. Rates in percent are divided by 100 first. If (rate [+ FX gain]) ≤ inflation, no IVA is caused for that period. For monthly or shorter periods where the UDI for the last day is not yet published, use the UDI values of the immediately preceding period of equal length. If interest is unpaid for 3 consecutive months, IVA may be deferred from the 4th month until actually paid. — [LIVA](https://www.diputados.gob.mx/LeyesBiblio/pdf/LIVA.pdf)
- IVA general rate 16% (LIVA art. 1) — not re-extracted in this session; standard knowledge, confirm in [LIVA](https://www.diputados.gob.mx/LeyesBiblio/pdf/LIVA.pdf).
- Nu: "El monto de los intereses que resulten ... causará IVA." — [NU](https://cdn.nubank.com.mx/mex/credito/contrato.pdf)
- CONDUSEF statement shows "IVA de intereses y comisiones" as one summary line (sum of IVA applied to interest and fees in the period) and per-installment-plan "IVA de intereses del periodo"; the minimum-payment formula refers to "los referidos intereses y el I.V.A." without specifying base. — [CEDC](https://www.condusef.gob.mx/documentos/marco_legal/Acuerdo_estado_de_cuenta.pdf)

### Inferences
- Exact formula: `periodRate = annualRate/360 × days`; `inflation = UDI_end / UDI_dayBeforeStart − 1`; `realRate = max(periodRate − inflation, 0)`; `ivaInterest = 0.16 × ADB × realRate`. For a 60% card and ~0.3%/month inflation, periodRate ≈ 5.17%/31d, so IVA ≈ 0.16 × (5.17−0.3)/5.17 ≈ 94% of the naive 16%×nominal interest. Many consumer guides use 16% × nominal interest (approximation) — expect a small discrepancy vs real statements.
- UDI daily series is available via Banxico SIE (series ID not verified in this session — commonly SP68257; verify).

### Gaps
- No statement or issuer document found that shows the real-interest IVA arithmetic; cannot confirm whether major banks apply 18-A literally on each statement or how they round. 
- UDI SIE series ID not verified.

---

## Q4. Moratorium interest and incompatibility with late fee

### Takeaway
Banks may charge moratorium interest only on the unpaid minimum payments of each period (on the full outstanding balance only once the credit is past-due for accounting purposes), and no issuer may charge a late-payment fee in the same period in which it charges moratorium interest. Late fees are capped at the lesser of the unpaid amount and the fee registered with Banxico.

### Cited Findings
- Circular 34/2010 rule 3.11: "La Emisora sólo podrá cargar intereses moratorios sobre el saldo insoluto del crédito a partir de la fecha en que se considere vencido para efectos contables en términos de las disposiciones ... de la CNBV. En tanto se presenta dicho supuesto, la Emisora únicamente podrá cobrar intereses moratorios sobre el importe de los Pagos Mínimos no cubiertos en cada periodo de pago." — [B34](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/{0C55B906-6DB4-6B88-FED0-67987E9FB3CC}.pdf)
- Circular 22/2010 numeral 4 (Entidades Financieras may not charge fees): d) "Por pago tardío de un Crédito, no pago o cualquier otro concepto equivalente, cuando se cobren intereses moratorios durante el mismo período"; e) for non-payment of a periodic payment unless the fee does not exceed the lesser of i) the amount of the default and ii) the amount registered with Banxico (LTOSF art. 6); h) late fee when the institution failed to credit the payment per Circular 22/2008 payment-crediting dates; c) no fee for receiving payments at branches, ATMs, transfers or direct debit; k) no over-limit fees (also LTOSF 18 Bis 8). — [B22](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-22-2010/{0D531F59-1001-4D67-D7B4-D5854DD07A58}.pdf)
- Circular 34/2010 rule 2.x (disputed charges): no moratorium interest or accessories other than ordinary interest on disputed charges being resolved. — [B34](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/{0C55B906-6DB4-6B88-FED0-67987E9FB3CC}.pdf)
- Nu defines a "Comisión por Pago Tardío" charged when the minimum is not paid by the due date; no moratorium-interest clause surfaced in the text search of Nu's contract. — [NU](https://cdn.nubank.com.mx/mex/credito/contrato.pdf)
- CONDUSEF statement has a separate interest row "Moratorios (calculados sobre el saldo vencido)" and the 360-day footnote also applies to the moratorium rate. — [CEDC](https://www.condusef.gob.mx/documentos/marco_legal/Acuerdo_estado_de_cuenta.pdf)
- Moratorium interest is part of the IVA base (LIVA 18-A). — [LIVA](https://www.diputados.gob.mx/LeyesBiblio/pdf/LIVA.pdf)

### Inferences
- Model: per period, choose EITHER late fee OR moratorium interest. `moratoriumInterest = unpaidMinimums × moratoriumRate/360 × daysLate` (base = unpaid minimum amounts only, until accounting default — CNBV typically 90 days for revolving, not verified here). Ordinary interest continues on the ADB in parallel.
- Fintech issuers (e.g. Nu) appear to use only a late fee (+IVA) and card blocking.

### Gaps
- Circular 22/2010 applicability to non-bank card issuers (SOFOMs E.N.R.) and the equivalent of rule 3.11 for non-banks: not verified (13/2011 has no moratorium rule).
- CNBV accounting past-due threshold for credit cards (days) not verified.
- How moratorium days are counted (from due date to payment date vs. to next cut) not found.

---

## Q5. Variable rates: TIIE 28 + spread, reset timing, SIE series IDs

### Takeaway
Variable-rate cards reference a benchmark (TIIE) plus spread; LTOSF lets the statement rate change without notice when it follows the reference rate or a promo expires, otherwise 30 days' notice on the statement is required. SIE series: TIIE 28 = SF43783, TIIE 91 = SF43878, TIIE 182 = SF111916, TIIE de Fondeo = SF331451.

### Cited Findings
- LTOSF art. 18 Bis 3: the ordinary rate shown on statements "podrá variar sin necesidad de notificación o aviso alguno" when I) changes are inherent to variations of the reference rate, or II) a promotional rate expires per its term or credit behavior. Any other increase must be notified on the statement at least 30 calendar days before it takes effect. Rates are subject to Banxico rules under LTOSF art. 4. — [LTOSF](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)
- CONDUSEF statement header: "TASA DE INTERÉS ANUAL ORDINARIA [FIJA O VARIABLE]" and mandatory message for variable-rate products: "Al ser tu crédito de tasa variable, los intereses pueden aumentar." — [CEDC](https://www.condusef.gob.mx/documentos/marco_legal/Acuerdo_estado_de_cuenta.pdf)
- Nu applies "la tasa de interés anual pactada al momento de celebración de tu Contrato" (i.e. contract rate shown on Carátula; no TIIE reference found in the text) — [NU](https://cdn.nubank.com.mx/mex/credito/contrato.pdf)
- SIE table CF111 metadata (daily, 5-day week): SF43783 (percent, from 23/03/1995), SF43878 (from 23/01/1997), SF111916 (from 06/04/2011), SF331451 ("Tasas Promedio", from 02/01/2006 — consistent with TIIE de fondeo), SF43947 (series ended 31/01/2002, historical TIIE 27-day). Data available through 23/12/2026. — [SIE](https://www.banxico.org.mx/SieInternet/consultarDirectorioInternetAction.do?sector=18&accion=consultarCuadro&idCuadro=CF111&locale=es)

### Inferences
- Series-to-name mapping (SF43783 = TIIE 28; SF43878 = TIIE 91; SF111916 = TIIE 182; SF331451 = TIIE de fondeo a un día) is inferred from the start dates/metadata on the SIE page plus common usage; names were not captured in the extracted text. API: `GET https://www.banxico.org.mx/SieAPIRest/service/v1/series/SF43783/datos/oportuno` with header `Bmx-Token` (token required; endpoint shape not re-verified here).
- Reset timing is contract-specific; a reasonable model is "rate for the period = reference value on/just before the cut date (or period start) + spread", but no source confirmed this.
- Banxico has been promoting TIIE de Fondeo as replacement for TIIE 28 in new contracts (context; not verified in this session).

### Gaps
- No issuer contract retrieved that defines a TIIE-based card rate formula and its reset date (BBVA/Banorte/Santander carátulas not obtained).
- Banxico rules on rates under LTOSF art. 4 (e.g., Circular 14/2007-type rules on reference rates) not checked.

---

## Q6. Cut date, due date, business days, payment crediting and cutoffs

### Takeaway
Primary sources confirm: due date shown with weekday; if due date is a non-business day, payment may be made next business day without penalty; payment crediting depends on channel (cash same day, SPEI same day or next business day, other-bank cheques next/second business day depending on 16:00 cutoff). The "20 natural days between cut and due date" rule was NOT located in a primary source.

### Cited Findings
- LTOSF art. 18 Bis 4: statements must state the due date and that if it falls on a non-business day payment can be made on the next business day. — [LTOSF](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)
- CONDUSEF: "Fecha límite de pago" = last day, month and year to pay "a fin de no presentar morosidad", must be preceded by weekday (e.g. "martes, 24-dic-2019"), bold, ≥10pt Arial; if the account is not current the issuer may indicate immediate exigibility. — [CEDC](https://www.condusef.gob.mx/documentos/marco_legal/Acuerdo_estado_de_cuenta.pdf)
- Nu cl. I.2.11: if the due date is a non-business day, it moves to the next business day "sin que caigas en mora", no fee. SPEI transfers to Nu's CLABE accepted at any hour. — [NU](https://cdn.nubank.com.mx/mex/credito/contrato.pdf)
- Nu cl. I.2.13 crediting: cash → same day; other-bank cheque before 16:00 → by next business day, after 16:00 → by second business day; direct debit → agreed date or due date; SPEI → same day or at the latest next business day. Nu may auto-debit the Nu account from the next business day after the payment becomes due (cl. I.2.11 Bis). — [NU](https://cdn.nubank.com.mx/mex/credito/contrato.pdf)
- Circular 22/2010 4.h: no late fee when the institution failed to credit a payment on the dates required by Banxico Circular 22/2008, which "establece las fechas en las que deben acreditarse los pagos dependiendo del medio que se haya utilizado". — [B22](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-22-2008/) (index URL returned 403; citation is via B22's text: [B22](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-22-2010/{0D531F59-1001-4D67-D7B4-D5854DD07A58}.pdf))
- LTOSF art. 23: disputes may be filed within 90 calendar days from the cut date or the operation date. — [LTOSF](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)

### Inferences
- Implementation: `dueDate = adjustToNextBusinessDay(cutDate + offset)`; on-time if credited (per channel rules above) on or before the adjusted due date, Mexico City time (America/Mexico_City). Business-day calendar = CNBV bank holidays (not retrieved).
- Nu's crediting text mirrors Circular 22/2008 categories, so other banks likely use the same channel rules.

### Gaps
- The commonly cited "fecha límite de pago at least 20 natural days after cut" rule: not found in Circular 34/2010 (searched "veinte"/"20 días"), LTOSF, or the CONDUSEF format. It may live in CONDUSEF's "Disposiciones de carácter general en materia de transparencia ... contratos de adhesión" or be market practice — unverified.
- Circular 22/2008 primary text not retrieved (Banxico returned 403); exact time-of-day cutoffs per channel for banks other than Nu unknown.
- Official bank holiday calendar not retrieved.

---

## Q7. CAT: informational only?

### Takeaway
Yes — CAT is a disclosure/comparison metric; it is not used to compute charges.

### Cited Findings
- CONDUSEF glossary: "CAT: Costo Anual Total de financiamiento expresado en términos porcentuales anuales que, para fines informativos y de comparación, incorpora la totalidad de los costos y gastos inherentes a los créditos ... de conformidad con las disposiciones que al efecto emita el Banco de México." Statement section 8 "Indicadores del costo anual de la tarjeta" shows CAT; statements must link comparators https://tarjetas.condusef.gob.mx and https://comparador.banxico.org.mx. — [CEDC](https://www.condusef.gob.mx/documentos/marco_legal/Acuerdo_estado_de_cuenta.pdf)
- LTOSF art. 13 fr. III: statement rules must include charges, interest, balances, limits, risk warnings "y el CAT". — [LTOSF](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)

### Inferences
- In software, store/display CAT as a static product attribute "sin IVA, informativo"; never feed it into interest calculations.

### Gaps
- Banxico CAT methodology circular (formula) not retrieved; Banxico explanation page exists: https://www.banxico.org.mx/CAT/Explicaciones.html (not read).

---

## Q8. Regulatory map (what each instrument governs)

### Takeaway
Banks: Circular 34/2010 (card rules incl. minimum payment, moratorium base, payment-allocation to highest rate). Non-banks: Circular 13/2011 (same minimum formula). Fees: Circular 22/2010. Payment crediting: Circular 22/2008. Statement format: CONDUSEF agreement DOF 29-Dec-2022 (mandatory 17-Oct-2024). Law: LTOSF 18 Bis–18 Bis 8 (interest only on daily balances, rate changes, minimum by Banxico, no over-limit fees).

### Cited Findings
- Circular 34/2010 scope: "instituciones de banca múltiple y ... sociedades financieras de objeto múltiple reguladas que mantengan vínculos patrimoniales con instituciones de crédito" (definition amended by Circular 13/2014). Last amendments 9/2018 and 13/2018 (DOF 18-Jul-2018, 3-Oct-2018). — [B34](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/{0C55B906-6DB4-6B88-FED0-67987E9FB3CC}.pdf)
- Circular 13/2011 scope: unregulated SOFOMs, SOFOMs linked to non-bank entities, SOFIPOs/SOFINCOs/SOCAPs level IV, trusts, development banks issuing cards. Banxico notes Circular 13/2020 set special COVID-19 rules. — [B13](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-13-2011/{BA4CBC28-A468-16C9-6F17-9EA9D7B03318}.pdf)
- LTOSF 18 Bis 1: limit increases only for clients with good payment behavior and with express acceptance. 18 Bis 8: no over-limit fees. — [LTOSF](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)
- CONDUSEF statement also mandates: "CUÁNTO PAGARÍAS POR TUS COMPRAS REGULARES" table (months and interest to pay off paying minimum, 2× minimum, 5× minimum, PNGI — assuming no new purchases, on-time payment, constant rate; excludes installment balances and fees), "Distribución de tu último pago", "Nivel de uso de tu tarjeta", installment sections (MSI: date, description, original amount, pending balance, payment required, payment number; MCI adds interest of period, IVA, applicable rate). — [CEDC](https://www.condusef.gob.mx/documentos/marco_legal/Acuerdo_estado_de_cuenta.pdf)

### Inferences
- Stori/Klar (non-bank or recently licensed entities) may fall under 13/2011 rather than 34/2010 depending on license; formula is identical either way.

### Gaps
- Circular 22/2008 text; Banxico CAT circular; CONDUSEF Disposiciones on contracts/transparency (possible location of the 20-day rule) — not retrieved.
- Klar, Hey Banco, Stori, BBVA, Banamex, Santander, Banorte contract specifics — not retrieved (search engine blocked automated queries mid-session).
