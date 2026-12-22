# Payments, Fees (Comisiones) and Cash Advances on Mexican Consumer Credit Cards (as of Dec 2026)

> Research notes. Mexico only. Prepared 2026-12-22.
>
> **Source access note.** `banxico.org.mx` returns HTTP 403 to automated clients, so Banxico circulars were read from Internet Archive copies of the official Banxico PDFs (`web.archive.org/web/2023id_/...`), snapshots dated 2021–2023. Each citation gives the original Banxico URL; the archived copy is at `https://web.archive.org/web/2023/<original URL>`. I could not check whether Banxico amended these circulars after the snapshot (2023–2026). See "Gaps".
>
> **Key primary sources used:**
> - **[C34]** Banxico Circular 34/2010, *Reglas de Tarjetas de Crédito*, TEXTO COMPILADO (DOF 12-Nov-2010, as amended by Circulars 43/2010, 10/2011, 13/2014, 9/2018, 13/2018; the text also cites 3/2018). https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7B0C55B906-6DB4-6B88-FED0-67987E9FB3CC%7D.pdf
> - **[C9-2018]** Banxico Circular 9/2018 (DOF 18-Jul-2018), amending C34 for foreign-currency charges. https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-34-2010/%7BC9EBEBD5-CA6F-9522-2341-8085137DBC84%7D.pdf
> - **[C13-2011]** Banxico Circular 13/2011, *Disposiciones para la determinación del pago mínimo para tarjetas de crédito*, TEXTO COMPILADO (DOF 3-Jun-2011, amended by 14/2014). https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-13-2011/%7BBA4CBC28-A468-16C9-6F17-9EA9D7B03318%7D.pdf
> - **[C22-2008]** Banxico Circular 22/2008, *Acreditación de pagos*, TEXTO COMPILADO (DOF 23-May-2008, amended by 3/2010). https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-22-2008/%7BF15C8A26-C92E-BE2B-9344-51EDAA3C9B68%7D.pdf
> - **[C22-2010]** Banxico Circular 22/2010, *Prohibiciones y límites al cobro de comisiones*, TEXTO COMPILADO (DOF 26-Jul-2010, amended by 1/2012, 5/2013, 16/2014, 8/2016, 2/2017, 24/2020). https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-22-2010/%7B0D531F59-1001-4D67-D7B4-D5854DD07A58%7D.pdf
> - **[LTOSF]** Ley para la Transparencia y Ordenamiento de los Servicios Financieros, last amended DOF 14-11-2025. https://www.diputados.gob.mx/LeyesBiblio/pdf/LTOSF.pdf
> - **[LIVA]** Ley del Impuesto al Valor Agregado, last amended DOF 12-11-2021. https://www.diputados.gob.mx/LeyesBiblio/pdf/LIVA.pdf
> - **[BBVA-K]** BBVA México, *Carátula + Contrato Tarjeta de Crédito BBVA + Anexo de Comisiones, Tarjeta Azul* (RECA 0305-999-042935/03-01122-0526). https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/tarjetas/TDC_Azul.pdf
> - **[BBVA-LF]** BBVA notice of late-fee increase, dated 3-Jul-2025, effective 1-Aug-2025. https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/tarjetas/Aviso_de_incremento_de_comision_penalizacion_por_pago_tardio_V010725.pdf
> - **[BBVA-CH]** BBVA notice of contract changes, effective 8-Aug-2026. https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/tarjetas/Aviso-cambios-en-contrato.pdf
> - **[NU-K]** Nu México, *Contrato Único de Tarjetas de Crédito Nu* (RECA 17455-999-044118/02-02363-0926). https://cdn.nubank.com.mx/mex/credito/contrato.pdf
> - **[NU-F]** Nu México, *Costos y Comisiones* (rates valid 8-Oct-2026 to 9-Feb-2027). https://cdn.nubank.com.mx/mex/costos-y-comisiones.pdf

---

## 0. Regulatory map (which rule applies to which issuer)

### Takeaway
Banks (instituciones de banca múltiple) and SOFOMs regulated through links to banks follow **Circular 34/2010** (card rules) and **Circular 22/2010** (fee limits). Non-bank issuers (unregulated SOFOMs, SOFIPOs, cooperatives, development banks) follow **Circular 13/2011**, which only covers the minimum payment and the "highest rate first" rule. **Circular 22/2008** (payment crediting) applies to banks, SOFOLs and regulated SOFOMs.

### Cited Findings
- C34 applies to "Emisora": instituciones de banca múltiple and SOFOMs reguladas linked to banks that issue credit cards (definition amended by Circular 13/2014). — [C34]
- C13/2011 applies to: unregulated SOFOMs, SOFOMs regulated through links to non-bank entities, SOFIPOs and sociedades financieras comunitarias (level IV), cooperativas de ahorro y préstamo (level IV), trustees of financing trusts, and development banks (amended by 14/2014). — [C13-2011]
- C22/2010 "Entidades Financieras" = instituciones de crédito and SOFOMs reguladas linked to banks. It covers "Crédito" including card credit lines below 900,000 UDIS documented in adhesion contracts. — [C22-2010]
- C22/2008 applies to instituciones de crédito, SOFOLs and SOFOMs reguladas. — [C22-2008]
- C34 replaced (abrogated) Circular 29/2008. — [C34], Transitoria Primera

### Inferences
- Nu (Nubank, S.A., Institución de Banca Múltiple) and Hey Banco (a bank) fall under C34/C22-2010, like BBVA, Banamex, Santander and Banorte. Fintech issuers organized as unregulated SOFOMs (e.g., Stori, Vexi, depending on their charter) would fall under C13/2011 for the minimum payment and highest-rate rule, but not under C34's other protections. Check each issuer's legal entity type.

### Gaps
- I could not reach banxico.org.mx directly, so I could not rule out amendments to C34, C22/2010 or C22/2008 published after the 2021–2023 snapshots.

---

## 1. Payment application order (prelación de pagos)

### Takeaway
Banxico does **not** set a full waterfall for card payments across IVA, interest, fees and principal; each issuer sets it in its contract. Banxico sets **one** binding rule: on a line with differentiated interest rates, **the part of a payment above the minimum payment must go first to the revolving balance with the highest rate** (C34 rule 4.3 for banks; C13/2011 rule 2.3 for non-banks; both in force since 22-Dec-2014). Issuer contracts then apply the payment to overdue amounts before current ones, and to IVA, fees and interest before principal.

### Cited Findings
- **Highest rate first (banks):** "if the payment made by the Titular during a payment period is greater than the minimum payment for that period and the credit line includes a differentiated interest-rate scheme, the Emisora must apply the excess over the minimum payment, first, to amortizing the unpaid balance of the revolving part with the highest rate." Rule 4.3, added by Circular 13/2014. — [C34]
- **Same rule for non-bank issuers:** rule 2.3, added by Circular 14/2014, in force 22-Dec-2014. — [C13-2011]
- C34 has no other rule on payment order. Its only related rule is 2.11: payments must be credited under Circular 22/2008. — [C34]
- **LTOSF Art. 18 Bis 2:** revolving card credits must agree a *single* maximum ordinary rate and, where applicable, a single maximum moratorium rate. Promotional rates are allowed only if lower than the maximum ordinary rate. This is why "differentiated rate" balances are promotional balances (balance transfers, cash promos, MCI) below the base rate. — [LTOSF]
- **BBVA contract, Clause Ninth f) "Prelación de pagos":** payments apply (a) first to the *saldo vencido* (overdue), then (b) to the *saldo vigente* (current). Within each, the order is **taxes → fees (comisiones) → interest → principal (capital)**. Exceptions: (i) if the client has a "cuenta especial (pagos fijos)" and pays more than the minimum, the excess goes to the fixed-payment balances; (ii) a credit balance (saldo a favor) is netted against the total of the fixed-payment balances the client acquires. — [BBVA-K]
- **BBVA, payments above the revolving balance:** "if the client makes a payment that may exceed the revolving balance, it will be applied to the preferential-rate promotion or to 'EFECTIVO INMEDIATO' with the highest agreed interest rate; or to the meses-sin-intereses promotion if neither exists" (not applicable to Tarjeta Crea or Start). — [BBVA-K]
- **BBVA, missed promo installments:** if the client fails to pay a promotion or fixed-payment installment, BBVA moves that promotion's unpaid balance into the general revolving balance and charges the rate that applies to it. — [BBVA-K]
- **Nu contract, clause I.2.10 "Prelación de pagos":** (i) IVA, if any; (ii) ordinary interest accrued; (iii) fees accrued; (iv) unpaid balance of monthly periods before the last one; (v) unpaid balance of the last monthly period. — [NU-K]
- **Nu, clause I.2.8 "Pago Anticipado":** payments made before the cut-off date count as prepayments and apply *exclusively* to the Saldo Insoluto (the client can ask for the amount through the app). — [NU-K]
- **No early acceleration of MSI/MCI:** if the minimum payment is missed, the issuer may not accelerate installments of meses-sin-intereses or meses-con-intereses promotions that are not yet due, until the loan is classified as past-due for accounting purposes under CNBV rules (without prejudice to LGTOC Art. 294). Rule 3.10. — [C34]

### Inferences
- Implementation model for a bank card:
  1. Credit the payment on its effective date (section 2).
  2. Up to the minimum payment: follow the issuer's contract waterfall. BBVA: overdue taxes → overdue fees → overdue interest → overdue principal → then the same order for current amounts. Nu: IVA → interest → fees → older principal → latest-period principal.
  3. Above the minimum payment: Banxico requires the highest-rate revolving bucket first. Promotional low-rate buckets and 0% MSI come last. BBVA's contract states this ordering explicitly (preferential/cash promo with the highest rate, then MSI).
- MSI installments are usually part of the minimum payment and the "pago para no generar intereses" (they are added to the period's required amount). The regulation does not state how a payment splits between the current MSI installment and revolving principal *within* the minimum. This is contract-specific.
- Since only the *excess over the minimum* is regulated, "highest rate first" does not govern the part of the payment that covers the minimum itself.

### Gaps
- I could not retrieve the contracts of Banamex, Santander, Banorte or Hey Banco: their sites block automated clients and no working search engine was available. Their waterfalls are unverified.
- No Banxico or CONDUSEF source was found that defines a mandatory order among IVA, interest and fees. The circulars reviewed do not regulate it. The CNBV/CONDUSEF *Disposiciones de transparencia* for adhesion contracts and statements (CONDUSEF) were not reviewed.

---

## 2. Payment crediting (acreditación de pagos): channels, timing, due dates on non-business days

### Takeaway
Under Circular 22/2008: cash credits the **same day**; SPEI or same-bank transfers credit the **same business day** the transfer is ordered; cheques from another bank credit the next business day if deposited before 16:00 (otherwise the second business day); domiciliación credits on the agreed date or on the due date. LTOSF Art. 18 Bis 4 requires statements to say that a due date falling on a **non-business day** can be paid on the next business day. A late fee is **prohibited** when the issuer failed to credit a payment on time.

### Cited Findings
- LTOSF Art. 16: institutions must accept cheques "salvo buen cobro" and fund transfers to pay principal, interest, fees and expenses. Transfers and cheques may come from third parties. — [LTOSF]
- C22/2008 §2: Entidades must accept cash, cheques salvo buen cobro, fund-transfer orders and interbank domiciliation. Domiciliation needs an authorization separate from the credit contract (amended 3/2010). Entidades may authorize third parties to receive payments and may set reception hours. — [C22-2008]
- C22/2008 §3, crediting dates:
  - 3.1 Cash: credited the same day it is received.
  - 3.2 Cheque at the lending bank: same bank → same day; another bank → no later than the next business day if paid before 16:00, or the second business day if after 16:00. Similar rules apply at SOFOL/SOFOM branches and their third-party agents.
  - 3.3 Domiciliation: on the date agreed with the debtor, or on the loan's due date.
  - 3.4 Transfers: SPEI, or debits and credits within the same bank → **same business day the transfer is ordered**. Through the Sistema de Transferencias Electrónicas (TEF) → no later than the next business day.
  — [C22-2008]
- C22/2008 "Días Hábiles": every day except Saturdays, Sundays and days on which banks must close under the CNBV's annual calendar published in the DOF. — [C22-2008]
- C34 rule 2.11: card payments must be credited under C22/2008. Rule 2.12: the issuer must allow domiciliation of the card payment to an account at *any* bank (Circular 3/2012, Title II, Ch. III) and must say so on its website. — [C34]
- **Non-business due dates:** LTOSF Art. 18 Bis 4 requires consumer-credit statements to state the due date and payment terms, "and that if the due date falls on a non-business day, payment may be made on the next business day." — [LTOSF]
- BBVA: due date = 20 calendar days after the cut-off; "when the payment date falls on a non-business banking day the payment may be made on the following business day, without any fee being charged." — [BBVA-K]
- Nu: "When the Due Date is a non-business day, your payment date moves to the immediately following Business Day without you falling into arrears, with no fee charged." — [NU-K]
- BBVA's crediting table copies C22/2008. Since 8-Aug-2026 it also accepts **debit cards of other institutions** as a payment method, "credited within the 48 business hours following the payment instruction," and clarifies acceptance of cheques salvo buen cobro. — [BBVA-K]; [BBVA-CH]
- Nu crediting clause I.2.13: cash → same day; another bank's cheque → next business day if before 16:00, otherwise second business day; domiciliation → agreed date or due date; **SPEI → "the same day or at the latest the following Business Day"**. — [NU-K]
- C22/2010 §4 h): no late-payment or non-payment fee "when, for reasons attributable to the Entidad, it did not credit a payment … under Circular 22/2008." §4 c): no fee for *receiving* periodic payments at the issuer's own branches, ATMs, transfers or domiciliation. §4 j): no fee for receiving payments of credits granted by *other* institutions (LTOSF Art. 4 Bis). §4 g): no fee for returned cheques received as payment. — [C22-2010]

### Inferences
- Model a payment's effective date by channel: `CASH | SPEI | SAME_BANK_TRANSFER → same day` (business day for transfers); `OTHER_BANK_CHEQUE → +1 or +2 business days by 16:00 cutoff`; `TEF → +1 business day`; `DOMICILIATION → agreed date or due date`; `OTHER_BANK_DEBIT_CARD (BBVA) → up to 48 business hours`.
- Due date to use for lateness: if the contractual due date is a non-business day, roll it forward to the next business day (CNBV calendar).
- Nu's own clause allows SPEI up to the next business day, which is looser than C22/2008's "same business day". This is a conflict between the contract text and the regulation. The regulation should prevail for a bank.
- Retail agents (OXXO, 7-Eleven, etc.) are "terceros autorizados" with their own reception hours (C22/2008 §2). C22/2008 sets no specific crediting date for them; it is contract/agent-specific.

### Gaps
- SPEI now runs 24/7, but C22/2008 refers to "the same business day the transfer is ordered." I found no Banxico text saying how a SPEI payment ordered on a Saturday or holiday is credited for card purposes (same calendar day versus next business day).
- No primary source found for crediting times at convenience stores or comisionistas, or for intraday cutoff hours other than the 16:00 cheque cutoff.

---

## 3. Overpayment / credit balance (saldo a favor)

### Takeaway
No Banxico rule on card overpayments was found. Contracts treat a saldo a favor as reducing future charges or installment balances, usually paying **0% interest**, and require a refund on contract termination.

### Cited Findings
- BBVA: a credit balance "will earn interest at an annual rate of up to 0.0%." A saldo a favor is netted against the total fixed-payment (pagos fijos) balances the client takes on. If BBVA terminates the contract, it refunds the credit balance through the agreed means. — [BBVA-K]
- Nu: on termination, Nu "will hand over any saldo a favor on the termination date" by transfer to a deposit account the client indicates. — [NU-K]
- C34 defines "Tarjeta de Crédito" as data that can start a charge *or a credit (abono)* from a refund related to that charge. Merchant refunds therefore land on the account as credits. — [C34]

### Inferences
- Practical model: a credit balance is a negative revolving balance. New charges consume it first. It does not earn interest. It must be refundable on request or termination.

### Gaps
- No primary source found on whether a client can demand a refund of a credit balance *while the contract is active*, or how quickly.

---

## 4. Late-payment fee (comisión por pago tardío / falta de pago) and moratorium interest

### Takeaway
A late fee may be charged when the minimum payment is not paid by the due date. It is **capped at the lower of the unpaid amount and the amount the issuer registered with Banxico**. It **cannot be charged in a period in which moratorium interest is charged**. It cannot be charged if the delay was the issuer's fault. IVA of 16% applies on top. BBVA's fee rose to **MXN 490 + IVA** on 1-Aug-2025 (Crea: 308 + IVA); Nu charges **MXN 400 + IVA**, for at most 3 consecutive periods.

### Cited Findings
- C22/2010 §4 d): no fee "for late payment of a Credit, non-payment or any equivalent concept, **when moratorium interest is charged during the same period**." — [C22-2010]
- C22/2010 §4 e): no fee for failure to pay a periodic payment "unless the fee does not exceed the **lower** of: i) the amount of that failure, and ii) the amount the institution determines and registers with Banco de México" (LTOSF Art. 6 procedure). — [C22-2010]
- C22/2010 §4 a): if a fee can be calculated with several options or formulas, only the **lowest** may be charged. — [C22-2010]
- C34 rule 2.6 d): charges for agreed interest and fees are allowed, but **collection-expense fees (gastos de cobranza) may not be charged more than once a month**. — [C34]
- C34 rule 3.11: moratorium interest may be charged on the *whole* outstanding balance only from the date the loan is past-due for accounting purposes (CNBV rules). Until then, moratorium interest may only be charged **on the amount of the unpaid minimum payments of each period**. — [C34]
- LTOSF Art. 18 Bis 2: a single maximum moratorium rate must be agreed, "where applicable". — [LTOSF]
- **BBVA:** carátula shows "Tasa moratoria: No aplica"; "Penalización por pago tardío: $490.00 + IVA"; the annex says it applies "each time the minimum payment is not covered by the due date." — [BBVA-K]
- BBVA notice of 3-Jul-2025: the late fee went from MXN 447 to **490** per event for Oro, Azul, Rayados, Platinum, Educación, IPN, Afinidad UNAM and Vive, and from 278 to **308** for Crea, effective 1-Aug-2025. Both amounts are registered in Banxico's Registro de Comisiones. The client may terminate within 30 days with no penalty. — [BBVA-LF]
- **Nu:** "La comisión por pago tardío es de $400 pesos + IVA por evento." — [NU-F]. The contract adds that it is charged each time the minimum is not paid by the due date, appears in the next period's balance, and "may be applied for a **maximum of three (3) consecutive periods**." — [NU-K]
- C34 rule 3.6: when a disputed charge was provisionally credited under rule 3.4, no moratorium interest or other accessories may be charged on that amount. — [C34]

### Inferences
- Implementation rule: `lateFee = min(registeredFee, unpaidMinimumAmount)`, charged **once per period** at most, only if no moratorium interest is charged that period, and only if the payment shortfall is not caused by the issuer's crediting delay; then add IVA 16%.
- Worked example (BBVA Azul): minimum MXN 1,500, client pays 0 → fee = min(490, 1,500) = 490; IVA 78.40; total **568.40**. If the client paid 1,200 (shortfall 300) → fee = min(490, 300) = **300 + IVA 48 = 348**. This follows the C22/2010 §4 e) cap; whether BBVA's systems apply the cap this way was not verified.
- Nu worked example: 400 + 64 IVA = **464** per missed period, for at most 3 consecutive periods.
- Because most bank cards set moratorium = "no aplica" (BBVA), the late fee replaces moratorium interest in practice.

### Gaps
- Current registered late-fee amounts for Banamex, Santander, Banorte and Hey Banco were not retrieved (Banxico's Registro de Comisiones is blocked to automated clients).
- C22/2010 §4 e) does not say whether "the amount of that failure" means the unpaid minimum or the unpaid shortfall. Both readings are possible.

---

## 5. Annual fee (anualidad / "administración de tarjeta")

### Takeaway
The annual fee is contractual and must be registered with Banxico. It is charged once a year plus IVA. A "no-use" fee cannot be charged in a year in which an annual fee is charged. Unused prepaid fees must be refunded pro-rata on cancellation if more than 30 days remain.

### Cited Findings
- BBVA Azul: "Administración de tarjeta del titular: $748.00 + IVA", periodicity "aplica cada año". — [BBVA-K]
- Nu: "Anualidad $0". — [NU-F]
- C22/2010 §4 f): no fee "for not using the credit card during a calendar year to draw on the credit line, if an annual fee or equivalent is charged in that same period." — [C22-2010]
- C22/2010 §4 b): no fee for cancelling one or more cards under a credit-line contract, or for rescinding the contract. — [C22-2010]
- C22/2010 §8.1 (added by Circular 8/2016): when fees are charged **in advance** for set periods and the client terminates the contract, the issuer must refund the remaining portion = (days from the termination date, excluding it, to the end of the period, including that day) ÷ (total days in the period, including the first and last day) × fee charged. **No refund is required if the remaining days are ≤ 30.** — [C22-2010]
- C22/2010 §4 l): **no fees at all** on basic credit cards (tarjetas de crédito básicas) issued under Art. 48 Bis 2 of the Ley de Instituciones de Crédito. — [C22-2010]
- IVA at 16% applies to fees (general rate, LIVA Art. 1). Card fees are *not* treated as interest for IVA purposes (LIVA Art. 18-A, 2nd paragraph). — [LIVA]

### Inferences
- Worked example: BBVA Azul annual fee 748 + 16% IVA (119.68) = **867.68**. If the client cancels with 200 of 365 days remaining, the refund is 200/365 × 748 ≈ **409.86** (plus the proportional IVA, by inference). With ≤30 days remaining, no refund.

### Gaps
- Exact charging date (card-opening anniversary versus a fixed statement month), additional-card annual fees, and waiver rules (spend thresholds) were not found in BBVA's carátula. The BBVA annex lists only "titular" administration and replacement for additional cards. Waivers are marketing terms, not regulation.

---

## 6. Cash advances (disposición de efectivo)

### Takeaway
Cash withdrawals are allowed if agreed (branch, ATMs, merchants, banking agents). They carry a per-event % fee plus IVA (BBVA Azul: **7.0% + IVA**). They accrue **interest from the transaction date with no grace period**, even if the statement balance is paid in full. Nu charges **$0** for ATM withdrawals.

### Cited Findings
- C34 rule 2.5: if agreed, cardholders may withdraw cash at the issuer's branch windows, ATMs, merchants that offer it, and banking agents. Rule 2.1: the issuer pays for goods, services and cash provided to cardholders. Rule 2.6: the issuer must charge the account for cash withdrawals. — [C34]
- **BBVA fees:** cash disposition at ATM, branch, foreign ATM, or other banks' ATMs: **7.0% of the amount + IVA**, per event. Balance transfer through online banking: 7.0% + IVA. — [BBVA-K]
- **BBVA no grace on cash:** if the client pays the full "SALDO NUEVO" by the due date, BBVA charges no interest "**except interest caused by cash dispositions** or installment dispositions, which is calculated on the daily unpaid balance of the dispositions **from the transaction's posting date until the full repayment** of the disposition." — [BBVA-K]
- **BBVA rate:** carátula shows "TIIEF más 52 puntos porcentuales para compras y TIIEF más 52 puntos porcentuales para disposiciones" (variable). The same margin applies to purchases and cash. — [BBVA-K]
- BBVA may limit cash amounts based on credit behavior. The daily ATM cash limit is adjustable up to 1,500 UDI. — [BBVA-K]
- Nu: "Retiro de efectivo en cajeros automáticos $0". — [NU-F]
- C22/2010 §7.2: ATM screens must show the fee before the transaction. For a credit disposition the text reads: "Por uso de la línea de crédito pagará una comisión de: ____ pesos, IVA incluido, a la Emisora de su tarjeta" or "Por disposición del crédito pagará una comisión de: ____ pesos, IVA incluido, a la institución otorgante del crédito." The ATM operator's fee is charged separately. — [C22-2010]
- C22/2010 §6: fees through comisionistas may not be set as a function of the amount. — [C22-2010]
- LIVA Art. 18-A: fees for cash disposition are **not** part of interest for IVA. They are a separately taxed service at 16%. — [LIVA]
- LTOSF Art. 18 Bis 6: interest may be charged only on daily unpaid balances within the statement's interest-calculation period. — [LTOSF]

### Inferences
- Worked example (BBVA Azul): withdraw MXN 5,000 → fee 350 + IVA 56 = **406**, charged immediately. Interest: 5,000 × (annual rate / day-count basis) × days outstanding, from the withdrawal date, on the daily unpaid balance, plus IVA on interest. Nu uses 360; BBVA's interest day-count basis was not confirmed. A cash-specific repayment within the period reduces the daily balance from that payment's crediting date, which lowers interest proportionally.
- Since "highest rate first" applies only to the excess over the minimum and BBVA's cash and purchase margins are the same, it is unclear which bucket a BBVA excess payment reduces first (cash versus purchases). Because cash accrues interest from day one, allocating the excess to cash minimizes interest. This is not a documented rule.
- The ATM operator's fee (other banks' ATMs) is additional to the issuer's % disposition fee (BBVA annex note).

### Gaps
- No primary source found for Banamex, Santander, Banorte or Hey Banco cash fees and rates.
- No regulation found that requires repayments to go to cash balances first.

---

## 7. Over-limit (sobregiro)

### Takeaway
**Over-limit fees are prohibited by law** for revolving card credit (LTOSF Art. 18 Bis 8; C22/2010 §4 k)). Credit-limit increases require the client's express acceptance. Contracts say operations may not exceed the available line, and BBVA lists over-limit as a reason to block the card.

### Cited Findings
- LTOSF Art. 18 Bis 8: "Charging any fee for overdraft or attempted overdraft on revolving credits associated with a card … is prohibited" (added DOF 25-06-2009). — [LTOSF]
- C22/2010 §4 k): same prohibition, citing LTOSF Art. 18 Bis 8. — [C22-2010]
- LTOSF Art. 18 Bis 1: issuers may raise the limit only for clients with a good payment record, through an offer the client must accept expressly (verbally, in writing or electronically). New cards may be issued only on request. — [LTOSF]
- BBVA: digital operations "may not exceed the available credit line." BBVA may block the card "por sobregiro en el límite de crédito." — [BBVA-K]
- C34 rule 2.6: a cardholder may set maximum amounts per transaction or restrict to domestic use. Issuers may block operations only on a risk-analysis basis. — [C34]

### Inferences
- Software model: available credit = limit − (revolving + installment balances + pending authorizations). Over-limit balances can still arise from interest, fees or offline or post-authorized charges, but no over-limit fee may be added. The minimum payment caps at the revolving balance (C34 4.1).

### Gaps
- No primary source on whether interest or fees that push the balance over the limit are treated differently (e.g., whether the excess counts in the minimum payment).

---

## 8. Other fees: allowed versus prohibited (C22/2010 and C34)

### Takeaway
For card credit, Banxico prohibits fees for: cancelling the card or contract; receiving payments (own channels or other institutions' credits); late fees when moratorium interest is charged or when the issuer failed to credit; non-use when an annual fee is charged; returned cheques used for payment; over-limit; any fee on basic cards; resolving valid disputes; and cancelling recurring charges. Fees are allowed if registered (annual fee, card replacement, cash disposition, MSI-contract fees, collection expenses at most once a month).

### Cited Findings
- C22/2010 §4 a)–l) (credit operations): lowest-formula rule (a); no cancellation fee (b); no fee for receiving periodic payments at own branches, ATMs, transfers or domiciliation (c); no late fee alongside moratorium interest (d); late-fee cap (e); no non-use fee if an annual fee is charged (f); no fee for returned cheques (g); no late fee if the issuer failed to credit (h); no fee for receiving payments of other entities' credits (j); no over-limit fee (k); no fees on basic cards (l). — [C22-2010]
- C34 rule 5.44: no fee for handling and resolving **valid (procedentes)** objections to recurring charges, nor for cancelling recurring charges. Cancellation takes effect within 3 business days. — [C34]
- C34 Annex 3 (recurring-charge objection form): "the objection will have no cost when resolved in my favor … if resolved against me and the issuer intends to charge for the process, the charge may not exceed: $___." This implicitly allows a disclosed fee for **groundless disputes (aclaración improcedente)** of recurring charges. — [C34]
- C34 rule 2.6 d): collection-expense fees at most once a month. — [C34]
- C34 rule 3.3: the issuer may not require anything beyond the notice to process theft/loss reports or unrecognized-charge claims. Rule 3.4: it must provisionally credit disputed charges by the 2nd business day (within 48 h before the theft report, or within 90 days for unrecognized charges), unless it proves 2-factor authentication. — [C34]
- C34 rule 3.6: if the issuer later recovers a provisionally credited amount, it may charge interest at no more than the card's rate for at most 2 business days after the credit, and **no moratorium interest or accessories**. — [C34]
- Fees currently charged by BBVA Azul: card replacement (theft/loss) for the titular or an additional card **$192 + IVA**; MSI enrollment fees "Contratación de beneficios" **3 MSI 5.5% + IVA**, **6 MSI 7.0% + IVA** of the amount. — [BBVA-K]
- Nu: card replacement $0; collection expenses $0; foreign use $0. "Comisión por Diferir Compras" (deferring purchases into installments): 3 months 19.00%, 6 months 27.00%, 9 months 36.00%, 12 months 44.00% of the transaction amount. — [NU-F]
- C22/2010 §3 prohibits, for **deposit accounts**, fees for balance inquiries and cash withdrawals at the bank's own ATMs/branches (with conditions), and fees for not using debit cards on level-1 accounts. These are deposit-account rules, not card-credit rules. — [C22-2010]
- LTOSF Art. 18 Bis 5: optional insurance sold with the card must be expressly accepted, with its cost stated; cancelling the insurance does not cancel the contract. — [LTOSF]

### Inferences
- Model fees as `{ code, amount | pct, base, periodicity: EVENT | YEAR | MONTH, ivaApplies: true }`, with validators enforcing: no late fee when moratorium is charged that period; max one collection fee per month; no over-limit fee; no cancellation fee; no non-use fee in a year with an annual fee.

### Gaps
- Banxico's public "Registro de Comisiones" (comparison tables by issuer) could not be accessed (403), so the registered amounts for "aclaración improcedente", balance-inquiry or statement-reprint fees on cards for Banamex, Santander, Banorte and Hey Banco are unverified.
- No explicit Banxico prohibition of a *balance-inquiry* fee on credit cards was found. The balance-inquiry prohibition found applies to deposit accounts.

---

## 9. Foreign-currency purchases and cash: conversion rules

### Takeaway
Foreign-currency charges must post **in pesos**. For USD, the peso charge may not exceed **USD amount × FIX × 1.005**, using the latest FIX published on Banxico's website at the time the issuer **authorizes** the operation. For two-step operations (preliminary authorization, then final charge) it is the latest FIX at the time the issuer must **settle** the final amount. Other currencies are first converted to USD using an authorized price vendor's rate, then to MXN with the same FIX × 1.005 cap. This regime dates from Circular 9/2018 (DOF 18-Jul-2018).

### Cited Findings
- C34 rule 2.10 (amended 13/2014 and 9/2018): charges for payments or cash in foreign currency "must be recorded in the Account, invariably, in national currency." — [C34]
- C34 rule 2.10 Bis (added by 9/2018): for USD, the peso amount "may not exceed the product of (a) the amount in that foreign currency and (b) **1.005 × the applicable exchange rate**." The applicable rate is Banxico's **FIX** (Circular 3/2012, Title III, Ch. V), as last available on Banxico's website when the issuer (i) authorized the payment or withdrawal, or (ii) must settle with the acquirer, clearing house or receiver, for operations where the cardholder first authorized a preliminary charge and later a final charge updating the amount. — [C34]; [C9-2018]
- For non-USD currencies: convert to USD at the latest rate published by a CNBV-authorized price vendor (proveedor de precios) at moment (i) or (ii), then to MXN as above. If the issuer's vendor does not publish that currency, the issuer may use a market rate from any unrelated company and must keep a record of the source. Issuers may ask Banxico to authorize a different moment or source, with evidence and customer disclosure. — [C34]
- BBVA contract: foreign-currency purchases post in MXN "at the exchange rate at the moment BBVA authorized the purchase." USD: ≤ amount × 1.005 × the latest rate published by Banxico at authorization. Other currencies: via the contracted price vendor to USD, then the USD rule. — [BBVA-K]
- BBVA statements must separate foreign from domestic purchases or withdrawals and show the original-currency amount and its peso equivalent for each charge. — [BBVA-K]
- Nu: "Uso en el extranjero $0" (no foreign-use fee). — [NU-F]

### Inferences
- Worked example: purchase USD 100.00; latest FIX at authorization 18.5000 → maximum MXN charge = 100 × 18.5000 × 1.005 = **1,859.25** (the markup cap is 0.5%, about MXN 9.25 here).
- EUR example: EUR 50 at vendor EUR/USD 1.0800 → USD 54.00 → MXN ≤ 54.00 × FIX × 1.005.
- Because the 1.005 factor is a cap on the exchange operation, a separate "foreign transaction fee" on top would not fit 2.10 Bis. Nu charges $0. Whether other banks register an additional "uso en el extranjero" fee was not verified.
- For software, store `originalAmount`, `originalCurrency`, `fxRateUsed`, `fxTimestamp` (authorization or settlement), and the MXN charged. Validate MXN ≤ cap.

### Gaps
- Whether any bank holds a Banxico authorization under 2.10 Bis to use a different rate or moment was not found.
- Whether foreign-ATM cash also attracts the cash-disposition % fee on top of the FX rule: BBVA lists "cajero automático del extranjero 7.0% + IVA" ([BBVA-K]), so yes for BBVA. Other issuers were not verified.

---

## 10. Minimum payment (context for payment rules)

### Takeaway
Minimum = max(1.5% of the revolving unpaid balance at cut-off excluding the period's interest and IVA **plus** that interest and IVA; 1.25% of the credit limit), capped at the revolving balance. Issuers may set a higher minimum. Phase-in finished on 4-Jan-2013.

### Cited Findings
- C34 rule 4.1: minimum payment = the larger of (a) 1.5% of the revolving unpaid balance at cut-off (excluding the period's interest and IVA) plus that interest and IVA, and (b) 1.25% of the credit limit. If this exceeds the revolving unpaid balance, the issuer charges that balance. Rule 4.2: issuers may set a higher minimum. — [C34]
- Phase-in (Transitoria Segunda, amended 43/2010 and 10/2011): the percentage in (a) was 0.5% from 3-Jan-2011 to 3-Jan-2012, 1.0% until 3-Jan-2013, and 1.5% from 4-Jan-2013. The 1.25% in (b) has applied since 4-Jan-2013. — [C34]
- The same formula applies to non-bank issuers under C13/2011 rule 2.1. — [C13-2011]
- BBVA: same formula. BBVA may set a higher minimum, but not above **20% of the credit limit** (changeable with notice); the minimum includes the monthly payment of special promotions. — [BBVA-K]
- Nu: same formula. — [NU-K]
- LTOSF Art. 18 Bis 7: Banxico sets minimums to avoid negative amortization and to have debts repaid in a reasonable time. Art. 18 Bis 4: statements must show how long full repayment would take if only the minimum were paid. — [LTOSF]

### Inferences
- Worked example: limit 50,000; revolving balance at cut-off excluding interest = 20,000; period interest 800; IVA on interest 128. (a) = 300 + 928 = 1,228; (b) = 625 → minimum **1,228**.

---

## 11. IVA on interest and fees

### Takeaway
Credit-card interest is **not** IVA-exempt. By statute, IVA on interest from bank credits and card credit lines is computed on the **real** (inflation-adjusted) value of the interest, while fees (including cash-disposition fees) are taxed at 16% on the full amount. Contracts and statements commonly describe IVA as applying to "the interest". The real-versus-nominal computation used in practice was not verified.

### Cited Findings
- LIVA Art. 1: tax rate 16% on the values the law defines. — [LIVA]
- LIVA Art. 15 X b): the interest exemption "will not apply to credits granted through credit cards." — [LIVA]
- LIVA Art. 18-A: for credits from financial-system institutions and for credit lines drawn with cards, the taxable value is "**el valor real de los intereses devengados**". Real rate = period rate − period inflation (UDI-based). No IVA is due if the rate ≤ inflation. Fees for cash disposition and other concepts, and conventional penalties (except moratorium interest), are **not** part of the interest. — [LIVA]
- C34 rule 4.1 and the BBVA and Nu contracts refer to "intereses y el IVA" in the minimum payment. Nu: "the interest … will cause IVA" and computes interest as the average daily unpaid balance × annual rate × days ÷ 360. BBVA computes interest on the daily unpaid balance. A 360-day basis was confirmed in BBVA's text only for credit-balance yields. — [C34]; [BBVA-K]; [NU-K]

### Inferences
- If the issuer applies Art. 18-A, then IVA ≈ 16% × (nominal interest − balance × monthly inflation), which is slightly less than 16% of nominal interest. Savy should store the IVA amount reported on the statement rather than recompute it, or offer a configurable "IVA on nominal interest" approximation.

### Gaps
- No issuer document or SAT/RMF rule found that confirms whether banks compute card-interest IVA on real or nominal interest in practice. This conflicts with the common "16% of interest" simplification.

---

## Overall gaps and caveats (summary)
- Banamex, Santander, Banorte and Hey Banco contracts, carátulas and fee schedules were **not** retrieved (sites block automated access; no search engine was usable). Their payment waterfalls, late fees, annual fees and cash-advance terms are unverified.
- Banxico's online "Registro de Comisiones" and the CONDUSEF and Buró de Entidades Financieras sites were not accessed.
- The circular texts come from 2021–2023 archive snapshots of official Banxico PDFs. Amendments published between 2023 and 2026 may exist and were not checked.
- No source was found for: SPEI weekend crediting, convenience-store crediting times, saldo-a-favor refunds during the life of the contract, or the real-versus-nominal IVA basis used in practice.
