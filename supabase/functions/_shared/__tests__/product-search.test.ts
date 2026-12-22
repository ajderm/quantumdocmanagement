import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProductType, productFilterGroups, typeSpellings } from '../product-search.ts';
test('the type filter is part of the HubSpot search', () => {
  const [g] = productFilterGroups({ dealer: 'Canon Standard', productType: 'Hardware' });
  assert.deepEqual(g.filters.map((f) => f.propertyName), ['dealer', 'hs_product_type']);
  assert.ok(g.filters[1].values!.includes('Hardware') && g.filters[1].values!.includes('hw'));
});
test('reclassified products are found under their new type and not the old one', () => {
  const overrides = [{ hs_product_id: '1', product_type: 'Hardware' }, { hs_product_id: '2', product_type: 'Accessory' }];
  const groups = productFilterGroups({ dealer: 'Canon Standard', productType: 'Hardware', overrides });
  assert.deepEqual(groups[0].filters.at(-1), { propertyName: 'hs_object_id', operator: 'NOT_IN', values: ['2'] });
  assert.deepEqual(groups[1].filters, [{ propertyName: 'dealer', operator: 'EQ', value: 'Canon Standard' }, { propertyName: 'hs_object_id', operator: 'IN', values: ['1'] }]);
});
test('no filters means no groups', () => assert.deepEqual(productFilterGroups({}), []));
test('spellings and normalizing agree', () => { for (const s of typeSpellings('Accessory')) assert.equal(normalizeProductType(s), 'Accessory'); });
