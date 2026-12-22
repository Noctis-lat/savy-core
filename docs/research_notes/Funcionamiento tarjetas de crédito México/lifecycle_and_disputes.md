# Lifecycle and Account Structure of Mexican Consumer Credit Cards (as of Dec 2026)

Research method note: the web search tools were not usable during this session (DuckDuckGo returned a bot challenge, Bing returned irrelevant results). So these notes rest almost entirely on **primary legal texts** that were downloaded and read in full:

- **LTOSF**: Ley para la Transparencia y Ordenamiento de los Servicios Financieros, compiled text, last amended **DOF 14-11-2025** — https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf
- **Banxico Circular 34/2010** "Reglas de Tarjetas de Crédito", compiled text including amendments 43/2010, 10/2011, 13/2014, 9/2018 and 13/2018 (last amendment DOF 3-10-2018) — https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf
- **Banxico Circular 13/2011** "Disposiciones para la determinación del pago mínimo" (non-bank issuers), compiled with Circular 14/2014 — Banxico normativa page `circular-13-2011` (https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-13-2011/). I read the PDF text, but the exact PDF URL could not be confirmed because Banxico returns 403 to scripted clients.
- **Banxico Circular 22/2010** "Prohibiciones y límites al cobro de comisiones", compiled with 1/2012, 5/2013, 16/2014, 8/2016, 2/2017 and 24/2020 — Banxico normativa page `circular-22-2010` (https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-22-2010/). Same caveat on the exact PDF URL.
- **LRSIC**: Ley para Regular las Sociedades de Información Crediticia, last amended **DOF 24-01-2024** — https://www.diputados.gob.mx/LeyesBiblio/pdf/LRSIC.pdf
- **CONDUSEF standardized credit-card statement template** (6-page model "estado de cuenta" with numbered sections 1–28, notes and glossary). I read the full text, but **the exact URL and DOF date of this template could not be confirmed** (it was in a shared download cache with no recorded origin). It matches the CONDUSEF "Disposiciones de carácter general en materia de transparencia" statement annex for credit cards. Treat its citation as "CONDUSEF EdC template (URL unconfirmed)" and verify it before quoting it as law.

Issuer contracts and FAQs (BBVA, Banamex, Santander, Banorte, Nu, Hey Banco) and Buró/Círculo pages **could not be reached**. Every issuer-specific operational detail below is therefore a gap or an inference, not a verified fact.

---

## Additional cards (tarjetas adicionales) and digital cards

### Takeaway
Additional cards are extra means of access to the **same Cuenta and credit line** as the titular. The titular is liable for them, and the additional holders are not co-obligors. The standardized statement shows titular and additional card movements in **separate sub-tables inside one statement**, under one account number. Per-card spending caps exist as a holder-configurable control. No primary source covers fees per additional card or digital-card specifics.

### Cited Findings
- **Who an additional holder is.** Circular 34/2010 defines "Tarjetahabiente" as the person in whose name the issuer emits a card tied to a Cuenta. That can be the **Titular**, or "un tercero debidamente autorizado por este último como tenedor de una tarjeta adicional". "Titular" is the person who signs the Contract. — [Banxico Circular 34/2010, §1 Definiciones](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)
- **Additional holders are not liable.** Additional cardholders "en ningún caso podrán ser obligados solidarios o subsidiarios" of the titular. If they keep using the card **after the titular dies**, the issuer may charge each of them for their own transactions. — [LTOSF Art. 11 Bis](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)
- **Holder-configured controls.** Through agreed electronic channels, the holder may instruct the issuer to:
  - block payments by access channel for their card or the additional cards "vinculadas al mismo Contrato";
  - set **maximum amount limits** for operations with those cards;
  - restrict them to domestic use only.

  These blocks or limits last indefinitely unless the holder says otherwise. — [Circular 34/2010, numeral 2.6 (as amended by 3/2018)](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)
- **Issuance and activation.** Cards may only be issued on the Titular's request, by signing a Contract, or to replace a prior card. All cards are delivered **deactivated** and must be activated by the cardholder. No charges may be made on cards that have not been activated, except recurring or pre-authorized charges when a card is replaced. — [Circular 34/2010, numeral 3.1](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)
- **"Tarjeta de Crédito" is data, not plastic.** It is defined as "el conjunto de datos que... permiten iniciar una instrucción de cargo a la Cuenta". This covers digital or virtual card numbers legally. — [Circular 34/2010, §1](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)
- **Statement grouping.** The template has one "Número de cuenta" (e.g. `9876543210/XXXXXX3210`). Several sections repeat once for the **"Tarjeta titular [number or XXXXXX3210 or user name]"** and once for each **"Tarjeta adicional [0123456789 or XXXXXX6789 or name]"**:
  - §21a Compras y cargos diferidos a meses sin intereses
  - §21b Compras y cargos diferidos a meses con intereses
  - §22c "Cargos, abonos y compras regulares (no a meses)", with columns: operation date, charge date, description, amount

  Summary figures (§5, §7, §13) are computed **once for the whole account**. — CONDUSEF EdC template (URL unconfirmed; see header)
- **Statement messages.** The template's "Mensajes importantes" section may include requests to update data of the "tarjetahabiente titular o adicionales". — CONDUSEF EdC template (URL unconfirmed)

### Inferences
- For the data model: `CreditCardAccount` (one credit line, one cut date, one minimum payment) → many `Card` (titular, additional, digital/virtual). Every transaction belongs to the account, and its `cardId` is only for grouping and display. A per-card spending cap is a soft sub-limit inside the shared line. It is not a separate line.
- Digital or virtual cards from Nu, BBVA, Hey and others are, under the Circular 34/2010 definition, just further "Tarjeta de Crédito" data sets on the same Cuenta. Model them the same way as additional cards owned by the titular.

### Gaps
- Fees for additional cards (annual fee per additional card), the maximum number of additional cards, and the minimum age of additional holders are contractual. No issuer contract or FAQ was retrievable.
- Whether digital cards get their own last-4 grouping on the statement varies by issuer and is not verified.

---

## Credit limit changes (increase and decrease)

### Takeaway
A **limit increase** requires a good payment record and an issuer **offer that the client expressly accepts**. The bank cannot raise it unilaterally. No primary source found sets the rules for **decreases**: they are contractual, but the statement template has a slot for notifying them. Because the regulatory minimum payment floor is **1.25 % of the credit line limit**, any limit change moves the minimum payment of the next cut.

### Cited Findings
- **Increases.** Entities "sólo podrán elevar el límite de crédito" in card-linked revolving credit to clients "que tengan un comportamiento de cumplimiento". The entity must make an **offer** that the client accepts **expressly**, verbally, in writing or electronically. — [LTOSF Art. 18 Bis 1](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)
- Raising the limit without those formalities is a sanctionable infraction. — [LTOSF Art. 43 (fr. VII) and the related sanctions article (inciso f)](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)
- **Statement messages** may cover "oferta de incremento de línea de crédito, reducción de línea de crédito" and "terminación del contrato". — CONDUSEF EdC template §12 (URL unconfirmed)
- **Regulatory minimum payment** = the larger of:
  - (a) 1.5 % of the unpaid revolving balance at cut, excluding that period's interest and VAT, **plus** that period's interest and VAT; and
  - (b) **1.25 % of the credit line limit**.

  If the result exceeds the unpaid revolving balance at cut, the issuer charges that balance. Issuers may set a higher minimum. — [Circular 34/2010, numerals 4.1–4.2](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf); the same formula for non-bank issuers is in [Circular 13/2011, numeral 2.1](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-13-2011/)
- **Phase-in.** The percentages phased in (0.5 % → 1.0 % → 1.5 %); the full 1.5 % and the 1.25 % rule apply from **4 Jan 2013**. — [Circular 13/2011, Transitoria Segunda](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-13-2011/)
- **Payments above the minimum** on lines with differentiated rates go first to the revolving balance with the **highest rate**. — [Circular 34/2010, numeral 4.3](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)
- **Rate increases** (not limit changes) need **30 calendar days' notice** in the statement. The exceptions are reference-rate moves and expiring promotional rates. — [LTOSF Art. 18 Bis 3](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)

### Worked example (from the regulatory formula; figures are illustrative, not from a source)
- Limit $50,000. Revolving balance at cut $10,000, of which interest $300 and VAT on interest $48.
- (a) 1.5 % × (10,000 − 300 − 48) = 1.5 % × 9,652 = $144.78; plus 348 = **$492.78**.
- (b) 1.25 % × 50,000 = **$625.00**.
- Minimum payment = **$625.00**.
- If the limit is cut to $30,000 before the cut date, (b) becomes $375, so the minimum becomes **$492.78**.

### Inferences
- The rule uses "el límite de la línea de crédito" without naming a date. The natural reading, consistent with how every other input is "al corte", is the **limit in force at the cut date**. So a mid-cycle change affects only the statement generated after it. This is an inference, not stated text.
- Model limit changes as dated events (`effectiveAt`) and use the limit in force at `cutDate` when computing the minimum payment.

### Gaps
- No primary source found that sets notice requirements for issuer-initiated **decreases**, or whether the client can request a decrease. Both appear to be contractual.
- Whether the "límite" in rule (b) is measured at the cut or as an average is not explicit.

---

## Changing the cut date or payment date

### Takeaway
No primary-law provision was found that gives the holder a right to change the cut date, or that regulates the transition period. It is a contractual or issuer-policy matter.

### Cited Findings
- The template defines **Fecha de corte** as the "Último día del periodo de facturación en el que se calculan los intereses del periodo y los montos de pago mínimo, pago mínimo + compras y cargos diferidos a meses, y pago para no generar intereses". The statement shows "Periodo: [from] al [to]" and "Número de días en el periodo". — CONDUSEF EdC template §5a–c and §27c (URL unconfirmed)
- **Fecha límite de pago**: if it falls on a bank holiday, payment may be made on the next business day without late fees or default interest. — [LTOSF Art. 18 Bis 4](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf); CONDUSEF EdC template note (a)
- Interest may only be charged on **daily unpaid balances within the statement's interest-calculation period**. — [LTOSF Art. 18 Bis 6](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)
- The period interest rate equals the annual rate ÷ **360** × the number of days in the period. — CONDUSEF EdC template note (l) (URL unconfirmed)

### Inferences
- Because the statement explicitly carries "días del periodo" and interest is daily-balance × rate/360, a cut-date change most likely produces **one statement with a shorter or longer period**, with interest prorated by days. The app should not assume fixed 30-day periods.
- Store the cut day and payment offset as versioned settings, and always compute periods from the actual `periodStart`/`periodEnd`.

### Gaps
- Whether major issuers (BBVA, Banamex, Santander, Banorte, Nu, Hey) allow cut-date changes, how often, and how the transition statement looks could not be verified. Issuer FAQs were unreachable.

---

## Card cancellation by the holder

### Takeaway
A consumer can terminate a credit card contract **at any time**. After termination the relationship survives **only to repay the principal already drawn**, with the agreed interest and accessories, and the cards are cancelled. Cancellation itself **cannot carry a fee**. Prepaid fees such as the annual fee must be **refunded pro rata** unless 30 days or fewer remain. Running MSI plans are not accelerated by law, though this is inferred from the "only principal plus agreed interest continues" rule.

### Cited Findings
- **Right to terminate.** "En los créditos al consumo... la terminación del contrato podrá hacerse en cualquier momento por parte del Cliente". The legal relationship for amounts already drawn "solo continuará en vigor para efectos del pago del principal con los intereses y accesorios que correspondan", and the "Medio de Disposición" is cancelled. A new lender may handle termination at the original one on the client's behalf (portability). The procedure is subject to CONDUSEF general rules. — [LTOSF Art. 10 Bis 1 (reformed DOF 10-01-2014)](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)
- **No fee for cancelling.** Issuers may not charge "por la cancelación de una o varias tarjetas de crédito emitidas al amparo de un contrato de apertura de crédito ni... por la recisión del contrato". — [Circular 22/2010, numeral 4(b)](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-22-2010/)
- **Pro-rata refund of prepaid fees** such as the annual fee. On termination, the issuer must refund the remainder of any fee charged in advance for a period: refund = (days from the termination date, excluding it, to the end of the fee period, including it) ÷ (total days in the fee period) × fee charged. There is **no refund obligation if that remainder is ≤ 30 days**. — [Circular 22/2010, numeral 8.1 (added by Circular 8/2016)](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-22-2010/)
- **Cooling-off period.** There are **10 business days** after signing to cancel without any fee, provided the product has not been used. — [LTOSF Art. 11 Bis 1](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)
- **Termination over new fees.** If fees increase or new fees are introduced (which requires 30 days' notice), the client may terminate without extra charge, apart from debts already accrued. — [LTOSF Art. 7](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)
- **Insurance is separate.** An optional insurance attached to the card can be cancelled without cancelling the contract. — [LTOSF Art. 18 Bis 5](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)
- **Recurring charges (domiciliaciones) on the card.** The holder may cancel them at any time, free of charge. Cancellation takes effect in **no more than 3 business days**. Banxico provides an annex form for it. — [Circular 34/2010, numeral 5.2 and Anexo](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)

### Worked example (formula from Circular 22/2010 §8.1; figures illustrative)
- Annual fee $1,200 charged for 1 Jan – 31 Dec (365 days). Card cancelled 30 Jun.
- Remaining days = 1 Jul – 31 Dec = 184.
- Refund = 184/365 × 1,200 = **$604.93**.
- If cancelled 5 Dec, remaining days = 26 ≤ 30, so **no refund is owed**.

### Inferences
- MSI and MCI plans: Art. 10 Bis 1 keeps only "principal + agreed interest + accessories" alive. Circular 34/2010 §3.10 bars accelerating unbilled MSI instalments even on missed payments, until the credit is accounting-past-due. Together these suggest **remaining MSI instalments keep running on their original schedule after cancellation**, while no new purchases are possible. This is an inference. Issuers may in practice offer or require full payoff.
- The app should be able to mark a card account `closed` while keeping its outstanding balance and installment plans active until paid.

### Gaps
- The **maximum time for the bank to close the account** (the CONDUSEF general rules on termination: acknowledgement/folio, cancellation of cards on the same day, delivery of a no-debt certificate) could not be retrieved. These rules exist under LTOSF Art. 10 Bis 1, last paragraph, but their text and numbers were not verified.
- Whether issuers allow keeping MSI plans running after cancellation, or require payoff, is unverified.

---

## Statement (estado de cuenta) mandatory contents (CONDUSEF standardized format)

### Takeaway
The CONDUSEF credit-card statement template is a numbered, fixed-layout document. Its core **"Tu pago requerido este periodo"** block is:
- period, cut date and days;
- payment due date;
- **Pago para no generar intereses (PNGI)**;
- **Pago mínimo + compras y cargos diferidos a meses**;
- **Pago mínimo**.

These are backed by a cash-flow style "Resumen de cargos y abonos" whose result is the PNGI. **Saldo deudor total = PNGI + saldo pendiente a meses.** All amounts are in MXN, rounded to 2 decimals.

### Cited Findings (all from the CONDUSEF EdC template, URL unconfirmed, unless another source is noted)
- **Legal basis.** Statements are free, are sent to the agreed address or made available by an agreed electronic channel, and must follow CONDUSEF's general rules. — [LTOSF Art. 13](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf). Consumer-credit statements must state the payment due date, the business-day rollover, and **how long the balance would take to pay off with only minimum payments**. — [LTOSF Art. 18 Bis 4](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf). Rates must be annual and highlighted. — [LTOSF Art. 9](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)
- **§1–4.** Bank logo, page number, delivery data, product identification.
- **§5 "Tu pago requerido este periodo"**:
  - (a) Periodo [from–to]
  - (b) Fecha de corte
  - (c) Número de días en el periodo
  - (d) Fecha límite de pago
  - (e) Pago para no generar intereses
  - (f) Pago mínimo + compras y cargos diferidos a meses
  - (g) Pago mínimo
- **§6 "Cuánto pagarías por tus compras regulares (no a meses)".** A table: if you pay monthly (i) the minimum, (ii) 2× the minimum, (iii) 5× the minimum, (iv) the PNGI → months to pay off, and total interest paid. It assumes no new purchases, on-time payments and a constant rate. It **excludes MSI balances and fees**.
- **§7 "Resumen de cargos y abonos del periodo"**:
  - (a) Adeudo del periodo anterior
  - \+ (b) Cargos regulares (no a meses)
  - \+ (c) Cargos compras a meses (capital): the **monthly instalment due** this period for MSI, MCI and other lines
  - \+ (d) Monto de intereses
  - \+ (e) Monto de comisiones
  - \+ (f) IVA de intereses y comisiones
  - − (g) Pagos y abonos
  - = (h) **PAGO PARA NO GENERAR INTERESES**
- **§8 "Indicadores del costo anual"** (as read from the template layout):
  - (a) Interest paid in the last 12 months
  - (b) Total fees paid in the last 12 months
  - (c) Annual or administration fees paid in the last 12 months
  - (d) Límite de crédito
  - (e) Crédito disponible

  Items (d) and (e) appear near §8/§13 in the extracted text, so their exact section numbering is uncertain.
- **§9 CAT** (sin IVA, informative) and **§10 Tasa de interés anual ordinaria [fija o variable]**. §11 links to the comparators tarjetas.condusef.gob.mx and comparador.banxico.org.mx.
- **§12 Mensajes importantes** (optional, at most 700 characters, no advertising). Covers contract changes, limit increase or decrease offers, termination, **delinquency status (number of overdue payments, payoff balance, contact phones)**, data-update requests, and promotion expiries.
- **§13 "Nivel de uso de tu tarjeta"**:
  - (a) Saldo cargos regulares
  - (b) Saldo cargos a meses
  - (c) **Saldo deudor total**, defined as "la suma del pago para no generar intereses y el saldo pendiente a meses"
  - (d) Límite de crédito
  - (e) Crédito disponible
  - (f) Credit available for cash withdrawals
  - (g) Credit available for balance transfers
- **§15 Número de cuenta. §16 "Información de otras líneas de crédito"**: additional lines granted on top of the card line. Shows available credit, expiry date, and per operation: date, description, original amount, pending balance, period interest, VAT, required payment, payment number, rate, days.
- **§17 Mensajes adicionales**, with mandatory legends:
  - "Al ser tu crédito de tasa variable, los intereses pueden aumentar."
  - "Incumplir tus obligaciones te puede generar comisiones e intereses moratorios."
  - "Contratar créditos que excedan tu capacidad de pago afecta tu historial crediticio."
  - "Realizar sólo el pago mínimo aumenta el tiempo de pago y el costo de la deuda."
- **§18 Programas de beneficios**: points, miles or cashback. Shows unit, peso equivalence, opening balance, earned, redeemed, expired, closing balance and units about to expire.
- **§19 "Saldo sobre el que se calcularon los intereses del periodo"**. Per interest type: (i) ordinary, (ii) default (moratorios), (iii) revolving at preferential rate, (iv) MCI, (v) cash withdrawals, (vi) cash withdrawals from other lines. For each: **saldo base**, **days in period**, **annual rate**, **interest amount**.
- **§20 "Distribución de tu último pago"** across: (b) regular purchases, (c) MSI, (d) MCI, (e) interest and fees, (f) VAT, (g) credit balance (saldo a favor).
- **§21 Installment plans per card (titular and each additional)**:
  - (a) MSI: operation date, description, original amount, pending balance, required payment, payment number (e.g. 3 of 12), rate
  - (b) MCI: the same plus period interest and VAT. The MCI required payment **already includes the agreed interest**.
- **§22 "Desglose de movimientos"** per card: operation date, **charge (posting) date**, description, amount; "Total cargos" and "Total abonos".
- **§23 "Cargos no reconocidos"**: operation date, **date the report was received**, description, **status**, **report folio**, amount.
- **§24 Atención de quejas** (UNE contact and CONDUSEF contact). **§25 "Reestructura de tu deuda"**: section title only, contents not specified in the extracted text. §26 Notas aclaratorias. §27 Glosario. §28 free section.
- **Key definitions** (template notes and glossary):
  - **PNGI**: the payment that avoids ordinary interest (and default interest and late fees) in the next period. It **excludes MSI and MCI balances not due this period**, and does not stop interest on cash withdrawals or MCI, which keeps accruing at the agreed rate.
  - **Pago mínimo + diferidos**: if the MSI or MCI monthly instalment is not paid on top of the minimum, those instalments **become part of the balance that accrues ordinary interest next period**.
  - **Pago mínimo**: keeps the credit current with no late fees or default interest. It includes the period's interest and VAT. It does not stop ordinary interest on the uncovered balance.
  - **Tasa ordinaria**: applies to unpaid balances when at least the minimum is paid. **Tasa moratoria**: applies to overdue balances when the minimum is not paid.
  - **Fecha límite de pago**: a payment received after it counts as non-payment.
  - **CAT**: Costo Anual Total, defined per Banxico rules (LTOSF Art. 8).

### Worked example (structure from §7 and §13; figures illustrative)
- §7: Adeudo anterior 8,000 + cargos regulares 3,000 + mensualidades a meses 1,000 + intereses 200 + comisiones 0 + IVA 32 − pagos 8,000 = **PNGI 4,232**.
- MSI remaining balance not yet due: 9,000.
- §13: Saldo deudor total = 4,232 + 9,000 = **13,232**.

### Inferences
- This template gives an almost one-to-one schema for a `Statement` entity: `periodStart`, `periodEnd`, `cutDate`, `days`, `dueDate`, `pngi`, `minPayment`, `minPaymentPlusInstallments`, `previousBalance`, `regularCharges`, `installmentCharges`, `interest`, `fees`, `vatOnInterestAndFees`, `payments`, `regularBalance`, `installmentBalance`, `totalDebt`, `creditLimit`, `available`, `cat`, `annualRate`, and child tables for interest bases, installment plans and movements.

### Gaps
- The exact DOF publication and date of the template (the brief mentions DOF 2022-12-29) and its URL were **not verified**. Neither was whether a 2024–2026 amendment changed the layout.
- The contents of §25 "Reestructura de tu deuda" are not specified in the extracted text.

---

## Disputes and chargebacks (aclaraciones and cargos no reconocidos)

### Takeaway
There are two overlapping regimes. Both use a **90-day** window, a **45-day** issuer response deadline (**180 days** for foreign transactions), **no default interest** while in dispute, and **no reporting as overdue** to credit bureaus while unresolved.
- **LTOSF Art. 23** covers any statement movement the client disagrees with.
- **Circular 34/2010 §3.3–3.6** covers unrecognized card charges. It adds a **provisional credit within 2 business days**.

If the dispute is ruled against the client, they pay the amount **plus ordinary interest only**.

### Cited Findings
- **LTOSF Art. 23 (general aclaraciones):**
  - The client may file within **90 calendar days from the cut date** or from the operation date.
  - Filing is at the branch or the UNE, in writing, by email or any verifiable means. The bank must acknowledge receipt.
  - For amounts drawn through mechanisms CONDUSEF designates, the client **may withhold payment of the disputed amount and related amounts** until it is resolved.
  - The bank has **45 days** to deliver a written, signed **dictamen** with evidence and a detailed report (**up to 180 calendar days for operations abroad**).
  - If the charge is upheld, the client pays it "incluyendo los intereses ordinarios conforme a lo pactado, sin que proceda el cobro de intereses moratorios y otros accesorios generados por la suspensión del pago".
  - Within **45 calendar days** after the dictamen, the file must be made available to the client.
  - If the bank does not respond, CONDUSEF fines it an amount equal to the claim.
  - **Until resolved, the disputed amounts may not be reported as overdue to credit bureaus.**

  — [LTOSF Art. 23](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)
- **Circular 34/2010 §3.3 (notices):**
  - The holder may report theft or loss, or **charges not recognized**, at a branch, the card-service channels, or agreed electronic means. No additional formality may be required.
  - The issuer must give a **reference number, date and time** immediately, or within **24 h** for electronic notices.
  - Within **2 business days** it must report to the titular: the scope of liability, the receipt time, and the investigation status.
  - The holder is **not liable for charges after a theft or loss notice**, except recurring or pre-authorized charges.

  — [Circular 34/2010 §3.3](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)
- **Circular 34/2010 §3.4 (provisional credit):**
  - The issuer must **credit the disputed amount by the 2nd business day** after the notice, when either:
    - (a) the charges were made in the **48 h before a theft or loss notice** and were not authenticated per §2.6(a); or
    - (b) an unrecognized-charge claim is filed **within 90 calendar days of the charge date**.
  - It may avoid the credit only by delivering, within that window, a dictamen proving the charge used the required authentication factors. It must still credit if there is evidence of an operational fault such as a **duplicate charge**.

  — [Circular 34/2010 §3.4](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)
- **If the charge is not on a statement**, the 90-day window starts from the **cut date of the statement that first shows it**. — [Circular 34/2010 §2.9](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)
- **Circular 34/2010 §3.6 (reversal of the provisional credit):**
  - The issuer may **claw back the credit** only if it proves the operation was properly authenticated.
  - It must deliver a plain-language dictamen within **45 days** of the notice (**180 calendar days** for foreign operations), with: authentication evidence, time to the minute, acquirer and merchant, and device location or IP if available.
  - On clawback it may charge interest only at a rate no higher than the card's, for at most **2 business days** after the credit.
  - **No default interest or other accessories** beyond ordinary interest may be charged on the disputed amount.
  - **If the dictamen is not delivered in time, the credit becomes final and cannot be reversed.**

  — [Circular 34/2010 §3.6](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)
- **Pending disputes and automatic debits.** If the titular authorized debiting overdue balances from a deposit account, the issuer may do so only when the balance is **>90 days overdue** and the charges **were not timely disputed with a pending aclaración**. — [Circular 34/2010 §3.9](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)
- **On the statement**, §23 "Cargos no reconocidos" lists each dispute with its report-received date, status, folio and amount. — CONDUSEF EdC template (URL unconfirmed)

### Inferences
- Model a `Dispute` with: `transactionId`, `filedAt`, `folio`, `status` (filed / provisionally_credited / upheld_for_client / ruled_against_client), `provisionalCreditAt`, `dictamenDueAt` (filedAt + 45 days, or + 180 days if foreign), and `resolvedAt`.
- While a dispute is open, exclude the amount from the user's "required payment" view (LTOSF Art. 23-I allows withholding it).
- If ruled against the client: re-add the amount and expect **ordinary interest only** (no default interest or late fee).
- If the bank misses the dictamen deadline, the credit is permanent.

### Gaps
- The CONDUSEF general rules naming which "mecanismos" qualify for the payment-withholding right in Art. 23-I were not retrieved. Credit cards are generally understood to qualify, but this is unverified.
- How ordinary interest is computed retroactively on a dispute lost months later (from the original date, or from the dictamen date) is not specified in the texts read.

---

## Reconciliation: why app-computed figures differ from the bank statement

### Takeaway
Primary sources point to several structural reasons for differences:
- **Operation date vs charge (posting) date**, which are separate columns on the statement.
- **Preliminary vs final authorization amounts**, especially with FX.
- **FX conversion** at up to FIX × 1.005, using the rate at authorization or at settlement.
- **Interest on daily balances / 360 × the actual period days**.
- **Rounding to 2 decimals**.
- MSI instalments that are "due" vs balances that are "pending".
- Provisional dispute credits and their reversals.
- VAT on interest and fees.

### Cited Findings
- The movements table lists both **"Fecha de la operación"** and **"Fecha de cargo"**. — CONDUSEF EdC template §22 (URL unconfirmed)
- **All amounts are in moneda nacional, rounded to two decimals.** — CONDUSEF EdC template §14 note (URL unconfirmed)
- **FX conversion:**
  - Foreign-currency charges must be booked **in MXN**.
  - For USD, the MXN charge may not exceed the USD amount × (**1.005 × the Banxico FIX rate**). The FIX rate is the last one published when the issuer either (i) authorized the charge, or (ii) had to settle it with the acquirer or clearing house. Case (ii) applies where a **preliminary charge is authorized and later replaced by a final charge** for the same operation.
  - For other currencies: convert to USD at a CNBV-authorized price vendor's rate, then to MXN as above.

  — [Circular 34/2010 §2.10 and §2.10 Bis (Circular 9/2018)](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)
- **Interest** only on **daily unpaid balances** within the period. — [LTOSF Art. 18 Bis 6](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf). Period rate = annual rate / 360 × days in the period. — CONDUSEF EdC template note (l)
- Several interest buckets with different rates exist (ordinary, preferential revolving, MCI, cash withdrawal, default), each with its own base balance. — CONDUSEF EdC template §19
- **Payment allocation:** amounts above the minimum go first to the highest-rate revolving balance. — [Circular 34/2010 §4.3](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf). The statement reports how the last payment was distributed. — CONDUSEF EdC template §20
- **Late fees cannot stack:** no late-payment fee may be charged if default interest is charged in the same period, and no late fee if the bank itself failed to credit a payment on time under Circular 22/2008 payment-crediting dates. — [Circular 22/2010 §4(d), (h)](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-22-2010/)
- **No fee** for receiving payments at branches, ATMs, by transfer, or by direct debit; **no over-limit fees**. — [Circular 22/2010 §4(c), (k)](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-22-2010/); [LTOSF Art. 18 Bis 8](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)
- **No inactivity fee** in a year when an annual fee is charged. — [Circular 22/2010 §4(f)](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-22-2010/)
- Collection fees at most **once a month**. — [Circular 34/2010 §2.6(d)](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)

### Inferences (typical reconciliation causes to surface in the app)
1. A transaction the user logged on day D, cut date D+1: the bank's **posting date** may be D+2, so it lands in the next statement.
2. **Pending authorizations** (hotels, fuel, car rental, FX) are preliminary. The final charge can differ and is posted later.
3. **FX:** the user records the USD amount × some quoted rate, but the bank uses FIX × up to 1.005 at authorization or settlement.
4. **Interest:** the app's monthly-rate approximation vs the bank's daily balances × rate/360 × the actual period days. Payments made mid-cycle change the daily average.
5. **VAT (16 %) on interest and fees**, often forgotten by users.
6. **Rounding** per line to 2 decimals.
7. **MSI:** only the current instalment enters the PNGI, not the whole purchase.
8. **Provisional dispute credits** and possible clawbacks.
9. Refunds (abonos) posted in a later period than the original charge.

### Gaps
- Card-network clearing timelines (how many days from authorization to posting) for Mexican issuers were not found in primary sources.
- Circular 22/2008 (payment-crediting dates by payment channel) was not retrieved.

---

## Delinquency (missed minimum payments)

### Takeaway
Missing the minimum leads to default interest, but **only on the unpaid minimums**, until the credit is "vencido" for accounting purposes, and then on the whole unpaid balance. A late fee may apply only if no default interest is charged that period, and it is capped. **Unbilled MSI instalments may not be accelerated** before accounting default. Credit-bureau records are kept for 72 months. The exact staging of card blocking, collections and bureau payment codes (MOP) by number of missed payments **could not be verified from primary sources**.

### Cited Findings
- **Default interest staging:** the issuer may charge default interest on the **whole unpaid balance only from the date the credit is considered vencido for accounting purposes** under CNBV rules. Until then, default interest applies **only to the uncovered Pagos Mínimos of each period**. — [Circular 34/2010 §3.11](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)
- **No MSI acceleration:** on failure to pay the minimum, the issuer "no podrá vencer por anticipado las parcialidades aún no exigibles" of MSI or MCI promotions until the credit is accounting-past-due, without prejudice to LGTOC Art. 294. — [Circular 34/2010 §3.10](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)
- **Late or non-payment fee:**
  - It is not allowed in a period where default interest is charged.
  - Otherwise it is capped at the lower of the amount of the missed payment and the fee the institution registered with Banxico.

  — [Circular 22/2010 §4(d)–(e)](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-22-2010/)
- **Collection fees** may be charged at most **once per month**. — [Circular 34/2010 §2.6(d)](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)
- **Automatic debit** of the overdue balance from the client's deposit account at the same bank (if authorized) is allowed only after **>90 calendar days overdue**, and not for charges under timely dispute. — [Circular 34/2010 §3.9](https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf)
- **On the statement**, delinquency status ("número de pagos vencidos, saldo a liquidar y teléfonos de contacto") may appear in Mensajes importantes, and there is a "Reestructura de tu deuda" section. — CONDUSEF EdC template §12, §25 (URL unconfirmed)
- **Credit bureau (LRSIC Art. 23):**
  - Bureaus keep histories for at least **72 months**.
  - Information on uninterrupted non-payment, and its prevention codes, must be deleted **72 months after the default was first recorded**.
  - With alternating defaults and payments, each default period is deleted 72 months after it started.
  - After a partial payment, deletion runs from the first default.
  - **Settlement agreements (convenio de finiquito):** the lender reports the payment with an observation code. The record is deleted 72 months after the first default.
  - Debts below **1,000 UDIS** must be deleted on terms Banxico sets, with residual-balance purge periods of **no more than 48 months**.
  - The deletion does not apply to debts ≥ 400,000 UDIS under certain conditions (Art. 24).

  — [LRSIC Arts. 23–24 (last amended DOF 24-01-2024)](https://www.diputados.gob.mx/LeyesBiblio/pdf/LRSIC.pdf)
- **Disputed amounts** cannot be reported as overdue to bureaus while the aclaración is pending. — [LTOSF Art. 23-V](https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf)

### Inferences
- A plausible model, from the rules above plus a common industry understanding **that is not verified here**:
  - 1 missed minimum → default interest on that minimum, plus a possible late fee in periods without default interest.
  - 2–3 missed → the card is likely blocked by contract, collections start, and the bureau shows days-past-due buckets.
  - Accounting "vencido" (CNBV) → default interest on the whole balance, possible MSI acceleration, possible automatic debit at >90 days.
- Treat card blocking timing as issuer-specific.

### Gaps
- **Buró de Crédito MOP codes** (e.g. 01 = current, 02 = 1–29 days late, … 96/97/99) and Círculo de Crédito equivalents could not be retrieved from official sites (Buró returned 403; search unusable). Do not hard-code them without verification.
- The **CNBV criterion (Criterio B-6 / CUB Anexo 33)** defining when a revolving card credit becomes "vencido" (commonly cited as **2 monthly billing periods unpaid / ≥60 days**) was **not verified** in this session.
- Card-blocking thresholds, transfer to collection agencies (regulated by CONDUSEF's REDECO and collection rules), and issuer restructuring programs were not verified.
- The Banxico general rules for deleting debts below 1,000 UDIS (amount bands and months) were not retrieved.
