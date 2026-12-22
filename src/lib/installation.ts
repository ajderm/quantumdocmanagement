/**
 * Installation sheets: one per physical unit.
 *
 * A quote line of "2 x C5140" is two installations with two serial numbers.
 * Everything known about the customer is shared between them; everything about
 * the machine is not.
 */
import { mainUnits, perUnitQuantity, withoutOrphans, type DocumentLineItem } from "./documentLineItems.ts";

export interface InstallUnit {
  /** Key the sheet is saved under. */
  id: string;
  itemId: string;
  crmId?: string;
  name: string; model: string; description: string; itemNumber: string; serial: string;
  instanceIndex: number;
  totalInstances: number;
}

export interface AccessoryLine {
  id: string; model: string; description: string; quantity: number; productType: string; itemNumber?: string;
  /** The rep set this unit's quantity by hand; the quote no longer changes it. */
  quantityEdited?: boolean;
  /** Quantity on the quote across all identical units, for reference. */
  quotedQuantity?: number;
}

const type = (i: { category?: string }) => (i.category || "").trim().toLowerCase();
const isHardware = (i: DocumentLineItem) => ["hardware", "hw"].includes(type(i));
const isService = (i: DocumentLineItem) => ["service", "svc"].includes(type(i));

export const hasTypedHardware = (items: DocumentLineItem[]) => items.some(isHardware);

export function installUnits(items: DocumentLineItem[]): InstallUnit[] {
  const installable = withoutOrphans(items).filter((i) => !isService(i));
  // Untyped products: offer everything that could be installed, not nothing.
  const units = hasTypedHardware(items) ? mainUnits(items) : installable;
  return units.flatMap((item) => {
    const total = Math.max(1, Math.round(item.quantity || 1));
    return Array.from({ length: total }, (_, i) => ({
      id: total > 1 ? `${item.id}_${i + 1}` : item.id,
      itemId: item.id, crmId: item.crmId, name: item.name, model: item.model, description: item.description,
      itemNumber: item.itemNumber, serial: total === 1 ? item.serial : "",
      instanceIndex: i + 1, totalInstances: total,
    }));
  });
}

/** This unit's share of the accessories paired with its quote line. */
export function unitAccessories(unit: InstallUnit, items: DocumentLineItem[], saved?: AccessoryLine[]): AccessoryLine[] {
  const byId = new Map((saved || []).map((a) => [a.id, a]));
  return items
    .filter((i) => i.parentLineItemId && i.parentLineItemId === unit.itemId)
    .map((i) => {
      const prev = byId.get(i.id);
      const share = perUnitQuantity(i.quantity, unit.totalInstances, unit.instanceIndex);
      return {
        id: i.id, model: i.model, description: i.description, productType: i.category, itemNumber: i.itemNumber,
        quotedQuantity: i.quantity,
        quantity: prev?.quantityEdited ? prev.quantity : share,
        ...(prev?.quantityEdited ? { quantityEdited: true } : {}),
      };
    });
}

/** Accessories on the quote that no installation sheet will list. */
export function unpairedAccessories(items: DocumentLineItem[]): DocumentLineItem[] {
  if (!hasTypedHardware(items)) return [];
  const ids = new Set(items.map((i) => i.id));
  return items.filter((i) => ["accessory", "acc", "software", "sw"].includes(type(i)) && !ids.has(i.parentLineItemId));
}

/**
 * The saved sheet for a unit, including ones saved before its quantity changed.
 * The first machine can have two (saved alone, and as "1 of 2"): the one the
 * rep worked on last is the right one.
 */
export function savedForUnit<T>(configs: Record<string, T>, unit: InstallUnit): T | undefined {
  const ids = [unit.itemId, unit.crmId].filter(Boolean) as string[];
  const keys = [unit.id, ...ids.map((id) => `${id}_${unit.instanceIndex}`)];
  if (unit.instanceIndex === 1) keys.push(...ids);
  const editedAt = (c: T) => (c as { editedAt?: string }).editedAt || "";
  let best: T | undefined;
  for (const k of keys) {
    const c = configs[k];
    if (c && (!best || editedAt(c) > editedAt(best))) best = c;
  }
  return best;
}

interface CapturedSheet { installedSerial?: string; idNumber?: string }

/**
 * Serials, ids and locations typed on one document, for all the others. The
 * installation sheet is where a serial is read off the machine, so it wins over
 * the quote once every machine on the line has one.
 */
export function withCapturedDetails(
  items: DocumentLineItem[],
  sheets?: Record<string, CapturedSheet>,
  agreement?: { serials?: Record<string, string>; locations?: Record<string, string> } | null,
): DocumentLineItem[] {
  let changed = false;
  const next = items.map((item) => {
    if (["accessory", "acc", "service", "svc"].includes(type(item)) && item.parentLineItemId) return item;
    const units = installUnits([{ ...item, parentLineItemId: "", category: "hardware" }]);
    const captured = units.map((u) => savedForUnit(sheets || {}, u));
    const unitSerials = captured.map((c) => (c?.installedSerial || "").trim());
    const found = [...new Set(unitSerials.filter(Boolean))];
    const complete = unitSerials.every(Boolean);
    const serial =
      found.length && (complete || !item.serial) ? found.join(", ") : item.serial || (agreement?.serials?.[item.id] || "").trim();
    const equipmentId =
      item.equipmentId || [...new Set(captured.map((c) => (c?.idNumber || "").trim()).filter(Boolean))].join(", ");
    const location = item.location || (agreement?.locations?.[item.id] || "").trim();
    if (serial === item.serial && equipmentId === item.equipmentId && location === item.location && !found.length) return item;
    changed = true;
    return { ...item, serial, equipmentId, location, ...(found.length ? { unitSerials } : {}) };
  });
  return changed ? next : items;
}

/** Same customer, same network: worth carrying to the next unit's sheet. */
export const SHARED_FIELDS = [
  "customerNumberOverride", "salesRep", "meterMethod", "cca",
  "shipToCompany", "shipToAddress", "shipToCity", "shipToState", "shipToZip", "shipToAttn", "shipToPhone", "shipToEmail",
  "billToCompany", "billToAddress", "billToCity", "billToState", "billToZip", "billToAttn", "billToPhone", "billToEmail",
  "dealerSetupPrint", "printWindowsComputers", "printMacComputers", "allowPrintFromUSB", "allowMobilePrint",
  "dealerSetupScan", "scanWindowsComputers", "scanMacComputers", "emailAssigned", "emailPassword",
  "itContactName", "itContactPhone", "itContactEmail", "meterContactName", "meterContactPhone", "meterContactEmail",
] as const;
