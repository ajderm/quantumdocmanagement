/**
 * Keeping the commission sheet in step with the quote.
 *
 * Prices and costs come from the quote until the rep changes them on the
 * commission sheet. Previously any difference was treated as "the quote
 * changed" and the whole table was replaced, which threw away edited rep
 * costs, conditions and per-line percentages each time the tab was opened.
 */
import { carryFields, type SourceSnapshot } from "./carryOver.ts";
import { billToAddress, cityStateZip, type CompanyAddressFields } from "./companyAddress.ts";

export interface CommissionLine {
  id: string; quantity: number; description: string; billed: number; repCost: number; condition: string;
  dealerSource: string; specialPricing: string; machineType: "Color" | "Mono"; commissionPercent?: number;
  /** Quote values this row was last filled from. */
  fromQuote?: { description: string; billed: number; repCost: number };
}

interface QuoteLine {
  id?: string; quantity?: number; description?: string; model?: string; price?: number; cost?: number;
  condition?: string; dealerSource?: string; machineType?: "Color" | "Mono";
}

export function commissionLineFromQuote(item: QuoteLine): CommissionLine {
  const quantity = item.quantity || 1;
  const values = { description: `${quantity} - ${item.description || item.model || ""}`, billed: item.price || 0, repCost: item.cost || 0 };
  return {
    id: item.id || `li-${item.model || item.description || "item"}`, quantity, ...values,
    condition: item.condition || "New", dealerSource: item.dealerSource || "", specialPricing: "",
    machineType: item.machineType || "Color", fromQuote: values,
  };
}

export function syncCommissionLines(
  current: CommissionLine[] | undefined, quoteItems: QuoteLine[] | undefined, cleared = false,
): CommissionLine[] {
  if (!quoteItems?.length) return cleared ? [] : current || [];
  const byId = new Map((current || []).map((l) => [l.id, l]));
  return quoteItems.map((item) => {
    const fresh = commissionLineFromQuote(item);
    const prev = byId.get(fresh.id);
    if (!prev) return fresh;
    const snap = prev.fromQuote;
    // Without a snapshot there is no telling an edit from an old quote value;
    // the quote wins, as it always has for these.
    const keep = <K extends "description" | "billed" | "repCost">(k: K) => (snap && prev[k] !== snap[k] ? prev[k] : fresh[k]);
    return {
      ...prev, quantity: fresh.quantity, description: keep("description"), billed: keep("billed"), repCost: keep("repCost"),
      dealerSource: prev.dealerSource || fresh.dealerSource, machineType: prev.machineType || fresh.machineType, fromQuote: fresh.fromQuote,
    };
  });
}

/**
 * Sheets saved before edits were tracked. If the sheet was saved after the
 * quote, a cost or price that differs from the quote was typed by the rep and
 * is marked as such. If the quote is newer, the difference is only out of date.
 */
export function markCommissionEdits<T extends { lineItems?: CommissionLine[] }>(
  sheet: T, quoteItems: QuoteLine[] | undefined, sheetSavedAt?: string, quoteSavedAt?: string,
): T {
  // Both autosave within moments of each other; the order inside a couple of
  // minutes says nothing.
  const margin = 2 * 60 * 1000;
  if (!sheetSavedAt || !quoteSavedAt || new Date(sheetSavedAt).getTime() + margin < new Date(quoteSavedAt).getTime()) return sheet;
  const byId = new Map((quoteItems || []).map((i) => [i.id, commissionLineFromQuote(i).fromQuote]));
  return { ...sheet, lineItems: sheet.lineItems?.map((l) => (l.fromQuote || !byId.has(l.id) ? l : { ...l, fromQuote: byId.get(l.id) })) };
}

interface CommissionLike {
  lineItems: CommissionLine[]; approvalAmount: number; buyoutTradeUp: number; sources?: SourceSnapshot;
}

const total = (lines: CommissionLine[]) => lines.reduce((sum, l) => sum + l.billed * l.quantity, 0);
const close = (a: number, b: number) => Math.abs(a - b) < 0.01;

export function syncCommissionWithQuote<T extends CommissionLike>(
  form: T, quote: { lineItems?: QuoteLine[]; retailPrice?: number; itemsCleared?: boolean } | null | undefined, quoteBuyout: number,
): T {
  if (!quote) return form;
  const lineItems = syncCommissionLines(form.lineItems, quote.lineItems, quote.itemsCleared);
  const snap = { ...(form.sources || {}) };

  const follow = (key: "approvalAmount" | "buyoutTradeUp", amount: number, untouchedLegacy: boolean) => {
    const source = Math.round(amount * 100) / 100;
    const current = form[key] || 0;
    if (!source) {
      // Taken off the quote again: take it back off here, unless it was typed here.
      if (snap[key] === undefined || !close(current, Number(snap[key]))) return current;
      delete snap[key];
      return 0;
    }
    const untouched = snap[key] === undefined ? !current || untouchedLegacy : close(current, Number(snap[key]));
    if (untouched || close(current, source)) {
      snap[key] = String(source);
      return source;
    }
    return current;
  };
  const approvalAmount = follow("approvalAmount", quote.retailPrice || 0, close(form.approvalAmount, total(form.lineItems || [])));
  const buyoutTradeUp = follow("buyoutTradeUp", quoteBuyout, false);

  const next = { ...form, lineItems, approvalAmount, buyoutTradeUp, sources: snap };
  return JSON.stringify(next) === JSON.stringify({ ...form, sources: form.sources || {} }) ? form : next;
}

interface CommissionHeader extends CommissionLike {
  salesRepresentative: string; customer: string; orderNumber: string; address: string; cityStateZip: string; county: string;
}

/** Fill a commission sheet from the deal, the company and the quote. */
export function completeCommission<T extends CommissionHeader>(
  form: T,
  src: {
    company?: (CompanyAddressFields & { name?: string; county?: string }) | null;
    orderNumber?: string; salesRepresentative?: string;
    quote?: { lineItems?: QuoteLine[]; retailPrice?: number; itemsCleared?: boolean } | null;
    quoteBuyout: number;
  },
): T {
  const bill = billToAddress(src.company);
  const next = carryFields(form, {
    salesRepresentative: src.salesRepresentative, customer: src.company?.name, orderNumber: src.orderNumber,
    address: bill.street, cityStateZip: cityStateZip(bill.city, bill.state, bill.zip), county: src.company?.county,
  } as Partial<Record<Extract<keyof T, string>, unknown>>);
  return syncCommissionWithQuote(next, src.quote, src.quoteBuyout);
}
