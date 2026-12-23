# MSCI: IVA placement and rate convention (Mexico) — as of 22 Dec 2026

Question: for Mexican credit-card installment plans with interest (MSCI: "meses con intereses", "pagos fijos", "compras diferidas", "plan de pagos fijos", "meses con tasa preferencial"):

1. Is the 16% IVA on interest **inside** the fixed monthly installment, or **added on top** each period?
2. Is the fixed installment computed with the French method (saldos insolutos) at monthly rate = annual / 12, or another convention?

## Verdict

| Question | Answer | Confidence | Decisive evidence |
|---|---|---|---|
| (1) IVA placement | **On top.** The fixed mensualidad = capital + interest. IVA = 16% × that period's interest, charged on top. The total cash paid per period therefore falls slightly each month. | **High** for Banamex (stated in the FAQ and in calculator code). **Medium** as a market-wide default. Consistent with the CONDUSEF statement template and LIVA Art. 17. | Banamex Pagos Fijos FAQ: "El pago mensual incluye capital e intereses, **no incluye IVA**." The calculator JS computes `pagoConIva = capital + intereses + iva` per row, with `iva = intereses × 16%`. |
| (2) Rate convention | **French annuity on saldos insolutos, monthly rate = annual rate / 12.** Interest per row = opening balance × annual/12. | **High** for Banamex's published simulator. **Medium** for real statements: CONDUSEF says statement interest is disclosed as annual/360 × days, and Banamex labels its simulator "aproximado". | Banamex calculator code: `r = tasa/100/12; pago = monto·r·(1+r)^n / ((1+r)^n − 1)`. |

Recommended Savy model: store `annualRate`, `months`, `principal`. Compute `installment = French(principal, annualRate/12, months)` (IVA excluded). Per period: `interest = balance × annualRate/12`, `iva = 0.16 × interest`, `amountDue = installment + iva`. Let the user override the installment, interest and IVA with statement figures. The statement remains the source of truth (see the gaps below).

---

## Evidence

### E1. Banamex "Pagos Fijos Banamex®" (defer purchases or balance at a fixed preferential rate). **Primary, decisive.**

- URL: https://www.banamex.com/personas/tarjetas-de-credito/pagos-fijos-difiere-tus-compras (fetched 22 Dec 2026; page legend: CAT calculated 27 Jul 2026, valid to 27 Jan 2027).
- FAQ "¿Cómo van a quedar las mensualidades?":
  > "El pago que deberás realizar depende del plazo que elijas y la tasa de interés anual fija preferencial que te corresponda. **El pago mensual incluye capital e intereses, no incluye IVA.**"
- Calculator output fields: "Pagarías: -- al mes | Número de meses | Cantidad a diferir | CAT sin IVA | Tasa de interés anual fija | Intereses | IVA (16%) | Total a pagar". The component carries `data-iva="16"`.
- Disclaimer: "La presente calculadora y tabla de amortización, solo son un ejercicio de carácter informativo, el monto que te mostramos es aproximado. Previo a que aceptes la oferta conocerás las cantidades reales."
- Terms g): "El pago mínimo del corte respectivo incluirá el 1.5% … del capital propio de la mensualidad … el margen restante del total de esa mensualidad devengará intereses a la tasa ordinaria aplicable. Para evitar devengar tales intereses, el cliente deberá liquidar la cantidad indicada en su estado de cuenta como 'Pago Mínimo + Mensualidades/Pagos Fijos'."
- FAQ: "La mensualidad de tus Pagos Fijos Banamex® estará incluida en el rubro 'Pago mínimo requerido'." Terms 9 to 48 months; amounts $2,000 to $500,000.
- **Implication:** an explicit issuer statement that IVA is outside the fixed mensualidad.

### E2. Banamex amortization table page. **Primary, decisive.**

- URL: https://www.banamex.com/personas/tarjetas-de-credito/pagos-fijos-difiere-tus-compras/tabla-de-amortizacion (fetched 22 Dec 2026).
- Column headers, verbatim: **"Mes | Saldo inicial | Pago a capital | Intereses | IVA | Pago mensual | Pago con IVA | Saldo final"**. The summary shows "Pago mensual, Cantidad, Plazo, Total a pagar, Tasa anual fija, CAT sin IVA, Intereses, IVA".
- **Implication:** "Pago mensual" (fixed) and "Pago con IVA" (varies) are separate columns. IVA is per row and on top.

### E3. Banamex calculator source code. **Primary, decisive for both questions.**

- File: `https://www.banamex.com/etc.clientlibs/banamex/clientlibs/clientlib-site.min.ACSHASH58904c595d9559fc16d75470e6f59ae3.js`, module `bnmx-calculadora-pagos` (`data-js-version="3"`), fetched 22 Dec 2026. Excerpt (minified, de-obfuscated names in comments):

  ```js
  // summary
  r = e.tasa/100/12;                       // monthly rate = annual / 12
  i = Math.pow(1+r, o);                    // o = months
  s = r>0 ? n*(r*i)/(i-1) : n/o;           // pago (French annuity), IVA excluded
  c = s*o - n;                             // total interest
  l = c*(t/100);                           // IVA = 16% of total interest
  total = n + c + l;
  cat = 100*(Math.pow(1+r,12)-1);          // CAT = effective annual rate from r
  // rows
  for (r=1; r<=meses; r++) {
    i = n*a;                               // interest = opening balance * annual/12
    s = (r===meses) ? n : pago - i;        // capital
    c = i*(t/100);                         // IVA = 16% of row interest
    push({saldoInicial:n, capital:s, intereses:i, iva:c,
          pago:s+i, pagoConIva:s+i+c, saldoFinal: ...});
    n -= s;
  }
  ```

- **Implication:** French on saldos insolutos at annual/12. A constant `pago` (capital + interest). IVA on each period's interest, added on top (`pagoConIva`). In this simulator IVA is 16% of nominal interest, not the LIVA Art. 18-A "real interest" base. The CAT shown (no IVA) is `(1+r)^12 − 1`.

### E4. CONDUSEF standardized credit-card statement template. **Primary regulatory; consistent with E1–E3, not decisive alone.**

- URL: https://nuevoestadodecuentadetdc.condusef.gob.mx/pdf/Estado%20de%20Cuenta%20Universal.pdf (already cited in `installment_plans.md`).
- The MSCI table columns are: fecha, descripción, monto original, saldo pendiente, **intereses del periodo, IVA de intereses del periodo, pago requerido**, núm. de pago, tasa de interés aplicable.
- Note 13: "El pago requerido de compras o cargos a meses con intereses ya incluye los intereses pactados al momento de la compra a la tasa de interés acordada." It mentions interest only, not IVA.
- Note 7: "Cargos compras a meses (capital)… Es el monto exigible de la mensualidad destinado a amortizar el capital de: … las compras o cargos diferidos a meses con intereses…". Note 9: "Intereses" "Incluye los intereses ordinarios y moratorios … así como de compras y cargos a meses con intereses." The summary adds a separate line "f) IVA de intereses y comisiones".
- Note 12: period interest is disclosed at the annual rate / 360 × days of the period. This explicitly includes "de cargos y compras diferidas a meses".
- **Implication:** the statement breaks MSCI into capital, interest and IVA, and reports IVA per period. "Pago requerido" is described as including interest, with no mention of IVA. This matches the Banamex model: fixed payment = capital + interest, IVA billed alongside. Inference only: the template does not say whether "pago requerido" includes IVA.

### E5. Ley del IVA. **Primary statute; supports per-period IVA.**

- URL: https://www.diputados.gob.mx/LeyesBiblio/pdf/LIVA.pdf (last reform DOF 12-11-2021; fetched 22 Dec 2026).
- Art. 17: "…se tendrá obligación de pagar el impuesto en el momento en el que se cobren efectivamente las contraprestaciones…, **salvo tratándose de los intereses a que se refiere el artículo 18-A de esta Ley, en cuyo caso se deberá pagar el impuesto conforme éstos se devenguen.**"
- Art. 18-A: the taxable base is "el valor real de los intereses devengados" for credits from financial-system institutions and for card credit lines. Real rate = period rate − period inflation (UDI). Commissions are not interest.
- **Implication:** IVA on card interest accrues as interest accrues, period by period. That fits IVA as a per-period charge on top of the installment rather than a figure baked in up front. Real statement IVA can be slightly below 16% of nominal interest because of the real-interest base.

### E6. Nu México contract. **Primary; consistent, not decisive.**

- URL: https://cdn.nubank.com.mx/mex/credito/contrato.pdf (RECA 17455-999-044118/02-02363-0926), clause I.2.4:
  > "…al realizar compras a meses, estás consciente que el importe total del precio de la compra más el importe correspondiente a los intereses e IVA se cargarán al Límite de Crédito y que el importe correspondiente a cada plazo se liberará para su pago respectivo en las Fechas de Corte."
- Nu's current post-purchase deferral ("Comisión por Diferir Compra") is a one-time commission, not interest. Rates: 3 months 19%, 6 months 27%, 9 months 36%, 12 months 44% of the transaction ([costos y comisiones](https://cdn.nubank.com.mx/mex/costos-y-comisiones.pdf), valid 8 Oct 2026 to 9 Feb 2027).
- **Implication:** for Nu's interest-bearing "compras a meses", total scheduled interest + IVA are known at origination and blocked on the line. This is compatible with either IVA placement. It shows only that IVA is part of the plan's total cost.

### E7. BBVA contract (Tarjeta Azul). **Primary; supports saldo insoluto, silent on IVA placement.**

- URL: https://www.bbva.mx/content/dam/public-web/mexico/documents/personas/tarjetas/TDC_Azul.pdf, clause Novena 2:
  > "…con excepción de los intereses que se causen por disposiciones en efectivo o de las disposiciones a pagar en parcialidades, mismos que se calcularán con base en el saldo diario insoluto de disposiciones… Los intereses por disposiciones efectuadas mediante compras que se realicen bajo promociones especiales se calcularán con base en el **saldo promedio promocional o en el saldo insoluto promocional**, según la promoción de que se trate."
- Clause Vigésima Séptima "Esquemas de pagos fijos": "el saldo deudor más sus intereses, podrá ser pagado total o parcialmente… bajo las condiciones específicas de pago que se indiquen en la oferta".
- **Implication:** BBVA installment interest accrues on the outstanding (insoluto) balance, which is consistent with French amortization. The contract is silent on IVA placement and on the exact rate divisor. The BBVA "Difiere tus compras" page (https://www.bbva.mx/personas/productos/tarjetas-de-credito/difiere-tus-compras-a-meses.html) has no worked example: 3/6 months carry a one-time commission, 9/12/18 months a lower rate.

## Inferences (with math)

Illustration of the Banamex algorithm (E3): P = $12,000, annual rate 24%, 6 months. r = 0.24/12 = 0.02.

- Installment = 12,000 × 0.02 × 1.02^6 / (1.02^6 − 1) = **$2,142.31** (capital + interest, IVA excluded).
- Total interest = 6 × 2,142.31 − 12,000 = $853.86. IVA = 0.16 × 853.86 = $136.62. "Total a pagar" = $12,990.48. CAT sin IVA = 1.02^12 − 1 = 26.8%.

| Mes | Saldo inicial | Capital | Intereses | IVA | Pago mensual | Pago con IVA |
|---|---|---|---|---|---|---|
| 1 | 12,000.00 | 1,902.31 | 240.00 | 38.40 | 2,142.31 | 2,180.71 |
| 2 | 10,097.69 | 1,940.36 | 201.95 | 32.31 | 2,142.31 | 2,174.62 |
| 3 | 8,157.33 | 1,979.16 | 163.15 | 26.10 | 2,142.31 | 2,168.41 |
| 4 | 6,178.17 | 2,018.75 | 123.56 | 19.77 | 2,142.31 | 2,162.08 |
| 5 | 4,159.42 | 2,059.12 | 83.19 | 13.31 | 2,142.31 | 2,155.62 |
| 6 | 2,100.30 | 2,100.30 | 42.01 | 6.72 | 2,142.31 | 2,149.03 |

The alternative "IVA inside" model would be a French schedule at r × 1.16 = 2.32%, giving a constant $2,165.50 (see `installment_plans.md` Variant B). The Banamex code does not do this.

- **Market generalization (medium confidence):** Banamex is the only issuer with an explicit public statement. The CONDUSEF template, which every bank must use, separates per-plan interest and IVA and defines "pago requerido" by reference to interest only. LIVA Art. 17 makes IVA on card interest accrue per period. Together these make "IVA on top" the expected norm for bank-issued MSCI. Some issuers may still quote an "IVA incluido" mensualidad in marketing; none was found.
- **Statement vs simulator day count:** CONDUSEF requires statement interest to be disclosed as annual/360 × days. A real MSCI plan with constant "pago requerido" is internally amortized at annual/12. The disclosed "intereses del periodo" may then differ by cents from balance × annual/12, or the issuer may amortize on the actual day count and true-up the last payment. Not verified with a real statement.

## Gaps

- No real Banamex or other-issuer statement was retrieved to confirm that the billed IVA per MSCI row equals 16% × nominal interest (simulator) or 16% × real interest (LIVA 18-A).
- No equivalent explicit statement was found for BBVA, Santander, Banorte, HSBC, Hey Banco, Liverpool, Coppel, Mercado Pago, Stori or Klar. The Santander sitemap returned 403. Internet Archive CDX was offline. Bing/DDG search was bot-limited or irrelevant.
- Whether issuers use 30/360 (annual/12) or actual/360 for the internal schedule on real accounts was not confirmed beyond the Banamex simulator.
- Nu's present-day deferral is commission-based, so the interest-bearing MSCI model applies only to legacy or other Nu plans ("Plan de Pagos Fijos" uses a fixed rate; no worked example found).
