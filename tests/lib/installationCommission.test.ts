import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installUnits, unitAccessories, unpairedAccessories, savedForUnit } from '../../src/lib/installation.ts';
import { documentLineItems } from '../../src/lib/documentLineItems.ts';
import { syncCommissionLines, syncCommissionWithQuote } from '../../src/lib/commissionSync.ts';
const quote = [
  { id: 'hw', model: 'C5140', description: 'C5140', quantity: 2, price: 9200, cost: 8000, productType: 'Hardware' },
  { id: 'fin', model: 'Finisher', description: 'Finisher', quantity: 2, price: 100, cost: 80, productType: 'Accessory', parentLineItemId: 'hw' },
  { id: 'fax', model: 'Fax', description: 'Fax', quantity: 1, price: 100, cost: 80, productType: 'Accessory', parentLineItemId: 'hw' },
  { id: 'loose', model: 'Stand', description: 'Stand', quantity: 1, price: 1, cost: 1, productType: 'Accessory' },
  { id: 'svc', model: 'Delivery', description: 'Delivery', quantity: 1, price: 1, cost: 1, productType: 'Service' },
];
const items = documentLineItems(quote, []);
test('two identical units each get one finisher; the single fax goes to the first', () => {
  const units = installUnits(items); assert.deepEqual(units.map((u) => u.id), ['hw_1', 'hw_2']);
  assert.deepEqual(units.map((u) => unitAccessories(u, items).map((a) => a.quantity)), [[1, 1], [1, 0]]);
});
test('a quantity set by hand is kept when the quote changes', () => {
  const [u] = installUnits(items); const edited = unitAccessories(u, items).map((a) => (a.id === 'fin' ? { ...a, quantity: 2, quantityEdited: true } : a));
  const more = documentLineItems(quote.map((q) => (q.id === 'fin' ? { ...q, quantity: 4 } : q)), []);
  assert.deepEqual(unitAccessories(u, more, edited).map((a) => a.quantity), [2, 1]);
});
test('sheets saved with the old whole-quote quantity are corrected', () => {
  const [u] = installUnits(items); assert.equal(unitAccessories(u, items, [{ id: 'fin', model: '', description: '', quantity: 2, productType: 'Accessory' }])[0].quantity, 1);
});
test('unpaired accessories are reported, services are not', () => assert.deepEqual(unpairedAccessories(items).map((i) => i.id), ['loose']));
test('a sheet saved for one unit is found after the quantity becomes two', () => {
  const [a, b] = installUnits(items); const c = { hw: 'first' }; assert.equal(savedForUnit(c, a), 'first'); assert.equal(savedForUnit(c, b), undefined);
});
test('commission: edited cost, condition and percent survive; untouched price follows', () => {
  let lines = syncCommissionLines([], quote.slice(0, 1)); lines = [{ ...lines[0], repCost: 7500, condition: 'Used', commissionPercent: 30 }];
  const [l] = syncCommissionLines(lines, [{ ...quote[0], price: 9500, cost: 8100 }]);
  assert.deepEqual([l.repCost, l.billed, l.condition, l.commissionPercent], [7500, 9500, 'Used', 30]);
});
test('commission: a stale saved sheet catches up with the quote', () => {
  const stale = { lineItems: [{ id: 'hw', quantity: 1, description: '1 - C5140', billed: 9200, repCost: 8000, condition: 'New', dealerSource: '', specialPricing: '', machineType: 'Color' as const }], approvalAmount: 9200, buyoutTradeUp: 0 };
  const f = syncCommissionWithQuote(stale, { lineItems: quote.slice(0, 1), retailPrice: 18400 }, 0);
  assert.equal(f.lineItems[0].quantity, 2); assert.equal(f.approvalAmount, 18400);
  assert.equal(syncCommissionWithQuote(f, { lineItems: quote.slice(0, 1), retailPrice: 18400 }, 0), f);
});
test('commission: an approval amount typed by the rep is kept', () => {
  let f: any = syncCommissionWithQuote({ lineItems: [], approvalAmount: 0, buyoutTradeUp: 0 }, { lineItems: quote.slice(0, 1), retailPrice: 18400 }, 500);
  assert.equal(f.buyoutTradeUp, 500); f = { ...f, approvalAmount: 20000 };
  assert.equal(syncCommissionWithQuote(f, { lineItems: quote.slice(0, 1), retailPrice: 19000 }, 500).approvalAmount, 20000);
});
