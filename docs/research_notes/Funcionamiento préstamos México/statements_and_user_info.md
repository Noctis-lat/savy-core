# Loan statements, amortization tables and what the user should see (as of Dec 2026)

Research notes for the Loans module rebuild. This file covers what Mexican rules require on the carátula, the amortization table and the periodic statement of an installment loan. It ends with a recommended column set and summary metrics for Savy's dynamic table.

## Quick answer

| Document | Required content (abridged) | Source |
|---|---|---|
| **Carátula** (contract cover) | Product, credit type, **CAT (sin IVA)**, ordinary and moratorium annual rates, amount, **monto total a pagar (sin IVA)**, term, cut/due dates, relevant fees (opening, prepayment, late), warnings, insurance, UNE contact, RECA number | CONDUSEF Annex 1; Banxico C21 §6; Banorte, BBVA, Santander, HSBC, Scotiabank, Azteca, BanCoppel carátulas |
| **Amortization table** | Per period: date/number, **principal**, **ordinary interest**, **IVA on interest**, fees, **required insurance premiums**, rebates, **total payment**, **unpaid balance**. Plus total to pay, and a statement of which items may vary | CONDUSEF SOFOM ENR art. 11 |
| **When the table is delivered** | At contracting, **and after every prepayment** (in writing at the time, or by the statement channel no later than the statement of that period) | Banxico Circular 16/2007 §3 (banks); CONDUSEF art. 11 (SOFOM E.N.R.); bank contracts |
| **Periodic statement** | Amount/limit, opening and cut balances, amount due split into **principal, interest and other charges**, **unpaid principal**, reduction from prepayments, interest base (ordinary and moratorium), due date with the non-business-day legend, **total number of payments and current payment number**, fees box, CAT/rates/interest-charged box, cut date | CONDUSEF banks art. 33–34 |
| **Payoff** | Receipt, then within **10 business days** a document confirming the end of the contract and no debt. Bureau report "cuenta cerrada sin adeudo" | CONDUSEF arts. 20–21; BBVA |

## Source index

- **[CDT-IC]** CONDUSEF, *Disposiciones… transparencia… instituciones de crédito y SOFOM E.R.* (DOF 30-Oct-2014), arts. 12, 33, 34 and Annex 1 (carátula) — https://www.condusef.gob.mx/documentos/marco_legal/disposiciones-transparencia-if-sofom.pdf
- **[CDT-ENR]** CONDUSEF, same for SOFOM E.N.R. (DOF 11-Aug-2015), arts. 11, 20, 21 — https://www.condusef.gob.mx/documentos/marco_legal/disp-transp-sociedades-financieras-no-reguladas.pdf
- **[C21]** Banxico Circular 21/2009 (CAT), §5.5 and §6 — https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-21-2009/%7B29285862-EDE0-567A-BAFB-D261406641A3%7D.pdf
- **[LTOSF]** Ley para la Transparencia y Ordenamiento de los Servicios Financieros — https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf
- **[BBVA-PPI-C] / [BBVA-PPI-K]** BBVA PPI carátula and contract — https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/prestamos-personales/ppi/Caratula_PPI.pdf, https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/prestamos-personales/ppi/Contrato_PPI.pdf
- **[BBVA-NOM-C]** BBVA payroll-with-insurance carátula — https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/prestamos-personales/credito-de-nomina/caratula_nomina_con_seguro_de_vida_y_desempleo_0425.pdf
- **[BBVA-AUTO-K]** BBVA auto contract — https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/creditos/credito-auto/contrato-credito-auto-Consumer-Finance.pdf
- **[C16-2007]** Banxico Circular 16/2007 (prepayments and amortization table, banks), §3 — https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-16-2007/%7B7360B198-99FB-54DC-E0AB-ED44DCFC39A8%7D.pdf
- **[C14-2026]** Banxico Circular 14/2026 (CAT changes from 16-Nov-2027), §6 — https://www.dof.gob.mx/nota_detalle.php?codigo=5803779&fecha=13/11/2026
- **[BNT-C] / [BNT-T] / [BNT-K]** Banorte *Crédito de Nómina* carátula, amortization table and contract (RECA 0351-450-037773/03-01992-0826) — https://registros.condusef.gob.mx/reca/admin/contratos_anexos/579903a.pdf, https://registros.condusef.gob.mx/reca/admin/contratos_anexos/579905a.pdf, https://registros.condusef.gob.mx/reca/admin/contratos_anexos/143277c.pdf
- **[BMX-T] / [BMX-K]** Banamex *Crédito Personal* table and contract (RECA version 0300-140-000731/30-00405-0226) — https://registros.condusef.gob.mx/reca/admin/contratos_anexos/569222a.pdf, https://registros.condusef.gob.mx/reca/admin/contratos_anexos/140042c.pdf
- **[HSBC-T] / [HSBC-C]** HSBC personal-loan table and carátula (RECA 0310-140-030613/07-01703-0725) — https://registros.condusef.gob.mx/reca/admin/contratos_anexos/535333a.pdf, https://registros.condusef.gob.mx/reca/admin/contratos_anexos/535328a.pdf
- **[SCO-T]** Scotiabank payroll-loan table — https://registros.condusef.gob.mx/reca/admin/contratos_anexos/545953a.pdf
- **[SAN-T]** Santander consumer-loan table — https://registros.condusef.gob.mx/reca/admin/contratos_anexos/530399a.pdf
- **[AZT-T] / [AZT-C]** Banco Azteca Credimax table and carátula — https://registros.condusef.gob.mx/reca/admin/contratos_anexos/534573a.pdf, https://registros.condusef.gob.mx/reca/admin/contratos_anexos/534570a.pdf
- Other RECA contracts: see [lender_comparison.md](./lender_comparison.md).

---

## Q7. What a statement / amortization table shows

### Takeaway

Mexican rules make every installment loan's amortization table break each payment into principal, interest, IVA on interest, fees, required insurance and total, with the running unpaid principal ("saldo insoluto"). Statements must show:
- the amount due split into principal, interest and other charges;
- the unpaid principal;
- which payment number out of how many;
- the effect of any prepayment.

That is the minimum Savy should mirror, plus plan-vs-actual tracking, which no lender document is required to show.

### Cited findings

**Amortization table content** — [CDT-ENR] art. 11
- The table "deberá contener":
  - I. client and credit identification;
  - II. preparation date;
  - III. per period:
    - a) "Fecha o número del periodo"
    - b) "Importe para abono al principal"
    - c) "Monto de intereses ordinarios"
    - d) "En su caso, el IVA de los intereses"
    - e) "En su caso, las Comisiones"
    - f) "En su caso, las primas de los seguros obligatorios"
    - g) "En su caso, las bonificaciones que recibirá el cliente al cumplir las condiciones establecidas en el contrato"
    - h) "La cantidad total que el cliente deberá pagar en el periodo (suma de los incisos b) al g))"
    - i) "El Saldo Insoluto del periodo… restando al Saldo Insoluto del periodo inmediato anterior, el importe del abono al principal";
  - IV. "El monto total a pagar que resulte de sumar todos los pagos periódicos";
  - V. for variable-rate or changeable items, use the value in force when the table is made, assume it won't change, and "señalar expresamente cuáles conceptos podrán estar sujetos a variación".
- Required insurance in (f) covers life, disability, unemployment, damage and theft premiums that the lender requires and whose purpose is to guarantee repayment.
- A table is not required for revolving or single-amortization credits. It must be delivered "cada vez que… otorguen un crédito o reciban algún pago anticipado".

**Banks: Banxico Circular 16/2007 §3** — [C16-2007]
- Same content list as [CDT-ENR] art. 11 (items I–V above, word for word), for banks, SOFOL and SOFOM E.R.
- Delivery: "por escrito al otorgarse el Crédito o recibirse el Pago Anticipado, o bien, por el medio pactado en el Contrato para la entrega de los estados de cuenta, a más tardar en la fecha en que den a conocer el estado de cuenta correspondiente al período en que se realizó el Pago Anticipado".
- Insurance column: life, disability, unemployment, damage and theft premiums the lender requires to guarantee payment; **auto damage insurance that the client buys from an insurer of its choice and documents separately is excluded**.
- Not required for revolving credits or single-payment credits.

**Real bank table templates (RECA)** — columns as registered
- Banorte payroll: No. de pagos · Saldo Insoluto · Importe para abono al principal · Monto de intereses ordinarios · I.V.A. Estimado · Importe de prima de seguro · Pago total del periodo · Aportación a Capital; "Suma total". Note: "El pago total del periodo incluye el importe estimado de I.V.A. sobre los intereses ordinarios, por lo que pueden existir pequeñas variaciones en cada pago." — [BNT-T]
- Banamex personal: header with Monto a financiar, Comisión por Apertura con IVA, Total a Financiar, "Total a pagar durante el crédito*", CAT sin IVA; columns Mes · Saldo de Capital · Pago Capital · Pago Intereses Ordinarios · Pago Fijo Mensual (Capital + Intereses) · IVA Intereses* · Pago mensual Total** · **Prepagos**. "*Importe estimado del IVA de los intereses". — [BMX-T]
- HSBC personal: No. de Pago · Fecha de Pago · Saldo Inicial · Pago a Capital · Intereses del Período · I.V.A. de Interés · Saldo Final · Pago Total; "ESTA TABLA PODRÁ CAMBIAR POR… FALTA DE PAGO OPORTUNO, PAGOS ANTICIPADOS O CÁLCULO DEL I.V.A." — [HSBC-T]
- Scotiabank payroll: No. de Pago · Saldo Inicial · Amortización Capital · Intereses · Subtotal · I.V.A. Estimado · Seguros · Importe Pago · Saldo Final; row 0 for the opening. — [SCO-T]
- Santander: No. Pago · Pago Fijo · Amortización de capital · Intereses sin IVA · IVA de los Intereses · Pago Total · Saldo de Capital. — [SAN-T]
- Banco Azteca Credimax: # · Saldo Inicial Capital · Pago a Capital · Intereses · IVA de los Intereses · Pago · Saldo Final Capital; header shows CAT, rate "Sin IVA", payment and "Monto Total a Pagar". — [AZT-T]

**Banks** — [CDT-IC] art. 12, last paragraphs
- At contracting, banks must deliver "la tabla de amortización que incluya el saldo insoluto del principal, el número, periodicidad y cuantía de los pagos, así como las primas de los seguros, desglosando cada uno de los conceptos aplicables", in line with Banxico's rules.
- BBVA auto repeats this, and adds that the table "es informativo y no se considerará como parte del presente contrato". — [BBVA-AUTO-K] cl. Trigésima Quinta

**Statement content: general** — [CDT-IC] art. 33
- Entity identification.
- Client and account.
- Period.
- Movements (amount, date, currency, description).
- Fees charged, plus a box with total fees.
- Disputed charges.
- UNE and CONDUSEF notice.
- Taxes withheld.

**Statement content: credit operations other than cards** — [CDT-IC] art. 34
- I. amount or limit; opening balance and balance at cut;
- II. "El monto a pagar en el periodo, en su caso, desglosado en capital, intereses y cualquier otro cargo, así como el saldo insoluto de principal";
- III. "Tratándose de pagos anticipados parciales, la correspondiente reducción del monto de los pagos o del número de pagos pendientes";
- IV. the base on which ordinary and moratorium interest were calculated;
- V. due date, with the note that if it falls on a bank holiday "el pago podrá realizarse sin cargo adicional el siguiente día hábil bancario";
- VI. for term disbursements, "el número total de mensualidades, al número de pago que corresponda, así como al saldo insoluto de principal";
- VII. for home-guaranteed credits, the CAT for the rest of the term (if the client is current);
- VIII. cut or due date;
- IX. for mass-market products, a box with CAT, ordinary and moratorium rates, and "Intereses cargados en el periodo".

**Carátula (Annex 1)** — [CDT-IC]
- Product name and credit type.
- CAT "Sin IVA. Para fines informativos y de comparación".
- Annual ordinary and moratorium rate.
- Amount or credit line.
- "Monto total a pagar o mínimo a pagar".
- Term.
- Due date and cut date.
- "Comisiones relevantes" (Apertura, Anualidad, **Prepago**, **Pago tardío (mora)**, …).
- Warnings, insurance, statement delivery, UNE, RECA.
- BBVA's PPI and payroll carátulas follow this layout, including the warnings "Incumplir tus obligaciones te puede generar comisiones e intereses moratorios" and "Contratar créditos por arriba de tu capacidad de pago puede afectar tu historial crediticio". — [BBVA-PPI-C], [BBVA-NOM-C]

**Monto total a pagar: two different totals**
- **Carátula: without IVA.** Banxico defines it as the sum of all payments for principal, interest, fees, insurance and other costs, "considerando para tal efecto cada uno de los pagos B_k" of the CAT formula, which exclude IVA. It goes on the carátula. — [C21] §6 (unchanged in substance by [C14-2026] §6)
  - Banorte's registered carátula prints it explicitly: "MONTO TOTAL A PAGAR O MÍNIMO A PAGAR … $XXX, XXX.XX **Sin I.V.A.**" — [BNT-C]
  - CONDUSEF's fill-in guide only says "la cantidad estimada a pagar para liquidar el crédito incluyendo los accesorios (intereses, Comisiones, seguros y cualquier otro gasto a su cargo)"; its template prints "Sin IVA" under the CAT column. — [CDT-IC] Annex 1, note 5
- **Amortization table: with IVA.** The table's "monto total a pagar" is the sum of the per-period totals h), and h) includes d) "el IVA de los intereses". — [C16-2007] §3 IV; [CDT-ENR] art. 11 IV. Banamex marks its "Total a pagar durante el crédito" with the IVA-estimate asterisk. — [BMX-T]
- So the same contract shows two totals that differ by the IVA. No filled-in (real-number) carátula was obtained: RECA templates leave amounts blank.

**Remaining CAT for mortgages**
- When a mortgage lender must show the CAT for the rest of the term, it recomputes from the current balance, remaining term and remaining payments, ignoring payments already made. — [C21] §5.5

**Payoff** — [CDT-ENR] arts. 20–21; [BBVA-PPI-K]
- When the client pays the full balance, the entity must deliver or make available, within **10 business days** or at the next cut, the document showing "el fin de la relación contractual y la inexistencia de adeudos".
- It must report the account as closed with no debt to the credit bureaus.

**Clarifications**
- Clients may dispute statement items within 90 days of the cut date. — [LTOSF] art. 23; [BBVA-PPI-K]

**Statement delivery and what contracts promise to show** (RECA)
- Banorte payroll: statement every month, free, via online banking or branch, "dentro de los 10 (diez) días naturales siguientes a la Fecha de Corte"; if the credit has no movements, at least once every 6 months. After a prepayment, "En los estados de cuenta se informarán las nuevas condiciones del saldo insoluto o plazo restante". On full payoff, a statement "que hará las veces de finiquito". — [BNT-K] cl. 11, 25
- Banamex personal: monthly statement within 10 calendar days after the cut; first statement and carátula state the cut and due dates; the new amortization table is sent "en el Estado de Cuenta siguiente" after a prepayment; after acceleration, Banamex may stop issuing statements and the client asks for the balance at a branch. — [BMX-K] cl. Séptima, Décima
- HSBC: the statement shows "las nuevas condiciones de monto de sus mensualidades o el plazo restante" after a prepayment. — [HSBC-K] cl. Novena (contract URL in [lender_comparison.md](./lender_comparison.md))

### Inferences: Savy's dynamic amortization table

**Per-row columns.** Columns 1–11 mirror the regulated table. Columns 12–20 add actual-vs-plan tracking.

| # | Column | Notes |
|---|---|---|
| 1 | `period` (No. de pago) | "Pago 13 de 36" header, as statements show (art. 34 VI) |
| 2 | `dueDate` | Rolled to the next business day for lateness checks |
| 3 | `openingBalance` (saldo inicial) | |
| 4 | `principal` (abono a capital) | |
| 5 | `interest` (intereses ordinarios) | Actual days / 360 |
| 6 | `ivaInterest` | 0 for home mortgages |
| 7 | `fees` + `ivaFees` | Periodic admin fees, e.g., mortgages |
| 8 | `insurance` | Required premiums, if periodic |
| 9 | `rebate` | On-time-payment bonuses, if any |
| 10 | `totalDue` | Sum of 4–9 |
| 11 | `closingBalance` (saldo insoluto) | |
| 12 | `status` | SCHEDULED / PAID / PARTIAL / OVERDUE / PAID_IN_ADVANCE |
| 13 | `paidAmount`, `paidDate` | Actuals |
| 14 | `allocation` | How the payment was split: fees, moratorium, IVA, interest, principal |
| 15 | `moratoriumInterest` + IVA, `lateFee` + IVA | Actual penalties |
| 16 | `prepaymentApplied`, `prepaymentMode` | Shows the "reducción del monto o número de pagos" (art. 34 III) |

**Loan summary metrics**

| Metric | Formula |
|---|---|
| Saldo insoluto (today) | Current unpaid principal |
| Capital pagado | Σ principal paid (scheduled + prepayments) |
| % pagado | capitalPagado / originalPrincipal |
| Intereses pagados | Σ ordinary interest paid |
| IVA pagado | Σ IVA paid (interest, moratorium, fees) |
| Comisiones y seguros pagados | Σ fees + premiums |
| Penalizaciones pagadas | Σ moratorium + late fees (+IVA) |
| Total pagado | Σ everything paid |
| Costo del crédito a la fecha | totalPagado − capitalPagado |
| Pagos restantes / fecha estimada de liquidación | From the current (re-amortized) schedule |
| Total restante por pagar | Σ remaining `totalDue` (with IVA), plus a "sin IVA" variant to compare with the carátula |
| Costo total proyectado | totalPagado + totalRestante − originalPrincipal |
| Ahorro por pagos anticipados | Projected cost without prepayments − with prepayments (Example C: 7,932.21 or 15,305.34) |
| CAT del contrato / CAT remanente | Original CAT (user-entered or computed) and remaining-term CAT (C21 §5.5 method) |
| Próximo pago | Date, amount, and amount to be current if overdue |
| Atraso | Days late, overdue amount, accrued moratorium |
| Buró | Date a delinquency mark should drop (first delinquency + 72 months; see prepayments_and_late_payments.md) |

**Plan vs actual.** Keep the original schedule immutable as `planVersion = 1`. Every prepayment, restructure or rate reset creates a new plan version from that date. The UI shows the current version, and the history allows "what would I have paid".

### Worked example E (test fixture): summary after 12 on-time payments in Example A

Data from [interest_and_amortization.md](./interest_and_amortization.md) Example A.

| Metric | Value |
|---|---:|
| Pago | 12 de 36 |
| Saldo insoluto | 75,924.54 |
| Capital pagado | 24,075.46 |
| % pagado | 24.08% |
| Intereses pagados | 26,866.46 |
| IVA pagado | 4,298.63 |
| Total pagado | 55,240.55 |
| Costo del crédito a la fecha | 31,165.09 |

Derivations:
- Interest paid = 12 × 4,245.16 − 24,075.46 = 50,941.92 − 24,075.46 = 26,866.46.
- IVA paid = the sum of the 12 per-row rounded IVA values. That sum (4,298.63) matches 0.16 × 26,866.46 here, but the test should still sum per row rather than apply 0.16 to the total.

### Gaps

- **Resolved:** Banxico's table rules for banks are Circular 16/2007 §3 (same content as CONDUSEF art. 11).
- **Resolved:** carátula "monto total a pagar" is **without IVA** (Banxico C21 §6; Banorte carátula prints "Sin I.V.A."); the amortization-table total **includes** IVA on interest.
- **Partially resolved:** statement layout. Field list comes from CONDUSEF art. 34 and contract clauses; registered table templates give real column labels. **No sample or filled-in loan statement, and no bank "cómo leer tu estado de cuenta" guide for loans, was obtained**: bank product pages (Banorte, Santander) blocked automated access or timed out, search engines served bot challenges, and RECA filings for the loans checked do not attach a statement sample.
- Statement periodicity: contracts read deliver monthly statements within 10 days of the cut (Banorte, Banamex), even for payroll loans paid per pay cycle. No regulatory periodicity rule was checked.
