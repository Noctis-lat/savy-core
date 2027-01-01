# Prepayments, late payments and restructuring on Mexican installment loans (as of Dec 2026)

Research notes for the Loans module rebuild: how a schedule must react when the user pays more, pays less, pays ahead, pays late, or misses a payment. Also covers refinancing and restructuring.

## Quick answer

| Event | What the lender must / usually does | Engine rule for Savy |
|---|---|---|
| **Pago anticipado** (prepayment) | Must accept it if the client is current and pays ≥ one installment. Applied **only to principal**. **Default effect: lower payment**; fewer payments if agreed or offered. Interest recomputed on the new balance. Updated table and receipt delivered. **Same rule for banks** (Banxico Circular 16/2007) and SOFOM E.N.R. (CONDUSEF) | `applyPrepayment(amount, mode: REDUCE_PAYMENT \| REDUCE_TERM)`. Default `REDUCE_PAYMENT`. Re-amortize from the prepayment date. Interest accrued before that date stays in the next installment |
| **Pago adelantado** (payment in advance) | Covers the **next scheduled installments**. Does not reduce principal early. Paying more than one installment ahead needs the client's signed authorization | `applyAdvance(amount)`: mark the next installment(s) prepaid. Balance and interest unchanged |
| Payment above the installment, no instruction | Regulation treats the excess as a prepayment unless the client signs the "adelantado" authorization | Default the excess to principal (prepayment) and let the user override |
| Late payment | Moratorium interest (BBVA, Banorte: **2× ordinary**; Banamex **1.2×**; HSBC **2× TIIE de Fondeo**) **or** a fixed late fee (BBVA auto 670, HSBC 366, Santander 200, Scotiabank min(100, default) MXN, all + IVA). Banks cannot charge both in the same period. Ordinary interest keeps running alongside moratorium | `lateMode: MORATORIUM \| FEE \| FEE_THEN_MORATORIUM`, with configurable rate rule / fee (see [lender_comparison.md](./lender_comparison.md)) |
| Partial payment | Applied by contract order. Most banks: taxes/fees → moratorium → interest → principal, overdue before current. With no contract clause, the Código de Comercio imputes to interest first, then principal | Configurable waterfall. Default: fees+IVA → moratorium+IVA → ordinary interest+IVA → principal, oldest installment first |
| Missed payment | Overdue amount accrues moratorium. The lender may auto-debit the linked account. It may accelerate the whole loan after one missed installment. At **90 days** past due the bank books it as "etapa 3" (non-performing). It is reported to the credit bureau | Keep the installment `OVERDUE`. Accrue moratorium daily. Show "pagar para ponerte al corriente". Flag `daysPastDue ≥ 90` |
| Due date on a non-business day | Pay on the next business day with no fee or moratorium | Roll the due date forward (CNBV calendar) |
| Restructuring / refinancing | Rate or fee changes only with express consent. A new schedule. Shown with a special code in the credit report | Model as closing the old schedule and opening a new linked one |

## Source index

- **[CDT-ENR]** CONDUSEF, *Disposiciones de carácter general en materia de transparencia aplicables a las SOFOM E.N.R.* (DOF 11-Aug-2015). Holds the full text of the prepayment and advance-payment rules (arts. 2, 11, 20–23). — https://www.condusef.gob.mx/documentos/marco_legal/disp-transp-sociedades-financieras-no-reguladas.pdf
- **[CDT-IC]** CONDUSEF, same rules for banks and SOFOM E.R. (DOF 30-Oct-2014). Arts. 12 VII, 19, 34 III. For banks, prepayment terms follow "las disposiciones que al efecto emita el Banco de México". — https://www.condusef.gob.mx/documentos/marco_legal/disposiciones-transparencia-if-sofom.pdf
- **[CABUS]** CONDUSEF, *Disposiciones… en materia de cláusulas abusivas contenidas en los contratos de adhesión* (DOF 19-Nov-2014) — https://www.condusef.gob.mx/documentos/marco_legal/disposiciones-clausulas-abusivas.pdf
- **[LTOSF]** Ley para la Transparencia y Ordenamiento de los Servicios Financieros, last reform DOF 14-Nov-2025 — https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf
- **[C22-2010]** Banxico Circular 22/2010 (fee prohibitions) — https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-22-2010/%7B0D531F59-1001-4D67-D7B4-D5854DD07A58%7D.pdf
- **[LTFCCG]** Ley de Transparencia y de Fomento a la Competencia en el Crédito Garantizado, last reform DOF 10-Jan-2014 — https://www.condusef.gob.mx/documentos/marco_legal/LTFCCG.pdf
- **[LRSIC]** Ley para Regular las Sociedades de Información Crediticia, last reform DOF 24-Jan-2024 — https://www.condusef.gob.mx/documentos/marco_legal/LRSIC-240124.pdf
- **[LIVA]** Ley del IVA, art. 18-A — https://www.diputados.gob.mx/LeyesBiblio/pdf/LIVA.pdf
- **[BBVA-PPI-K]** BBVA *Préstamo Personal Inmediato* contract — https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/prestamos-personales/ppi/Contrato_PPI.pdf
- **[BBVA-NOM-K] / [BBVA-NOM-F]** BBVA payroll loan contract and product sheet — https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/prestamos-personales/credito-de-nomina/contrato_nomina_con_seguro_de_vida_y_desempleo_0425.pdf, https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/prestamos-personales/credito-de-nomina/ficha_nomina_con_seguro_de_vida_o_vida_y_desempleo.pdf
- **[BBVA-AUTO-K]** BBVA auto loan contract — https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/credito-auto/contrato-credito-auto-Consumer-Finance.pdf
- **[BBVA-TAR]** BBVA tariff schedule (Oct-2026) — https://www.bbva.mx/content/dam/public-web/mexico/documents/tarifario-general/Tarifario.pdf
- **[C16-2007]** Banxico Circular 16/2007, *Disposiciones… artículo 4o. de la LTOSF en materia de pagos anticipados* (DOF 30-Nov-2007; Banxico lists only the original text, no amendments). Applies to banks, SOFOL and SOFOM E.R. Still cited as in force by Circular 14/2026 §5.4.3.5. — https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-16-2007/%7B7360B198-99FB-54DC-E0AB-ED44DCFC39A8%7D.pdf (index page: https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-16-2007/pagos-anticipados-disposicion.html)
- **[C13-2007]** Banxico Circular 13/2007, no interest in advance for credits < 900,000 UDIS and mortgages — https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-13-2007/%7BD53DC2D1-3369-05F4-39A1-8174B4FB4B2B%7D.pdf
- **[CUB-2020]** CNBV, *Resolución que modifica las Disposiciones de carácter general aplicables a las Instituciones de Crédito* (DOF 13-Mar-2020): art. 110 Bis (stages) and new Anexo 33 criterio B-6 "Cartera de crédito" (IFRS 9-style) — https://www.dof.gob.mx/2020/SHCP/Resolucion_Instituciones_Credito.pdf (DOF note: https://www.dof.gob.mx/nota_detalle.php?codigo=5589411&fecha=13/03/2020)
- **[CCOM]** Código de Comercio, arts. 362–364 — https://www.diputados.gob.mx/LeyesBiblio/pdf/CCom.pdf
- **[CCF]** Código Civil Federal, arts. 2395, 2397 — https://www.diputados.gob.mx/LeyesBiblio/pdf/CCF.pdf
- **Bank contracts from CONDUSEF's RECA registry** (Banorte, Santander, Banamex, HSBC, Scotiabank, Banco Azteca, BanCoppel): full list and URLs in [lender_comparison.md](./lender_comparison.md). Tags used here: [BNT-NOM], [SAN-CON], [BMX-CP], [HSBC-CP], [SCO-NOM], [AZT-CMX], [BCP-PM].

---

## Q5. Prepayments (pago anticipado) vs payments in advance (pago adelantado)

### Takeaway

Mexican regulation separates two concepts:

- **Pago anticipado:** a payment of part or all of the **unpaid principal** before it is due. It reduces principal immediately and lowers future interest.
- **Pago adelantado:** a not-yet-due payment applied to the **next scheduled installments**. It does not reduce principal ahead of schedule.

For credits below 900,000 UDIS and for mortgages of any amount, the lender **must accept** a prepayment when:
- the client asks for it,
- the client is current, and
- the amount is ≥ the installment due in that period.

Rules for applying it:
- It goes exclusively to principal.
- By default the lender **reduces the payment amount**, unless both parties agree to **reduce the number of payments**.
- The lender must recompute interest on the new balance, give a receipt, and deliver the updated amortization table.

Penalties:
- None for consumer loans in the sources reviewed.
- Mortgages may carry a registered prepayment fee only if the client chose that product over a fee-free alternative.

### Cited findings

**Definitions (SOFOM E.N.R. text)**
- "Pago adelantado: Al pago parcial o total, que aún no es exigible, aplicado a cubrir pagos periódicos del crédito respectivo, inmediatos siguientes". — [CDT-ENR] art. 2 XVI
- "Pago anticipado: Al pago parcial o total del Saldo Insoluto de un crédito, antes de la fecha en que sea exigible". — [CDT-ENR] art. 2 XVII
- "Saldo Insoluto: Al monto del crédito, sin incluir accesorios, pendiente de amortizar." — [CDT-ENR] art. 2 XXI

**Obligation to accept (art. 21)** — [CDT-ENR]
- Entities "estarán obligadas a aceptar pagos anticipados de los créditos menores al equivalente a 900,000 UDIS y de créditos hipotecarios por cualquier monto… siempre que los Usuarios lo soliciten, estén al corriente en los pagos exigibles… y el importe del pago anticipado sea por una cantidad igual o mayor al pago que deba realizarse en el periodo correspondiente."
- For single-amortization (bullet) credits the lender may set a minimum, and early payments count as anticipados, not adelantados.
- On request, the lender must state the Saldo Insoluto, in writing if paid at a branch.
- "Deberán aplicar los pagos anticipados **en forma exclusiva al Saldo Insoluto del capital**."
- "Cuando el importe… no fuere suficiente para amortizar el Saldo Insoluto en su totalidad, las Entidades Financieras deberán **reducir el monto de los pagos periódicos pendientes, salvo cuando pacten con los Usuarios que se disminuya el número de pagos** a realizar. En ambos supuestos… deberán calcular el importe de los intereses por devengar, con base en el nuevo Saldo Insoluto."
- A receipt is due for every prepayment. On full payoff, the lender must deliver or make available, within **10 business days** (or by the next cut), the document confirming the end of the relationship and no debt.

**Payment in advance (art. 22)** — [CDT-ENR]
- The lender may receive adelantados to cover the next installments.
- If the amount exceeds one period's installment, the lender must obtain a hand-signed document with this exact text: "El Usuario autoriza que los recursos que se entregan en exceso a sus obligaciones exigibles, no se apliquen para el pagos anticipados del principal, sino que se utilicen para cubrir por adelantado los pagos periódicos del Crédito inmediatos siguientes".
- That authorization is not needed for amounts ≤ one installment.

**Amortization table after a prepayment**
- "Cada vez que las Entidades Financieras otorguen un crédito o reciban algún pago anticipado, deberán entregar a sus clientes la tabla de amortización que corresponda", at the latest with the statement for that period. — [CDT-ENR] art. 11

**Banks, SOFOL and SOFOM E.R.: Banxico Circular 16/2007** — [C16-2007]
- This is the Banxico rule that [CDT-IC] art. 12 VII refers to. The CONDUSEF SOFOM E.N.R. text above copies it almost word for word.
- §1 "Pago Anticipado: al pago parcial o total del Saldo Insoluto de un Crédito, antes de la fecha en que sea exigible"; "Saldo Insoluto: al Principal pendiente de amortizar".
- §2.1 Obligation to accept: credits < 900,000 UDIS and mortgages of any amount, "siempre que los Clientes lo soliciten, estén al corriente en los pagos exigibles… y el importe del Pago Anticipado sea por una cantidad igual o mayor al pago que deba realizarse en el Período correspondiente". The request and minimum do not apply to "Créditos en cuenta corriente".
- §2.1 Application: "deberán aplicar los Pagos Anticipados en forma exclusiva al Saldo Insoluto". If insufficient to pay it off, "deberán reducir el monto de los pagos periódicos pendientes, salvo cuando pacten con los Clientes que se disminuya el número de pagos a realizar. En ambos supuestos… deberán calcular el importe de los intereses por devengar, con base en el nuevo Saldo Insoluto."
  - So the **default is reduce-payment**; reduce-term needs an agreement (in practice: an option in the application or a written request, see below).
- §2.1 A receipt for every prepayment; for full payoff, also "el finiquito y demás documentación correspondiente".
- §2.2 Pagos adelantados: same signed legend as the CONDUSEF text when the amount exceeds one period's payment.
- §3 **New amortization table after a prepayment**: "Cada vez que las Instituciones Financieras otorguen un Crédito o reciban algún Pago Anticipado, deberán entregar a sus Clientes la tabla de amortización que corresponda… por escrito al otorgarse el Crédito o recibirse el Pago Anticipado, o bien, por el medio pactado en el Contrato para la entrega de los estados de cuenta, a más tardar en la fecha en que den a conocer el estado de cuenta correspondiente al período en que se realizó el Pago Anticipado." Content: same columns as [CDT-ENR] art. 11 (see [statements_and_user_info.md](./statements_and_user_info.md)).
- §4 Banks must explain to anyone who asks the difference between anticipado and adelantado and their consequences.
- §5 Exempt: loans to other intermediaries, credits > 900,000 UDIS other than home-guaranteed, and developer mortgages.
- In force since 13-Dec-2007 (§2.2 and §3 since 20-May-2008).

**How bank contracts implement the reduce-term choice** (RECA contracts; details in [lender_comparison.md](./lender_comparison.md))
- Santander: reduce payment, "salvo que al momento de efectuar el pago anticipado… la ACREDITADA solicite por escrito al BANCO que el mismo tenga por efecto una reducción en el plazo". Prepayments must equal one installment "o múltiplos enteros de dicho importe". — [SAN-CON] cl. Quinta
- Banorte: reduce payment (option "A" in the application); the client "también podrá disminuir el número de pagos… cuando esta opción se encuentre habilitada" (option "B"). — [BNT-NOM] cl. 11
- HSBC: the client states in the application whether prepayments reduce the payment or the number of payments; prepayments are applied "en orden inverso al vencimiento y tendrán efecto a partir la fecha de aplicación del pago". — [HSBC-CP] cl. Novena
- Scotiabank payroll: prepayment "reducirá el importe de las amortizaciones, manteniéndose el mismo plazo" (no reduce-term option). — [SCO-NOM] cl. 22ª
- Banamex, Banco Azteca, BanCoppel: reduce payment by default, reduce term if agreed. — [BMX-CP] cl. Décima; [AZT-CMX] cl. Décima Séptima; [BCP-PM] §3.1

**Banks and SOFOM E.R.: CONDUSEF rules** — [CDT-IC]
- Art. 12 VII: contracts must state the terms for pagos anticipados and adelantados "según las disposiciones que al efecto emita el Banco de México".
- Art. 34 III: loan statements must show, "tratándose de pagos anticipados parciales, la correspondiente reducción del monto de los pagos o del número de pagos pendientes".
- Art. 47 XIII: entities may not engage in practices "que inhiban los pagos anticipados o adelantados".
- LTOSF art. 4 gives Banxico the mandate to regulate "pagos anticipados y adelantados" for banks and regulated SOFOMs. — [LTOSF]

**Abusive clauses** — [CABUS] IV
- c) requiring the borrower to notify the lender **in advance** of a total or partial prepayment;
- d) providing that prepayments or advance payments are applied **at the lender's discretion**.

**BBVA practice** (mirrors the CONDUSEF text almost word for word)
- PPI and payroll: partial prepayments ≥ the period's installment, while current, "serán aplicados al saldo insoluto del principal, disminuyendo el monto de los pagos periódicos pendientes". The client "también podrá disminuir el número de pagos… cuando esta opción se encuentre habilitada". BBVA delivers the updated amortization table and a receipt. Adelantados above one installment need the signed legend. — [BBVA-PPI-K] cl. Décima Quinta
- Payroll sheet: "Realizar el pago anticipado sin penalización abonando a plazo o capital", at branches, ATMs, the app and bbva.mx. — [BBVA-NOM-F]
- Auto: partial prepayments reduce "el importe de las amortizaciones restantes". Prepayments "deberá de ser informado… a través de una llamada telefónica" to customer service. The updated table is available by the next statement. Adelantados cover the next "PAGO MENSUAL". — [BBVA-AUTO-K] cl. Octava

**Interest accrued mid-period and the last installment**
- Interest is only payable in arrears ("únicamente por periodos vencidos") for credits < 900,000 UDIS and mortgages. — [C13-2007] §2
- Daily-balance contracts make the mid-period effect explicit:
  - Banamex computes ordinary interest "sobre el Saldo Insoluto diario del periodo comprendido entre dos fechas de corte", and defines "Pago Anticipado" as "el pago adicional, una vez cubierto el monto exigible del periodo". — [BMX-CP] cl. Primera, Sexta
  - BanCoppel: "multiplicando el saldo diario del periodo, por la tasa… entre 360… por el número de días efectivamente transcurridos". — [BCP-PM] §3.2 b)
  - Scotiabank: actual days / 360 on the unpaid balance; the payoff quote "únicamente será aplicable para realizar el pago el mismo día". — [SCO-NOM] interest clause and cl. 22ª
  - HSBC: prepayments take effect "a partir la fecha de aplicación del pago". — [HSBC-CP] cl. Novena
- Full payoff includes accrued interest: BanCoppel lets the client settle by depositing "el saldo insoluto más sus intereses y demás accesorios correspondientes a dicha fecha". — [BCP-PM] §3.1
- Last installment: Santander "podrá ser inferior al importe del resto de las amortizaciones, en atención al capital insoluto"; Banamex's last fixed payment "podrá diferir del resto". — [SAN-CON] Cap. Segundo, num. 3; [BMX-CP] cl. Sexta

**Penalties**
- BBVA consumer: none ("Sin penalización por pagos anticipados").
- Banorte, Santander ("Prepago: No aplica"), Banamex, HSBC, Scotiabank ("sin penalización alguna"), BanCoppel: none in the personal/payroll contracts reviewed. — RECA contracts
- **Banco Azteca Credimax: "Prepago: 6% – Penalización por pago anticipado de crédito; total."** — [AZT-CMX] carátula. C22/2010's "documented choice" requirement covers mortgages only, so a registered prepayment fee on a consumer loan is not barred by that paragraph (inference).
- BBVA mortgage: "Penalización por pago anticipado… parcial / total" N/A on most products, **2.00% / 2.00%** on *Hipoteca Creciente*. — [BBVA-TAR]
- C22/2010 (mortgages): a prepayment fee is only allowed if, at signing, the client chose it over a fee-free product version, and the choice is recorded in the contract. — [C22-2010] §4 last paragraph

**Early termination**
- LTOSF art. 10 Bis 1: consumer credits may be terminated by the client "en cualquier momento". The relationship survives only to repay principal, interest and accessories. If paid off with a new loan from another entity, the new entity may handle the termination. — [LTOSF]

### Inferences

**Engine operations**
- `PREPAYMENT(date, amount, mode)`
  - Precondition (warning only): no overdue installments, and `amount ≥ currentInstallment` (lenders may accept less).
  - The **whole amount reduces principal** (C16/2007 "en forma exclusiva al Saldo Insoluto"). Interest accrued from the last due date up to `date` on the old balance is **not deducted** from the prepayment; it is billed with the next installment, and interest after `date` accrues on the new balance. This is how the daily-balance contracts (Banamex, BanCoppel, Scotiabank) work; for fixed-period contracts (HSBC, Banorte, Santander) the bank's exact stub treatment is not published, so keep it configurable (`midPeriodInterest: NEXT_INSTALLMENT_DAILY \| NEXT_INSTALLMENT_FULL_PERIOD`).
  - Best practice for the user: prepay right after paying the current installment (Banamex even defines prepayment as a payment "una vez cubierto el monto exigible del periodo").
  - Full payoff: `payoff = balance + accruedInterest(lastDue → date) + IVA` (BanCoppel wording).
  - `REDUCE_PAYMENT`: keep the remaining count `n'` and recompute `A = B·r/(1−(1+r)^−n')`.
  - `REDUCE_TERM`: keep `A` and recompute `n' = ceil(−ln(1 − B·r/A) / ln(1+r))`. The **last installment is smaller**, not merged into the previous one (Santander and Banamex contracts allow a different last payment). Example C's REDUCE_TERM row (last total 769.84) follows this rule.
  - HSBC's "orden inverso al vencimiento" is the same economic effect as REDUCE_TERM (the last installments disappear first).
- `ADVANCE(date, amount)`: allocate to the next installments in order. Balance and interest are unchanged. Each covered installment is marked `PAID_IN_ADVANCE` and settles on its due date.
- Default for an overpayment with no instruction: treat it as a prepayment, because the adelantado path needs a signed authorization when > 1 installment. Let the user pick.
- Penalty: `prepaymentFee` (percent or fixed) applies only if configured, and is typically limited to mortgages.

### Worked example C (test fixture): prepayment in Example A

**Base:** 100,000 MXN, 36 × 4,245.16 (30%, payment before IVA, IVA 16% on interest). After payment 12 the balance is **75,924.54**. The client prepays **20,000.00** on the day of payment 12 (no stub interest), so the new balance is **55,924.54**.

| | Remaining payments | Payment (before IVA) | Remaining interest | Remaining IVA | Interest + IVA saved vs baseline |
|---|---:|---:|---:|---:|---:|
| Baseline (no prepayment) | 24 (13–36) | 4,245.16 | 25,959.13 | 4,153.46 | — |
| **REDUCE_PAYMENT** (legal default) | 24 | **3,126.90** (last 3,139.05 incl. IVA) | 19,121.01 | 3,059.37 | **7,932.21** |
| **REDUCE_TERM** | **17** (ends at k=29; last total 769.84) | 4,245.16 | 12,764.87 | 2,042.38 | **15,305.34** |

Rounding: half-up to cents per row, with the residual in the last row.

**Pago adelantado on the same day: 8,490.32 (= 2 × 4,245.16 before IVA).**
- Installments 13 and 14 are marked paid in advance.
- The balance stays 75,924.54 until each due date. Interest for periods 13 and 14 is still charged: 1,898.11 (+IVA 303.70) and 1,839.44 (+IVA 294.31).
- Savings: 0. Only the cash timing changes.

Note: installment 13's total due (4,548.86) includes IVA of 303.70. An adelantado sized at "2 installments" must use totals **with IVA** in practice. Unit-test both sizing rules.

### Gaps

- **Resolved:** the bank rule is Banxico Circular 16/2007 (above). It matches the CONDUSEF SOFOM E.N.R. text.
- **Partially resolved:** mid-period accrued interest. No regulation says it explicitly; daily-balance contracts imply "billed in the next installment, prepayment 100% to principal". Fixed-period contracts (HSBC 30/360, Banorte 30.41/360) do not say how the stub is computed.
- **Partially resolved:** tiny last installment. Contracts allow a smaller last payment; none mentions merging. No regulation found.
- Banamex's latest RECA version (…/31-02600-1026) had no documents attached; the clauses quoted come from version …/30-00405-0226.
- Mortgage prepayment fees for Banorte, Santander, Banamex, HSBC: not retrieved (RECA lists the mortgage contracts; not read).

---

## Q6. Late, missed and partial payments

### Takeaway

When an installment is not paid by its due date (rolled to the next business day if needed):

- **Personal and payroll loans (BBVA):** charge **moratorium interest** daily on the overdue amounts, excluding interest, at **2× the ordinary rate**, on a 360-day basis, from the due date until paid.
- **Auto (BBVA):** charges a **fixed late fee** (670 + IVA) per event instead.
- **Mortgage (BBVA):** late fee = min(70 UDIS, unpaid amount) + IVA.
- **Banks may not charge a late fee and moratorium interest in the same period.**
- Moratorium interest causes IVA for consumer loans.
- Other banks differ a lot (Banamex 1.2×, HSBC 2× TIIE de Fondeo, Banorte fee-then-moratorium, Santander/Scotiabank fee only, Azteca 0.5%/day): see [lender_comparison.md](./lender_comparison.md).
- Ordinary interest keeps accruing on overdue principal while moratorium runs (BanCoppel says so explicitly).
- At 90 days past due the bank classifies the loan as stage 3 (non-performing) under CNBV rules.

Other consequences:
- The lender can auto-debit the linked account from the day after the due date.
- It can declare the whole loan due (vencimiento anticipado) after a missed installment.
- It reports the default to the credit bureau. Defaults are erased **72 months** after first reported.
- Partial payments follow the contract's application order. No general regulatory order was found.

### Cited findings

**Moratorium interest (BBVA PPI / payroll)** — [BBVA-PPI-K] cl. Décima; same in [BBVA-NOM-K]
- An amount not paid on time, "exceptuando el pago de intereses", "devengará intereses moratorios desde la fecha de su vencimiento hasta que se pague totalmente". Moratorium interest accrues daily, is payable on demand, and uses "una tasa anualizada igual al resultado de multiplicar la tasa de interés ordinaria por 2 (DOS)".
- "La tasa anualizada de interés moratorio aplicable se dividirá entre 360… y el cociente se multiplicará por los saldos insolutos y vencidos, resultando así el interés moratorio de cada día".
- The carátula shows both "Tasa Ordinaria Fija Sin IVA" and "Tasa Moratoria Fija Sin IVA". — [BBVA-PPI-K] carátula; LTOSF art. 9 requires both in annual terms. — [LTOSF]

**Moratorium and late-fee terms of other banks** (RECA contracts; table in [lender_comparison.md](./lender_comparison.md))
- Banorte payroll: late fee "% … sobre el saldo vencido y no pagado", from "el sexto día natural siguiente a la fecha de vencimiento… hasta por tres pagos consecutivos incumplidos". Moratorium (2× ordinary, /360, actual days) "a partir del día siguiente de la fecha de vencimiento del tercer pago consecutivo incumplido". "Banorte no podrá cobrar durante el mismo período, la comisión… de manera conjunta con los intereses moratorios." — [BNT-NOM] cl. 5, 23
- Banamex personal: moratorium = ordinary × **1.2**, /360, × "monto vencido de capital" × days in arrears. When the credit "sea considerado como Crédito Vencido, o bien cuando sea exigible el pago total anticipado", moratorium runs "sobre el Saldo Insoluto del Crédito". Banamex defines "Crédito Vencido" as a periodic payment not made by the due date. — [BMX-CP] cl. Primera, Sexta
- HSBC: moratorium = **2 × TIIE de Fondeo**, on overdue amounts, or on the whole balance after acceleration. It charges either moratorium or the late fee, as stated on the carátula; the personal-loan carátula shows "Tasa Moratoria (No aplica)" and "Penalización por pago tardío: $366.00". — [HSBC-CP] cl. Sexta II, Octava; carátula
- Santander: "Tasa de Interés Anual Moratoria No Aplica"; fixed "Penalización Gastos de Cobranza" + IVA per event, at most 3 consecutive months. — [SAN-CON] carátula, fee clause
- Scotiabank payroll: no moratorium; "Penalización por pago tardío: $100.00 o el importe del incumplimiento, lo que resulte menor, más I.V.A." — [SCO-NOM] carátula
- Banco Azteca Credimax: moratorium "a la tasa fija anual que resulte de multiplicar 0.5… por 360" (180% annual) on the unpaid amount, + IVA; "Pago tardío (mora): No aplica". — [AZT-CMX] cl. Décima Primera, carátula

**Ordinary and moratorium interest at the same time**
- BanCoppel states it outright: moratorium accrues "con independencia de los intereses ordinarios que se generen". — [BCP-PM] §3.2 c)
- Banamex computes ordinary interest on the daily unpaid principal (which still includes overdue principal) and moratorium on the overdue principal, so both run on the same overdue peso. — [BMX-CP] cl. Sexta
- The interest-in-arrears rule (C13/2007) and the no-double-charge rule (C22/2010 §4 d: no late **fee** in a period with moratorium) do not forbid ordinary + moratorium together.
- Compounding: "Los intereses vencidos y no pagados, no devengarán intereses. Los contratantes podrán, sin embargo, capitalizarlos." — [CCOM] art. 363. The civil code is stricter: parties "no pueden… convenir de antemano que los intereses se capitalicen y que produzcan intereses". — [CCF] art. 2397. Banamex and Banorte's moratorium bases (overdue **principal**) are consistent with this.
- Usury: the civil code lets a judge reduce interest "tan desproporcionado" that it abuses the debtor's need. — [CCF] art. 2395. SCJN jurisprudence on usurious and simultaneous ordinary/moratorium interest could not be read: sjf2.scjn.gob.mx and bj.scjn.gob.mx returned an Incapsula bot block.

**Default application order when the contract is silent**
- "Las entregas a cuenta, cuando no resulte expresa su aplicación, se imputarán en primer término al pago de intereses por orden de vencimientos, y después al del capital." — [CCOM] art. 364

**When the bank treats the loan as non-performing (CNBV)** — [CUB-2020]
- Art. 110 Bis: "Etapa 1" ≤ 30 days past due; "Etapa 2" > 30 and < 90 days; "Etapa 3" ≥ 90 days. Days are calendar days; a month may count as 30 days and three months as 90.
- Criterio B-6 ¶90: non-revolving consumer loans go to stage 3 when installments with periodic principal and interest are "90 o más días" past due in principal or interest. Each payment first settles the oldest overdue billing.
- B-6 ¶92: for sub-monthly payment schedules, 90 days = more than 6 biweekly / 6 catorcenal / 9 ten-day / 13 weekly periods.
- B-6 ¶120–122: once in stage 3, the bank stops accruing interest in its income statement and tracks it in memorandum accounts ("cuentas de orden"). This is **accounting**, not a waiver: the contract interest is still owed.
- The resolution says it entered into force 1-Jan-2021 (B-6 effective-interest-rate rule from 1-Jan-2022).

**Auto-debit**
- BBVA charges the overdue amount to the client's linked payroll or deposit account "a partir del día inmediato siguiente de la 'FECHA LÍMITE DE PAGO'… más los intereses moratorios". — [BBVA-PPI-K] cl. Octava

**Late fee**
- BBVA auto: fixed 670 + IVA per event. It applies to a payment after the due date and before the next cut. — [BBVA-AUTO-K]
- BBVA mortgage: min(70 UDIS, amount of default) + IVA. — [BBVA-TAR]
- C22/2010 §4 d), e), h): no late fee when moratorium interest is charged in the same period. The fee is ≤ min(amount missed, registered amount). No fee when the lender failed to credit the payment on time. — [C22-2010]

**Non-business-day due dates**
- If the due date is a non-business day, payment moves to the next business day "sin que proceda el cobro de Comisiones o intereses moratorios". — [CDT-IC] art. 12 IV; [CDT-ENR] art. 11 IV; [BBVA-PPI-K] cl. Sexta; [BBVA-AUTO-K]
- Business day = every day except Saturdays, Sundays and bank holidays per the CNBV calendar published in the DOF. — [BBVA-AUTO-K]

**Application order of payments**
- BBVA auto: "se aplicará en el siguiente orden: (i) la penalización por pago tardío, (ii) los honorarios de los abogados en caso de ejecución…, (iii) intereses ordinarios y (iv) la suerte principal". — [BBVA-AUTO-K] cl. Séptima
- No order was found in [CDT-IC], [CDT-ENR], [C22-2010], [C16-2007] or [LTOSF]. The order is contractual, with [CCOM] art. 364 (interest before principal) as the fallback. For cards, the companion note found the same pattern (taxes → fees → interest → principal; overdue before current): see `../Funcionamiento tarjetas de crédito México/payments_and_fees.md` §1.
- Bank installment-loan orders (RECA):
  - Banorte: taxes → fees → moratorium → insurance → overdue interest → overdue principal → current interest → principal not yet due. — [BNT-NOM] cl. 10
  - Banamex: IVA moratorium → moratorium → IVA fees → fees → IVA interest → interest → principal, "por orden de vencimiento". — [BMX-CP] cl. Novena
  - Santander: "contribuciones, comisiones, intereses ordinarios y el remanente a capital". — [SAN-CON] cl. Cuarta
  - HSBC: court costs → moratorium → ordinary interest → principal. — [HSBC-CP] cl. Décima Cuarta
  - Scotiabank: overdue balance before current; within each, IVA → fees → overdue interest → current interest → overdue principal → current principal. — [SCO-NOM] cl. 20ª
  - BanCoppel: IVA fees → fees → IVA moratorium → moratorium → IVA overdue interest → overdue interest → IVA current interest → current interest → overdue principal → current principal. — [BCP-PM] §3.3

**Acceleration (vencimiento anticipado)**
- BBVA PPI: the bank may accelerate "previo aviso… y sin necesidad de declaración judicial" if the client "no paga puntual e íntegramente alguna amortización de capital vencida, o los intereses ordinarios". The whole unpaid balance then becomes immediately due. Otherwise moratorium interest accrues. — [BBVA-PPI-K] cl. Décima Octava
- Abusive in payroll loans: acceleration because the payroll account is cancelled or the job ends. — [CABUS] II a), b)

**IVA on moratorium interest**
- Moratorium interest is treated as interest for IVA ("excepto los intereses moratorios"). — [LIVA] art. 18-A

**Disputes**
- While a disputed charge is under clarification (filed within 90 days), the client may withhold that payment. If the charge is upheld, no moratorium interest is due on it, and the lender may not report it as overdue to the bureau. — [LTOSF] art. 23; [BBVA-PPI-K]

**Credit bureau reporting (LRSIC art. 23)** — [LRSIC]
- Bureaus keep credit histories **at least 72 months**.
- Positive information may be removed after 72 months.
- An uninterrupted default must be removed **72 months after the default was first recorded**. With several default periods, each is removed 72 months after its first record.
- Partial payment after a default, or a settlement (convenio de finiquito): removed 72 months after the first default. The finiquito payment must be reported with an observation key.
- Small debts (< 1,000 UDIS) are removed per Banxico rules, at most 48 months for residual balances.
- No removal for debts ≥ **400,000 UDIS** (art. 24) or for intentional property crimes.
- After payoff the lender must report "la cuenta está cerrada sin adeudo alguno". — [CDT-ENR] art. 20 IV; [BBVA-PPI-K]

### Inferences

**Engine model per installment:** `status: SCHEDULED | DUE | PAID | PARTIAL | OVERDUE | PAID_IN_ADVANCE`.

**Moratorium**
- Default (BBVA-like): `moratoriumRate = 2 × ordinaryRate`, base = overdue **principal** portion (contract says "exceptuando el pago de intereses").
- Daily accrual: `base × moratoriumRate / 360` per day late. IVA on it for consumer loans.

**Late fee:** `lateFee` per missed installment (+ IVA). Enforce "fee XOR moratorium in the same period" as a warning.

**Partial-payment waterfall.** Default order, configurable per loan:
1. Late fee + IVA
2. Moratorium interest + IVA
3. Ordinary interest IVA
4. Ordinary interest
5. Principal of the oldest overdue installment first

**Effect on the schedule**
- Ordinary interest keeps accruing on the full unpaid principal, including overdue principal. Moratorium adds on top for the overdue principal. Now supported by contract text (BanCoppel explicit; Banamex and BBVA by construction), not just assumed.
- After acceleration (or Banamex's "Crédito Vencido"), some contracts move moratorium to the **whole balance** (Banamex, HSBC). Model `moratoriumBase: OVERDUE_PRINCIPAL \| WHOLE_BALANCE_AFTER_ACCELERATION`.
- Banorte-style escalation: `FEE_THEN_MORATORIUM` with `feeStartDay = 6`, `feeMaxEvents = 3`, then moratorium.
- Future installments stay unchanged. The schedule does **not** re-amortize after a missed payment unless restructured.
- At `daysPastDue ≥ 90` (or > 6 biweekly / > 13 weekly periods), show a warning: the bank now books the loan as non-performing, acceleration and collections are likely, and the Buró record is already negative.

**Credit history:** store `firstDelinquencyDate` per loan so the app can show "this record should disappear from Buró by <date + 72 months>".

### Worked example D (test fixture): late and partial payments on Example A

- **D1. 10 days late on installment 13 (moratorium mode).** Overdue principal portion 2,347.05.
  - Moratorium = 2,347.05 × 0.60 / 360 × 10 = **39.12**; IVA **6.26**.
  - Total to settle on day 10 = 4,548.86 + 39.12 + 6.26 = **4,594.24**.
- **D2. Late-fee mode (BBVA auto style).** Fee 670.00 + IVA 107.20 = **777.20**, once per missed installment. No moratorium in the same period.
- **D3. Partial payment of 2,000.00 on installment 1** (due: principal 1,745.16, interest 2,500.00, IVA 400.00; no penalties yet). Default waterfall → IVA 400.00, interest 1,600.00, principal 0.00.
  - Remaining due: interest 900.00 + principal 1,745.16.
  - The principal 1,745.16 then accrues moratorium from the due date.
- **D4. Due date on a Sunday:** paying on Monday incurs no fee and no moratorium.

### Gaps

- **Resolved (contracts):** ordinary + moratorium accrue together (BanCoppel explicit). **Unresolved (courts):** SCJN jurisprudence on simultaneous accrual and usury; the SCJN sites blocked automated access.
- **Resolved:** CNBV 90-day threshold (art. 110 Bis, B-6 ¶90). Not checked: later CUB amendments after the 2020 resolution and the exact go-live date (a COVID-era deferral is commonly reported; not verified). Moving moratorium to the whole balance is contractual (acceleration), not triggered by the CNBV stage.
- **Partially resolved:** payment order. No regulatory order; [CCOM] art. 364 is the fallback; six bank orders documented.
- Moratorium terms for Compartamos and Coppel retail credit: not retrieved. BanCoppel's moratorium rate is in a blank annex template.
- Banxico's credit-bureau rules for < 1,000 UDIS debts: not retrieved.

---

## Q8. Refinancing and restructuring (brief)

### Takeaway

- **Restructuring:** the same lender changes rate, fees or term with the client's **express consent**. It produces a new schedule and is visible in the credit report.
- **Refinancing:** a new loan pays off the old one. For consumer credit, the new lender can process the termination. For mortgages, the **creditor subrogation** procedure keeps the original guarantee and avoids a new deed.

### Cited findings

- Rates and fees on fixed-term credits can change only "en el caso de reestructuración previo consentimiento expreso del Usuario". — [CDT-IC] art. 19 II; [CDT-ENR] art. 18 II; [BBVA-PPI-K] cl. Novena
- Restructured credits are excluded from the weighted-average CAT used in advertising. — Banxico Circular 21/2009 §5.2 (see [fees_insurance_and_cat.md](./fees_insurance_and_cat.md))
- Credit reports must use prevention or observation keys that "reflejen adecuadamente las condiciones de una reestructura o un finiquito". If the restructuring comes from the lender's offer, the report must say so. — [LRSIC] arts. 69–70
- Consumer credit refinanced with another entity: the client may let the new entity process the termination. The original entity must give it the unpaid balance information. — [LTOSF] art. 10 Bis 1
- Mortgage creditor subrogation:
  - When a guaranteed credit is prepaid with a new one from another entity, the new entity is subrogated "por ministerio de ley". The original guarantee and its rank stay unchanged.
  - The original creditor must issue a detailed payoff statement within **15 calendar days** of the debtor's request, and answer disputes within 10 days.
  - Infonavit, Fovissste and ISSFAM can be new creditors but not original creditors in a subrogation.
  — [LTFCCG] art. 15
- On mortgage payoff the lender must grant the lien release (art. 19-Bis). It may not charge a fee for managing that cancellation (notary costs remain the client's). — [LTFCCG]; [C22-2010] §4 i)

### Inferences

- Model a restructure as `Loan.status = RESTRUCTURED` with `successorLoanId`. The new loan's opening principal is the restructured balance, which may include capitalized overdue interest (assumption: common, not verified).
- Model a refinance as a new loan whose disbursement pays off the old one (`payoffAmount`). The old loan closes as `PAID_BY_REFINANCE`.
- The simulator's "should I refinance?" comparison: CAT and total remaining payments (with IVA) of the old loan vs. the new one, including the new loan's opening fee.

### Gaps

- Whether lenders capitalize overdue interest into a restructured principal, and any limits on it: not found.
- Specific restructuring programs (e.g., Infonavit's balance-reduction or VSM→pesos conversion programs): not retrieved.
