/**
 * The equipment list every document reads.
 *
 * The quote is where equipment is entered, so the live quote is the source.
 * HubSpot's line items are only a copy, written when a quote is saved: they
 * are empty before that, stale after an edit, and carry different ids. Some
 * documents used to read the quote and others the HubSpot copy, which is why
 * a form could show equipment while its own preview said there was none.
 */
export interface QuoteItemLike {
  id: string; model?: string; description?: string; quantity?: number; price?: number; cost?: number;
  sku?: string | null; productType?: string; itemNumber?: string; parentLineItemId?: string; serial?: string;
  equipmentId?: string; location?: string; dealerSource?: string; meterMethod?: string;
}

export interface CrmItemLike {
  id: string; name?: string; model?: string; description?: string; quantity?: number; price?: number; cost?: number;
  sku?: string; category?: string; itemNumber?: string; parentLineItemId?: string; serial?: string;
  equipmentId?: string; location?: string; dealer?: string; meterMethod?: string;
}

export interface DocumentLineItem {
  id: string;
  /** The matching HubSpot line item, when there is exactly one. */
  crmId?: string;
  name: string; model: string; description: string; quantity: number; price: number; cost: number; sku: string;
  category: string; itemNumber: string; parentLineItemId: string; serial: string; equipmentId: string;
  location: string; dealer: string; meterMethod: string;
  /** Serial of each machine on the line, once the installation sheets hold them. */
  unitSerials?: string[];
}

/** What documents receive when the rep has removed every line from the quote. */
export const NO_EQUIPMENT: DocumentLineItem[] = [];

const s = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
const key = (v: unknown): string => s(v).trim().toLowerCase();
const n = (v: unknown): number => Number(v) || 0;

/** HubSpot's copy of a quote line. Ids never match, so it is matched on content. */
function matchCrm(item: QuoteItemLike, crm: CrmItemLike[], used: Set<string>): CrmItemLike | undefined {
  const free = crm.filter((c) => !used.has(c.id));
  const byId = free.find((c) => c.id === item.id);
  if (byId) return byId;
  const num = key(item.itemNumber);
  const names = [key(item.description), key(item.model)].filter(Boolean);
  const sameName = (c: CrmItemLike) => [c.name, c.model, c.description].some((v) => key(v) && names.includes(key(v)));
  return (
    (num ? free.find((c) => key(c.itemNumber) === num && n(c.quantity) === n(item.quantity)) : undefined) ||
    (num ? free.find((c) => key(c.itemNumber) === num) : undefined) ||
    free.find(sameName)
  );
}

export function documentLineItems(
  quoteItems: QuoteItemLike[] | null | undefined,
  crmItems: CrmItemLike[] | null | undefined,
  /** The rep deleted every line; HubSpot's copy must not bring them back. */
  cleared = false,
): DocumentLineItem[] {
  if (cleared && !quoteItems?.length) return NO_EQUIPMENT;
  const crm = crmItems || [];
  if (quoteItems && quoteItems.length > 0) {
    const used = new Set<string>();
    const lines = quoteItems
      // A blank row the rep has added but not filled in is not equipment yet.
      .filter((li) => s(li.model).trim() || s(li.description).trim())
      .map((li) => {
        const match = matchCrm(li, crm, used);
        if (match) used.add(match.id);
        const name = s(li.description).trim() || s(li.model).trim();
        return {
          id: li.id, crmId: match?.id, name, model: s(li.model).trim() || name, description: s(li.description).trim(),
          quantity: n(li.quantity), price: n(li.price), cost: n(li.cost), sku: s(li.sku) || s(li.model),
          category: s(li.productType), itemNumber: s(li.itemNumber), parentLineItemId: s(li.parentLineItemId),
          serial: s(li.serial) || s(match?.serial), equipmentId: s(li.equipmentId) || s(match?.equipmentId),
          location: s(li.location) || s(match?.location), dealer: s(li.dealerSource),
          meterMethod: s(li.meterMethod) || s(match?.meterMethod),
        };
      });
    // An accessory goes where its machine goes.
    const byId = new Map(lines.map((l) => [l.id, l]));
    return lines.map((l) => (l.location ? l : { ...l, location: byId.get(l.parentLineItemId)?.location || "" }));
  }
  return crm.map((li) => ({
    id: li.id, crmId: li.id, name: s(li.name) || s(li.description) || s(li.model), model: s(li.model) || s(li.name),
    description: s(li.description), quantity: n(li.quantity), price: n(li.price), cost: n(li.cost),
    sku: s(li.sku) || s(li.model), category: s(li.category), itemNumber: s(li.itemNumber),
    parentLineItemId: s(li.parentLineItemId), serial: s(li.serial), equipmentId: s(li.equipmentId),
    location: s(li.location), dealer: s(li.dealer), meterMethod: s(li.meterMethod),
  }));
}

type Typed = { id?: string; category?: string; parentLineItemId?: string };
const typeOf = (i: Typed) => key(i.category);

/**
 * Main units only. If nothing is typed as hardware (untyped products), show
 * every line that is neither an accessory nor a service rather than nothing.
 */
export function mainUnits<T extends Typed>(items: T[]): T[] {
  const hw = items.filter((i) => ["hardware", "hw"].includes(typeOf(i)));
  if (hw.length > 0) return hw;
  const rest = items.filter((i) => !["accessory", "acc", "service", "svc"].includes(typeOf(i)) && !i.parentLineItemId);
  // Accessories left behind by a deleted machine are not machines themselves.
  return rest.length > 0 ? rest : withoutOrphans(items);
}

/** Drops accessories whose machine is no longer on the quote. */
export function withoutOrphans<T extends Typed>(items: T[]): T[] {
  const ids = new Set(items.map((i) => i.id));
  return items.filter((i) => !i.parentLineItemId || ids.has(i.parentLineItemId));
}

/** Second column for a unit whose description only repeats its name. */
export function secondaryDescription(item: { name?: string; description?: string; itemNumber?: string }): string {
  const d = s(item.description).trim();
  if (d && key(d) !== key(item.name)) return d;
  return s(item.itemNumber).trim() ? `Item # ${s(item.itemNumber).trim()}` : "";
}

/**
 * Re-key per-line values (rates, serials) saved against ids that are no longer
 * on the quote: agreements saved from HubSpot's ids, or a line that was removed
 * and added again. A value is moved only when its new home is certain.
 */
export function rekeyByLine<V>(
  values: Record<string, V> | undefined,
  items: Pick<DocumentLineItem, "id" | "crmId">[],
): Record<string, V> {
  const current = values || {};
  const ids = new Set(items.map((i) => i.id));
  const orphans = Object.keys(current).filter((k) => !ids.has(k));
  if (orphans.length === 0) return current;
  const next = { ...current };
  let moved = false;
  for (const item of items) {
    if (next[item.id] === undefined && item.crmId && orphans.includes(item.crmId)) {
      next[item.id] = current[item.crmId];
      delete next[item.crmId];
      moved = true;
    }
  }
  const left = Object.keys(next).filter((k) => !ids.has(k));
  const missing = items.filter((i) => next[i.id] === undefined);
  if (left.length === 1 && missing.length === 1 && items.length === 1) {
    next[missing[0].id] = next[left[0]];
    delete next[left[0]];
    moved = true;
  }
  return moved ? next : current;
}

/**
 * Share a quote accessory between identical units. Two units quoted with two
 * finishers get one each; an uneven count goes to the first units.
 */
export function perUnitQuantity(total: number, units: number, instanceIndex: number): number {
  const count = Math.max(0, Math.round(n(total)));
  const u = Math.max(1, Math.round(n(units)));
  return Math.floor(count / u) + (instanceIndex <= count % u ? 1 : 0);
}
