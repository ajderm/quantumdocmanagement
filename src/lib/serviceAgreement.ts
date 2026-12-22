/**
 * Everything the service agreement works out from other forms.
 *
 * The form used to do this in four separate effects, each writing the whole
 * form back from the same stale copy. Whichever ran last won, so opening a
 * saved agreement could blank its rates, terms and customer number. It is one
 * pure step now: current form in, completed form out.
 */
import { carryFields, followSource, isBlank, type SourceSnapshot } from "./carryOver.ts";
import { billToAddress, shipToAddress, type CompanyAddressFields } from "./companyAddress.ts";
import { rekeyByLine } from "./documentLineItems.ts";

export type RateField = "includesBW" | "includesColor" | "overagesBW" | "overagesColor" | "baseRate";
const RATE_FIELDS: RateField[] = ["includesBW", "includesColor", "overagesBW", "overagesColor", "baseRate"];

export interface AgreementRate {
  includesBW: string; includesColor: string; overagesBW: string; overagesColor: string; baseRate: string;
  baseRateManuallySet?: boolean;
  /** The quote's figures this row was last filled from. */
  fromQuote?: Partial<Record<RateField, string>>;
}

export interface AgreementQuote {
  includedBWCopies?: unknown; includedColorCopies?: unknown; overageBWRate?: unknown; overageColorRate?: unknown;
  serviceBaseRate?: unknown; baseRateManuallySet?: boolean; serviceBillingPeriod?: string;
}

interface Contact { firstName?: string; lastName?: string; email?: string; phone?: string }

export interface AgreementSources {
  company?: (CompanyAddressFields & { name?: string; customerNumber?: string }) | null;
  shippingContact?: Contact | null;
  apContact?: Contact | null;
  quote?: AgreementQuote | null;
  units: { id: string; crmId?: string }[];
}

export interface AgreementLike {
  customerNumber: string;
  shipToCompany: string; shipToAddress: string; shipToCity: string; shipToState: string; shipToZip: string;
  shipToAttn: string; shipToPhone: string; shipToEmail: string;
  billToCompany: string; billToAddress: string; billToCity: string; billToState: string; billToZip: string;
  billToAttn: string; billToPhone: string; billToEmail: string;
  billingPeriod: "monthly" | "quarterly" | "annual";
  rates: Record<string, AgreementRate>;
  serials?: Record<string, string>;
  locations?: Record<string, string>;
  sources?: SourceSnapshot;
}

const EMPTY_RATE: AgreementRate = { includesBW: "", includesColor: "", overagesBW: "", overagesColor: "", baseRate: "" };
export const emptyRate = (): AgreementRate => ({ ...EMPTY_RATE });

const num = (v: unknown) => parseFloat(String(v ?? "").replace(/[$,\s]/g, ""));
const asNumber = (v: unknown) => num(v) || 0;
const fullName = (c?: Contact | null) => `${c?.firstName || ""} ${c?.lastName || ""}`.trim();

/** (included B/W x B/W rate) + (included color x color rate). */
export function calculatedBaseRate(r: AgreementRate): string {
  const total = asNumber(r.includesBW) * asNumber(r.overagesBW) + asNumber(r.includesColor) * asNumber(r.overagesColor);
  if (total > 0) return total.toFixed(2);
  // Zero included copies is a real answer (cost per copy), not a missing one.
  return isBlank(r.includesBW) && isBlank(r.includesColor) ? "" : "0";
}

/** The rep edits one figure on the agreement. */
export function editRate(row: AgreementRate | undefined, field: RateField, value: string): AgreementRate {
  const next: AgreementRate = { ...(row || EMPTY_RATE), [field]: value };
  if (field === "baseRate") next.baseRateManuallySet = true;
  else if (!next.baseRateManuallySet) next.baseRate = calculatedBaseRate(next);
  return next;
}

const quoteFigures = (q: AgreementQuote): Record<RateField, string> => {
  const v = (x: unknown) => (x === null || x === undefined ? "" : String(x));
  return {
    includesBW: v(q.includedBWCopies), includesColor: v(q.includedColorCopies),
    overagesBW: v(q.overageBWRate), overagesColor: v(q.overageColorRate), baseRate: v(q.serviceBaseRate),
  };
};

/** A charge or volume for the whole deal, as opposed to a price per copy. */
const POOLED: RateField[] = ["includesBW", "includesColor", "baseRate"];

/** This machine's service is covered by the charge shown on another row. */
export const isCoveredByFirst = (row: AgreementRate | undefined): boolean => !row || POOLED.every((f) => isBlank(row[f]));

/**
 * Bring one row up to date with the quote, leaving anything the rep changed.
 *
 * The quote has one service charge and one set of included copies for the whole
 * deal. With several machines they go on the first row only, so the agreement
 * adds up to what was quoted. Per-copy rates apply to every machine.
 */
export function rateFromQuote(row: AgreementRate | undefined, quote: AgreementQuote, first = true): AgreementRate {
  const figures = quoteFigures(quote);
  // A quote whose service section was never filled in has nothing to say; one
  // that has been emptied since takes its own figures back out.
  const quoteHasService = RATE_FIELDS.some((f) => asNumber(figures[f]) !== 0);
  const current = row || emptyRate();
  if (!quoteHasService) {
    if (!current.fromQuote || Object.keys(current.fromQuote).length === 0) return current;
    RATE_FIELDS.forEach((f) => (figures[f] = ""));
  }
  if (!first && POOLED.some((f) => asNumber(figures[f]) > 0)) POOLED.forEach((f) => (figures[f] = ""));

  const next: AgreementRate = { ...current };
  const snap = { ...(current.fromQuote || {}) };
  for (const field of RATE_FIELDS) {
    if (field === "baseRate" && current.baseRateManuallySet && snap.baseRate === undefined && !isBlank(current.baseRate)) continue;
    const legacyZero = snap[field] === undefined && !isBlank(current[field]) && asNumber(current[field]) === 0;
    // Before snapshots existed an untouched quote filled rows with "0".
    const base = legacyZero && !current.fromQuote ? "" : current[field];
    const untouched = snap[field] !== undefined && base === snap[field];
    const value = followSource(base, snap[field], figures[field], true);
    next[field] = value;
    if (value === figures[field] && !isBlank(value)) snap[field] = value;
    else if (untouched && isBlank(value)) {
      delete snap[field];
      if (field === "baseRate") next.baseRateManuallySet = false;
    }
  }
  // The quote's base rate was agreed by hand, so editing an included volume
  // here must not quietly replace it with the calculated figure.
  if (quote.baseRateManuallySet && snap.baseRate !== undefined && next.baseRate === snap.baseRate) next.baseRateManuallySet = true;
  // Any figure changed here and the base still follows the formula: keep it so.
  if (!next.baseRateManuallySet) {
    const edited = (["includesBW", "includesColor", "overagesBW", "overagesColor"] as RateField[]).some(
      (f) => snap[f] !== undefined && next[f] !== snap[f],
    );
    if (edited) next.baseRate = calculatedBaseRate(next);
  }
  next.fromQuote = snap;
  return next;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Fill the agreement from the company, contacts and quote.
 * @param isNew no agreement has been saved for this deal yet
 */
export function completeAgreement<T extends AgreementLike>(form: T, src: AgreementSources, isNew: boolean): T {
  const ship = shipToAddress(src.company);
  const bill = billToAddress(src.company);

  let next = carryFields(form, {
    customerNumber: src.company?.customerNumber,
    shipToCompany: src.company?.name, shipToAddress: ship.street, shipToCity: ship.city, shipToState: ship.state, shipToZip: ship.zip,
    shipToAttn: fullName(src.shippingContact), shipToPhone: src.shippingContact?.phone, shipToEmail: src.shippingContact?.email,
    billToCompany: src.company?.name, billToAddress: bill.street, billToCity: bill.city, billToState: bill.state, billToZip: bill.zip,
    billToAttn: fullName(src.apContact), billToPhone: src.apContact?.phone, billToEmail: src.apContact?.email,
  } as Partial<Record<Extract<keyof T, string>, unknown>>);

  let rates = rekeyByLine(next.rates, src.units);
  if (src.quote) {
    const updated: Record<string, AgreementRate> = { ...rates };
    src.units.forEach((unit, i) => (updated[unit.id] = rateFromQuote(rates[unit.id], src.quote!, i === 0)));
    if (!same(updated, rates)) rates = updated;

    // The billing period follows the quote until it is picked on the agreement.
    const period = src.quote.serviceBillingPeriod;
    const last = next.sources?.billingPeriod;
    if (period && period !== last && (isNew ? last === undefined || next.billingPeriod === last : last !== undefined && next.billingPeriod === last)) {
      next = { ...next, billingPeriod: period as T["billingPeriod"], sources: { ...(next.sources || {}), billingPeriod: period } };
    }
  }
  const serials = rekeyByLine(next.serials, src.units);
  const locations = rekeyByLine(next.locations, src.units);
  if (rates !== next.rates) next = { ...next, rates };
  if (next.serials && serials !== next.serials) next = { ...next, serials };
  if (next.locations && locations !== next.locations) next = { ...next, locations };
  return next;
}

/** Dates come back from the database as text. */
export function reviveDate(value: unknown): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return isNaN(d.getTime()) ? null : d;
}

/* ---- Printing ---------------------------------------------------------- */

const plain = (n: number, min: number, max: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: min, maximumFractionDigits: max });

export const formatMoney = (value: unknown): string => {
  const n = num(value);
  return isNaN(n) ? "-" : `$${plain(n, 2, 2)}`;
};

/** Per-copy rates are fractions of a cent: $0.008, not $0.01. */
export const formatCopyRate = (value: unknown): string => {
  const n = num(value);
  return isNaN(n) ? "-" : `$${plain(n, 2, 5)}`;
};

/** Included copies: "4,000", and a plain "0" when nothing is included. */
export const formatVolume = (value: unknown): string => {
  const n = num(value);
  return isNaN(n) ? "-" : plain(n, 0, 0);
};

export interface AgreementTotals {
  /** False for cost per copy, where there is no amount per billing period. */
  hasBaseCharge: boolean;
  perPeriod: number;
  perYear: number;
  periodsPerYear: number;
}

export function agreementTotals(
  units: { id: string }[], rates: Record<string, AgreementRate> | undefined, billingPeriod?: string,
): AgreementTotals {
  const perPeriod = units.reduce((sum, u) => sum + asNumber(rates?.[u.id]?.baseRate), 0);
  const periodsPerYear = billingPeriod === "quarterly" ? 4 : billingPeriod === "annual" ? 1 : 12;
  return { hasBaseCharge: perPeriod > 0, perPeriod, perYear: perPeriod * periodsPerYear, periodsPerYear };
}
