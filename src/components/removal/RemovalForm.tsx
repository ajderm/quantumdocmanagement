import { carryFields, carryRows, type SourceSnapshot } from "@/lib/carryOver";
import { useState, useEffect } from "react";
import { SectionCard, FieldGrid, Field } from "@/components/shared";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FileSignature, FileText, MapPin, MessageSquare, Package, PenLine } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Plus, Trash2 } from "lucide-react";

import { billToAddress, cityStateZip, shipToAddress, type CompanyAddressFields } from "@/lib/companyAddress";
import type { DocumentLineItem } from "@/lib/documentLineItems";

export interface RemovalEquipmentItem {
  id: string;
  qty: string;
  itemNumber: string;
  makeModelDescription: string;
  serialNumber: string;
  fromQuote?: SourceSnapshot;
}

export interface RemovalFormData {
  // Header
  idNumber: string;
  meterBlack: string;
  meterColor: string;
  meterTotal: string;

  // Ship To
  shipToCustomer: string;
  shipToAddress: string;
  shipToCityZip: string;
  shipToPhone: string;
  shipToContact: string;
  shipToEmail: string;

  // Bill To
  billToSameAsShipTo: boolean;
  billToCustomer: string;
  billToAddress: string;
  billToCityZip: string;
  billToPhone: string;
  billToContact: string;
  billToEmail: string;

  // Equipment
  equipmentItems: RemovalEquipmentItem[];
  excludedItemIds?: string[];
  /** Source values each field was last filled from (see lib/carryOver). */
  sources?: SourceSnapshot;

  // Additional Comments
  additionalComments: string;

  // Signature section
  salesRepresentative: string;
  termsInclude?: boolean;
  termsTemplateId?: string;
  termsCustomText?: string;
}

interface Company extends CompanyAddressFields {
  name?: string;
  phone?: string;
}

interface Contact {
  firstName?: string;
  lastName?: string;
  phone?: string;
  email?: string;
}

interface LabeledContacts {
  shippingContact?: Contact;
  apContact?: Contact;
}

interface DealOwner {
  firstName?: string;
  lastName?: string;
}

interface RemovalFormProps {
  company: Company | null;
  labeledContacts: LabeledContacts | null;
  dealOwner: DealOwner | null;
  lineItems: DocumentLineItem[] | null;
  /** Machines being taken away, from the other documents. */
  outgoing: OutgoingEquipment[];
  onFormChange: (data: RemovalFormData) => void;
  savedConfig: RemovalFormData | null;
}

const MAX_EQUIPMENT_ROWS = 20;
const DEFAULT_EQUIPMENT_ROWS = 4;

export function getDefaultRemovalFormData(): RemovalFormData {
  return {
    idNumber: "",
    meterBlack: "",
    meterColor: "",
    meterTotal: "",
    shipToCustomer: "",
    shipToAddress: "",
    shipToCityZip: "",
    shipToPhone: "",
    shipToContact: "",
    shipToEmail: "",
    billToSameAsShipTo: false,
    billToCustomer: "",
    billToAddress: "",
    billToCityZip: "",
    billToPhone: "",
    billToContact: "",
    billToEmail: "",
    equipmentItems: Array.from({ length: DEFAULT_EQUIPMENT_ROWS }, (_, i) => ({
      id: `equip-${Date.now()}-${i}`,
      qty: "",
      itemNumber: "",
      makeModelDescription: "",
      serialNumber: "",
    })),
    additionalComments: "",
    salesRepresentative: "",
  };
}

const isBlankRow = (row: RemovalEquipmentItem) =>
  !row.itemNumber?.trim() && !row.makeModelDescription?.trim() && !row.serialNumber?.trim();

let rowCount = 0;
const blankRow = (): RemovalEquipmentItem => ({
  id: `equip-${Date.now()}-${rowCount++}`,
  qty: "",
  itemNumber: "",
  makeModelDescription: "",
  serialNumber: "",
});

/** Old equipment named on another document of this deal. */
export interface OutgoingEquipment {
  id: string; qty: string; itemNumber: string; makeModelDescription: string; serialNumber: string;
}

export function RemovalForm({
  company,
  labeledContacts,
  dealOwner,
  lineItems,
  outgoing,
  onFormChange,
  savedConfig,
}: RemovalFormProps) {
  /** Fill the receipt from the company, contacts and the other documents. */
  const complete = (form: RemovalFormData): RemovalFormData => {
    const ship = shipToAddress(company);
    const bill = billToAddress(company);
    const name = (c?: Contact | DealOwner | null) => `${c?.firstName || ""} ${c?.lastName || ""}`.trim();
    const sc = labeledContacts?.shippingContact;
    const ap = labeledContacts?.apContact;
    let next = carryFields(form, {
      shipToCustomer: company?.name,
      shipToAddress: ship.street,
      shipToCityZip: cityStateZip(ship.city, ship.state, ship.zip),
      shipToContact: name(sc),
      shipToPhone: sc?.phone,
      shipToEmail: sc?.email,
      billToCustomer: company?.name,
      billToAddress: bill.street,
      billToCityZip: cityStateZip(bill.city, bill.state, bill.zip),
      billToContact: name(ap),
      billToPhone: ap?.phone,
      billToEmail: ap?.email,
      salesRepresentative: name(dealOwner),
    });
    // The customer signs this for machines leaving the building. Those are
    // never the new ones on the quote, so only old equipment named on the
    // installation sheets or the letter of intent is carried over.
    const filled = carryRows<RemovalEquipmentItem>(
      next.equipmentItems.filter((r) => !isBlankRow(r)),
      outgoing.filter((o) => !next.excludedItemIds?.includes(o.id)),
      {
        id: (row) => row.id,
        follow: ["qty", "itemNumber", "serialNumber", "makeModelDescription"],
        hasUserData: (row) => !row.fromQuote,
        emptied: true,
      },
    ).slice(0, MAX_EQUIPMENT_ROWS);
    const spare = next.equipmentItems.filter(isBlankRow);
    const size = Math.max(DEFAULT_EQUIPMENT_ROWS, filled.length, next.equipmentItems.length);
    const equipmentItems = [...filled, ...spare].slice(0, size);
    while (equipmentItems.length < size) equipmentItems.push(blankRow());
    if (JSON.stringify(equipmentItems) !== JSON.stringify(next.equipmentItems)) next = { ...next, equipmentItems };
    return next;
  };

  const [formData, setFormData] = useState<RemovalFormData>(() =>
    complete({ ...getDefaultRemovalFormData(), ...(savedConfig || {}) }),
  );

  useEffect(() => {
    setFormData((prev) => complete(prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company, labeledContacts, dealOwner, outgoing]);

  const addQuotedEquipment = () => {
    setFormData((prev) => {
      const filled = prev.equipmentItems.filter((r) => !isBlankRow(r));
      const have = new Set(filled.map((r) => r.id));
      const added = (lineItems || [])
        .filter((i) => !have.has(i.id))
        .map((i) => ({ id: i.id, qty: String(i.quantity || 1), itemNumber: i.itemNumber || "", makeModelDescription: i.name || "", serialNumber: i.serial || "" }));
      const equipmentItems = [...filled, ...added].slice(0, MAX_EQUIPMENT_ROWS);
      while (equipmentItems.length < DEFAULT_EQUIPMENT_ROWS) equipmentItems.push(blankRow());
      return { ...prev, equipmentItems };
    });
  };

  useEffect(() => {
    onFormChange(formData);
  }, [formData, onFormChange]);

  const updateField = (field: keyof RemovalFormData, value: any) => {
    setFormData((prev) => {
      const updated = { ...prev, [field]: value };

      // If toggling "Same as Ship To", copy Ship To values
      if (field === "billToSameAsShipTo" && value === true) {
        updated.billToCustomer = prev.shipToCustomer;
        updated.billToAddress = prev.shipToAddress;
        updated.billToCityZip = prev.shipToCityZip;
        updated.billToPhone = prev.shipToPhone;
        updated.billToContact = prev.shipToContact;
        updated.billToEmail = prev.shipToEmail;
      }

      return updated;
    });
  };

  const updateEquipmentItem = (index: number, field: keyof RemovalEquipmentItem, value: string) => {
    const newEquipment = [...formData.equipmentItems];
    newEquipment[index] = { ...newEquipment[index], [field]: value };
    setFormData((prev) => ({ ...prev, equipmentItems: newEquipment }));
  };

  const addEquipmentRow = () => {
    if (formData.equipmentItems.length >= MAX_EQUIPMENT_ROWS) return;
    setFormData((prev) => ({
      ...prev,
      equipmentItems: [
        ...prev.equipmentItems,
        {
          id: `equip-${Date.now()}`,
          qty: "",
          itemNumber: "",
          makeModelDescription: "",
          serialNumber: "",
        },
      ],
    }));
  };

  const removeEquipmentRow = (index: number) => {
    if (formData.equipmentItems.length <= 1) return;
    setFormData((prev) => ({
      ...prev,
      equipmentItems: prev.equipmentItems.filter((_, i) => i !== index),
      excludedItemIds: [...(prev.excludedItemIds || []), prev.equipmentItems[index].id],
    }));
  };

  return (
    <div className="space-y-4">
      {/* Header Information */}
      <SectionCard title="Header Information" icon={FileText}>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="space-y-2">
            <Label htmlFor="idNumber">ID Number</Label>
            <Input
              id="idNumber"
              value={formData.idNumber}
              onChange={(e) => updateField("idNumber", e.target.value)}
              placeholder="e.g., RM-12345"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="meterBlack">Meter Black</Label>
            <Input
              id="meterBlack"
              value={formData.meterBlack}
              onChange={(e) => updateField("meterBlack", e.target.value)}
              placeholder="0"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="meterColor">Meter Color</Label>
            <Input
              id="meterColor"
              value={formData.meterColor}
              onChange={(e) => updateField("meterColor", e.target.value)}
              placeholder="0"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="meterTotal">Meter Total</Label>
            <Input
              id="meterTotal"
              value={formData.meterTotal}
              onChange={(e) => updateField("meterTotal", e.target.value)}
              placeholder="0"
            />
          </div>
        </div>
      </SectionCard>

      {/* Ship To / Bill To */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
        <SectionCard title="Ship To" icon={MapPin}>
          <div className="space-y-3">
            <div className="text-sm font-semibold text-muted-foreground">Ship To</div>
            <div className="space-y-2">
              <Label htmlFor="shipToCustomer">Customer</Label>
              <Input
                id="shipToCustomer"
                value={formData.shipToCustomer}
                onChange={(e) => updateField("shipToCustomer", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="shipToAddress">Address</Label>
              <Input
                id="shipToAddress"
                value={formData.shipToAddress}
                onChange={(e) => updateField("shipToAddress", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="shipToCityZip">City, State Zip</Label>
              <Input
                id="shipToCityZip"
                value={formData.shipToCityZip}
                onChange={(e) => updateField("shipToCityZip", e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-2">
                <Label htmlFor="shipToPhone">Phone</Label>
                <Input
                  id="shipToPhone"
                  value={formData.shipToPhone}
                  onChange={(e) => updateField("shipToPhone", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="shipToContact">Contact</Label>
                <Input
                  id="shipToContact"
                  value={formData.shipToContact}
                  onChange={(e) => updateField("shipToContact", e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="shipToEmail">Email</Label>
              <Input
                id="shipToEmail"
                value={formData.shipToEmail}
                onChange={(e) => updateField("shipToEmail", e.target.value)}
              />
            </div>
          </div>
        </SectionCard>
        <SectionCard title="Bill To" icon={MapPin}>
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold text-muted-foreground">Bill To</div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="billToSameAsShipTo"
                  checked={formData.billToSameAsShipTo}
                  onCheckedChange={(checked) => updateField("billToSameAsShipTo", checked === true)}
                />
                <Label htmlFor="billToSameAsShipTo" className="text-xs">
                  Same as Ship To
                </Label>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="billToCustomer">Customer</Label>
              <Input
                id="billToCustomer"
                value={formData.billToCustomer}
                onChange={(e) => updateField("billToCustomer", e.target.value)}
                disabled={formData.billToSameAsShipTo}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="billToAddress">Address</Label>
              <Input
                id="billToAddress"
                value={formData.billToAddress}
                onChange={(e) => updateField("billToAddress", e.target.value)}
                disabled={formData.billToSameAsShipTo}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="billToCityZip">City, State Zip</Label>
              <Input
                id="billToCityZip"
                value={formData.billToCityZip}
                onChange={(e) => updateField("billToCityZip", e.target.value)}
                disabled={formData.billToSameAsShipTo}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-2">
                <Label htmlFor="billToPhone">Phone</Label>
                <Input
                  id="billToPhone"
                  value={formData.billToPhone}
                  onChange={(e) => updateField("billToPhone", e.target.value)}
                  disabled={formData.billToSameAsShipTo}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="billToContact">Contact</Label>
                <Input
                  id="billToContact"
                  value={formData.billToContact}
                  onChange={(e) => updateField("billToContact", e.target.value)}
                  disabled={formData.billToSameAsShipTo}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="billToEmail">Email</Label>
              <Input
                id="billToEmail"
                value={formData.billToEmail}
                onChange={(e) => updateField("billToEmail", e.target.value)}
                disabled={formData.billToSameAsShipTo}
              />
            </div>
          </div>
        </SectionCard>
      </div>

      {/* Equipment */}
      <SectionCard
        title={`Equipment (${formData.equipmentItems.length}/${MAX_EQUIPMENT_ROWS})`}
        icon={Package}
        description="Machines being picked up, not the new ones"
        action={
          <>
            {!!lineItems?.length && (
              <Button type="button" variant="ghost" size="sm" onClick={addQuotedEquipment}>
                Add equipment from the quote
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addEquipmentRow}
              disabled={formData.equipmentItems.length >= MAX_EQUIPMENT_ROWS}
            >
              <Plus className="h-4 w-4 mr-1" />
              Add Row
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <div className="grid grid-cols-12 gap-2 text-xs font-medium text-muted-foreground px-1">
            <div className="col-span-1">Qty</div>
            <div className="col-span-2">Item #</div>
            <div className="col-span-5">Make * Model * Description</div>
            <div className="col-span-3">Serial #</div>
            <div className="col-span-1"></div>
          </div>
          {formData.equipmentItems.map((item, index) => (
            <div key={item.id} className="grid grid-cols-12 gap-2">
              <div className="col-span-1">
                <Input
                  value={item.qty}
                  onChange={(e) => updateEquipmentItem(index, "qty", e.target.value)}
                  placeholder="1"
                  className="h-8 text-sm"
                />
              </div>
              <div className="col-span-2">
                <Input
                  value={item.itemNumber}
                  onChange={(e) => updateEquipmentItem(index, "itemNumber", e.target.value)}
                  placeholder="Item #"
                  className="h-8 text-sm"
                />
              </div>
              <div className="col-span-5">
                <Input
                  value={item.makeModelDescription}
                  onChange={(e) => updateEquipmentItem(index, "makeModelDescription", e.target.value)}
                  placeholder="Make * Model * Description"
                  className="h-8 text-sm"
                />
              </div>
              <div className="col-span-3">
                <Input
                  value={item.serialNumber}
                  onChange={(e) => updateEquipmentItem(index, "serialNumber", e.target.value)}
                  placeholder="Serial #"
                  className="h-8 text-sm"
                />
              </div>
              <div className="col-span-1 flex justify-center">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => removeEquipmentRow(index)}
                  disabled={formData.equipmentItems.length <= 1}
                  className="h-8 w-8 p-0"
                >
                  <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </SectionCard>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
        {/* Additional Comments */}
        <SectionCard title="Additional Comments" icon={MessageSquare}>
          <Textarea
            value={formData.additionalComments}
            onChange={(e) => updateField("additionalComments", e.target.value)}
            placeholder="Enter any additional comments or notes..."
            rows={3}
          />
        </SectionCard>

        {/* Signature Information */}
        <SectionCard title="Signature Information" icon={PenLine}>
          <div className="space-y-2">
            <Label htmlFor="salesRepresentative">Sales Representative</Label>
            <Input
              id="salesRepresentative"
              value={formData.salesRepresentative}
              onChange={(e) => updateField("salesRepresentative", e.target.value)}
              placeholder="Sales rep name"
            />
            <p className="text-xs text-muted-foreground">
              Customer signature fields appear on the output document only
            </p>
          </div>
        </SectionCard>
      </div>

    </div>
  );
}

export default RemovalForm;
