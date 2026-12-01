import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { encryptToken, decryptToken } from '../_shared/crypto.ts';
import { resolveRepPhone } from '../_shared/rep-phone.ts';
import { salespersonNumberFrom } from '../_shared/salesperson-number.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-hubspot-signature, x-hubspot-signature-v3, x-hubspot-request-timestamp, x-dev-key',
};

interface HubSpotToken {
  access_token: string;
  refresh_token: string;
  expires_at: string;
  portal_id: string;
}

interface LabeledContact {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  properties?: Record<string, any>;
}

interface LabeledContacts {
  shippingContact: LabeledContact | null;
  apContact: LabeledContact | null;
  itContact: LabeledContact | null;
}

// Company contacts keyed by association label
type CompanyContacts = Record<string, LabeledContact>;

// Validate portalId format (should be numeric)
function validatePortalId(portalId: string): boolean {
  return /^\d{1,20}$/.test(portalId);
}

// Validate dealId format (should be numeric)
function validateDealId(dealId: string): boolean {
  return /^\d{1,20}$/.test(dealId);
}

// Normalize the anchor object type (the CRM object the app is mounted on).
// Returns the canonical HubSpot object-type path segment, or null if unsupported.
function normalizeAnchorObjectType(raw: string | null | undefined): string | null {
  const v = (raw || 'deals').toLowerCase().trim();
  if (v === 'deals' || v === 'deal' || v === '0-3') return 'deals';
  if (v === 'projects' || v === 'project' || v === '0-54' || v === '0-970') return 'projects';
  if (v === 'tickets' || v === 'ticket' || v === '0-5') return 'tickets';
  return null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function refreshAccessToken(
  supabase: any,
  token: HubSpotToken,
  portalId: string
): Promise<string> {
  const clientId = Deno.env.get('HUBSPOT_CLIENT_ID');
  const clientSecret = Deno.env.get('HUBSPOT_CLIENT_SECRET');

  console.log('Refreshing access token for portal:', portalId);

  const response = await fetch('https://api.hubapi.com/oauth/v1/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: clientId!,
      client_secret: clientSecret!,
      refresh_token: token.refresh_token,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Token refresh failed:', errorText);
    throw new Error('Failed to refresh token');
  }

  const data = await response.json();
  const expiresAt = new Date(Date.now() + data.expires_in * 1000).toISOString();

  // Encrypt new tokens before storing
  // Token encryption log removed for security
  const encryptedAccessToken = await encryptToken(data.access_token);
  const encryptedRefreshToken = await encryptToken(data.refresh_token);

  // Store ciphertext directly in the canonical columns
  await supabase
    .from('hubspot_tokens')
    .update({
      access_token: encryptedAccessToken,
      refresh_token: encryptedRefreshToken,
      expires_at: expiresAt,
    })
    .eq('portal_id', portalId);

  console.log('Token refreshed and encrypted successfully');
  return data.access_token;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function getValidAccessToken(
  supabase: any,
  portalId: string
): Promise<string> {
  console.log('Getting access token for portal:', portalId);
  
  const { data, error } = await supabase
    .from('hubspot_tokens')
    .select('*')
    .eq('portal_id', portalId)
    .single();

  if (error || !data) {
    console.error('Token fetch error:', error);
    throw new Error('No token found for portal');
  }

  console.log('Token found, expires at:', data.expires_at);

  // Tokens are stored encrypted-at-rest (ciphertext in access_token/refresh_token)
  // Token decryption log removed for security
  const accessToken = await decryptToken(data.access_token);
  const refreshToken = await decryptToken(data.refresh_token);
  console.log('Tokens decrypted successfully');

  const token: HubSpotToken = {
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_at: data.expires_at,
    portal_id: data.portal_id,
  };

  // Check if token is expired (with 5 min buffer)
  const expiresAt = new Date(token.expires_at);
  const now = new Date();
  const bufferMs = 5 * 60 * 1000;

  if (expiresAt.getTime() - bufferMs < now.getTime()) {
    console.log('Token expired or expiring soon, refreshing...');
    return await refreshAccessToken(supabase, token, portalId);
  }

  return token.access_token;
}

/**
 * Human labels for a pipeline and stage id.
 *
 * HubSpot stores both as opaque numeric ids -- a stage reads as "1378913310"
 * -- and the app was rendering those straight into the header, so users saw a
 * number where the pipeline name belongs. The labels only exist on the
 * pipelines endpoint, so they have to be looked up.
 *
 * Never throws: a portal that denies the pipelines scope, or an object type
 * with no pipelines, leaves the raw ids showing rather than failing the whole
 * record load over a cosmetic field.
 */
/**
 * A HubSpot numeric property, or null when it was never set.
 *
 * HubSpot returns '' for an unset number and Number('') is 0, so coercing
 * blindly turns "nobody entered this" into "the value is zero" -- which on a
 * document means a $0.00 payment or a 0.0 cent-per-copy rate that reads as
 * free.
 */
function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || (typeof v === 'string' && v.trim() === '')) return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
}

/**
 * QuoteIQ's writeback, read off a deal's properties.
 *
 * Kept as its own shape rather than scattered across the deal object so the
 * document layer can tell "QuoteIQ has not written this yet" from "the value
 * is zero" -- an unset HubSpot number property comes back as an empty string,
 * and coercing that to 0 would put a $0.00 payment on a signature page.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function quoteIqWriteback(props: Record<string, any> | undefined | null) {
  const p = props ?? {};
  const n = numOrNull;
  const t = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
  return {
    payment: n(p.lease_payment),
    termMonths: n(p.lease_term_months),
    type: t(p.lease_type),
    provider: t(p.lease_provider),
    lockedForTerm: t(p.locked_for_term),
    marginAmount: n(p.margin_amount),
    marginPercent: n(p.margin_percent),
    contractType: t(p.contract_type),
  };
}

async function resolvePipelineLabels(
  accessToken: string,
  objectPath: string,
  pipelineId: string | null | undefined,
  stageId: string | null | undefined,
): Promise<{ pipelineLabel: string | null; stageLabel: string | null }> {
  if (!pipelineId && !stageId) return { pipelineLabel: null, stageLabel: null };
  try {
    const res = await hubspotRequest(accessToken, `/crm/v3/pipelines/${objectPath}`);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pipelines: any[] = res?.results ?? [];
    // Stage ids are unique across pipelines, so a stage still resolves even
    // when the record's pipeline id is missing or stale.
    const pipeline = pipelines.find((p) => String(p.id) === String(pipelineId));
    const stage = (pipeline?.stages ?? pipelines.flatMap((p) => p.stages ?? []))
      .find((st: { id: unknown }) => String(st.id) === String(stageId));
    return {
      pipelineLabel: pipeline?.label ?? null,
      stageLabel: stage?.label ?? null,
    };
  } catch (err) {
    console.log('Could not resolve pipeline labels for', objectPath, String(err));
    return { pipelineLabel: null, stageLabel: null };
  }
}

async function hubspotRequest(accessToken: string, endpoint: string) {
  console.log('HubSpot API request:', endpoint);
  
  const response = await fetch(`https://api.hubapi.com${endpoint}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('HubSpot API error:', response.status, errorText);
    // The status is attached, not just formatted into the message: callers need
    // to tell "the app was never granted this scope" (403) from "no such
    // record" (404), because only the first one needs a reinstall.
    const err = new Error(`HubSpot API error: ${response.status}`) as Error & {
      status?: number; body?: string;
    };
    err.status = response.status;
    err.body = errorText.slice(0, 400);
    throw err;
  }

  return response.json();
}

// Fetch labeled contacts from company using V4 Associations API
// Now accepts an optional list of additional labels to fetch beyond the hardcoded ones
async function fetchLabeledContacts(
  accessToken: string, 
  companyId: string,
  additionalLabels: string[] = []
): Promise<{ labeledContacts: LabeledContacts; companyContacts: CompanyContacts }> {
  const labeledContacts: LabeledContacts = {
    shippingContact: null,
    apContact: null,
    itContact: null,
  };
  const companyContacts: CompanyContacts = {};

  try {
    // Use V4 associations API to get contacts with labels
    const associationsResponse = await hubspotRequest(
      accessToken,
      `/crm/v4/objects/companies/${companyId}/associations/contacts`
    );

    console.log('Company contact associations:', JSON.stringify(associationsResponse));

    if (!associationsResponse.results?.length) {
      return { labeledContacts, companyContacts };
    }

    // Map of label names to our labeled contact keys (case-insensitive)
    const labelMapping: Record<string, keyof LabeledContacts> = {
      'shipping_contact': 'shippingContact',
      'shipping contact': 'shippingContact',
      'shipping': 'shippingContact',
      'ap_contact': 'apContact',
      'ap contact': 'apContact',
      'billing_contact': 'apContact',
      'billing contact': 'apContact',
      'accounts_payable': 'apContact',
      'it_contact': 'itContact',
      'it contact': 'itContact',
      'it': 'itContact',
    };

    // Normalize additional labels for matching
    const additionalLabelsLower = additionalLabels.map(l => l.toLowerCase());

    // Collect contact IDs by their label
    const contactsToFetch: Map<string, { legacyKey?: keyof LabeledContacts; dynamicLabel?: string }> = new Map();

    for (const result of associationsResponse.results) {
      const contactId = result.toObjectId;
      const associationTypes = result.associationTypes || [];

      for (const assocType of associationTypes) {
        // Check the label field (for user-defined labels)
        const label = assocType.label?.toLowerCase();
        if (!label) continue;

        // Check legacy hardcoded mapping
        if (labelMapping[label]) {
          contactsToFetch.set(contactId, { 
            ...contactsToFetch.get(contactId),
            legacyKey: labelMapping[label] 
          });
        }
        
        // Check dynamic labels from field mappings
        if (additionalLabelsLower.includes(label)) {
          contactsToFetch.set(contactId, {
            ...contactsToFetch.get(contactId),
            dynamicLabel: assocType.label // preserve original case
          });
        }
      }
    }

    console.log('Labeled contacts to fetch:', Array.from(contactsToFetch.entries()));

    // Fetch contact details for each labeled contact
    for (const [contactId, { legacyKey, dynamicLabel }] of contactsToFetch) {
      try {
        const contactResponse = await hubspotRequest(
          accessToken,
          `/crm/v3/objects/contacts/${contactId}?properties=firstname,lastname,email,phone`
        );

        const contactData: LabeledContact = {
          firstName: contactResponse.properties.firstname || '',
          lastName: contactResponse.properties.lastname || '',
          email: contactResponse.properties.email || '',
          phone: contactResponse.properties.phone || '',
          properties: contactResponse.properties,
        };

        // Populate legacy labeled contacts
        if (legacyKey) {
          labeledContacts[legacyKey] = contactData;
          console.log(`Fetched ${legacyKey}:`, contactData);
        }

        // Populate dynamic company contacts by label
        if (dynamicLabel) {
          companyContacts[dynamicLabel] = contactData;
          console.log(`Fetched company contact '${dynamicLabel}':`, contactData);
        }
      } catch (e) {
        console.error(`Failed to fetch contact ${contactId}:`, e);
      }
    }
  } catch (e) {
    console.error('Failed to fetch labeled contacts:', e);
  }

  return { labeledContacts, companyContacts };
}

// Fetch a HubSpot owner by ID. Name and email come from HubSpot; the phone
// comes from the dealer's own Settings and nowhere else -- see _shared/rep-phone.ts.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchOwner(accessToken: string, supabase: any, ownerId: string, portalId: string): Promise<any | null> {
  try {
    const ownerResponse = await hubspotRequest(accessToken, `/crm/v3/owners/${ownerId}`);
    const owner = {
      id: ownerResponse.id,
      firstName: ownerResponse.firstName,
      lastName: ownerResponse.lastName,
      email: ownerResponse.email || null,
      phone: null as string | null,
    };
    console.log('Owner fetched:', owner.firstName, owner.lastName, 'email:', owner.email);

    owner.phone = await fetchRepPhone(supabase, portalId, ownerResponse);
    return owner;
  } catch (e) {
    console.error('Failed to fetch owner:', e);
    return null;
  }
}

/**
 * The rep's phone for documents, from this portal's commission-user settings.
 *
 * Deliberately does NOT read HubSpot's owner phone: it is often blank or holds
 * a main-office number, and a dealer cannot correct it from this app. Settings
 * is the field they can edit, so Settings is the only source. A dealer who has
 * not filled it in gets no phone rather than a wrong one.
 *
 * Scoped to the portal's own dealer account, so one portal's rep numbers can
 * never surface in another's documents.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchRepPhone(supabase: any, portalId: string, ownerResponse: any): Promise<string | null> {
  try {
    const { data: dealer } = await supabase
      .from('dealer_accounts')
      .select('id')
      .eq('hubspot_portal_id', portalId)
      .maybeSingle();
    if (!dealer?.id) return null;

    const { data: rows } = await supabase
      .from('commission_user_settings')
      .select('hubspot_user_id, hubspot_user_name, phone')
      .eq('dealer_account_id', dealer.id);

    const phone = resolveRepPhone(rows, ownerResponse);
    if (phone) console.log('Rep phone from settings:', phone);
    return phone;
  } catch (_phoneErr) {
    // Non-critical: a document without a rep phone still generates.
    return null;
  }
}

// Fetch the first associated company (and its labeled contacts) for any anchor object.
async function fetchCompanyForAnchor(
  accessToken: string,
  fromObjectType: string,
  fromId: string,
  companyPropsNeeded: Set<string>,
  companyContactLabels: Set<string>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<{ company: any | null; labeledContacts: LabeledContacts; companyContacts: CompanyContacts }> {
  let company = null;
  let labeledContacts: LabeledContacts = {
    shippingContact: null,
    apContact: null,
    itContact: null,
  };
  let companyContacts: CompanyContacts = {};

  try {
    const companyAssociations = await hubspotRequest(
      accessToken,
      `/crm/v3/objects/${fromObjectType}/${fromId}/associations/companies`
    );

    if (companyAssociations.results?.length > 0) {
      const companyId = companyAssociations.results[0].id;
      // Fetch company with all address fields including delivery (Ship To) and AP (Bill To) addresses
      // Use dynamic company properties list
      const companyPropsString = Array.from(companyPropsNeeded).join(',');

      const companyResponse = await hubspotRequest(
        accessToken,
        `/crm/v3/objects/companies/${companyId}?properties=${companyPropsString}`
      );

      // Helper to validate if a value looks like a valid ZIP code (not a 2-letter state)
      const isValidZip = (val: string | null | undefined): boolean => {
        if (!val) return false;
        const trimmed = val.trim();
        // ZIP codes contain digits and are not just 2 letters (state abbreviation)
        if (/^\d{5}(-\d{4})?$/.test(trimmed)) return true; // US ZIP
        if (/^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/.test(trimmed)) return true; // Canadian postal
        // Reject if it's exactly 2 letters (state abbreviation)
        if (/^[A-Za-z]{2}$/.test(trimmed)) return false;
        // Accept if it contains any digits
        return /\d/.test(trimmed);
      };

      // Get the best delivery ZIP value (try multiple fields, validate each)
      const rawDeliveryZips = [
        companyResponse.properties.zip__del_,
        companyResponse.properties.zip_code__del_,
        companyResponse.properties.postal_code__del_,
      ];
      const deliveryZip = rawDeliveryZips.find(isValidZip) || '';

      console.log('Delivery ZIP candidates:', rawDeliveryZips, 'Selected:', deliveryZip);

      company = {
        companyId: companyResponse.id,
        name: companyResponse.properties.name,
        address: companyResponse.properties.address,
        address2: companyResponse.properties.address2,
        city: companyResponse.properties.city,
        state: companyResponse.properties.state,
        zip: companyResponse.properties.zip,
        phone: companyResponse.properties.phone,
        domain: companyResponse.properties.domain,
        // eAutomate (via CEO Juice) writes the account number to
        // `unique_customer_number`; `customer_number` is the legacy field.
        customerNumber: companyResponse.properties.customer_number
          || companyResponse.properties.unique_customer_number
          || '',
        // Printed on the lease. Absent stays absent -- an empty string here
        // renders as a blank field rather than a fabricated account number.
        accountNumber: companyResponse.properties.account_number
          || companyResponse.properties.trimmed_account_number___department
          || companyResponse.properties.trimmed_account_number
          || null,
        federalEin: companyResponse.properties.federal_ein || null,
        // Ship To (Delivery) Address
        deliveryAddress: companyResponse.properties.street_address__del_ || '',
        deliveryAddress2: companyResponse.properties.street_address_line_2__del_ || '',
        deliveryCity: companyResponse.properties.city__del_ || '',
        deliveryState: companyResponse.properties.state__del_ || '',
        deliveryZip: deliveryZip,
        // Bill To (AP) Address (2 underscores)
        apAddress: companyResponse.properties.street_address__ap_ || '',
        apAddress2: companyResponse.properties.street_address_line_2__ap_ || '',
        apCity: companyResponse.properties.city__ap_ || '',
        apState: companyResponse.properties.state__ap_ || '',
        apZip: companyResponse.properties.zip_code__ap_ || '',
      };
      console.log('Company fetched for portal');

      // Fetch labeled contacts from company (pass additional labels from field mappings)
      const contactsResult = await fetchLabeledContacts(accessToken, companyId, Array.from(companyContactLabels));
      labeledContacts = contactsResult.labeledContacts;
      companyContacts = contactsResult.companyContacts;
    }
  } catch (e) {
    console.error('Failed to fetch company:', e);
  }

  return { company, labeledContacts, companyContacts };
}

/**
 * The deal→contact associations a document needs by NAME, not by position.
 *
 * Two roles are printed on the paperwork: whoever reads the meters, and
 * whoever signs. They are told apart by their HubSpot association label, so
 * the v4 endpoint is used — v3 returns ids with no labels at all, which is why
 * these fields rendered blank. Matching is by keyword so a portal that calls
 * the label "Meter Contact", "Meter Reading Contact" or "Signer" all resolve.
 */
type DealContactRole = 'meter' | 'signer';

function roleForLabel(label: string): DealContactRole | null {
  const l = label.toLowerCase();
  if (l.includes('meter')) return 'meter';
  // "Signing Authority" and "Authorized Signer" are both in use across
  // portals, so the whole sign- family matches rather than four fixed words.
  if (l.includes('sign')) return 'signer';
  return null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DealContacts = Record<DealContactRole, any | null>;

// Fetch associated contacts for any anchor object, keeping the labelled ones.
async function fetchContactsForAnchor(
  accessToken: string,
  fromObjectType: string,
  fromId: string,
  contactPropsNeeded: Set<string>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<{ contacts: any[]; dealContacts: DealContacts }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let contacts: any[] = [];
  const dealContacts: DealContacts = { meter: null, signer: null };
  try {
    // v4: the only associations endpoint that carries the labels.
    const contactAssociations = await hubspotRequest(
      accessToken,
      `/crm/v4/objects/${fromObjectType}/${fromId}/associations/contacts`
    );

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const results: any[] = contactAssociations.results ?? [];
    if (results.length > 0) {
      // Roles are resolved BEFORE any truncation: a deal with more than five
      // contacts must not silently drop the one the document needs.
      const roleById = new Map<string, DealContactRole>();
      for (const result of results) {
        const id = String(result.toObjectId ?? result.id);
        for (const assocType of result.associationTypes ?? []) {
          const role = assocType.label ? roleForLabel(String(assocType.label)) : null;
          if (role && !roleById.has(id)) roleById.set(id, role);
        }
      }

      const allIds = results.map((r) => String(r.toObjectId ?? r.id));
      const labelledIds = allIds.filter((id) => roleById.has(id));
      const rest = allIds.filter((id) => !roleById.has(id));
      // Labelled contacts first, then fill the rest of the budget.
      const idsToFetch = [...labelledIds, ...rest].slice(0, Math.max(5, labelledIds.length));

      // Use dynamic contact properties list
      const contactPropsString = Array.from(contactPropsNeeded).join(',');
      const contactPromises = idsToFetch.map(async (id: string) => {
        const contactResponse = await hubspotRequest(
          accessToken,
          `/crm/v3/objects/contacts/${id}?properties=${contactPropsString}`
        );
        return {
          contactId: contactResponse.id,
          firstName: contactResponse.properties.firstname,
          lastName: contactResponse.properties.lastname,
          email: contactResponse.properties.email,
          phone: contactResponse.properties.phone,
          title: contactResponse.properties.jobtitle,
          properties: contactResponse.properties, // Include raw properties
        };
      });
      contacts = await Promise.all(contactPromises);

      for (const contact of contacts) {
        const role = roleById.get(String(contact.contactId));
        if (role && !dealContacts[role]) dealContacts[role] = contact;
      }
      // The labels themselves are logged: when a role comes back empty we need
      // to know whether the portal never labelled anyone or whether the label
      // it uses is one this matcher does not recognise.
      const labelsSeen = results.flatMap((r) =>
        (r.associationTypes ?? []).map((a: { label?: string }) => a.label).filter(Boolean));
      console.log('Contacts fetched:', contacts.length,
        'labelled roles:', Object.keys(dealContacts).filter((k) => dealContacts[k as DealContactRole]),
        'association labels seen:', labelsSeen);
    }
  } catch (e) {
    console.error('Failed to fetch contacts:', e);
  }
  return { contacts, dealContacts };
}

// Fetch a deal's line items (with model/cost/etc mapping and product item_number fallback).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchDealLineItems(
  accessToken: string,
  dealId: string,
  lineItemPropsNeeded: Set<string>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let lineItems: any[] = [];
  try {
    const lineItemAssociations = await hubspotRequest(
      accessToken,
      `/crm/v3/objects/deals/${dealId}/associations/line_items`
    );

    if (lineItemAssociations.results?.length > 0) {
      // Use dynamic line item properties list
      const lineItemPropsString = Array.from(lineItemPropsNeeded).join(',');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const lineItemPromises = lineItemAssociations.results.map(async (assoc: any) => {
        const lineItemResponse = await hubspotRequest(
          accessToken,
          `/crm/v3/objects/line_items/${assoc.id}?properties=${lineItemPropsString}`
        );

        let itemNumber = lineItemResponse.properties.item_number || '';

        // If item_number is empty on the line item, try to get it from the associated product
        if (!itemNumber && lineItemResponse.properties.hs_product_id) {
          try {
            const productResponse = await hubspotRequest(
              accessToken,
              `/crm/v3/objects/products/${lineItemResponse.properties.hs_product_id}?properties=item_number`
            );
            itemNumber = productResponse.properties?.item_number || '';
          } catch (_prodErr) {
            // Non-critical - continue without product item_number
          }
        }

        return {
          id: lineItemResponse.id,
          name: lineItemResponse.properties.name,
          model: lineItemResponse.properties.hs_sku || lineItemResponse.properties.name,
          description: lineItemResponse.properties.description,
          quantity: parseFloat(lineItemResponse.properties.quantity) || 1,
          price: parseFloat(lineItemResponse.properties.price) || 0,
          sku: lineItemResponse.properties.hs_sku,
          itemNumber: itemNumber,
          category: lineItemResponse.properties.hs_product_type,
          condition: lineItemResponse.properties.condition || lineItemResponse.properties.hs_product_condition || '',
          dealer: lineItemResponse.properties.dealer || lineItemResponse.properties.manufacturer || lineItemResponse.properties.vendor || lineItemResponse.properties.hs_line_item_dealer || '',
          machineType: lineItemResponse.properties.color_mono || lineItemResponse.properties.machine_type || 'Color',
          cost: parseFloat(lineItemResponse.properties.unit_cost) || parseFloat(lineItemResponse.properties.hs_cost_of_goods_sold) || 0,
          serial: lineItemResponse.properties.serial_number || '',
          equipmentId: lineItemResponse.properties.equipment_id || '',
          meterMethod: lineItemResponse.properties.meter_method || '',
          meterReadingBW: lineItemResponse.properties.meter_reading_bw || lineItemResponse.properties.meter_reading || '',
          meterReadingColor: lineItemResponse.properties.meter_reading_color || '',
          // Cost-per-copy, as QuoteIQ stamped it. Andrea (8/28): "Unable to see
          // additional information such as volumes and rates for copies. Can
          // not verify project information." The two rates are on every line
          // item; the volumes and overage rates need a QuoteIQ writeback that
          // does not exist yet, so they arrive null and simply drop out.
          cpcMonoRate: numOrNull(lineItemResponse.properties.cpc_mono_rate),
          cpcColorRate: numOrNull(lineItemResponse.properties.cpc_color_rate),
          cpcMonoVolume: numOrNull(lineItemResponse.properties.cpc_mono_volume),
          cpcColorVolume: numOrNull(lineItemResponse.properties.cpc_color_volume),
          cpcMonoOverageRate: numOrNull(lineItemResponse.properties.cpc_mono_overage_rate),
          cpcColorOverageRate: numOrNull(lineItemResponse.properties.cpc_color_overage_rate),
          properties: lineItemResponse.properties, // Include raw properties
        };
      });
      lineItems = await Promise.all(lineItemPromises);
      console.log('Line items fetched:', lineItems.length);
    }
  } catch (e) {
    console.error('Failed to fetch line items:', e);
  }
  return lineItems;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);

    // Accept both GET query params and POST JSON body
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let body: any = {};
    if (req.method !== 'GET') {
      body = await req.json().catch(() => ({} as any));
    }
    const portalId = url.searchParams.get('portalId') || body.portalId || body.portal_id;
    const dealId = url.searchParams.get('dealId') || body.dealId || body.recordId || body.objectId;

    // Anchor object type: which CRM object the app is mounted on (deals or projects)
    const objectType = normalizeAnchorObjectType(
      url.searchParams.get('objectType') || body.objectType || body.object_type
    );

    console.log('Request received - portalId:', portalId, 'dealId:', dealId, 'objectType:', objectType);

    if (!objectType) {
      return new Response(
        JSON.stringify({ error: 'Unsupported objectType' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!portalId || !dealId) {
      return new Response(
        JSON.stringify({ error: 'Missing required parameters' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Validate input formats
    if (!validatePortalId(portalId)) {
      return new Response(
        JSON.stringify({ error: 'Invalid portal ID format' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!validateDealId(dealId)) {
      return new Response(
        JSON.stringify({ error: 'Invalid deal ID format' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const accessToken = await getValidAccessToken(supabase, portalId);
    console.log('Access token obtained');

    // Load field mappings from database
    let fieldMappings: Record<string, any[]> = { global: [] };
    const { data: dealerAccount } = await supabase
      .from('dealer_accounts')
      .select('id')
      .eq('hubspot_portal_id', portalId)
      .maybeSingle();

    if (dealerAccount) {
      const { data: mappingsData } = await supabase
        .from('hubspot_field_mappings')
        .select('*')
        .eq('dealer_account_id', dealerAccount.id);
      
      if (mappingsData) {
        for (const m of mappingsData) {
          const key = m.document_type || 'global';
          if (!fieldMappings[key]) fieldMappings[key] = [];
          fieldMappings[key].push(m);
        }
      }
    }

    // Build dynamic property lists from mappings
    const companyPropsNeeded = new Set(['name', 'address', 'address2', 'city', 'state', 'zip', 'phone', 'domain', 'customer_number', 'unique_customer_number',
      'street_address__del_', 'street_address_line_2__del_', 'city__del_', 'state__del_', 'postal_code__del_', 'zip__del_', 'zip_code__del_',
      'street_address__ap_', 'street_address_line_2__ap_', 'city__ap_', 'state__ap_', 'zip_code__ap_',
      // Printed on the lease paperwork. `account_number` is the one shown at
      // the top of the company record and already carries the trimmed number
      // plus department; the trimmed pair is kept as a fallback for portals
      // where the headline field is empty.
      'account_number', 'trimmed_account_number___department', 'trimmed_account_number',
      'federal_ein']);
    const contactPropsNeeded = new Set(['firstname', 'lastname', 'email', 'phone', 'jobtitle']);
    const dealPropsNeeded = new Set([
      'dealname', 'amount', 'dealstage', 'pipeline', 'closedate', 'hubspot_owner_id', 'hs_object_id',
      // QuoteIQ's writeback (property group `quoteiq_writeback`). The quote the
      // customer was actually shown originates there, so the payment and term
      // it publishes are authoritative over anything this app derives from a
      // rate factor. Fetched here so every anchor gets them for free.
      'lease_payment', 'lease_term_months', 'lease_type', 'lease_provider',
      'locked_for_term', 'margin_amount', 'margin_percent',
      // Which paperwork a deal needs is keyed off the contract type.
      'contract_type',
      // The four-digit salesperson code the paperwork prints beside the rep.
      'sales_rep_number', 'salesperson__',
    ]);
    const lineItemPropsNeeded = new Set(['name', 'description', 'quantity', 'price', 'hs_sku', 'item_number', 'hs_product_id', 'hs_product_type', 'hs_recurring_billing_period', 'hs_cost_of_goods_sold', 'unit_cost', 'condition', 'hs_product_condition', 'dealer', 'manufacturer', 'vendor', 'hs_line_item_dealer', 'color_mono', 'machine_type', 'serial_number', 'equipment_id', 'meter_method', 'meter_reading', 'meter_reading_bw', 'meter_reading_color', 'cpc_mono_rate', 'cpc_color_rate', 'cpc_mono_volume', 'cpc_color_volume', 'cpc_mono_overage_rate', 'cpc_color_overage_rate']);

    // Add properties from field mappings
    for (const mappings of Object.values(fieldMappings)) {
      for (const mapping of mappings) {
        switch (mapping.hubspot_object) {
          case 'company':
            companyPropsNeeded.add(mapping.hubspot_property);
            break;
          case 'contact':
            contactPropsNeeded.add(mapping.hubspot_property);
            break;
          case 'deal':
            dealPropsNeeded.add(mapping.hubspot_property);
            break;
          case 'line_item':
            lineItemPropsNeeded.add(mapping.hubspot_property);
            break;
        }
      }
    }

    console.log('Dynamic properties - deal:', Array.from(dealPropsNeeded).length, 'company:', Array.from(companyPropsNeeded).length);

    // Collect company-contact association labels needed from field mappings
    const companyContactLabels: Set<string> = new Set();
    for (const mappings of Object.values(fieldMappings)) {
      for (const mapping of mappings) {
        if (mapping.hubspot_object === 'contact' &&
            mapping.association_path === 'company_contact' &&
            mapping.association_label) {
          companyContactLabels.add(mapping.association_label);
        }
      }
    }
    console.log('Company contact labels to fetch:', Array.from(companyContactLabels));

    const dealPropsString = Array.from(dealPropsNeeded).join(',');

    // ============================================================
    // TICKET ANCHOR: the app is mounted on a fulfillment ticket.
    //
    // A ticket is not a third kind of record here -- it resolves to the project
    // that contains it and then runs the project path unchanged, so the same
    // saved configurations, document queue and attachments appear from either
    // place. Andrea Villela, 2026-08-31: "at the ticket level... you don't have
    // access to the document queue... So I have to go back to the project, go
    // into the quantum document app, and then consistently going back and
    // forth." Keying a ticket's documents to the ticket itself would rebuild
    // that wall one level down.
    // ============================================================
    let anchorId = dealId;
    let anchorType = objectType;
    let ticketInfo: Record<string, unknown> | null = null;

    if (objectType === 'tickets') {
      const ticketProps = 'subject,hs_pipeline,hs_pipeline_stage,hs_object_id';
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let ticketResponse: any = null;
      try {
        ticketResponse = await hubspotRequest(
          accessToken, `/crm/v3/objects/tickets/${dealId}?properties=${ticketProps}`);
      } catch (err) {
        console.error('Failed to fetch ticket:', err);
        const status = (err as { status?: number })?.status;
        // 403 here means one thing in practice: the app's access token for
        // this portal was issued before `tickets` was a requested scope, and a
        // refresh token keeps the scopes it was granted with. Adding the scope
        // to the app is not enough -- the portal has to reauthorize. Say so,
        // because the alternative is an afternoon spent looking at the card
        // configuration, which is a different setting entirely.
        const message = status === 403
          ? 'This app is not authorized to read tickets in this portal. Add the '
            + '"tickets" scope to the app in the HubSpot developer account, then '
            + 'reinstall (reauthorize) the app in this portal -- an existing '
            + 'token keeps the scopes it was granted with, so the scope alone '
            + 'does not take effect.'
          : status === 404
            ? 'That ticket no longer exists in HubSpot.'
            : 'That ticket could not be read from HubSpot.';
        return new Response(
          JSON.stringify({ error: message, ticketId: dealId, hubspotStatus: status ?? null }),
          { status: status === 403 ? 403 : 502,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }

      ticketInfo = {
        id: ticketResponse.id,
        subject: ticketResponse.properties?.subject || 'Untitled ticket',
        stage: ticketResponse.properties?.hs_pipeline_stage || '',
        pipeline: ticketResponse.properties?.hs_pipeline || '',
        ...(await resolvePipelineLabels(
          accessToken, 'tickets',
          ticketResponse.properties?.hs_pipeline, ticketResponse.properties?.hs_pipeline_stage,
        )),
      };

      let parentProjectId: string | null = null;
      try {
        const assoc = await hubspotRequest(
          accessToken, `/crm/v4/objects/tickets/${dealId}/associations/projects`);
        const projects = assoc.results || [];
        if (projects.length > 0) parentProjectId = String(projects[0].toObjectId);
      } catch (err) {
        console.error('Failed to resolve the ticket\'s project:', err);
      }

      if (parentProjectId) {
        console.log('Ticket', dealId, 'resolved to project', parentProjectId);
        anchorId = parentProjectId;
        anchorType = 'projects';
      } else {
        // A ticket with no project still has work to do: fall back to its own
        // deal so the app opens rather than showing nothing, and say which
        // record it settled on rather than pretending it found the project.
        let fallbackDealId: string | null = null;
        try {
          const assoc = await hubspotRequest(
            accessToken, `/crm/v4/objects/tickets/${dealId}/associations/deals`);
          const deals = assoc.results || [];
          if (deals.length > 0) fallbackDealId = String(deals[0].toObjectId);
        } catch (err) {
          console.error('Failed to resolve the ticket\'s deal:', err);
        }
        if (!fallbackDealId) {
          return new Response(
            JSON.stringify({
              error: 'This ticket is not associated with a project or a deal, so there '
                + 'is nothing to build a document from. Associate it with its '
                + 'fulfillment project and reload.',
              ticketInfo,
            }),
            { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }
        console.log('Ticket', dealId, 'has no project; using deal', fallbackDealId);
        anchorId = fallbackDealId;
        anchorType = 'deals';
      }
    }

    // ============================================================
    // PROJECT ANCHOR: the app is mounted on a HubSpot Project record.
    // The project is the primary record (persistence keys off its ID);
    // company/contacts come from the project's own associations (falling
    // back to the associated deal's), and line items come from the
    // associated deal since HubSpot does not support project<->line_item
    // associations.
    // ============================================================
    if (anchorType === 'projects') {
      console.log('Hydrating project anchor:', anchorId);

      // Fetch the project record (retry without owner property in case it
      // is not defined on the Projects object in this portal)
      // contract_type_proj mirrors the deal's contract_type onto the project,
      // which is the anchor Eakes actually runs the app from.
      const baseProjectProps = 'hs_project_title,hs_pipeline_stage,hs_pipeline,contract_type_proj';
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let projectResponse: any;
      try {
        projectResponse = await hubspotRequest(
          accessToken,
          `/crm/v3/objects/projects/${anchorId}?properties=${baseProjectProps},hubspot_owner_id`
        );
      } catch (_ownerPropErr) {
        projectResponse = await hubspotRequest(
          accessToken,
          `/crm/v3/objects/projects/${anchorId}?properties=${baseProjectProps}`
        );
      }

      const projectInfo = {
        id: projectResponse.id,
        name: projectResponse.properties?.hs_project_title || 'Untitled Project',
        stage: projectResponse.properties?.hs_pipeline_stage || '',
        pipeline: projectResponse.properties?.hs_pipeline || '',
      };
      console.log('Project found:', projectInfo.name);

      // Resolve the first associated deal (line items + fallback context)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let associatedDealResponse: any = null;
      try {
        const assocResponse = await hubspotRequest(
          accessToken,
          `/crm/v4/objects/projects/${anchorId}/associations/deals`
        );
        const associatedDeals = assocResponse.results || [];
        if (associatedDeals.length > 0) {
          const associatedDealId = String(associatedDeals[0].toObjectId);
          associatedDealResponse = await hubspotRequest(
            accessToken,
            `/crm/v3/objects/deals/${associatedDealId}?properties=${dealPropsString}`
          );
          console.log('Associated deal resolved:', associatedDealId);
        }
      } catch (assocErr) {
        console.error('Failed to resolve associated deal for project:', assocErr);
      }

      // Company + labeled contacts: project's own association first, then the deal's
      let companyResult = await fetchCompanyForAnchor(
        accessToken, 'projects', anchorId, companyPropsNeeded, companyContactLabels
      );
      if (!companyResult.company && associatedDealResponse) {
        companyResult = await fetchCompanyForAnchor(
          accessToken, 'deals', associatedDealResponse.id, companyPropsNeeded, companyContactLabels
        );
      }

      // Contacts: project's own association first, then the deal's
      let contactsResult = await fetchContactsForAnchor(accessToken, 'projects', anchorId, contactPropsNeeded);
      let dealContacts = contactsResult.dealContacts;
      if (associatedDealResponse) {
        const dealContactsResult = await fetchContactsForAnchor(accessToken, 'deals', associatedDealResponse.id, contactPropsNeeded);
        // Meter/Signer labels live on the deal's associations, not the
        // project's — resolve them from the deal even when the project has
        // its own contacts.
        dealContacts = dealContactsResult.dealContacts;
        if (contactsResult.contacts.length === 0) {
          contactsResult = dealContactsResult;
        }
      }
      const contacts = contactsResult.contacts;

      // Line items: only available via the associated deal
      const lineItems = associatedDealResponse
        ? await fetchDealLineItems(accessToken, associatedDealResponse.id, lineItemPropsNeeded)
        : [];

      // Owner: project owner if the property exists, else the associated deal's owner
      const ownerId = projectResponse.properties?.hubspot_owner_id
        || associatedDealResponse?.properties?.hubspot_owner_id
        || null;
      const dealOwner = ownerId ? await fetchOwner(accessToken, supabase, ownerId, portalId) : null;

      // Anchor record presented in the deal-shaped slot the frontend expects.
      // dealId/hsObjectId are the PROJECT's ID: all persistence keys off it,
      // which is what lets a ticket see the same documents as its project.
      const deal = {
        dealId: projectResponse.id,
        hsObjectId: projectResponse.properties?.hs_object_id || projectResponse.id,
        dealName: projectInfo.name,
        amount: associatedDealResponse?.properties?.amount
          ? parseFloat(associatedDealResponse.properties.amount)
          : null,
        stage: projectInfo.stage,
        pipeline: projectInfo.pipeline,
        // Labels for display; the raw ids above stay put for anything keying
        // off them.
        ...(await resolvePipelineLabels(
          accessToken, 'projects', projectInfo.pipeline, projectInfo.stage,
        )),
        closeDate: associatedDealResponse?.properties?.closedate || null,
        ownerId,
        // The writeback lives on the deal; a project anchor reads it from the
        // associated deal, the same place its line items come from.
        quoteiq: quoteIqWriteback(associatedDealResponse?.properties),
        // An authoritative sales_rep_number wins across both records; only
        // then may an exact four-digit legacy value fill in.
        salespersonNumber: salespersonNumberFrom(
          projectResponse.properties, associatedDealResponse?.properties,
        ),
        contractType: projectResponse.properties?.contract_type_proj
          || associatedDealResponse?.properties?.contract_type || null,
      };

      // Raw properties: project properties win; associated deal properties fill
      // in underneath so deal-mapped custom document fields still resolve.
      const rawProperties = {
        company: companyResult.company
          ? { ...companyResult.company, ...(associatedDealResponse?.properties || {}), ...(projectResponse.properties || {}) }
          : {},
        deal: { ...(associatedDealResponse?.properties || {}), ...(projectResponse.properties || {}) },
        owner: dealOwner || {},
      };

      const responseData = {
        deal,
        dealOwner,
        company: companyResult.company,
        contacts,
        lineItems,
        labeledContacts: companyResult.labeledContacts,
        companyContacts: companyResult.companyContacts,
        dealContacts,
        properties: rawProperties,
        fieldMappings,
        projectInfo,
        // Present only when the card was opened from a ticket. The documents
        // belong to the project either way; this just says where the rep came
        // from, so the header can show it.
        ticketInfo,
        anchorObjectType: 'projects',
        anchorId: String(anchorId),
        associatedDealId: associatedDealResponse ? String(associatedDealResponse.id) : null,
      };

      console.log('Returning project anchor data, associatedDealId:', responseData.associatedDealId);

      return new Response(
        JSON.stringify(responseData),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // ============================================================
    // DEAL ANCHOR (default): original behavior, unchanged.
    // ============================================================

    // Fetch deal with dynamic properties
    const dealResponse = await hubspotRequest(
      accessToken,
      `/crm/v3/objects/deals/${anchorId}?properties=${dealPropsString}`
    );

    console.log('Deal fetched:', dealResponse.id);

    const deal = {
      dealId: dealResponse.id,
      hsObjectId: dealResponse.properties.hs_object_id || dealResponse.id,
      dealName: dealResponse.properties.dealname,
      amount: dealResponse.properties.amount ? parseFloat(dealResponse.properties.amount) : null,
      stage: dealResponse.properties.dealstage,
      pipeline: dealResponse.properties.pipeline,
      ...(await resolvePipelineLabels(
        accessToken, 'deals',
        dealResponse.properties.pipeline, dealResponse.properties.dealstage,
      )),
      closeDate: dealResponse.properties.closedate,
      ownerId: dealResponse.properties.hubspot_owner_id,
      quoteiq: quoteIqWriteback(dealResponse.properties),
      salespersonNumber: salespersonNumberFrom(dealResponse.properties),
    };

    // Fetch deal owner with phone and email
    const dealOwner = deal.ownerId ? await fetchOwner(accessToken, supabase, deal.ownerId, portalId) : null;

    // Fetch associated company (and labeled contacts) with all address fields
    const { company, labeledContacts, companyContacts } = await fetchCompanyForAnchor(
      accessToken, 'deals', anchorId, companyPropsNeeded, companyContactLabels
    );

    // Fetch associated contacts (from deal)
    const { contacts, dealContacts } = await fetchContactsForAnchor(accessToken, 'deals', anchorId, contactPropsNeeded);

    // Fetch line items with model field
    const lineItems = await fetchDealLineItems(accessToken, anchorId, lineItemPropsNeeded);

    // Build raw properties object for custom field resolution
    const rawProperties = {
      company: company ? { ...company, ...(dealResponse?.properties || {}) } : {},
      deal: dealResponse?.properties || {},
      owner: dealOwner || {},
    };

    const responseData = {
      deal,
      dealOwner,
      company,
      contacts,
      lineItems,
      labeledContacts,
      companyContacts, // Add company contacts keyed by association label
      dealContacts, // Meter / signer contacts, resolved by association label
      // Include raw properties for custom document field resolution
      properties: rawProperties,
      fieldMappings,
      projectInfo: null, // populated only when the app is anchored on a project
      anchorObjectType: 'deals',
      anchorId: String(anchorId),
      associatedDealId: null,
      ticketInfo,
    };

    console.log('Returning data successfully, companyContacts labels:', Object.keys(companyContacts));

    return new Response(
      JSON.stringify(responseData),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error: unknown) {
    console.error('Edge function error:', error instanceof Error ? error.message : 'Unknown error');
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : 'An error occurred processing your request' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
