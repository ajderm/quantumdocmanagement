import { carryFields, carryRows, type SourceSnapshot } from "./carryOver.ts";
import { billToAddress, oneLineAddress, shipToAddress, type CompanyAddressFields } from "./companyAddress.ts";
import { NO_EQUIPMENT, type DocumentLineItem } from "./documentLineItems.ts";

/** What the lease documents take from the quote. */
export interface LeaseQuote {
  selectedTerms?: number[];
  calculatedPayments?: Record<string, number | null>;
  paymentOverrides?: Record<string, number | null>;
  leaseProgram?: string;
}

/** The quoted payment for a term: the rep's override, else the calculated one. */
export function quotedPayment(quote: LeaseQuote | null | undefined, term: unknown): string {
  const t = String(parseInt(String(term ?? ""), 10));
  const payment = Number(quote?.paymentOverrides?.[t] ?? quote?.calculatedPayments?.[t]) || 0;
  return payment > 0 ? payment.toFixed(2) : "";
}

/**
 * The lease term, when it is known. The service agreement's length counts only
 * if it is one of the quoted lease terms: a 12 month service contract on a 60
 * month lease is normal. With several terms quoted the rep has to choose.
 */
export function quotedTerm(quote: LeaseQuote | null | undefined, agreementMonths?: string): string {
  const terms = quote?.selectedTerms || [];
  const months = parseInt(agreementMonths || "", 10);
  if (terms.length === 0) return months ? String(months) : "";
  if (terms.includes(months)) return String(months);
  return terms.length === 1 ? String(terms[0]) : "";
}

/** "Canon C5140", or "Canon C5140 - with fax" when the description adds something. */
export function makeModel(item: { model?: string; name?: string; description?: string }): string {
  const model = (item.model || item.name || "").trim();
  const description = (item.description || "").trim();
  if (!description || description.toLowerCase() === model.toLowerCase()) return model;
  return model ? `${model} - ${description}` : description;
}

export interface LeaseRow {
  lineItemId: string; quantity: number; serialNumber: string; idNumber: string; location: string;
  makeModelDescription: string; fromQuote?: SourceSnapshot;
}

export interface LeaseLike {
  companyLegalName: string; phone: string;
  billingAddress: string; billingCity: string; billingState: string; billingZip: string;
  equipmentAddress: string; equipmentCity: string; equipmentState: string; equipmentZip: string;
  equipmentItems: LeaseRow[];
  termInMonths: string; paymentFrequency: string; firstPaymentDate: Date | null; paymentAmount: string;
  sources?: SourceSnapshot;
}

export const emptyLease = (): LeaseLike => ({
  companyLegalName: "", phone: "", billingAddress: "", billingCity: "", billingState: "", billingZip: "",
  equipmentAddress: "", equipmentCity: "", equipmentState: "", equipmentZip: "", equipmentItems: [],
  termInMonths: "", paymentFrequency: "monthly", firstPaymentDate: null, paymentAmount: "",
});

/**
 * Fill the lease from the company, quote and service agreement. Fields the rep
 * has edited are left alone. Lease funding and the letter of intent read the
 * result too, so they do not depend on the lease tab having been opened.
 */
export function completeLease<T extends LeaseLike>(
  form: T,
  src: {
    company?: (CompanyAddressFields & { name?: string; phone?: string }) | null;
    quote?: LeaseQuote | null;
    agreement?: { contractLengthMonths?: string; effectiveDate?: Date | null } | null;
    items: DocumentLineItem[];
  },
): T {
  type Fields = Partial<Record<Extract<keyof T, string>, unknown>>;
  const equipment = shipToAddress(src.company);
  const billing = billToAddress(src.company);
  let next = carryFields(form, {
    companyLegalName: src.company?.name, phone: src.company?.phone,
    billingAddress: billing.street, billingCity: billing.city, billingState: billing.state, billingZip: billing.zip,
    equipmentAddress: equipment.street, equipmentCity: equipment.city, equipmentState: equipment.state, equipmentZip: equipment.zip,
    termInMonths: quotedTerm(src.quote, src.agreement?.contractLengthMonths),
  } as Fields);
  // The quoted payment is for one term, paid monthly. On any other term or
  // frequency it would be a wrong figure on a contract, so it is taken out.
  const monthly = (next.paymentFrequency || "monthly") === "monthly";
  next = carryFields(next, { paymentAmount: monthly ? quotedPayment(src.quote, next.termInMonths) : "" } as Fields, { clear: !!src.quote });

  const equipmentItems = carryRows<LeaseRow>(
    next.equipmentItems,
    src.items.map((item) => ({
      lineItemId: item.id, quantity: item.quantity, serialNumber: item.serial, idNumber: item.equipmentId,
      location: item.location || oneLineAddress(equipment), makeModelDescription: makeModel(item),
    })),
    {
      id: (row) => row.lineItemId,
      aliases: (row) => [src.items.find((i) => i.id === row.lineItemId)?.crmId],
      follow: ["quantity", "serialNumber", "idNumber", "location", "makeModelDescription"],
      hasUserData: (row) =>
        (!!row.serialNumber && row.serialNumber !== row.fromQuote?.serialNumber) || (!!row.idNumber && row.idNumber !== row.fromQuote?.idNumber),
      emptied: src.items === NO_EQUIPMENT,
    },
  );
  if (equipmentItems !== next.equipmentItems) next = { ...next, equipmentItems };
  if (!next.paymentFrequency) next = { ...next, paymentFrequency: "monthly" };
  if (!next.firstPaymentDate && !next.sources?.firstPaymentDate && src.agreement?.effectiveDate) {
    next = { ...next, firstPaymentDate: src.agreement.effectiveDate, sources: { ...(next.sources || {}), firstPaymentDate: "agreement" } };
  }
  return next;
}
