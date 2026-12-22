/**
 * Which address a document should use.
 *
 * HubSpot companies hold up to three: delivery (Ship To), accounts payable
 * (Bill To) and the main company address. Most customers only have the main
 * one, so every document falls back to it. The rule lives here because it used
 * to be written separately in each form, and the forms that forgot the
 * fallback printed blank addresses.
 */
export interface CompanyAddressFields {
  address?: string | null; address2?: string | null; city?: string | null; state?: string | null; zip?: string | null;
  deliveryAddress?: string | null; deliveryAddress2?: string | null; deliveryCity?: string | null;
  deliveryState?: string | null; deliveryZip?: string | null;
  apAddress?: string | null; apAddress2?: string | null; apCity?: string | null; apState?: string | null; apZip?: string | null;
}

export interface ResolvedAddress {
  line1: string;
  line2: string;
  /** Both street lines, joined for forms that have a single field. */
  street: string;
  city: string;
  state: string;
  zip: string;
}

const t = (v?: string | null) => (v ?? "").trim();

function block(l1?: string | null, l2?: string | null, city?: string | null, state?: string | null, zip?: string | null): ResolvedAddress {
  const line1 = t(l1); const line2 = t(l2);
  return { line1, line2, street: [line1, line2].filter(Boolean).join(", "), city: t(city), state: t(state), zip: t(zip) };
}

const hasLocality = (a: ResolvedAddress) => !!(a.city || a.state || a.zip);

/**
 * Take the preferred address as a whole. Mixing a delivery street with the
 * main office's city produces an address that does not exist, so the main
 * address only completes a preferred one that has no city, state or zip.
 */
function prefer(preferred: ResolvedAddress, main: ResolvedAddress): ResolvedAddress {
  if (!preferred.street) return hasLocality(preferred) && !main.street ? preferred : main;
  if (hasLocality(preferred)) return preferred;
  return { ...preferred, city: main.city, state: main.state, zip: main.zip };
}

const EMPTY = block();

export const mainAddress = (c?: CompanyAddressFields | null): ResolvedAddress =>
  c ? block(c.address, c.address2, c.city, c.state, c.zip) : EMPTY;

export const shipToAddress = (c?: CompanyAddressFields | null): ResolvedAddress =>
  c ? prefer(block(c.deliveryAddress, c.deliveryAddress2, c.deliveryCity, c.deliveryState, c.deliveryZip), mainAddress(c)) : EMPTY;

export const billToAddress = (c?: CompanyAddressFields | null): ResolvedAddress =>
  c ? prefer(block(c.apAddress, c.apAddress2, c.apCity, c.apState, c.apZip), mainAddress(c)) : EMPTY;

/** "Lubbock, TX 79408", without stray commas when a part is missing. */
export function cityStateZip(city?: string | null, state?: string | null, zip?: string | null): string {
  return [[t(city), t(state)].filter(Boolean).join(", "), t(zip)].filter(Boolean).join(" ");
}

/** "2310 Fordham Road, Lubbock, TX 79408" */
export const oneLineAddress = (a: ResolvedAddress): string =>
  [a.street, cityStateZip(a.city, a.state, a.zip)].filter(Boolean).join(", ");

interface QuoteCustomer {
  companyName?: string; address?: string; address2?: string; city?: string; state?: string; zip?: string; phone?: string;
  /** HubSpot values the quote was filled from; see lib/carryOver. */
  sources?: Record<string, string>;
}

/**
 * The customer as the documents should print it: HubSpot's record, plus any
 * name, address or phone corrected on the quote. Without this a corrected
 * address reached the quote and none of the paperwork made from it.
 */
export function companyWithQuoteEdits<C extends CompanyAddressFields & { name?: string; phone?: string }>(
  company: C | null | undefined, quote: QuoteCustomer | null | undefined,
): C | null | undefined {
  if (!company || !quote?.sources) return company;
  const edited = (k: Exclude<keyof QuoteCustomer, "sources">, hubspot?: string | null) =>
    t(quote[k]) !== t(quote.sources?.[k] ?? hubspot);
  const next: C = { ...company };
  let changed = false;
  if (t(quote.companyName) && edited("companyName", company.name)) { next.name = quote.companyName; changed = true; }
  if (t(quote.phone) && edited("phone", company.phone)) { next.phone = quote.phone; changed = true; }
  const moved = edited("address", company.address) || edited("address2", company.address2) || edited("city", company.city) ||
    edited("state", company.state) || edited("zip", company.zip);
  if (moved && t(quote.address)) {
    const was = t(company.address).toLowerCase();
    Object.assign(next, { address: quote.address, address2: quote.address2, city: quote.city, state: quote.state, zip: quote.zip });
    // A delivery or payables address that merely repeated the old one moves too.
    if (was && t(company.deliveryAddress).toLowerCase() === was) {
      Object.assign(next, { deliveryAddress: "", deliveryAddress2: "", deliveryCity: "", deliveryState: "", deliveryZip: "" });
    }
    if (was && t(company.apAddress).toLowerCase() === was) {
      Object.assign(next, { apAddress: "", apAddress2: "", apCity: "", apState: "", apZip: "" });
    }
    changed = true;
  }
  return changed ? next : company;
}
