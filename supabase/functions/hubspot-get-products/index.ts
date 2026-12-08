import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { validatePortalId, createErrorResponse, createJsonResponse } from '../_shared/validation.ts';
import { getValidAccessToken } from '../_shared/hubspot-token.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

// Normalization map for common hs_product_type variants
const TYPE_ALIASES: Record<string, string> = {
  'hw': 'Hardware',
  'hardware': 'Hardware',
  'acc': 'Accessory',
  'accessory': 'Accessory',
  'accessories': 'Accessory',
  'service': 'Service',
  'svc': 'Service',
  'software': 'Software',
  'sw': 'Software',
};

function normalizeProductType(raw: string | null | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (TYPE_ALIASES[lower]) return TYPE_ALIASES[lower];
  // Title-case: first letter uppercase, rest lowercase
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
}

// Collect ALL distinct pricing-source (dealer) values across the entire product
// library. Instead of paging every product (the search API stops at 10,000 results),
// repeatedly ask for ONE product whose dealer is not yet in the found set. Each call
// discovers one new value, so the number of calls equals the number of sources + 1.
async function collectAllDealerValues(accessToken: string): Promise<string[]> {
  const values: string[] = [];
  const MAX_VALUES = 95; // HubSpot NOT_IN accepts up to 100 values per filter

  const searchOnce = async (body: any): Promise<any | null> => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const resp = await fetch('https://api.hubapi.com/crm/v3/objects/products/search', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      if (resp.status === 429) {
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
        continue;
      }
      if (!resp.ok) {
        console.error('Dealer-values scan failed:', resp.status, await resp.text());
        return null;
      }
      return await resp.json();
    }
    console.error('Dealer-values scan: rate limited, giving up');
    return null;
  };

  while (values.length < MAX_VALUES) {
    const filters: any[] = [{ propertyName: 'dealer', operator: 'HAS_PROPERTY' }];
    if (values.length > 0) {
      filters.push({ propertyName: 'dealer', operator: 'NOT_IN', values });
    }
    const json = await searchOnce({
      filterGroups: [{ filters }],
      properties: ['dealer'],
      limit: 1,
    });
    if (!json) break;
    const first = (json.results || [])[0];
    const d = (first?.properties?.dealer || '').trim();
    if (!d) break;
    if (values.includes(d)) break; // safety: stop if HubSpot returns a value we already have
    values.push(d);
  }

  return values.sort();
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { portalId, search, productType, dealerFilter, after } = await req.json();

    if (!validatePortalId(portalId)) {
      return createErrorResponse('Invalid portalId', 400, corsHeaders);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    const accessToken = await getValidAccessToken(supabase, portalId);

    // Don't filter by productType at HubSpot level — we normalize + override after fetch
    const searchBody: any = {
      filterGroups: [],
      properties: [
        'name', 'hs_sku', 'description', 'price',
        'hs_cost_of_goods_sold', 'unit_cost', 'hs_product_type',
        'hs_images', 'hs_recurring_billing_period', 'dealer', 'item_number',
      ],
      limit: 100,
      sorts: [{ propertyName: 'name', direction: 'ASCENDING' }],
    };

    if (search) {
      searchBody.query = search;
    }

    // Filter by dealer/pricing source at HubSpot API level for accurate results
    if (dealerFilter) {
      searchBody.filterGroups = [{
        filters: [{
          propertyName: 'dealer',
          operator: 'EQ',
          value: dealerFilter,
        }],
      }];
    }

    if (after) {
      searchBody.after = after;
    }

    // Fetch products from HubSpot
    const response = await fetch('https://api.hubapi.com/crm/v3/objects/products/search', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(searchBody),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('HubSpot products search error:', response.status, errorText);
      return createErrorResponse('Failed to fetch products from HubSpot', 500, corsHeaders);
    }

    let data = await response.json();

    // Zero-result wildcard fallback: HubSpot's `query` param does token-prefix
    // matching only, so digits buried mid-token (e.g. "1333" in "C1333iF") can
    // never match. Retry with CONTAINS_TOKEN wildcard filters across the
    // searchable properties. HubSpot ORs across filterGroups and ANDs within a
    // group, so an active dealer filter must be repeated inside each group.
    const trimmedSearch = typeof search === 'string' ? search.trim() : '';
    if (trimmedSearch && (data.results || []).length === 0) {
      const wildcard = `*${trimmedSearch}*`;
      const fallbackBody: any = {
        filterGroups: ['name', 'hs_sku', 'item_number'].map((prop) => ({
          filters: [
            { propertyName: prop, operator: 'CONTAINS_TOKEN', value: wildcard },
            ...(dealerFilter ? [{ propertyName: 'dealer', operator: 'EQ', value: dealerFilter }] : []),
          ],
        })),
        properties: searchBody.properties,
        limit: 100,
        sorts: [{ propertyName: 'name', direction: 'ASCENDING' }],
      };
      if (after) {
        fallbackBody.after = after;
      }

      const fallbackResponse = await fetch('https://api.hubapi.com/crm/v3/objects/products/search', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(fallbackBody),
      });

      if (fallbackResponse.ok) {
        const fallbackData = await fallbackResponse.json();
        console.log(`Wildcard fallback search fired for "${trimmedSearch}": ${(fallbackData.results || []).length} result(s)`);
        data = fallbackData;
      } else {
        console.error('Wildcard fallback search error:', fallbackResponse.status, await fallbackResponse.text());
      }
    }

    // Fetch portal-level product type overrides
    const { data: overrides } = await supabase
      .from('product_type_overrides')
      .select('hs_product_id, product_type')
      .eq('portal_id', portalId);

    const overrideMap = new Map<string, string>();
    if (overrides) {
      for (const o of overrides) {
        overrideMap.set(o.hs_product_id, o.product_type);
      }
    }

    // Map + normalize + apply overrides
    let products = (data.results || []).map((p: any) => {
      const override = overrideMap.get(p.id);
      const normalizedType = normalizeProductType(p.properties.hs_product_type);
      const effectiveType = override || normalizedType;

      return {
        id: p.id,
        name: p.properties.name || '',
        sku: p.properties.hs_sku || '',
        description: p.properties.description || '',
        price: parseFloat(p.properties.price) || 0,
        cost: parseFloat(p.properties.unit_cost) || parseFloat(p.properties.hs_cost_of_goods_sold) || 0,
        productType: effectiveType,
        originalType: normalizedType,
        hasOverride: !!override,
        dealer: p.properties.dealer || '',
        itemNumber: p.properties.item_number || '',
      };
    });

    // Collect distinct pricing sources. On the first request (no cursor) do a full
    // library scan so the dropdown is complete on open; on paginated follow-up calls
    // skip the scan (the client already accumulated the full set) to keep paging fast.
    const dealerValues = after
      ? [...new Set(products.map((p: any) => p.dealer).filter(Boolean))].sort()
      : await collectAllDealerValues(accessToken);

    // Apply productType filter AFTER normalization + overrides
    if (productType) {
      products = products.filter((p: any) => p.productType === productType);
    }

    // Apply dealer/pricing source filter
    if (dealerFilter) {
      products = products.filter((p: any) => p.dealer === dealerFilter);
    }

    return createJsonResponse({
      products,
      hasMore: !!data.paging?.next,
      after: data.paging?.next?.after || null,
      total: data.total || products.length,
      dealerValues,
    }, corsHeaders);
  } catch (error) {
    console.error('hubspot-get-products error:', error);
    return createErrorResponse('Internal server error', 500, corsHeaders);
  }
});
