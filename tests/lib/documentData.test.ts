import { test } from 'node:test';
import assert from 'node:assert/strict';
import { documentLineItems, mainUnits, perUnitQuantity, secondaryDescription, rekeyByLine } from '../../src/lib/documentLineItems.ts';
import { shipToAddress, billToAddress, cityStateZip, oneLineAddress } from '../../src/lib/companyAddress.ts';
import { followSource, carryFields } from '../../src/lib/carryOver.ts';

const Q = [
  { id: 'hs-1', model: 'Canon C5140', description: 'Canon C5140', quantity: 2, price: 10, cost: 5, productType: 'Hardware', itemNumber: '6377C002AA' },
  { id: 'hs-2', model: 'Finisher', description: 'Finisher', quantity: 2, price: 1, cost: 1, productType: 'Accessory', parentLineItemId: 'hs-1', itemNumber: 'F1' },
  { id: 'new-3', model: '', description: '', quantity: 1, price: 0, cost: 0, productType: '' },
];
test('documents show quote equipment even when HubSpot has no line items', () => {
  const items = documentLineItems(Q, []);
  assert.deepEqual(items.map((i) => i.id), ['hs-1', 'hs-2']);
  assert.deepEqual(mainUnits(items).map((i) => i.name), ['Canon C5140']);
});
test('serials known only to HubSpot are matched on item number', () => {
  const [unit] = documentLineItems(Q, [{ id: '99', name: 'C5140', itemNumber: '6377C002AA', serial: 'ABC1', quantity: 2 }]);
  assert.equal(unit.serial, 'ABC1'); assert.equal(unit.crmId, '99');
});
test('two identical quote lines never share one HubSpot line', () => {
  const two = [{ ...Q[0] }, { ...Q[0], id: 'hs-9' }];
  const r = documentLineItems(two, [{ id: 'a', itemNumber: '6377C002AA', serial: 'S1', quantity: 2 }, { id: 'b', itemNumber: '6377C002AA', serial: 'S2', quantity: 2 }]);
  assert.deepEqual(r.map((i) => i.serial), ['S1', 'S2']);
});
test('falls back to HubSpot when there is no quote yet', () => assert.equal(documentLineItems(null, [{ id: '1', name: 'X', category: 'Hardware' }])[0].name, 'X'));
test('accessories are shared between identical units', () => {
  assert.deepEqual([1, 2].map((i) => perUnitQuantity(2, 2, i)), [1, 1]);
  assert.deepEqual([1, 2].map((i) => perUnitQuantity(1, 2, i)), [1, 0]);
  assert.deepEqual([1, 2, 3].map((i) => perUnitQuantity(4, 3, i)), [2, 1, 1]);
  assert.equal(perUnitQuantity(3, 1, 1), 3);
});
test('a description that repeats the model shows the item number instead', () => {
  assert.equal(secondaryDescription({ name: 'Canon C5140', description: 'canon c5140', itemNumber: '6377C002AA' }), 'Item # 6377C002AA');
  assert.equal(secondaryDescription({ name: 'A', description: 'B' }), 'B');
});
test('ambiguous leftovers are not moved', () => {
  const v = { old1: 1, old2: 2 };
  assert.equal(rekeyByLine(v, [{ id: 'a' }, { id: 'b' }]), v);
});
test('main address fills in when delivery and AP are blank', () => {
  const c = { address: '1 Main', address2: 'Ste 2', city: 'Lubbock', state: 'TX', zip: '79401', deliveryAddress: '', deliveryCity: '' };
  assert.equal(oneLineAddress(shipToAddress(c)), '1 Main, Ste 2, Lubbock, TX 79401');
  assert.equal(billToAddress(c).city, 'Lubbock');
});
test('a delivery address is used whole, never mixed with the main city', () => {
  const a = shipToAddress({ address: '1 Main', city: 'Lubbock', state: 'TX', zip: '79401', deliveryAddress: '9 Dock', deliveryCity: 'Amarillo' });
  assert.equal(oneLineAddress(a), '9 Dock, Amarillo');
});
test('city line has no stray commas', () => { assert.equal(cityStateZip('', '', ''), ''); assert.equal(cityStateZip('Lubbock', '', '79401'), 'Lubbock 79401'); });
test('followSource', () => {
  assert.equal(followSource('', undefined, 'x'), 'x');
  assert.equal(followSource('typed', undefined, 'x'), 'typed');
  assert.equal(followSource('x', 'x', 'y'), 'y');
  assert.equal(followSource('', 'x', 'y'), '');
  assert.equal(followSource('0', '4000', '4000'), '0');
  assert.equal(followSource('x', 'x', ''), 'x');
});
test('carryFields returns the same object when nothing changes', () => {
  const a = carryFields({ name: '' } as { name: string; sources?: Record<string, string> }, { name: 'Acme' });
  assert.equal(a.name, 'Acme'); assert.equal(carryFields(a, { name: 'Acme' }), a);
});
