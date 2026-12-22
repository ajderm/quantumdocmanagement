/**
 * Building the HubSpot product search for the quote's product picker.
 *
 * The type filter used to run after a page of 100 rows had been fetched, so
 * "Canon Standard" + "Hardware" returned an empty first page: the first 100
 * names on that list are all accessories. The filter is part of the search now.
 */
export const TYPE_ALIASES: Record<string, string> = {
  hw: 'Hardware', hardware: 'Hardware', acc: 'Accessory', accessory: 'Accessory', accessories: 'Accessory',
  service: 'Service', svc: 'Service', software: 'Software', sw: 'Software',
};

export function normalizeProductType(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  return TYPE_ALIASES[trimmed.toLowerCase()] ?? trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
}

/** Every stored spelling that means `type`. */
export function typeSpellings(type: string): string[] {
  const aliases = Object.keys(TYPE_ALIASES).filter((a) => TYPE_ALIASES[a] === type);
  const forms = [type, ...aliases].flatMap((v) => [v, v.toLowerCase(), v.toUpperCase(), v.charAt(0).toUpperCase() + v.slice(1).toLowerCase()]);
  return [...new Set(forms)];
}

export interface TypeOverride { hs_product_id: string; product_type: string }
interface Filter { propertyName: string; operator: string; value?: string; values?: string[] }
export interface FilterGroup { filters: Filter[] }

const MAX_IDS = 100; // HubSpot's limit for one IN filter

/**
 * HubSpot ORs groups and ANDs the filters inside one, so the dealer filter is
 * repeated in each. A product reclassified in this app is searched by id,
 * because HubSpot still holds its original type.
 */
export function productFilterGroups(
  opts: { dealer?: string; productType?: string; overrides?: TypeOverride[]; extra?: Filter[] },
): FilterGroup[] {
  const shared: Filter[] = [
    ...(opts.dealer ? [{ propertyName: 'dealer', operator: 'EQ', value: opts.dealer }] : []),
    ...(opts.extra ?? []),
  ];
  if (!opts.productType) return shared.length ? [{ filters: shared }] : [];

  const overrides = opts.overrides ?? [];
  const into = overrides.filter((o) => o.product_type === opts.productType).map((o) => o.hs_product_id).slice(0, MAX_IDS);
  const away = overrides.filter((o) => o.product_type !== opts.productType).map((o) => o.hs_product_id).slice(0, MAX_IDS);
  const groups: FilterGroup[] = [{
    filters: [
      ...shared,
      { propertyName: 'hs_product_type', operator: 'IN', values: typeSpellings(opts.productType) },
      ...(away.length ? [{ propertyName: 'hs_object_id', operator: 'NOT_IN', values: away }] : []),
    ],
  }];
  if (into.length) groups.push({ filters: [...shared, { propertyName: 'hs_object_id', operator: 'IN', values: into }] });
  return groups;
}
