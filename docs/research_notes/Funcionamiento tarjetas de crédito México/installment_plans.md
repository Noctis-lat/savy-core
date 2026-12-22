# Installment plans on Mexican credit cards (MSI, MSCI, deferred purchases / meses con comisión) — as of Dec 2026

Research method note: web search was partly rate-limited (DuckDuckGo bot challenge, Bing returned irrelevant results), so coverage leans on: Banxico Circular 34/2010 (compiled text, incl. amendments up to 13/2018), Banxico Circular 13/2011 (compiled text), the CONDUSEF "Estado de Cuenta Universal" template for credit-card statements, BBVA México and Nu México primary pages, CONDUSEF articles, and two press pieces (Milenio quoting CONDUSEF's virtual assistant; Expansión). Banamex, Santander, Banorte, Liverpool/Palacio, Hey Banco, Klar, Stori and Mercado Pago pages were NOT retrieved — see Gaps in each section.

## 1. MSCI amortization method (French vs flat), rate expression, IVA

### Takeaway
No issuer simulator or contract retrieved states the amortization formula explicitly. The regulator-mandated statement template (CONDUSEF) strongly implies a per-plan outstanding-balance model: each MSCI plan shows original amount, outstanding balance (saldo pendiente), interest of the period, IVA on that interest, a fixed "pago requerido" that "already includes the agreed interest", payment number, and an annual rate; period interest is computed as annual rate / 360 × days of period. IVA on interest is charged and reported separately per plan. Whether IVA is inside or on top of the fixed mensualidad is not confirmed.

### Cited Findings
- The CONDUSEF universal statement template has a dedicated table "COMPRAS Y CARGOS DIFERIDOS A MESES CON INTERESES" with columns: (i) fecha de operación, (ii) descripción, (iii) monto original, (iv) saldo pendiente, (v) intereses del periodo, (vi) IVA de intereses del periodo, (vii) pago requerido, (viii) núm. de pago, (ix) tasa de interés aplicable. The MSI table has the same columns minus interest/IVA/rate (fecha, descripción, monto original, saldo pendiente, pago requerido, núm. de pago). — [CONDUSEF, Estado de Cuenta Universal (template PDF)](https://nuevoestadodecuentadetdc.condusef.gob.mx/pdf/Estado%20de%20Cuenta%20Universal.pdf)
- Note 13 of the template: "El pago requerido de compras o cargos a meses con intereses ya incluye los intereses pactados al momento de la compra a la tasa de interés acordada." — [CONDUSEF template](https://nuevoestadodecuentadetdc.condusef.gob.mx/pdf/Estado%20de%20Cuenta%20Universal.pdf)
- Note 12: period interest is computed with "la tasa de interés aplicable a los días del periodo, la cual se obtiene dividiendo la tasa de interés anual aplicable ... (ya sea ordinaria, moratoria, preferencial, de cargos y compras diferidas a meses, ...) entre 360 días y multiplicando el resultado por el número de días del periodo." Section 19 ("Saldo sobre el que se calcularon los intereses del periodo") has a separate row "iv. De compras y cargos diferidos a meses con intereses" with saldo base, days, annual rate and interest amount. — [CONDUSEF template](https://nuevoestadodecuentadetdc.condusef.gob.mx/pdf/Estado%20de%20Cuenta%20Universal.pdf)
- Rates in the template are always "Tasa de interés anual" — i.e., MSCI promo rates are expressed annually. — [CONDUSEF template](https://nuevoestadodecuentadetdc.condusef.gob.mx/pdf/Estado%20de%20Cuenta%20Universal.pdf)
- Note 7: "Cargos compras a meses (capital)" in the period summary "Es el monto exigible de la mensualidad destinado a amortizar el capital de: las compras a meses sin intereses, las compras o cargos diferidos a meses con intereses..." — i.e., the statement separates the capital part of each mensualidad from interest and IVA. — [CONDUSEF template](https://nuevoestadodecuentadetdc.condusef.gob.mx/pdf/Estado%20de%20Cuenta%20Universal.pdf)
- The period summary lists separately "d) Monto de intereses", "e) Monto de comisiones", "f) IVA de intereses y comisiones" — IVA applies to interest and fees. — [CONDUSEF template](https://nuevoestadodecuentadetdc.condusef.gob.mx/pdf/Estado%20de%20Cuenta%20Universal.pdf)
- The template's "pago para no generar intereses" note: it avoids ordinary interest "excepto los asociados a disposiciones de efectivo o compras diferidas con intereses, cuyos intereses se continuarían cobrando de conformidad con la tasa acordada y el plazo de diferimiento". So MSCI interest keeps accruing on the plan regardless of paying in full. — [CONDUSEF template](https://nuevoestadodecuentadetdc.condusef.gob.mx/pdf/Estado%20de%20Cuenta%20Universal.pdf)
- BBVA "Difiere tus compras" (credit card): 9, 12 or 18 months "con una tasa de interés menor a la original de tu tarjeta"; 3 or 6 months with a one-time commission instead (see §2). No formula given. — [BBVA México, Difiere tus compras](https://www.bbva.mx/personas/productos/tarjetas-de-credito/difiere-tus-compras-a-meses.html)
- Nu "Compras Diferidas": fixed interest rate, personalized, "se determina en relación al monto de la compra y al periodo que hayas elegido"; shown in-app simulator before accepting; plan consumes credit line "el monto de la compra más los intereses". (Published 26 Aug 2026.) — [Blog Nu, Compras Diferidas: 12 preguntas](https://blog.nu.com.mx/productos-nu/tarjeta-de-credito/compras-diferidas-con-tu-tarjeta-de-credito-nu/)
- Nu: prepaying Compras Diferidas installments "te permitirá ahorrar en intereses" — consistent with interest on outstanding balance (unaccrued interest not charged), not flat. — [Blog Nu](https://blog.nu.com.mx/productos-nu/tarjeta-de-credito/compras-diferidas-con-tu-tarjeta-de-credito-nu/)

### Inferences
- The column set (saldo pendiente + intereses del periodo + IVA del periodo per plan, constant "pago requerido") matches a French-style annuity on saldos insolutos, with interest falling each period. A flat/global-interest plan would show constant interest each period; the template doesn't preclude it but the "saldo pendiente" + "saldo base para cálculo de intereses" structure points to outstanding-balance interest. Nu's "save interest by prepaying" corroborates outstanding-balance accrual for Nu.
- Nu's statement that the plan blocks "monto de la compra más los intereses" of the line suggests Nu precomputes total interest at origination (fixed schedule), then credits back unaccrued interest on prepayment.
- Two plausible implementations of IVA in a fixed payment (illustrative, NOT from any issuer; P = $12,000, 24% annual, 6 months, monthly rate = 24%/12 = 2%; IVA 16%):
  - Variant A — French payment on principal, IVA added on top (total varies slightly): base payment $2,142.31.
    | # | Interest | IVA | Capital | Total paid | Balance |
    |---|---|---|---|---|---|
    | 1 | 240.00 | 38.40 | 1,902.31 | 2,180.71 | 10,097.69 |
    | 2 | 201.95 | 32.31 | 1,940.36 | 2,174.62 | 8,157.33 |
    | 3 | 163.15 | 26.10 | 1,979.16 | 2,168.41 | 6,178.17 |
    | 4 | 123.56 | 19.77 | 2,018.75 | 2,162.08 | 4,159.42 |
    | 5 | 83.19 | 13.31 | 2,059.12 | 2,155.62 | 2,100.30 |
    | 6 | 42.01 | 6.72 | 2,100.30 | 2,149.03 | 0.00 |
  - Variant B — constant total payment incl. IVA (French using r × 1.16 = 2.32%): $2,165.50 every month; interest/IVA/capital split per row: (240.00/38.40/1,887.10), (202.26/32.36/1,930.88), (163.64/26.18/1,975.68), (124.13/19.86/2,021.52), (83.70/13.39/2,068.42), (42.33/6.77/2,116.40).
  - Flat (global) comparison: 12,000/6 + 12,000×2% = $2,240.00/month, total interest $1,440 vs ≈$854 (A) — a 70% difference, so the choice matters for software.
- For a personal-finance app, a defensible default is: store each MSCI plan's annual rate, term, and the issuer-quoted fixed mensualidad; derive interest/IVA split via French on saldos insolutos (monthly rate = annual/12), and let the user override the mensualidad with the statement figure. Note the CONDUSEF day-count (annual/360 × days) applies to period interest disclosure; many issuers likely use annual/12 for the fixed schedule — unverified.

### Gaps
- No issuer contract or simulator retrieved that states French vs flat explicitly (BBVA, Banamex "Meses con intereses"/"Pagos chiquitos", Santander, Banorte, Liverpool/Palacio, Hey, Klar, Stori, Mercado Pago). Searches were blocked/irrelevant.
- Not verified whether IVA is inside the constant mensualidad (Variant B) or added on top (Variant A); the template lists "pago requerido" alongside IVA but doesn't say whether pago requerido includes IVA.
- No worked numeric example from an issuer found.

## 2. Deferring existing purchases (diferir compras / meses con comisión / plan de pagos fijos)

### Takeaway
Issuers offer post-purchase deferral in two economic forms: (a) one-time upfront commission (+IVA) with 0% interest ("meses con comisión", BBVA 3/6 months), and (b) fixed-rate interest plans (BBVA 9/12/18 months; Nu Compras Diferidas; Nu Plan de Pagos Fijos for part of the statement balance). The commission is billed once at acceptance and paid on the next due date; installments start after the next cut.

### Cited Findings
- BBVA credit card "Difiere tus compras": 3 or 6 months "pagando al inicio una comisión única"; 9, 12 or 18 months "con una tasa de interés menor a la original de tu tarjeta". Defer 1–10 purchases; minimum purchase $1,000 in a single charge; only purchases (not cash advances, fees, interest, aclaraciones). Max deferrable = used balance. — [BBVA México](https://www.bbva.mx/personas/productos/tarjetas-de-credito/difiere-tus-compras-a-meses.html)
- BBVA timing: "se hará la formalización en la próxima fecha de corte y después comenzarás a pagar la primera mensualidad... cubrirás la primera mensualidad en la segunda fecha de pago después de que tu financiamiento sea aceptado. Si elegiste los plazos de 3 o 6 meses, el cobro de la comisión se verá reflejado en el momento en que tu financiamiento sea aceptado y lo pagarás en la fecha de pago posterior a la aceptación." — [BBVA México](https://www.bbva.mx/personas/productos/tarjetas-de-credito/difiere-tus-compras-a-meses.html)
- BBVA: cancellation possible by phone within 5 calendar days of application; commission refunded in full within 24h. Not available if past-due, over-limit, in restructuring, or while a better promotion (e.g., MSI campaign) is active. — [BBVA México](https://www.bbva.mx/personas/productos/tarjetas-de-credito/difiere-tus-compras-a-meses.html)
- BBVA DEBIT-card "Compras diferidas" (a separate revolving loan line, up to 3,000 UDIS): commission on amount deferred + IVA: 3 months 8%, 6 months 9%, 9 months 10%, 12 months 15%; no interest; prepayment without penalty; late fee $278 + IVA; CAT 39.2% sin IVA (calc. 9 Jul 2026, valid to 9 Jan 2027). CAUTION: this is the debit-card product, despite "TCR" in the filename; credit-card commission percentages were not found. — [BBVA ficha técnica (issued 23/07/2026)](https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/prestamos-personales/compras-diferidas/ficha_compras_diferidas_TCR.pdf); earlier version issued 07/11/2024 with same percentages and CAT 37.8% — [BBVA ficha](https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/prestamos-personales/Ficha_tecnica_Compras_Diferidas_TCR.pdf)
- Nu Compras Diferidas: any purchase ≥ $100 within the open statement (≈3 days to post; not purchases made on/after cut date); fixed personalized rate; can choose to start paying in current, next, or up to two statements later; can't defer purchases already under MSI, Plan de Pagos Fijos, cash withdrawals, disputed or partially refunded purchases, or already-deferred purchases; must be current on payments; confirmation e-mail within 48h. Available since April 2021. — [Blog Nu (26 Aug 2026)](https://blog.nu.com.mx/productos-nu/tarjeta-de-credito/compras-diferidas-con-tu-tarjeta-de-credito-nu/)
- Nu Plan de Pagos Fijos (PPF): defers part of the statement balance at a fixed rate; must be requested in the grace period (between cut date and payment due date). — [Blog Nu](https://blog.nu.com.mx/productos-nu/tarjeta-de-credito/compras-diferidas-con-tu-tarjeta-de-credito-nu/)
- Statement presentation: deferred-with-interest items go in "COMPRAS Y CARGOS DIFERIDOS A MESES CON INTERESES"; commissions go to "Monto de comisiones" with IVA in "IVA de intereses y comisiones". — [CONDUSEF template](https://nuevoestadodecuentadetdc.condusef.gob.mx/pdf/Estado%20de%20Cuenta%20Universal.pdf)

### Inferences
- For modeling: a "meses con comisión" plan = MSI-like schedule (principal/n) + one-time fee (fee% × principal × 1.16) posted as a regular (revolving) charge on acceptance date. An interest-bearing deferral = MSCI plan.
- Deferral moves the purchase from the revolving balance to an installment plan; the first installment lags (BBVA: second payment date after acceptance; Nu: user-selectable 0–2 statements).

### Gaps
- BBVA credit-card deferral commission % and rates for 9/12/18 months not found (only debit-card ficha). Banamex, Santander, Banorte, Hey, Klar, Stori, Mercado Pago deferral terms not retrieved.
- Whether the BBVA credit-card 3/6-month fee is presented as "comisión por diferimiento" line on statement — not confirmed.

## 3. Effect on available credit, statement, PNGI and minimum payment

### Takeaway
The full plan amount (Nu: plus precomputed interest for deferred purchases) is blocked from the credit line at purchase and released as installments are paid. On the statement, installment plans are listed separately; PNGI = regular-charges balance + the installments due this period, excluding future installments. Regulatory minimum payment is computed on the revolving part only; issuers then show "Pago mínimo + compras y cargos diferidos a meses" as the amount to stay current including installments.

### Cited Findings
- Nu MSI: "El total de la compra se descuenta de tu línea de crédito desde el inicio y se libera conforme pagas las mensualidades." (2 Oct 2026) — [Blog Nu, MSI al estilo Nu](https://blog.nu.com.mx/productos-nu/tarjeta-de-credito/meses-sin-intereses-al-estilo-nu-en-dos-minutos/)
- Nu Compras Diferidas: "consume una parte de tu línea de crédito más los intereses que genere... se irá liberando mes con mes conforme la vayas pagando." — [Blog Nu](https://blog.nu.com.mx/productos-nu/tarjeta-de-credito/compras-diferidas-con-tu-tarjeta-de-credito-nu/)
- BBVA: a deferred payment "se hace completo a la línea de crédito, lleva un interés y el saldo se va liberando conforme se van haciendo los pagos" (25 Jul 2019). — [BBVA, ¿Se pueden adelantar pagos?](https://www.bbva.com/es/mx/salud-financiera/se-pueden-adelantar-pagos-a-la-tarjeta-de-credito/)
- CONDUSEF: "si saturas tu tarjeta con compras bajo este esquema, sólo podrás hacer uso del crédito conforme lo vayas pagando." — [CONDUSEF Revista, Meses ¿sin intereses? (2012)](https://revista.condusef.gob.mx/credito/tarjeta/2012/05/meses-sin-intereses/)
- Statement header fields: e) Pago para no generar intereses; f) Pago mínimo + compras y cargos diferidos a meses; g) Pago mínimo. "Nivel de uso" section: a) Saldo cargos regulares; b) Saldo cargos a meses; c) Saldo deudor total (= PNGI + saldo pendiente a meses). — [CONDUSEF template](https://nuevoestadodecuentadetdc.condusef.gob.mx/pdf/Estado%20de%20Cuenta%20Universal.pdf)
- PNGI glossary: "No considera el saldo pendiente de compras y cargos diferidos a meses sin intereses y con intereses que no sean exigibles en el periodo actual". — [CONDUSEF template](https://nuevoestadodecuentadetdc.condusef.gob.mx/pdf/Estado%20de%20Cuenta%20Universal.pdf)
- "Pago mínimo + compras y cargos diferidos a meses": amount to be paid so the credit is current "además de realizar el pago periódico requerido en las secciones de compras y cargos diferidos a meses sin intereses y con intereses. En caso de no realizarse el pago por este monto, el pago periódico de dichas secciones pasará a formar parte del saldo sobre el que se calcularán los intereses ordinarios (y en su caso, moratorios) del siguiente periodo." — [CONDUSEF template](https://nuevoestadodecuentadetdc.condusef.gob.mx/pdf/Estado%20de%20Cuenta%20Universal.pdf)
- Period summary formula: Adeudo del periodo anterior + cargos regulares + cargos compras a meses (capital) + intereses + comisiones + IVA − pagos y abonos = PAGO PARA NO GENERAR INTERESES. — [CONDUSEF template](https://nuevoestadodecuentadetdc.condusef.gob.mx/pdf/Estado%20de%20Cuenta%20Universal.pdf)
- Section 20 "Distribución de tu último pago": pagos y abonos split into compras y cargos regulares / diferidos MSI / diferidos MCI / intereses y comisiones / IVA / saldo a favor. — [CONDUSEF template](https://nuevoestadodecuentadetdc.condusef.gob.mx/pdf/Estado%20de%20Cuenta%20Universal.pdf)
- Banxico regulatory minimum payment (banks): greater of (a) 1.5% of the revolving part's outstanding balance at cut excluding period interest and IVA, plus that interest and IVA; or (b) 1.25% of the credit limit; capped at the revolving balance. Issuers may set a higher amount. — [Banxico Circular 34/2010 compiled, rule 4.1–4.2](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf); same rule for non-bank issuers — Circular 13/2011 compiled text, rule 2.1 (source URL not verified — read from a compiled PDF copy; treat as needing URL confirmation)
- Nu: active deferred-purchase/MSI installments are added to the monthly pago mínimo ("tu pago mínimo del mes aumentará ya que se le suman ... las mensualidades de compras diferidas activas, ... Plan de Pagos Fijos y Meses sin Intereses"); MSI installments "se cobran junto con tu pago mínimo". — [Blog Nu Compras Diferidas](https://blog.nu.com.mx/productos-nu/tarjeta-de-credito/compras-diferidas-con-tu-tarjeta-de-credito-nu/); [Blog Nu MSI](https://blog.nu.com.mx/productos-nu/tarjeta-de-credito/meses-sin-intereses-al-estilo-nu-en-dos-minutos/)
- CONDUSEF (via Milenio): "Algunos bancos incluyen el monto de la mensualidad de un plan a meses sin intereses dentro del pago mínimo ... y algunos otros simplemente lo cargan al saldo de la tarjeta." (18 May 2023) — [Milenio](https://www.milenio.com/negocios/bancos-cancelar-compras-meses-intereses-condusef-aclara)

### Inferences
- Model: availableCredit = limit − revolvingBalance − Σ(plan.remainingPrincipal [+ remaining scheduled interest for issuers like Nu]).
- Per statement: installmentsDue = Σ(plan.nextInstallment); PNGI = revolving period balance + installmentsDue (+ MSCI interest/IVA of the period); "minimum + installments" = regulatory minimum (revolving only) + installmentsDue. Issuers differ in labeling (Nu folds both into "pago mínimo").
- Note the regulatory minimum's 1.25%-of-limit floor uses the whole limit, while 1.5% applies only to the revolving part — installment balances are not in the 1.5% base.

### Gaps
- Whether the remaining MSCI scheduled interest is blocked on the line for banks other than Nu — unknown.
- Exact issuer formulas for "pago mínimo" beyond the regulatory floor not retrieved.

## 4. Missed mensualidad

### Takeaway
Per the CONDUSEF statement rules, an unpaid installment rolls into the revolving balance and accrues ordinary (and possibly moratorium) interest the next period; it does not by itself cancel the plan. Banxico rule 3.10 forbids accelerating not-yet-due installments when the minimum payment is missed, until the loan is "vencido" for accounting purposes. Older CONDUSEF guidance and contracts describe harsher outcomes (whole remainder to revolving), which now conflict with the Banxico rule for banks.

### Cited Findings
- Banxico rule 3.10: "En caso de incumplimiento del Pago Mínimo, la Emisora no podrá vencer por anticipado las parcialidades aún no exigibles relativas a promociones de meses sin causación de interés o con intereses. Lo anterior, será aplicable hasta que el crédito sea considerado vencido para efectos contables en términos de las disposiciones ... de la CNBV". — [Banxico Circular 34/2010 compiled (incl. amendments through Circular 13/2018)](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf) (rule present already in the original Circular 34/2010, DOF 12 Nov 2010)
- Banxico rule 3.11: moratorium interest on the whole outstanding balance only once the loan is vencido for accounting; until then only on unpaid minimum payments of each period. — [Circular 34/2010 compiled](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)
- Statement template note 3: "Si no pagas la mensualidad de tus compras a meses, en adición al pago mínimo, éstas generarán intereses ordinarios en el siguiente periodo." Glossary: the unpaid periodic installment "pasará a formar parte del saldo sobre el que se calcularán los intereses ordinarios (y en su caso, moratorios) del siguiente periodo". — [CONDUSEF template](https://nuevoestadodecuentadetdc.condusef.gob.mx/pdf/Estado%20de%20Cuenta%20Universal.pdf)
- CONDUSEF virtual assistant (as reported by Milenio, 18 May 2023): if a client is late on one installment "el banco cobrará intereses por todo el resto de lo que le falta pagar"; could pay interest on the remainder "si el financiamiento se pasa al crédito revolvente normal ... incluso podría llegar a pagar interés retroactivo"; "si el usuario deja de pagar el mínimo ... el banco puede hacer exigible el pago de las mensualidades del plan que aún no ha vencido", per contracts. — [Milenio](https://www.milenio.com/negocios/bancos-cancelar-compras-meses-intereses-condusef-aclara). CONFLICT: this contradicts Banxico rule 3.10 for banks/regulated SOFOMs before the loan is accounting-vencido; may reflect department-store/non-bank issuers or post-default treatment.
- CONDUSEF: "si no cumples con una de las mensualidades, el banco o la tienda comercial te cobrará intereses que tendrás que pagar." — [CONDUSEF prensa](https://www.condusef.gob.mx/?p=contenido&idc=890&idcat=1)
- BBVA debit "Compras diferidas": late payment penalty $278 + IVA, no moratorium interest. — [BBVA ficha 2026](https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/prestamos-personales/compras-diferidas/ficha_compras_diferidas_TCR.pdf)

### Inferences
- Implementation default for banks: missed installment → amount moves to revolving balance (accrues ordinary interest next period, plus late fee if minimum missed); remaining future installments stay on schedule. Allow an issuer-level flag for "cancel promotion on default" (department stores / once vencido, typically 90+ days).
- Circular 34/2010 scope: banks and regulated SOFOMs with bank ties (per definition amended by 13/2014); department-store cards issued by non-bank entities may not be bound by rule 3.10.

### Gaps
- Issuer-specific contract clauses (Liverpool, Palacio, Banamex, Santander) not retrieved; whether any still apply "retroactive interest" today unverified.

## 5. Refunds/returns (devolución, cancelación, contracargo) on plans

### Takeaway
Weakly sourced. Refunds post to the same card; at banks they appear as saldo a favor, and each issuer has its own rule for applying the credit to the plan. Nu blocks deferring partially refunded purchases. No issuer document found describing treatment of billed vs remaining installments.

### Cited Findings
- Expansión (19 Oct 2023): refund goes to the same card; department stores may offer e-wallet credit after >45 days; "Para tarjetas de crédito de bancos, el dinero aparecerá como saldo a favor." "Cada entidad financiera establece su fórmula particular para que el cliente obtenga el reembolso del dinero no utilizado, de acuerdo con BBVA México." — [Expansión](https://expansion.mx/finanzas-personales/2023/10/19/cancelar-compra-meses-sin-intereses-reembolso)
- Nu: purchases "reportadas o parcialmente reembolsadas" cannot be deferred. — [Blog Nu](https://blog.nu.com.mx/productos-nu/tarjeta-de-credito/compras-diferidas-con-tu-tarjeta-de-credito-nu/)
- Chargeback/objection framework: Banxico rules 3.4–3.6 require the issuer to credit (abono) objected charges within set deadlines and allow reversal only with proof the charge was legit; rule 5.3 covers objection of recurring charges. (Rules do not mention installments specifically.) — [Circular 34/2010 compiled](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)
- Statement template has section 23 "CARGOS NO RECONOCIDOS" with status and folio. — [CONDUSEF template](https://nuevoestadodecuentadetdc.condusef.gob.mx/pdf/Estado%20de%20Cuenta%20Universal.pdf)

### Inferences
- Common practice (unverified): full refund → plan cancelled, credit applied against remaining principal; already billed installments returned as saldo a favor/credit to revolving. Partial refund → either reduce remaining principal (shorter plan or smaller installments) or credit as saldo a favor. Software should support both and let the user record what the statement shows.

### Gaps
- No primary issuer source on billed-vs-remaining treatment, partial refunds, or MSCI interest refunds. Need issuer FAQs/contracts (BBVA, Banamex, Santander, Nu help center).

## 6. Early payoff of a single plan

### Takeaway
Allowed. Some banks require explicit notice (phone/branch/app); otherwise an extra payment becomes saldo a favor and installments keep being billed. Nu offers in-app prepayment: MSI with a discount, Compras Diferidas/PPF saving the unaccrued interest. BBVA debit deferral: prepayment without penalty.

### Cited Findings
- CONDUSEF: "puedes liquidar el monto restante de la promoción antes del plazo establecido. En algunos bancos tienes que avisar que deseas liquidar tu adeudo, directamente en sucursal o por teléfono, de lo contrario cualquier pago que realices a tu tarjeta se tomará como saldo a favor y te seguirán cobrando la mensualidad sobre promociones." — [CONDUSEF prensa](https://www.condusef.gob.mx/?p=contenido&idc=890&idcat=1); same in [CONDUSEF Revista (2012)](https://revista.condusef.gob.mx/credito/tarjeta/2012/05/meses-sin-intereses/)
- BBVA (2019): to pay off a purchase "es necesario llamar al banco e informar que se va a hacer el pago del saldo que resta de la compra escogida." — [BBVA](https://www.bbva.com/es/mx/salud-financiera/se-pueden-adelantar-pagos-a-la-tarjeta-de-credito/)
- Nu MSI: in-app "Anticipar MSI": choose purchase and number of installments; discount "depende del monto que adelantes", shown before confirming; frees credit line. — [Blog Nu MSI (2 Oct 2026)](https://blog.nu.com.mx/productos-nu/tarjeta-de-credito/meses-sin-intereses-al-estilo-nu-en-dos-minutos/)
- Nu Compras Diferidas: choose how many installments to prepay in app; "te permitirá ahorrar en intereses y liberar más rápido tu línea". — [Blog Nu](https://blog.nu.com.mx/productos-nu/tarjeta-de-credito/compras-diferidas-con-tu-tarjeta-de-credito-nu/)
- BBVA debit Compras diferidas: "Sin penalización por pago anticipado o adelantado." — [BBVA ficha 2026](https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/prestamos-personales/compras-diferidas/ficha_compras_diferidas_TCR.pdf)
- BBVA credit-card deferral (commission variant): cancellation within 5 days refunds the commission; after that, no cancellation via that channel. — [BBVA México](https://www.bbva.mx/personas/productos/tarjetas-de-credito/difiere-tus-compras-a-meses.html)

### Inferences
- Model prepayment on MSCI as: pay remaining principal (+ accrued interest to date + IVA); unaccrued future interest forgiven (supported by Nu's wording). Upfront commissions are not refunded on prepayment (inferred from BBVA's 5-day-only refund).
- Overpayment without explicit payoff request should be modeled as saldo a favor/revolving credit, not plan reduction, unless the issuer auto-applies.

### Gaps
- Nu's MSI prepayment discount formula not published. Banamex/Santander/Banorte payoff procedures not retrieved.

## 7. Regulatory rules (Banxico Circular 34/2010, 13/2011, CONDUSEF) incl. payment application order

### Takeaway
Key rules: minimum-payment formula on the revolving part (4.1), excess over minimum must go first to the highest-rate revolving balance (4.3), no acceleration of installment promotions on missed minimum (3.10), moratorium interest limits (3.11). CONDUSEF's statement disposiciones define how installments, PNGI and "pago mínimo + diferidos" are disclosed. No rule found that fixes order between revolving and installments beyond 4.3 and the statement definitions.

### Cited Findings
- Rule 4.3 (added by Circular 13/2014, in force 22 Dec 2014): if payment > minimum and the line has differentiated rates, "la Emisora deberá aplicar el excedente de dicho Pago Mínimo, en primera instancia, a la amortización del saldo insoluto de la parte revolvente con la tasa más alta." — [Circular 34/2010 compiled](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf); equivalent rule 2.3 for non-bank issuers (Circular 14/2014) — Circular 13/2011 compiled text (URL not verified)
- Rules 3.10, 3.11, 4.1, 4.2 as quoted above. Circular 34/2010 published DOF 12 Nov 2010; amendments 43/2010, 10/2011, 13/2014, 9/2018, 13/2018. — [Circular 34/2010 compiled](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)
- Circular 13/2011 phase-in: 1.5% factor from 4 Jan 2013; 1.25% of limit from 4 Jan 2013. — Circular 13/2011 compiled text (URL not verified)
- CONDUSEF definitions (statement template): PNGI, Pago mínimo, Pago mínimo + compras y cargos diferidos a meses, distribution of last payment, saldo deudor total = PNGI + saldo pendiente a meses. — [CONDUSEF template](https://nuevoestadodecuentadetdc.condusef.gob.mx/pdf/Estado%20de%20Cuenta%20Universal.pdf)
- CONDUSEF: MSI = purchase ÷ term; terms commonly 6/12/18 up to 48 months. — [CONDUSEF prensa](https://www.condusef.gob.mx/?p=contenido&idc=890&idcat=1); [CONDUSEF Buen Fin](https://www.condusef.gob.mx/index.php?p=contenido&idc=438&idcat=1) (search snippet)
- Market size: at end-2020, 27.4% of card credit balance was MSI and 20.5% deferred with interest (Banxico data cited by BBVA). — [BBVA](https://www.bbva.com/es/mx/salud-financiera/se-pueden-adelantar-pagos-a-la-tarjeta-de-credito/)

### Inferences
- Payment application model consistent with sources: payment covers (1) minimum (interest+IVA+fees, then revolving principal), then (2) this period's installments (to avoid them rolling into revolving), then (3) remaining revolving principal, highest rate first (rule 4.3), then (4) saldo a favor; future installments are untouched unless an explicit payoff is requested. The ordering of (2) vs (3) is inferred from the "pago mínimo + diferidos" definition, not explicitly mandated.

### Gaps
- No explicit Banxico/CONDUSEF rule found ranking installment due amounts vs revolving principal in payment application; the CONDUSEF Disposiciones de transparencia text itself (as opposed to the template) not retrieved.
- MSI rounding (cents in principal/n) and last-installment adjustment not documented.
