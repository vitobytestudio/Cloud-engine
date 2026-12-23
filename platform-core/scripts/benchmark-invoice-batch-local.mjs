#!/usr/bin/env node
/** Structural D1 row-write model only; does not contact Cloudflare or run database migrations. */

function option(name, fallback, minimum, maximum) {
  const index = process.argv.indexOf(name);
  if (index < 0) return fallback;
  const parsed = Number(process.argv[index + 1]);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new TypeError(`${name} must be an integer between ${minimum} and ${maximum}`);
  }
  return parsed;
}
const merchants = option('--merchants', 1000, 1, 100_000);
const linesPerInvoice = option('--lines', 3, 1, 40);
const productsPerMerchant = option('--products', 40, linesPerInvoice, 100_000);
const batchSize = option('--batch-size', 20, 1, 20);
const countArg = process.argv.indexOf('--invoice-counts');
const invoiceCounts = countArg < 0 ? [200, 240, 280, 400]
  : process.argv[countArg + 1]?.split(',').map(Number);
if (!invoiceCounts?.length || invoiceCounts.some(value => !Number.isSafeInteger(value) || value < 1 || value > 1_000_000)) {
  throw new TypeError('--invoice-counts must be comma-separated positive integers');
}

function hash(merchant, invoice, line) {
  let value = Math.imul(merchant + 1, 0x9e3779b1) ^ Math.imul(invoice + 7, 0x85ebca6b) ^ Math.imul(line + 19, 0xc2b2ae35);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return (value ^ (value >>> 16)) >>> 0;
}

function simulate(invoicesPerMerchant) {
  let batches = 0, compactProductUpdates = 0;
  for (let merchant = 0; merchant < merchants; merchant += 1) {
    for (let firstInvoice = 0; firstInvoice < invoicesPerMerchant; firstInvoice += batchSize) {
      const end = Math.min(firstInvoice + batchSize, invoicesPerMerchant);
      const productsTouched = new Set();
      batches += 1;
      for (let invoice = firstInvoice; invoice < end; invoice += 1) {
        const invoiceProducts = new Set();
        for (let line = 0; line < linesPerInvoice; line += 1) {
          let product = hash(merchant, invoice, line) % productsPerMerchant;
          while (invoiceProducts.has(product)) product = (product + 1) % productsPerMerchant;
          invoiceProducts.add(product);
          productsTouched.add(product);
        }
      }
      compactProductUpdates += productsTouched.size;
    }
  }
  const invoices = merchants * invoicesPerMerchant;
  // Legacy path: each invoice writes one header, L lines, L product rows,
  // L physical ledger rows, one tenant revision row, and one audit row.
  const legacyRows = invoices * (3 + 3 * linesPerInvoice);
  // Compact path: one batch row, one tenant guard row update, one revision row,
  // and one product update per distinct product in each batch. Invoice/line/
  // movement/audit detail lives in the compact immutable batch/return ledger.
  const compactRows = batches * 3 + compactProductUpdates;
  return {
    merchants,
    invoicesPerMerchant,
    invoices,
    linesPerInvoice,
    batchSize,
    productsPerMerchant,
    batches,
    compactProductUpdates,
    legacyStructuralRows: legacyRows,
    compactStructuralRows: compactRows,
    estimatedRowsAvoided: legacyRows - compactRows,
    estimatedReductionPercent: Number(((legacyRows - compactRows) / legacyRows * 100).toFixed(1)),
    accountWriteBudget: 100_000,
    estimatedBudgetMultiple: Number((compactRows / 100_000).toFixed(2)),
  };
}

console.log(JSON.stringify({
  measurement: 'Structural row-change estimate only; not Cloudflare D1 rows_written, a capacity probe, or a quota guarantee.',
  assumptions: [
    'One operation is one sale invoice; no returns, purchases, or other application writes are counted.',
    'Product selections are deterministic and spread over the configured product catalog.',
    'Compact path changes tenant revision and guard once per batch and stock once per distinct product.',
    'Legacy path writes one movement per line and one audit row per invoice.',
  ],
  scenarios: invoiceCounts.map(simulate),
  caveat: 'Run a representative isolated D1 capacity probe before rollout; actual line counts, product overlap, purchase/return mix, app traffic, and account-wide competing writes change the result. No Cloudflare resources are accessed or modified by this script.',
}, null, 2));
