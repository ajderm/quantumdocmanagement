import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rateFromQuote, completeAgreement, agreementTotals } from '../../src/lib/serviceAgreement.ts';
import { syncCommissionWithQuote } from '../../src/lib/commissionSync.ts';
import { documentLineItems, mainUnits, NO_EQUIPMENT } from '../../src/lib/documentLineItems.ts';
import { savedForUnit, installUnits, withCapturedDetails } from '../../src/lib/installation.ts';
import { completeLease, emptyLease } from '../../src/lib/leasePrefill.ts';
import { companyWithQuoteEdits } from '../../src/lib/companyAddress.ts';
import { calendarDate } from '../../src/lib/calendarDate.ts';
import { AutosaveQueue } from '../../src/lib/autosaveQueue.ts';

const quote = { includedBWCopies: 2150, includedColorCopies: 750, overageBWRate: 0.008, overageColorRate: 0.0605, serviceBaseRate: 62.56, baseRateManuallySet: true };
const none = { includedBWCopies: 0, includedColorCopies: 0, overageBWRate: 0, overageColorRate: 0, serviceBaseRate: 0, baseRateManuallySet: false };
const blank = { customerNumber: '', shipToCompany: '', billingPeriod: 'monthly', rates: {} } as never;

test('two machines: the agreement adds up to the quoted service charge', () => {
  const units = [{ id: 'a' }, { id: 'b' }];
  const form = completeAgreement<any>(blank, { quote, units }, true);
  assert.equal(agreementTotals(units, form.rates, 'monthly').perPeriod, 62.56);
  assert.equal(form.rates.b.includesBW, ''); assert.equal(form.rates.b.overagesBW, '0.008');
  // The first machine leaves the quote: the charge moves to the one that stays.
  const after = completeAgreement<any>(form, { quote, units: [{ id: 'b' }] }, false);
  assert.equal(after.rates.b.baseRate, '62.56'); assert.equal(after.rates.b.includesBW, '2150');
});

test('cost per copy applies to every machine', () => {
  const cpc = { ...none, overageBWRate: 0.014, overageColorRate: 0.089 };
  const form = completeAgreement<any>(blank, { quote: cpc, units: [{ id: 'a' }, { id: 'b' }] }, true);
  for (const id of ['a', 'b']) { assert.equal(form.rates[id].includesBW, '0'); assert.equal(form.rates[id].overagesColor, '0.089'); }
});

test('service taken off the quote leaves the agreement, but not what the rep typed', () => {
  const row = rateFromQuote(undefined, quote);
  const cleared = rateFromQuote(row, none);
  assert.deepEqual([cleared.includesBW, cleared.baseRate, cleared.overagesColor], ['', '', '']);
  assert.equal(rateFromQuote(cleared, quote).baseRate, '62.56');
  assert.equal(rateFromQuote({ ...row, includesBW: '5000' }, none).includesBW, '5000');
  // Typed on an agreement whose quote never had service.
  assert.equal(rateFromQuote({ includesBW: '10', includesColor: '', overagesBW: '', overagesColor: '', baseRate: '9' }, none).baseRate, '9');
});

test('a buyout removed from the quote leaves the commission sheet', () => {
  const form = { lineItems: [], approvalAmount: 0, buyoutTradeUp: 0 };
  const withBuyout = syncCommissionWithQuote(form, { lineItems: [], retailPrice: 100 }, 1500);
  assert.equal(withBuyout.buyoutTradeUp, 1500);
  assert.equal(syncCommissionWithQuote(withBuyout, { lineItems: [], retailPrice: 100 }, 0).buyoutTradeUp, 0);
  assert.equal(syncCommissionWithQuote({ ...withBuyout, buyoutTradeUp: 900 }, { lineItems: [], retailPrice: 100 }, 0).buyoutTradeUp, 900);
  assert.equal(syncCommissionWithQuote({ ...form, buyoutTradeUp: 250 }, { lineItems: [], retailPrice: 100 }, 0).buyoutTradeUp, 250);
});

test('deleting every line is not undone by the HubSpot copy', () => {
  const crm = [{ id: '1', name: 'C5140', quantity: 1 }];
  assert.equal(documentLineItems([], crm, true), NO_EQUIPMENT);
  assert.equal(documentLineItems([], crm).length, 1);
});

test('accessories of a deleted machine are not machines', () => {
  const items = [{ id: 'x', category: 'Accessory', parentLineItemId: 'gone' }];
  assert.deepEqual(mainUnits(items), []);
  // A machine mislabelled as an accessory must still reach the agreement.
  assert.equal(mainUnits([{ id: 'c3130', category: 'Accessory', parentLineItemId: '' }]).length, 1);
});

const line = (over = {}) => ({ id: 'q', name: 'C5140', model: 'C5140', description: '', quantity: 2, price: 1, cost: 1, sku: '', category: 'Hardware', itemNumber: '', parentLineItemId: '', serial: '', equipmentId: '', location: '', dealer: '', meterMethod: '', ...over });

test('changing the quantity does not leave stale serials', () => {
  const sheets = { q: { installedSerial: 'OLD-1' }, q_1: { installedSerial: 'NEW-1', editedAt: '2026-12-22T10:00:00Z' }, q_2: { installedSerial: 'NEW-2', editedAt: '2026-12-22T10:01:00Z' } };
  assert.equal(withCapturedDetails([line()], sheets)[0].serial, 'NEW-1, NEW-2');
  assert.equal(withCapturedDetails([line({ quantity: 1 })], sheets)[0].serial, 'NEW-1');
  assert.equal(savedForUnit(sheets, installUnits([line({ quantity: 1 })])[0])!.installedSerial, 'NEW-1');
});

test('one of two serials captured does not hide the ones on the quote', () => {
  assert.equal(withCapturedDetails([line({ serial: 'A, B' })], { q_1: { installedSerial: 'A' } })[0].serial, 'A, B');
});

test('lease payment follows the term and frequency it was quoted for', () => {
  const q = { selectedTerms: [60], calculatedPayments: { 60: 1020 } };
  const src = { company: null, quote: q, items: [] };
  const lease = completeLease(emptyLease(), src);
  assert.deepEqual([lease.termInMonths, lease.paymentAmount], ['60', '1020.00']);
  const other = completeLease({ ...lease, termInMonths: '24' }, src);
  assert.equal(other.paymentAmount, '');
  assert.equal(completeLease({ ...other, termInMonths: '60' }, src).paymentAmount, '1020.00');
  const quarterly = completeLease({ ...lease, paymentFrequency: 'quarterly' }, src);
  assert.equal(quarterly.paymentAmount, '');
  assert.equal(completeLease({ ...lease, termInMonths: '24', paymentAmount: '999' }, src).paymentAmount, '999');
});

test('an address corrected on the quote reaches the documents', () => {
  const c = { name: 'B', address: '1 Main', city: 'Lubbock', state: 'TX', zip: '79401', deliveryAddress: '1 Main', deliveryCity: 'Lubbock' };
  const q = { address: '2 Oak', city: 'Lubbock', state: 'TX', zip: '79401', sources: { address: '1 Main', city: 'Lubbock', state: 'TX', zip: '79401' } };
  const next = companyWithQuoteEdits(c, q)!;
  assert.equal(next.address, '2 Oak'); assert.equal(next.deliveryAddress, '');
  assert.equal(companyWithQuoteEdits(c, { ...q, address: '1 Main' }), c);
  // HubSpot was updated after the quote was filled in; the rep changed nothing.
  assert.equal(companyWithQuoteEdits({ ...c, address: '9 New' }, { ...q, address: '1 Main' })!.address, '9 New');
});

test('a picked date is the same day in both offices', () => {
  const iso = calendarDate(new Date(2027, 0, 1))!.toISOString();
  for (const timeZone of ['America/Chicago', 'Europe/Belgrade', 'America/Los_Angeles']) {
    assert.equal(new Date(iso).toLocaleDateString('en-US', { timeZone }), '1/1/2027');
  }
});

test('notices when the deal was saved from another window', () => {
  const queue = new AutosaveQueue({ delay: 1000, save: async () => true });
  queue.baseline('loi', { a: 1, b: { c: 2, d: 3 } });
  assert.equal(queue.isBehind({ loi: { b: { d: 3, c: 2 }, a: 1 } }), false);
  assert.equal(queue.isBehind({ loi: { a: 2, b: { c: 2, d: 3 } } }), true);
  assert.equal(queue.isBehind({ loi: { a: 1, b: { c: 2, d: 3 } }, removal: { x: 1 } }), true);
  queue.schedule('loi', { a: 5 });
  assert.equal(queue.isBehind({ loi: { a: 2 } }), false);
  queue.dispose();
});
