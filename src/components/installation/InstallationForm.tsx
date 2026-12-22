import { useState, useEffect, useMemo, useRef } from "react";
import { SectionCard, FieldGrid, Field } from "@/components/shared";
import { Switch } from "@/components/ui/switch";
import { Building2, FileSignature, FileText, Package, Users, Plus, Trash2, Download, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { carryFields, type SourceSnapshot } from "@/lib/carryOver";
import { billToAddress, shipToAddress } from "@/lib/companyAddress";
import type { DocumentLineItem } from "@/lib/documentLineItems";
import {
  SHARED_FIELDS,
  hasTypedHardware,
  installUnits,
  savedForUnit,
  unitAccessories,
  unpairedAccessories,
  type AccessoryLine,
  type InstallUnit,
} from "@/lib/installation";

export interface RemovedEquipmentItem {
  id: string;
  qty: number;
  itemNumber: string;
  makeModelDescription: string;
  serial: string;
  meterBW: string;
  meterColor: string;
}

export interface LabeledContact {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
}

export interface LabeledContacts {
  shippingContact: LabeledContact | null;
  apContact: LabeledContact | null;
  itContact: LabeledContact | null;
}

export type LinkedAccessoryItem = AccessoryLine;

export interface InstallationFormData {
  // Selected line item
  selectedLineItemId: string;
  /** When the rep last changed this sheet. */
  editedAt?: string;

  // Installation Report fields
  meterBlack: string;
  meterColor: string;
  meterTotal: string;
  idNumber: string;
  customerNumber: string;
  customerNumberOverride: string;
  salesRep: string;
  meterMethod: string;
  cca: string;

  // Customer Ship To
  shipToCompany: string;
  shipToAddress: string;
  shipToCity: string;
  shipToState: string;
  shipToZip: string;
  shipToAttn: string;
  shipToPhone: string;
  shipToEmail: string;

  // Customer Bill To
  billToCompany: string;
  billToAddress: string;
  billToCity: string;
  billToState: string;
  billToZip: string;
  billToAttn: string;
  billToPhone: string;
  billToEmail: string;

  // Equipment Installed (auto-populated from selected line item)
  installedQty: number;
  installedModel: string;
  installedDescription: string;
  installedItemNumber: string;
  installedSerial: string;
  installedMacAddress: string;
  installedIpAddress: string;

  // Linked accessories/software for this hardware
  linkedAccessories: LinkedAccessoryItem[];

  // Networking - Dealer Setup Print
  dealerSetupPrint: string;
  printWindowsComputers: string;
  printMacComputers: string;
  allowPrintFromUSB: string;
  allowMobilePrint: string;

  // Networking - Dealer Setup Scan
  dealerSetupScan: string;
  scanWindowsComputers: string;
  scanMacComputers: string;
  emailAssigned: string;
  emailPassword: string;

  // Additional Contacts
  itContactName: string;
  itContactPhone: string;
  itContactEmail: string;
  meterContactName: string;
  meterContactPhone: string;
  meterContactEmail: string;

  // Equipment Removed
  removedEquipment: RemovedEquipmentItem[];

  // Removal Instructions
  removalInstructions: string;
  /** Source values each field was last filled from (see lib/carryOver). */
  sources?: SourceSnapshot;
  termsInclude?: boolean;
  termsTemplateId?: string;
  termsCustomText?: string;
}

interface InstallationFormProps {
  company: any;
  dealOwner: any;
  meterMethods: string[];
  ccaValue: string;
  portalId: string;
  onFormChange: (data: InstallationFormData) => void;
  /** Every sheet of this deal by unit id, including edits not saved yet. */
  sheets: Record<string, InstallationFormData>;
  /** Unit that was open last, so coming back to the tab reopens it. */
  initialUnitId?: string;
  labeledContacts?: LabeledContacts;
  items: DocumentLineItem[];
  defaultMeterMethod?: string;
}

const MAX_REMOVED_EQUIPMENT = 10;

const emptyInstallation = (): InstallationFormData => ({
  selectedLineItemId: "",
  meterBlack: "",
  meterColor: "",
  meterTotal: "",
  idNumber: "",
  customerNumber: "",
  customerNumberOverride: "",
  salesRep: "",
  meterMethod: "",
  cca: "",
  shipToCompany: "",
  shipToAddress: "",
  shipToCity: "",
  shipToState: "",
  shipToZip: "",
  shipToAttn: "",
  shipToPhone: "",
  shipToEmail: "",
  billToCompany: "",
  billToAddress: "",
  billToCity: "",
  billToState: "",
  billToZip: "",
  billToAttn: "",
  billToPhone: "",
  billToEmail: "",
  installedQty: 1,
  installedModel: "",
  installedDescription: "",
  installedItemNumber: "",
  installedSerial: "",
  installedMacAddress: "",
  installedIpAddress: "",
  dealerSetupPrint: "",
  printWindowsComputers: "",
  printMacComputers: "",
  allowPrintFromUSB: "",
  allowMobilePrint: "",
  dealerSetupScan: "",
  scanWindowsComputers: "",
  scanMacComputers: "",
  emailAssigned: "",
  emailPassword: "",
  itContactName: "",
  itContactPhone: "",
  itContactEmail: "",
  meterContactName: "",
  meterContactPhone: "",
  meterContactEmail: "",
  removedEquipment: [],
  removalInstructions: "",
  linkedAccessories: [],
});

export function InstallationForm({
  company,
  dealOwner,
  meterMethods,
  ccaValue,
  portalId,
  onFormChange,
  sheets,
  initialUnitId,
  labeledContacts,
  items,
  defaultMeterMethod,
}: InstallationFormProps) {
  const units = useMemo(() => installUnits(items), [items]);
  const showingAllItems = items.length > 0 && !hasTypedHardware(items);
  const unpaired = useMemo(() => unpairedAccessories(items), [items]);

  // Equipment pull from HubSpot
  const [equipmentAvailable, setEquipmentAvailable] = useState<boolean | null>(null);
  const [pullingEquipment, setPullingEquipment] = useState(false);
  const equipmentCheckedRef = useRef(false);

  // Check if equipment custom object exists on first render
  useEffect(() => {
    if (equipmentCheckedRef.current || !portalId) return;
    equipmentCheckedRef.current = true;

    (async () => {
      try {
        const { data } = await supabase.functions.invoke("hubspot-get-equipment", {
          body: { action: "check", portalId },
        });
        setEquipmentAvailable(data?.available || false);
      } catch {
        setEquipmentAvailable(false);
      }
    })();
  }, [portalId]);

  const pullEquipmentFromHubSpot = async () => {
    const companyId = company?.companyId || company?.hsObjectId || company?.id;
    if (!companyId || !portalId) {
      toast.info("This deal has no company in HubSpot, so there is no equipment to pull");
      return;
    }

    setPullingEquipment(true);
    try {
      const { data, error } = await supabase.functions.invoke("hubspot-get-equipment", {
        body: { action: "get_company_equipment", portalId, companyId },
      });

      if (error || !data?.equipment?.length) {
        toast.info(
          data?.equipment?.length === 0 ? "No active equipment found for this customer" : "Failed to pull equipment",
        );
        return;
      }

      // Map HubSpot equipment records to RemovedEquipmentItem format
      const items: RemovedEquipmentItem[] = data.equipment.map((eq: any) => ({
        id: `hs-eq-${eq.id}-${Date.now()}`,
        qty: 1,
        itemNumber: eq.equipmentNumber || "",
        makeModelDescription: [eq.make, eq.model].filter(Boolean).join(" ") || eq.type || "",
        serial: eq.serial || "",
        meterBW: "",
        meterColor: "",
      }));

      setFormData((prev) => ({
        ...prev,
        removedEquipment: [...prev.removedEquipment, ...items].slice(0, MAX_REMOVED_EQUIPMENT),
      }));
      toast.success(`Pulled ${items.length} equipment record${items.length !== 1 ? "s" : ""} from HubSpot`);
    } catch (err) {
      console.error("Equipment pull error:", err);
      toast.error("Failed to pull equipment from HubSpot");
    } finally {
      setPullingEquipment(false);
    }
  };

  /**
   * Fill a unit's sheet from the quote, the company and its contacts. Fields
   * the rep has changed are left alone; see lib/carryOver.
   */
  const complete = (form: InstallationFormData, unit: InstallUnit): InstallationFormData => {
    const ship = shipToAddress(company);
    const bill = billToAddress(company);
    const name = (c?: { firstName?: string; lastName?: string } | null) =>
      `${c?.firstName || ""} ${c?.lastName || ""}`.trim();
    const shipping = labeledContacts?.shippingContact;
    const ap = labeledContacts?.apContact;
    const it = labeledContacts?.itContact;

    const next = carryFields(form, {
      installedModel: unit.model,
      installedDescription: unit.description || unit.name,
      installedItemNumber: unit.itemNumber,
      installedSerial: unit.serial,
      salesRep: name(dealOwner),
      cca: ccaValue,
      customerNumber: company?.customerNumber,
      meterMethod: defaultMeterMethod,
      shipToCompany: company?.name,
      shipToAddress: ship.street,
      shipToCity: ship.city,
      shipToState: ship.state,
      shipToZip: ship.zip,
      shipToAttn: name(shipping),
      shipToPhone: shipping?.phone,
      shipToEmail: shipping?.email,
      billToCompany: company?.name,
      billToAddress: bill.street,
      billToCity: bill.city,
      billToState: bill.state,
      billToZip: bill.zip,
      billToAttn: name(ap),
      billToPhone: ap?.phone,
      billToEmail: ap?.email,
      itContactName: name(it),
      itContactPhone: it?.phone,
      itContactEmail: it?.email,
    });
    const linkedAccessories = unitAccessories(unit, items, form.linkedAccessories);
    if (JSON.stringify(linkedAccessories) === JSON.stringify(form.linkedAccessories)) return next;
    return { ...next, linkedAccessories };
  };

  /** Open a unit: its own sheet if there is one, else a new one. */
  const openUnit = (unit: InstallUnit, from?: InstallationFormData): InstallationFormData => {
    const saved = savedForUnit(sheets, unit);
    const base: InstallationFormData = { ...emptyInstallation(), ...(saved || {}), selectedLineItemId: unit.id };
    // A second identical machine goes to the same customer and network, so
    // those answers carry over. Serial, MAC, IP and meters never do.
    if (!saved && from) {
      SHARED_FIELDS.forEach((f) => {
        base[f] = from[f];
        if (from.sources?.[f] !== undefined) base.sources = { ...(base.sources || {}), [f]: from.sources[f] };
      });
    }
    return complete(base, unit);
  };

  const [formData, setFormData] = useState<InstallationFormData>(() => {
    // With a single unit there is nothing to choose, so open it.
    const first = units.find((u) => u.id === initialUnitId) || (units.length === 1 ? units[0] : undefined);
    return first ? openUnit(first) : emptyInstallation();
  });

  const currentUnit = units.find((u) => u.id === formData.selectedLineItemId);

  // Follow changes on the quote, company and contacts while the sheet is open.
  useEffect(() => {
    if (!currentUnit) return;
    setFormData((prev) => (prev.selectedLineItemId === currentUnit.id ? complete(prev, currentUnit) : prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, company, dealOwner, ccaValue, labeledContacts, defaultMeterMethod]);

  // Notify parent of changes
  useEffect(() => {
    if (formData.selectedLineItemId) onFormChange(formData);
  }, [formData, onFormChange]);

  const updateField = <K extends keyof InstallationFormData>(field: K, value: InstallationFormData[K]) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  // The sheet being left is already in `sheets`, and its save is queued under
  // its own id, so switching cannot lose it.
  const handleLineItemChange = (unitId: string) => {
    const unit = units.find((u) => u.id === unitId);
    if (unit) setFormData((prev) => openUnit(unit, prev.selectedLineItemId ? prev : undefined));
  };

  const updateAccessoryQuantity = (id: string, value: string) => {
    const quantity = Math.max(0, parseInt(value, 10) || 0);
    setFormData((prev) => ({
      ...prev,
      linkedAccessories: prev.linkedAccessories.map((a) => (a.id === id ? { ...a, quantity, quantityEdited: true } : a)),
    }));
  };

  const resetAccessoryQuantity = (id: string) => {
    if (!currentUnit) return;
    setFormData((prev) => ({
      ...prev,
      linkedAccessories: unitAccessories(
        currentUnit,
        items,
        prev.linkedAccessories.map((a) => (a.id === id ? { ...a, quantityEdited: false } : a)),
      ),
    }));
  };

  const addRemovedEquipment = () => {
    if (formData.removedEquipment.length >= MAX_REMOVED_EQUIPMENT) {
      return;
    }
    setFormData((prev) => ({
      ...prev,
      removedEquipment: [
        ...prev.removedEquipment,
        {
          id: `removed-${Date.now()}`,
          qty: 1,
          itemNumber: "",
          makeModelDescription: "",
          serial: "",
          meterBW: "",
          meterColor: "",
        },
      ],
    }));
  };

  const updateRemovedEquipment = (index: number, field: keyof RemovedEquipmentItem, value: string | number) => {
    setFormData((prev) => {
      const newItems = [...prev.removedEquipment];
      newItems[index] = { ...newItems[index], [field]: value };
      return { ...prev, removedEquipment: newItems };
    });
  };

  const removeRemovedEquipment = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      removedEquipment: prev.removedEquipment.filter((_, i) => i !== index),
    }));
  };

  const getEffectiveCustomerNumber = () => {
    return formData.customerNumberOverride || formData.customerNumber || "";
  };

  return (
    <div className="space-y-6">
      {/* Hardware Item Selector */}
      <SectionCard
        title={showingAllItems ? "Select Line Item" : "Select Hardware Item"}
        icon={Package}
        description="Choose which item this installation document covers"
        action={
          <Badge variant="secondary">
            {units.length} {showingAllItems ? "item" : "unit"}
            {units.length !== 1 ? "s" : ""}
          </Badge>
        }
      >
        {showingAllItems && (
          <p className="text-xs text-amber-600 mb-3">
            Tip: Set the Type column to "Hardware" on the Quote tab to separate hardware from accessories for grouped
            install docs.
          </p>
        )}
        <Select value={formData.selectedLineItemId} onValueChange={handleLineItemChange}>
          <SelectTrigger>
            <SelectValue placeholder="Select a hardware item to create installation doc..." />
          </SelectTrigger>
          <SelectContent>
            {units.map((unit) => (
              <SelectItem key={unit.id} value={unit.id}>
                {unit.name}
                {unit.totalInstances > 1 ? ` (${unit.instanceIndex} of ${unit.totalInstances})` : ""}
                {sheets[unit.id]?.installedSerial ? ` - S/N ${sheets[unit.id].installedSerial}` : ""}
              </SelectItem>
            ))}
            {units.length === 0 && (
              <SelectItem value="none" disabled>
                Add equipment on the Quote tab first
              </SelectItem>
            )}
          </SelectContent>
        </Select>
      </SectionCard>

      {formData.selectedLineItemId && (
        <>
          {/* Installation Report Section */}
          <SectionCard title="Installation Report" icon={FileText}>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <Label>Meter (Black)</Label>
                <Input
                  value={formData.meterBlack}
                  onChange={(e) => updateField("meterBlack", e.target.value)}
                  className="h-8 text-sm"
                  placeholder="0"
                />
              </div>
              <div>
                <Label>Meter (Color)</Label>
                <Input
                  value={formData.meterColor}
                  onChange={(e) => updateField("meterColor", e.target.value)}
                  className="h-8 text-sm"
                  placeholder="0"
                />
              </div>
              <div>
                <Label>Meter (Total)</Label>
                <Input
                  value={formData.meterTotal}
                  onChange={(e) => updateField("meterTotal", e.target.value)}
                  className="h-8 text-sm"
                  placeholder="0"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>ID Number</Label>
                <Input
                  value={formData.idNumber}
                  onChange={(e) => updateField("idNumber", e.target.value)}
                  className="h-8 text-sm"
                />
              </div>
              <div>
                <Label>Customer Number</Label>
                <Input
                  value={getEffectiveCustomerNumber() || ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    setFormData((prev) => ({ ...prev, customerNumberOverride: v, ...(v ? {} : { customerNumber: "" }) }));
                  }}
                  className="h-8 text-sm"
                  placeholder={formData.customerNumber || "From HubSpot"}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Sales Rep</Label>
                <Input
                  value={formData.salesRep}
                  onChange={(e) => updateField("salesRep", e.target.value)}
                  className="h-8 text-sm"
                />
              </div>
              <div>
                <Label>Meter Method</Label>
                <Select value={formData.meterMethod} onValueChange={(value) => updateField("meterMethod", value)}>
                  <SelectTrigger className="h-8 text-sm">
                    <SelectValue placeholder="Select..." />
                  </SelectTrigger>
                  <SelectContent>
                    {meterMethods.map((method) => (
                      <SelectItem key={method} value={method}>
                        {method}
                      </SelectItem>
                    ))}
                    {meterMethods.length === 0 && (
                      <SelectItem value="none" disabled>
                        Configure in Settings
                      </SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label>CCA</Label>
              <Input
                value={formData.cca}
                onChange={(e) => updateField("cca", e.target.value)}
                className="h-8 text-sm"
              />
            </div>
          </SectionCard>

          <Separator />

          {/* Equipment Installed Section */}
          <SectionCard title="Equipment (Installed)" icon={Package}>
            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-1">
                <Label>Qty</Label>
                <Input
                  type="number"
                  value={formData.installedQty}
                  onChange={(e) => updateField("installedQty", parseInt(e.target.value) || 1)}
                  className="h-8 text-sm text-center"
                />
              </div>
              <div className="col-span-3">
                <Label>Model</Label>
                <Input
                  value={formData.installedModel}
                  onChange={(e) => updateField("installedModel", e.target.value)}
                  className="h-8 text-sm"
                />
              </div>
              <div className="col-span-8">
                <Label>Description</Label>
                <Input
                  value={formData.installedDescription}
                  onChange={(e) => updateField("installedDescription", e.target.value)}
                  className="h-8 text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <Label>Serial #</Label>
                <Input
                  value={formData.installedSerial}
                  onChange={(e) => updateField("installedSerial", e.target.value)}
                  className="h-8 text-sm"
                />
              </div>
              <div>
                <Label>MAC Address</Label>
                <Input
                  value={formData.installedMacAddress}
                  onChange={(e) => updateField("installedMacAddress", e.target.value)}
                  className="h-8 text-sm"
                />
              </div>
              <div>
                <Label>IP Address</Label>
                <Input
                  value={formData.installedIpAddress}
                  onChange={(e) => updateField("installedIpAddress", e.target.value)}
                  className="h-8 text-sm"
                />
              </div>
            </div>

            {/* Linked Accessories */}
            {formData.linkedAccessories.length > 0 && (
              <div className="mt-4">
                <div className="flex items-baseline justify-between mb-2">
                  <Label className="text-xs font-medium text-muted-foreground">Accessories on this unit</Label>
                  {currentUnit && currentUnit.totalInstances > 1 && (
                    <span className="text-[11px] text-muted-foreground">
                      Quote quantities split across {currentUnit.totalInstances} units
                    </span>
                  )}
                </div>
                <div className="space-y-1">
                  {formData.linkedAccessories.map((acc) => (
                    <div
                      key={acc.id}
                      className={`flex items-center gap-3 bg-muted/30 rounded px-2 py-1.5 ${acc.quantity === 0 ? "opacity-60" : ""}`}
                    >
                      <Input
                        type="number"
                        min={0}
                        aria-label={`Quantity of ${acc.model} on this unit`}
                        value={acc.quantity}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => updateAccessoryQuantity(acc.id, e.target.value)}
                        className="h-8 w-16 shrink-0 text-sm text-center"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-medium truncate" title={acc.model}>
                          {acc.model}
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate">
                          {[
                            acc.itemNumber && `Item # ${acc.itemNumber}`,
                            acc.description && acc.description !== acc.model && acc.description,
                            acc.quantity === 0 && "not printed on this sheet",
                          ]
                            .filter(Boolean)
                            .join(" - ")}
                        </div>
                      </div>
                      {acc.quantityEdited && (
                        <button
                          type="button"
                          onClick={() => resetAccessoryQuantity(acc.id)}
                          className="text-[11px] text-muted-foreground hover:text-foreground underline shrink-0"
                        >
                          Reset to quote
                        </button>
                      )}
                      <Badge variant="secondary" className="text-[10px] shrink-0">
                        {acc.productType || "Accessory"}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {unpaired.length > 0 && (
              <p className="mt-3 text-xs text-amber-700">
                Not on any installation sheet because {unpaired.length === 1 ? "it is" : "they are"} not paired with a unit
                on the Quote tab: {unpaired.map((i) => i.name).join(", ")}
              </p>
            )}
          </SectionCard>

          <Separator />

          {/* Customer addresses - two cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <SectionCard title="Ship To" icon={Building2}>
              <div className="space-y-3">
                <div>
                  <Label>Company</Label>
                  <Input
                    value={formData.shipToCompany}
                    onChange={(e) => updateField("shipToCompany", e.target.value)}
                    className="h-8 text-sm"
                  />
                </div>
                <div>
                  <Label>Address</Label>
                  <Input
                    value={formData.shipToAddress}
                    onChange={(e) => updateField("shipToAddress", e.target.value)}
                    className="h-8 text-sm"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <Input
                    value={formData.shipToCity}
                    onChange={(e) => updateField("shipToCity", e.target.value)}
                    className="h-8 text-sm"
                    placeholder="City"
                  />
                  <Input
                    value={formData.shipToState}
                    onChange={(e) => updateField("shipToState", e.target.value)}
                    className="h-8 text-sm"
                    placeholder="State"
                  />
                  <Input
                    value={formData.shipToZip}
                    onChange={(e) => updateField("shipToZip", e.target.value)}
                    className="h-8 text-sm"
                    placeholder="ZIP"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label>ATTN</Label>
                    <Input
                      value={formData.shipToAttn}
                      onChange={(e) => updateField("shipToAttn", e.target.value)}
                      className="h-8 text-sm"
                    />
                  </div>
                  <div>
                    <Label>Phone</Label>
                    <Input
                      value={formData.shipToPhone}
                      onChange={(e) => updateField("shipToPhone", e.target.value)}
                      className="h-8 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <Label>Email</Label>
                  <Input
                    value={formData.shipToEmail}
                    onChange={(e) => updateField("shipToEmail", e.target.value)}
                    className="h-8 text-sm"
                  />
                </div>
              </div>
            </SectionCard>
            <SectionCard title="Bill To" icon={Building2}>
              <div className="space-y-3">
                <div>
                  <Label>Company</Label>
                  <Input
                    value={formData.billToCompany}
                    onChange={(e) => updateField("billToCompany", e.target.value)}
                    className="h-8 text-sm"
                  />
                </div>
                <div>
                  <Label>Address</Label>
                  <Input
                    value={formData.billToAddress}
                    onChange={(e) => updateField("billToAddress", e.target.value)}
                    className="h-8 text-sm"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <Input
                    value={formData.billToCity}
                    onChange={(e) => updateField("billToCity", e.target.value)}
                    className="h-8 text-sm"
                    placeholder="City"
                  />
                  <Input
                    value={formData.billToState}
                    onChange={(e) => updateField("billToState", e.target.value)}
                    className="h-8 text-sm"
                    placeholder="State"
                  />
                  <Input
                    value={formData.billToZip}
                    onChange={(e) => updateField("billToZip", e.target.value)}
                    className="h-8 text-sm"
                    placeholder="ZIP"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label>ATTN</Label>
                    <Input
                      value={formData.billToAttn}
                      onChange={(e) => updateField("billToAttn", e.target.value)}
                      className="h-8 text-sm"
                    />
                  </div>
                  <div>
                    <Label>Phone</Label>
                    <Input
                      value={formData.billToPhone}
                      onChange={(e) => updateField("billToPhone", e.target.value)}
                      className="h-8 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <Label>Email</Label>
                  <Input
                    value={formData.billToEmail}
                    onChange={(e) => updateField("billToEmail", e.target.value)}
                    className="h-8 text-sm"
                  />
                </div>
              </div>
            </SectionCard>
          </div>

          <Separator />

          {/* Networking + contacts row */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
            <div className="lg:col-span-2">
              <SectionCard title="Networking" icon={FileText}>
                <div className="grid grid-cols-2 gap-6">
                  {/* Dealer Setup - Print */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-medium text-muted-foreground">Dealer Setup - Print</h4>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label>Dealer Setup Print</Label>
                        <Select
                          value={formData.dealerSetupPrint}
                          onValueChange={(v) => updateField("dealerSetupPrint", v)}
                        >
                          <SelectTrigger className="h-8 text-sm">
                            <SelectValue placeholder="Select..." />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Yes">Yes</SelectItem>
                            <SelectItem value="No">No</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label>Windows Computers</Label>
                        <Input
                          type="number"
                          min="0"
                          value={formData.printWindowsComputers}
                          onChange={(e) => updateField("printWindowsComputers", e.target.value)}
                          className="h-8 text-sm"
                          placeholder="0"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label>Mac Computers</Label>
                        <Input
                          type="number"
                          min="0"
                          value={formData.printMacComputers}
                          onChange={(e) => updateField("printMacComputers", e.target.value)}
                          className="h-8 text-sm"
                          placeholder="0"
                        />
                      </div>
                      <div>
                        <Label>Allow Print From USB</Label>
                        <Select
                          value={formData.allowPrintFromUSB}
                          onValueChange={(v) => updateField("allowPrintFromUSB", v)}
                        >
                          <SelectTrigger className="h-8 text-sm">
                            <SelectValue placeholder="Select..." />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Yes">Yes</SelectItem>
                            <SelectItem value="No">No</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div>
                      <Label>Allow Mobile Print</Label>
                      <Select
                        value={formData.allowMobilePrint}
                        onValueChange={(v) => updateField("allowMobilePrint", v)}
                      >
                        <SelectTrigger className="h-8 text-sm">
                          <SelectValue placeholder="Select..." />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Yes">Yes</SelectItem>
                          <SelectItem value="No">No</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Dealer Setup - Scan */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-medium text-muted-foreground">Dealer Setup - Scan</h4>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label>Dealer Setup Scan</Label>
                        <Select
                          value={formData.dealerSetupScan}
                          onValueChange={(v) => updateField("dealerSetupScan", v)}
                        >
                          <SelectTrigger className="h-8 text-sm">
                            <SelectValue placeholder="Select..." />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Yes">Yes</SelectItem>
                            <SelectItem value="No">No</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label>Windows Computers</Label>
                        <Input
                          type="number"
                          min="0"
                          value={formData.scanWindowsComputers}
                          onChange={(e) => updateField("scanWindowsComputers", e.target.value)}
                          className="h-8 text-sm"
                          placeholder="0"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label>Mac Computers</Label>
                        <Input
                          type="number"
                          min="0"
                          value={formData.scanMacComputers}
                          onChange={(e) => updateField("scanMacComputers", e.target.value)}
                          className="h-8 text-sm"
                          placeholder="0"
                        />
                      </div>
                      <div>
                        <Label>Email Assigned to Copier</Label>
                        <Input
                          value={formData.emailAssigned}
                          onChange={(e) => updateField("emailAssigned", e.target.value)}
                          className="h-8 text-sm"
                        />
                      </div>
                    </div>
                    <div>
                      <Label>Password</Label>
                      <Input
                        value={formData.emailPassword}
                        onChange={(e) => updateField("emailPassword", e.target.value)}
                        className="h-8 text-sm"
                      />
                    </div>
                  </div>
                </div>
              </SectionCard>
            </div>
            <div className="space-y-4">
              <SectionCard title="IT Contact" icon={Users}>
                <div className="space-y-2">
                  <Input
                    value={formData.itContactName}
                    onChange={(e) => updateField("itContactName", e.target.value)}
                    className="h-8 text-sm"
                    placeholder="Name"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      value={formData.itContactPhone}
                      onChange={(e) => updateField("itContactPhone", e.target.value)}
                      className="h-8 text-sm"
                      placeholder="Phone"
                    />
                    <Input
                      value={formData.itContactEmail}
                      onChange={(e) => updateField("itContactEmail", e.target.value)}
                      className="h-8 text-sm"
                      placeholder="Email"
                    />
                  </div>
                </div>
              </SectionCard>
              <SectionCard title="Meter Contact" icon={Users}>
                <div className="space-y-2">
                  <Input
                    value={formData.meterContactName}
                    onChange={(e) => updateField("meterContactName", e.target.value)}
                    className="h-8 text-sm"
                    placeholder="Name"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      value={formData.meterContactPhone}
                      onChange={(e) => updateField("meterContactPhone", e.target.value)}
                      className="h-8 text-sm"
                      placeholder="Phone"
                    />
                    <Input
                      value={formData.meterContactEmail}
                      onChange={(e) => updateField("meterContactEmail", e.target.value)}
                      className="h-8 text-sm"
                      placeholder="Email"
                    />
                  </div>
                </div>
              </SectionCard>
            </div>
          </div>

          <Separator />

          {/* Equipment Removed */}
          <SectionCard
            title="Equipment (Removed)"
            icon={Package}
            action={
              <>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">
                    {formData.removedEquipment.length}/{MAX_REMOVED_EQUIPMENT}
                  </span>
                  {equipmentAvailable && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={pullEquipmentFromHubSpot}
                      disabled={pullingEquipment || formData.removedEquipment.length >= MAX_REMOVED_EQUIPMENT}
                    >
                      {pullingEquipment ? (
                        <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                      ) : (
                        <Download className="h-4 w-4 mr-1" />
                      )}
                      Pull from HubSpot
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addRemovedEquipment}
                    disabled={formData.removedEquipment.length >= MAX_REMOVED_EQUIPMENT}
                  >
                    <Plus className="h-4 w-4 mr-1" />
                    Add
                  </Button>
                </div>
              </>
            }
          >
            {formData.removedEquipment.length === 0 ? (
              <p className="text-xs text-muted-foreground italic">No removed equipment</p>
            ) : (
              <div className="space-y-2">
                {formData.removedEquipment.map((item, index) => (
                  <div key={item.id} className="grid grid-cols-7 gap-2 items-end">
                    <div>
                      <Label>Qty</Label>
                      <Input
                        type="number"
                        value={item.qty}
                        onChange={(e) => updateRemovedEquipment(index, "qty", parseInt(e.target.value) || 1)}
                        className="h-8 text-sm"
                      />
                    </div>
                    <div>
                      <Label>Item #</Label>
                      <Input
                        value={item.itemNumber}
                        onChange={(e) => updateRemovedEquipment(index, "itemNumber", e.target.value)}
                        className="h-8 text-sm"
                      />
                    </div>
                    <div className="col-span-2">
                      <Label>Make/Model/Description</Label>
                      <Input
                        value={item.makeModelDescription}
                        onChange={(e) => updateRemovedEquipment(index, "makeModelDescription", e.target.value)}
                        className="h-8 text-sm"
                      />
                    </div>
                    <div>
                      <Label>Serial</Label>
                      <Input
                        value={item.serial}
                        onChange={(e) => updateRemovedEquipment(index, "serial", e.target.value)}
                        className="h-8 text-sm"
                      />
                    </div>
                    <div>
                      <Label>Meter (BW)</Label>
                      <Input
                        value={item.meterBW}
                        onChange={(e) => updateRemovedEquipment(index, "meterBW", e.target.value)}
                        className="h-8 text-sm"
                      />
                    </div>
                    <div className="flex gap-1">
                      <div className="flex-1">
                        <Label>Meter (COL)</Label>
                        <Input
                          value={item.meterColor}
                          onChange={(e) => updateRemovedEquipment(index, "meterColor", e.target.value)}
                          className="h-8 text-sm"
                        />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 mt-5 text-destructive"
                        onClick={() => removeRemovedEquipment(index)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>

          {/* Removal Instructions */}
          <SectionCard title="Removal Instructions" icon={FileText}>
            <Textarea
              value={formData.removalInstructions}
              onChange={(e) => updateField("removalInstructions", e.target.value)}
              placeholder="Enter removal instructions..."
              className="min-h-[80px]"
            />
          </SectionCard>
        </>
      )}
    </div>
  );
}
