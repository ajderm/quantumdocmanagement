import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completeAgreement, editRate, rateFromQuote, formatCopyRate, formatVolume, agreementTotals } from '../../src/lib/serviceAgreement.ts';

const blank = () => ({
  customerNumber: '', shipToCompany: '', shipToAddress: '', shipToCity: '', shipToState: '', shipToZip: '', shipToAttn: '', shipToPhone: '', shipToEmail: '',
  billToCompany: '', billToAddress: '', billToCity: '', billToState: '', billToZip: '', billToAttn: '', billToPhone: '', billToEmail: '',
  billingPeriod: 'monthly' as const, rates: {}, maintenanceType: '', customerNumberOverride: '',
});
const company = { name: 'BERGSTEIN', customerNumber: 'LU0521', address: '2310 FORDHAM ROAD', city: 'LUBBOCK', state: 'TX', zip: '79408', deliveryAddress: '', apAddress: '' };
const quote = { includedBWCopies: 4000, includedColorCopies: 1000, overageBWRate: 0.008, overageColorRate: 0.075, serviceBaseRate: 110, baseRateManuallySet: true, serviceBillingPeriod: 'monthly' };
const units = [{ id: 'hs-1' }];

test('a new agreement carries customer number, address and rates over', () => {
  const f = completeAgreement(blank(), { company, quote, units }, true);
  assert.equal(f.customerNumber, 'LU0521');
  assert.equal(f.shipToAddress, '2310 FORDHAM ROAD');
  assert.equal(f.billToCity, 'LUBBOCK');
  assert.deepEqual([f.rates['hs-1'].includesBW, f.rates['hs-1'].overagesColor, f.rates['hs-1'].baseRate], ['4000', '0.075', '110']);
});

test('opening a saved agreement keeps everything that was saved', () => {
  const saved = { ...blank(), maintenanceType: 'Base + Overages', customerNumberOverride: 'LU0521', shipToAttn: 'Trevor',
    rates: { 'hs-1': { includesBW: '5000', includesColor: '900', overagesBW: '0.007', overagesColor: '0.07', baseRate: '99', baseRateManuallySet: true } } };
  const f = completeAgreement(saved, { company, quote, units }, false);
  assert.equal(f.maintenanceType, 'Base + Overages');
  assert.equal(f.shipToAttn, 'Trevor');
  assert.equal(f.customerNumber, 'LU0521');
  const { fromQuote: _q, ...row } = f.rates['hs-1'];
  assert.deepEqual(row, saved.rates['hs-1']);
});

test('zero included copies typed on the agreement stays zero', () => {
  let f = completeAgreement(blank(), { company, quote, units }, true);
  f = { ...f, rates: { 'hs-1': editRate(editRate(f.rates['hs-1'], 'includesBW', '0'), 'includesColor', '0') } };
  f = completeAgreement(f, { company, quote, units }, true);
  assert.equal(f.rates['hs-1'].includesBW, '0');
  assert.equal(f.rates['hs-1'].includesColor, '0');
  const reopened = completeAgreement(JSON.parse(JSON.stringify(f)), { company, quote, units }, false);
  assert.equal(reopened.rates['hs-1'].includesBW, '0');
});

test('a cleared field stays cleared', () => {
  let f = completeAgreement(blank(), { company, quote, units }, true);
  f = { ...f, shipToAddress: '', rates: { 'hs-1': editRate(f.rates['hs-1'], 'overagesColor', '') } };
  f = completeAgreement(f, { company, quote, units }, true);
  assert.equal(f.shipToAddress, '');
  assert.equal(f.rates['hs-1'].overagesColor, '');
});

test('an untouched rate follows a later change on the quote, an edited one does not', () => {
  let f = completeAgreement(blank(), { company, quote, units }, true);
  f = { ...f, rates: { 'hs-1': editRate(f.rates['hs-1'], 'overagesBW', '0.01') } };
  f = completeAgreement(f, { company, quote: { ...quote, overageBWRate: 0.009, overageColorRate: 0.08, serviceBaseRate: 120 }, units }, false);
  assert.equal(f.rates['hs-1'].overagesBW, '0.01');
  assert.equal(f.rates['hs-1'].overagesColor, '0.08');
  assert.equal(f.rates['hs-1'].baseRate, '120');
});

test('rows saved as "0" before the quote had service figures are filled', () => {
  const row = rateFromQuote({ includesBW: '0', includesColor: '0', overagesBW: '0', overagesColor: '0', baseRate: '0' }, quote);
  assert.equal(row.includesBW, '4000');
  assert.equal(row.baseRate, '110');
});

test('cost per copy: zero base from the quote is kept and has no period total', () => {
  const cpc = { includedBWCopies: 0, includedColorCopies: 0, overageBWRate: 0.014, overageColorRate: 0.089, serviceBaseRate: 0 };
  const f = completeAgreement(blank(), { company, quote: cpc, units }, true);
  assert.equal(f.rates['hs-1'].includesBW, '0');
  assert.equal(f.rates['hs-1'].baseRate, '0');
  assert.equal(agreementTotals(units, f.rates, 'monthly').hasBaseCharge, false);
});

test('a hand-set quote base rate survives editing a volume on the agreement', () => {
  const f = completeAgreement(blank(), { company, quote, units }, true);
  assert.equal(editRate(f.rates['hs-1'], 'includesBW', '4500').baseRate, '110');
});

test('rates saved under a HubSpot line id move to the quote line', () => {
  const saved = { ...blank(), rates: { '376463877829': { includesBW: '10', includesColor: '', overagesBW: '0.01', overagesColor: '', baseRate: '' } } };
  const f = completeAgreement(saved, { company, quote: null, units: [{ id: 'hs-1', crmId: '376463877829' }, { id: 'hs-2' }] }, false);
  assert.equal(f.rates['hs-1'].includesBW, '10');
  assert.equal(f.rates['376463877829'], undefined);
});

test('completing twice changes nothing, so the form cannot loop', () => {
  const f = completeAgreement(blank(), { company, quote, units }, true);
  assert.equal(completeAgreement(f, { company, quote, units }, true), f);
});

test('billing period follows the quote until it is chosen on the agreement', () => {
  let f = completeAgreement(blank(), { company, quote: { ...quote, serviceBillingPeriod: 'quarterly' }, units }, true);
  assert.equal(f.billingPeriod, 'quarterly');
  f = completeAgreement({ ...f, billingPeriod: 'annual' as any }, { company, quote, units }, false);
  assert.equal(f.billingPeriod, 'annual');
});

test('per-copy rates print in full', () => {
  assert.equal(formatCopyRate('0.008'), '$0.008');
  assert.equal(formatCopyRate('.0155'), '$0.0155');
  assert.equal(formatCopyRate('0.05'), '$0.05');
  assert.equal(formatVolume('4000'), '4,000');
  assert.equal(formatVolume('0'), '0');
  assert.equal(formatVolume(''), '-');
});
