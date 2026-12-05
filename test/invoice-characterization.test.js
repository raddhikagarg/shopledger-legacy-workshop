const test = require('node:test');
const assert = require('node:assert/strict');

const invoice = require('../lib/invoice');
const pricing = require('../lib/pricing');
const tax = require('../lib/tax');

function orderFromLedger(items, coupon) {
  const totals = pricing.computeTotals(items, coupon || '');

  return {
    id: 1001,
    date: '05/12/2026',
    customer: 'In-memory characterization customer',
    paymentMode: 'cash',
    status: 'completed',
    items: items.map((item) => ({ ...item })),
    coupon: coupon || '',
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    total: totals.total
  };
}

test('CURRENT BEHAVIOUR: pricing resolves HSN GST and splits it into CGST and SGST', () => {
  const items = [{ id: 1, name: 'Rice', hsn: '1006', price: 100, qty: 1 }];
  const totals = pricing.computeTotals(items, '');

  assert.equal(tax.getRateForItem(items[0]), 0.05);
  assert.equal(totals.subtotal, 100);
  assert.equal(totals.discount, 0);
  assert.equal(totals.tax, 5);
  assert.equal(totals.cgst, 2.5);
  assert.equal(totals.sgst, 2.5);
  assert.equal(totals.total, 105);
});

test('invoice tax breakdown matches the GST billed for an HSN-only order line', () => {
  // routes/orders.js stores hsn on each line but does not store gstRate.
  const order = orderFromLedger([
    { id: 1, sku: 'RICE-1', name: 'Rice', hsn: '1006', price: 100, qty: 1 }
  ]);
  const figures = invoice.computeInvoiceFigures(order);
  const html = invoice.render(order);

  assert.equal(order.tax, 5);
  assert.equal(order.total, 105);
  assert.equal(figures.rows[0].gstPercent, 5);
  assert.equal(figures.tax, order.tax);
  assert.equal(figures.cgst, 2.5);
  assert.equal(figures.sgst, 2.5);
  assert.equal(figures.total, order.total);
  assert.doesNotMatch(html, /Accountant Reconciliation Notice/);
});

test('invoice percent coupon matches the recorded subtotal discount, GST, and total', () => {
  const order = orderFromLedger([
    { id: 2, sku: 'OIL-1', name: 'Oil', hsn: '1512', gstRate: 5, price: 3000, qty: 1 }
  ], 'SAVE10');
  const figures = invoice.computeInvoiceFigures(order);

  assert.equal(order.subtotal, 3000);
  assert.equal(order.discount, 150); // Ledger caps SAVE10 at ₹150.
  assert.equal(order.tax, 142.5);
  assert.equal(order.total, 2992.5);

  assert.equal(figures.tax, order.tax);
  assert.equal(figures.discount, order.discount);
  assert.equal(figures.total, order.total);
});

test('invoice GST uses the discounted taxable amount', () => {
  const order = orderFromLedger([
    { id: 3, sku: 'PUL-1', name: 'Pulses', hsn: '0713', gstRate: 5, price: 100, qty: 1 }
  ], 'WELCOME');
  const figures = invoice.computeInvoiceFigures(order);

  assert.equal(order.discount, 5);
  assert.equal(order.tax, 4.75); // Ledger taxes the post-discount taxable value of ₹95.
  assert.equal(order.total, 99.75);

  assert.equal(figures.discount, order.discount);
  assert.equal(figures.tax, order.tax);
  assert.equal(figures.cgst, 2.38);
  assert.equal(figures.sgst, 2.37);
  assert.equal(figures.total, order.total);
});
