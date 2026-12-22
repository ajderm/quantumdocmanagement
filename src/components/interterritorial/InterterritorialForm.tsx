import { QuantityInput } from "@/components/shared/QuantityInput";
import { calendarDate } from "@/lib/calendarDate";
import { useState, useEffect, useRef } from "react";
import { SectionCard, FieldGrid, Field, DealTermsOverride } from "@/components/shared";
import { Switch } from "@/components/ui/switch";
import { Building2, FileSignature, FileText, Package } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CalendarIcon, Plus, Trash2 } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";

const PAYMENT_FREQUENCIES = [
  { value: "Monthly", label: "Monthly" },
  { value: "Quarterly", label: "Quarterly" },
  { value: "Semi-Annually", label: "Semi-Annually" },
  { value: "Annually", label: "Annually" },
];

import { carryFields, carryRows, type SourceSnapshot } from "@/lib/carryOver";
import { oneLineAddress, shipToAddress, type CompanyAddressFields } from "@/lib/companyAddress";
import { mainUnits, NO_EQUIPMENT, type DocumentLineItem } from "@/lib/documentLineItems";
import { formatVolume } from "@/lib/serviceAgreement";

export interface InterterritorialEquipmentItem {
  id: string;
  qty: number;
  vendorProductCode: string;
  description: string;
  price: number;
  cost: number;
  fee: number;
  fromQuote?: SourceSnapshot;
}

export interface InterterritorialRemovalItem {
  id: string;
  qty: number;
  description: string;
  serial: string;
  meters: string;
  instructions: string;
}

export interface InterterritorialFormData {
  overrideTerms?: boolean;
  overrideTermsText?: string;
  // Header
  requestedInstallDate: Date | null;

  // Originating Dealer (pre-filled from Settings, overridable)
  originatingName: string;
  originatingBillTo: string;
  originatingPhone: string;
  originatingAttn: string;
  originatingEmail: string;
  originatingCca: string;

  // Installing Dealer (manual entry)
  installingName: string;
  installingAddress: string;
  installingPhone: string;
  installingAttn: string;
  installingEmail: string;
  installingCca: string;
  installingDealerNumber: string;

  // Customer Installed To (from FMV Lease Equipment Address)
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  customerAttn: string;
  customerEmail: string;
  customerFax: string;

  // Equipment To Be Installed
  equipmentItems: InterterritorialEquipmentItem[];

  // Service Agreement
  serviceBaseCharge: string;
  serviceIncludes: string;
  serviceOverageBW: string;
  serviceOverageColor: string;
  serviceFrequency: string;
  serviceBillTo: string;

  // Removal Equipment
  removalEquipment: InterterritorialRemovalItem[];
  /** Quote lines the rep took off this form; they are not added back. */
  excludedItemIds?: string[];
  /** Source values each field was last filled from (see lib/carryOver). */
  sources?: SourceSnapshot;
  termsInclude?: boolean;
  termsTemplateId?: string;
  termsCustomText?: string;
}

interface DealerInfo {
  companyName: string;
  address: string;
  phone: string;
  website: string;
  logoUrl?: string;
}

interface DealerSettings {
  cca_value?: string;
}

interface FMVLeaseFormData {
  companyLegalName?: string;
  equipmentAddress?: string;
  equipmentCity?: string;
  equipmentState?: string;
  equipmentZip?: string;
  phone?: string;
}

interface ServiceAgreementFormData {
  rates?: Record<
    string,
    {
      baseRate?: string;
      includesBW?: string;
      includesColor?: string;
      overagesBW?: string;
      overagesColor?: string;
    }
  >;
  contractLengthMonths?: string;
  // Ship To fields for Customer Installed To
  shipToCompany?: string;
  shipToAddress?: string;
  shipToCity?: string;
  shipToState?: string;
  shipToZip?: string;
  shipToAttn?: string;
  shipToPhone?: string;
  shipToEmail?: string;
}

interface QuoteFormData {
  preparedByPhone?: string;
}

interface InterterritorialFormProps {
  standardTerms?: string;
  formData: InterterritorialFormData;
  onChange: (data: InterterritorialFormData) => void;
  dealerInfo: DealerInfo | null;
  dealerSettings: DealerSettings;
  dealOwner: { firstName?: string; lastName?: string; email?: string } | null;
  company: (CompanyAddressFields & { name?: string; phone?: string }) | null;
  /** Used when no service agreement names one. */
  customerContact?: { firstName?: string; lastName?: string; email?: string; phone?: string } | null;
  lineItems: DocumentLineItem[];
  fmvLeaseFormData: FMVLeaseFormData | null;
  serviceAgreementFormData: ServiceAgreementFormData | null;
  quoteFormData: QuoteFormData | null;
  /**
   * When true, the equipment Cost field is editable (admins only).
   * Defaults to false so non-admins and the loading state see Cost as read-only,
   * matching the rule that only super-admins can zero out equipment cost on ITTs.
   */
  canEditCost?: boolean;
}

const MAX_REMOVAL_EQUIPMENT = 10;

export function InterterritorialForm({
  standardTerms,
  formData,
  onChange,
  dealerInfo,
  dealerSettings,
  dealOwner,
  company,
  customerContact,
  lineItems,
  fmvLeaseFormData,
  serviceAgreementFormData,
  quoteFormData,
  canEditCost = false,
}: InterterritorialFormProps) {
  // Fill the form from the dealer account, quote and service agreement whenever
  // one of those changes. Fields the rep has edited are left alone.
  const formRef = useRef(formData);
  formRef.current = formData;
  useEffect(() => {
    const current = formRef.current;
    const sa = serviceAgreementFormData;
    const ship = sa?.shipToAddress?.trim()
      ? { street: sa.shipToAddress, city: sa.shipToCity || "", state: sa.shipToState || "", zip: sa.shipToZip || "", line1: "", line2: "" }
      : shipToAddress(company);
    const unit = mainUnits(lineItems)[0];
    const rate = sa?.rates ? sa.rates[unit?.id] || Object.values(sa.rates)[0] : null;
    const includes = [
      rate?.includesBW ? `${formatVolume(rate.includesBW)} B/W` : "",
      rate?.includesColor ? `${formatVolume(rate.includesColor)} Color` : "",
    ]
      .filter(Boolean)
      .join(", ");

    let next = carryFields(current, {
      originatingName: dealerInfo?.companyName,
      originatingBillTo: dealerInfo?.address,
      originatingPhone: quoteFormData?.preparedByPhone || dealerInfo?.phone,
      originatingAttn: dealOwner ? `${dealOwner.firstName || ""} ${dealOwner.lastName || ""}`.trim() : "",
      originatingEmail: dealOwner?.email,
      originatingCca: dealerSettings.cca_value,
      customerName: sa?.shipToCompany || company?.name,
      customerAddress: oneLineAddress(ship),
      customerPhone: sa?.shipToPhone || customerContact?.phone || company?.phone,
      customerAttn: sa?.shipToAttn || `${customerContact?.firstName || ""} ${customerContact?.lastName || ""}`.trim(),
      customerEmail: sa?.shipToEmail || customerContact?.email,
      serviceBaseCharge: rate?.baseRate,
      serviceIncludes: includes,
      serviceOverageBW: rate?.overagesBW,
      serviceOverageColor: rate?.overagesColor,
    });
    const equipmentItems = carryRows<InterterritorialEquipmentItem>(
      next.equipmentItems,
      lineItems.filter((item) => !next.excludedItemIds?.includes(item.id)).map((item) => ({
        id: item.id,
        qty: item.quantity,
        vendorProductCode: item.itemNumber || item.sku || item.model,
        price: item.price,
        cost: item.cost,
        fee: 0,
        description: item.description || item.name,
      })),
      {
        id: (row) => row.id,
        aliases: (row) => [lineItems.find((i) => i.id === row.id)?.crmId],
        follow: ["qty", "vendorProductCode", "price", "cost", "description"],
        // Rows added by hand never came from the quote.
        hasUserData: (row) => !!row.fee || !row.fromQuote,
        emptied: lineItems === NO_EQUIPMENT,
      },
    );
    if (equipmentItems !== next.equipmentItems) next = { ...next, equipmentItems };
    if (next !== current) onChange(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealerInfo, dealerSettings, dealOwner, company, customerContact, lineItems, fmvLeaseFormData, serviceAgreementFormData, quoteFormData]);

  const updateField = <K extends keyof InterterritorialFormData>(field: K, value: InterterritorialFormData[K]) => {
    onChange({ ...formData, [field]: value });
  };

  const updateEquipmentItem = (index: number, field: keyof InterterritorialEquipmentItem, value: string | number) => {
    const newItems = [...formData.equipmentItems];
    newItems[index] = { ...newItems[index], [field]: value };
    onChange({ ...formData, equipmentItems: newItems });
  };

  const addRemovalEquipment = () => {
    if (formData.removalEquipment.length >= MAX_REMOVAL_EQUIPMENT) return;
    onChange({
      ...formData,
      removalEquipment: [
        ...formData.removalEquipment,
        {
          id: `removal-${Date.now()}`,
          qty: 1,
          description: "",
          serial: "",
          meters: "",
          instructions: "",
        },
      ],
    });
  };

  const updateRemovalEquipment = (index: number, field: keyof InterterritorialRemovalItem, value: string | number) => {
    const newItems = [...formData.removalEquipment];
    newItems[index] = { ...newItems[index], [field]: value };
    onChange({ ...formData, removalEquipment: newItems });
  };

  const removeRemovalEquipment = (index: number) => {
    onChange({
      ...formData,
      removalEquipment: formData.removalEquipment.filter((_, i) => i !== index),
    });
  };

  const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  // Cost is per unit, so it counts once for each unit.
  const totalCost = formData.equipmentItems.reduce((sum, item) => sum + (item.cost || 0) * (item.qty || 0), 0);

  const calculateTotalFee = () => {
    return formData.equipmentItems.reduce((sum, item) => sum + (item.fee || 0), 0);
  };

  return (
    <div className="space-y-6">
      {/* Header - Requested Install Date */}
      <SectionCard title="Request Details" icon={FileText}>
        <div className="space-y-2">
          <Label>Requested Install Date</Label>
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                className={cn(
                  "w-full justify-start text-left font-normal",
                  !formData.requestedInstallDate && "text-muted-foreground",
                )}
              >
                <CalendarIcon className="mr-2 h-4 w-4" />
                {formData.requestedInstallDate ? format(formData.requestedInstallDate, "MM/dd/yyyy") : "Select date"}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <Calendar
                mode="single"
                selected={formData.requestedInstallDate || undefined}
                onSelect={(date) => updateField("requestedInstallDate", calendarDate(date))}
                initialFocus
                className="pointer-events-auto"
              />
            </PopoverContent>
          </Popover>
        </div>
      </SectionCard>

      {/* Three-Column Dealer Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Originating Dealer */}
        <SectionCard title="Originating Dealer" icon={FileText}>
          <div className="space-y-1">
            <Label>Name</Label>
            <Input
              value={formData.originatingName}
              onChange={(e) => updateField("originatingName", e.target.value)}
              className="h-8 text-sm"
            />
          </div>
          <div className="space-y-1">
            <Label>Bill To Address</Label>
            <Input
              value={formData.originatingBillTo}
              onChange={(e) => updateField("originatingBillTo", e.target.value)}
              className="h-8 text-sm"
            />
          </div>
          <div className="space-y-1">
            <Label>Phone</Label>
            <Input
              value={formData.originatingPhone}
              onChange={(e) => updateField("originatingPhone", e.target.value)}
              className="h-8 text-sm"
            />
          </div>
          <div className="space-y-1">
            <Label>ATTN (Sales Rep)</Label>
            <Input
              value={formData.originatingAttn}
              onChange={(e) => updateField("originatingAttn", e.target.value)}
              className="h-8 text-sm"
            />
          </div>
          <div className="space-y-1">
            <Label>Email</Label>
            <Input
              value={formData.originatingEmail}
              onChange={(e) => updateField("originatingEmail", e.target.value)}
              className="h-8 text-sm"
            />
          </div>
          <div className="space-y-1">
            <Label>CCA</Label>
            <Input
              value={formData.originatingCca}
              onChange={(e) => updateField("originatingCca", e.target.value)}
              className="h-8 text-sm"
            />
          </div>
        </SectionCard>

        {/* Installing Dealer */}
        <SectionCard title="Installing Dealer" icon={FileText}>
          <div className="space-y-1">
            <Label>Name</Label>
            <Input
              value={formData.installingName}
              onChange={(e) => updateField("installingName", e.target.value)}
              className="h-8 text-sm"
              placeholder="Enter installing dealer name"
            />
          </div>
          <div className="space-y-1">
            <Label>Address</Label>
            <Input
              value={formData.installingAddress}
              onChange={(e) => updateField("installingAddress", e.target.value)}
              className="h-8 text-sm"
              placeholder="Enter address"
            />
          </div>
          <div className="space-y-1">
            <Label>Phone</Label>
            <Input
              value={formData.installingPhone}
              onChange={(e) => updateField("installingPhone", e.target.value)}
              className="h-8 text-sm"
              placeholder="Enter phone"
            />
          </div>
          <div className="space-y-1">
            <Label>ATTN</Label>
            <Input
              value={formData.installingAttn}
              onChange={(e) => updateField("installingAttn", e.target.value)}
              className="h-8 text-sm"
              placeholder="Enter contact name"
            />
          </div>
          <div className="space-y-1">
            <Label>Email</Label>
            <Input
              value={formData.installingEmail}
              onChange={(e) => updateField("installingEmail", e.target.value)}
              className="h-8 text-sm"
              placeholder="Enter email"
            />
          </div>
          <div className="space-y-1">
            <Label>CCA</Label>
            <Input
              value={formData.installingCca}
              onChange={(e) => updateField("installingCca", e.target.value)}
              className="h-8 text-sm"
              placeholder="Enter CCA"
            />
          </div>
        </SectionCard>

        {/* Customer Installed To */}
        <SectionCard title="Customer Installed To" icon={Building2}>
          <div className="space-y-1">
            <Label>Name</Label>
            <Input
              value={formData.customerName}
              onChange={(e) => updateField("customerName", e.target.value)}
              className="h-8 text-sm"
            />
          </div>
          <div className="space-y-1">
            <Label>Address</Label>
            <Input
              value={formData.customerAddress}
              onChange={(e) => updateField("customerAddress", e.target.value)}
              className="h-8 text-sm"
            />
          </div>
          <div className="space-y-1">
            <Label>Phone</Label>
            <Input
              value={formData.customerPhone}
              onChange={(e) => updateField("customerPhone", e.target.value)}
              className="h-8 text-sm"
            />
          </div>
          <div className="space-y-1">
            <Label>ATTN</Label>
            <Input
              value={formData.customerAttn}
              onChange={(e) => updateField("customerAttn", e.target.value)}
              className="h-8 text-sm"
            />
          </div>
          <div className="space-y-1">
            <Label>Email</Label>
            <Input
              value={formData.customerEmail}
              onChange={(e) => updateField("customerEmail", e.target.value)}
              className="h-8 text-sm"
            />
          </div>
          <div className="space-y-1">
            <Label>Fax</Label>
            <Input
              value={formData.customerFax}
              onChange={(e) => updateField("customerFax", e.target.value)}
              className="h-8 text-sm"
            />
          </div>
        </SectionCard>
      </div>

      {/* Equipment To Be Installed */}
      <SectionCard
        title="Equipment To Be Installed"
        icon={Package}
        action={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const newItem: InterterritorialEquipmentItem = {
                  id: `manual-${Date.now()}`,
                  qty: 1,
                  vendorProductCode: "",
                  description: "",
                  price: 0,
                  cost: 0,
                  fee: 0,
                };
                onChange({ ...formData, equipmentItems: [...formData.equipmentItems, newItem] });
              }}
            >
              <Plus className="h-3 w-3 mr-1" />
              Add Equipment
            </Button>
          </>
        }
      >
        {formData.equipmentItems.length === 0 ? (
          <p className="text-sm text-muted-foreground">No equipment items. Click "Add Equipment" to add items.</p>
        ) : (
          <div className="space-y-3">
            {formData.equipmentItems.map((item, index) => (
              <div key={item.id} className="border rounded-lg p-3 space-y-3 relative">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="absolute top-2 right-2 h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                  onClick={() => {
                    onChange({
                      ...formData,
                      equipmentItems: formData.equipmentItems.filter((_, i) => i !== index),
                      excludedItemIds: [...(formData.excludedItemIds || []), item.id],
                    });
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
                <div className="grid grid-cols-12 gap-2 pr-10">
                  <div className="col-span-1">
                    <Label>Qty</Label>
                    <QuantityInput value={item.qty} onValueChange={(n) => updateEquipmentItem(index, "qty", n)}
                      className="h-8 text-sm text-center"
                    />
                  </div>
                  <div className="col-span-2">
                    <Label>Vendor Product Code</Label>
                    <Input
                      value={item.vendorProductCode}
                      onChange={(e) => updateEquipmentItem(index, "vendorProductCode", e.target.value)}
                      className="h-8 text-sm"
                    />
                  </div>
                  <div className="col-span-3">
                    <Label>Description</Label>
                    <Input
                      value={item.description}
                      onChange={(e) => updateEquipmentItem(index, "description", e.target.value)}
                      className="h-8 text-sm"
                    />
                  </div>
                  <div className="col-span-2">
                    <Label>Price each</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={item.price}
                      onChange={(e) => updateEquipmentItem(index, "price", parseFloat(e.target.value) || 0)}
                      className="h-8 text-sm"
                    />
                  </div>
                  <div className="col-span-2">
                    <Label>Cost each</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={item.cost}
                      onChange={(e) => updateEquipmentItem(index, "cost", parseFloat(e.target.value) || 0)}
                      readOnly={!canEditCost}
                      disabled={!canEditCost}
                      title={
                        canEditCost ? undefined : "Only super-admins can edit equipment cost on interterritorial deals"
                      }
                      className={`h-8 text-sm ${canEditCost ? "" : "bg-muted cursor-not-allowed opacity-70"}`}
                    />
                  </div>
                  <div className="col-span-2">
                    <Label>Fee</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={item.fee}
                      onChange={(e) => updateEquipmentItem(index, "fee", parseFloat(e.target.value) || 0)}
                      className="h-8 text-sm"
                    />
                  </div>
                </div>
              </div>
            ))}
            <div className="text-right text-sm pt-2 border-t space-y-0.5">
              <div>
                Equipment Cost: {money(totalCost)}
              </div>
              <div>Placement Fees: {money(calculateTotalFee())}</div>
              <div className="font-semibold border-t pt-1">
                Total Billed to {formData.originatingName || "Originating Dealer"}:{" "}
                {money(totalCost + calculateTotalFee())}
              </div>
            </div>
          </div>
        )}
      </SectionCard>

      {/* Service Agreement & Removal Equipment Side by Side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Service Agreement */}
        <SectionCard title="Service Agreement" icon={FileText}>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label>Base Charge</Label>
              <Input
                value={formData.serviceBaseCharge}
                onChange={(e) => updateField("serviceBaseCharge", e.target.value)}
                className="h-8 text-sm"
                placeholder="$0.00"
              />
            </div>
            <div className="space-y-1">
              <Label>Includes</Label>
              <Input
                value={formData.serviceIncludes}
                onChange={(e) => updateField("serviceIncludes", e.target.value)}
                className="h-8 text-sm"
                placeholder="e.g., 5,000 BW"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label>CPC/Overage (Black)</Label>
              <Input
                value={formData.serviceOverageBW}
                onChange={(e) => updateField("serviceOverageBW", e.target.value)}
                className="h-8 text-sm"
                placeholder="$0.0000"
              />
            </div>
            <div className="space-y-1">
              <Label>CPC/Overage (Color)</Label>
              <Input
                value={formData.serviceOverageColor}
                onChange={(e) => updateField("serviceOverageColor", e.target.value)}
                className="h-8 text-sm"
                placeholder="$0.0000"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label>Frequency</Label>
              <Select
                value={formData.serviceFrequency}
                onValueChange={(value) => updateField("serviceFrequency", value)}
              >
                <SelectTrigger className="h-8 text-sm">
                  <SelectValue placeholder="Select frequency" />
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_FREQUENCIES.map((freq) => (
                    <SelectItem key={freq.value} value={freq.value}>
                      {freq.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Bill To</Label>
              <Input
                value={formData.serviceBillTo}
                onChange={(e) => updateField("serviceBillTo", e.target.value)}
                className="h-8 text-sm"
              />
            </div>
          </div>
        </SectionCard>

        {/* Removal Equipment */}
        <SectionCard
          title="Removal Equipment"
          icon={Package}
          action={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addRemovalEquipment}
                disabled={formData.removalEquipment.length >= MAX_REMOVAL_EQUIPMENT}
              >
                <Plus className="h-3 w-3 mr-1" />
                Add
              </Button>
            </>
          }
        >
          {formData.removalEquipment.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">
              No removal equipment. Click "Add" to add items.
            </p>
          ) : (
            <div className="space-y-3">
              {formData.removalEquipment.map((item, index) => (
                <div key={item.id} className="border rounded-lg p-2 space-y-2 relative">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="absolute top-1 right-1 h-6 w-6 p-0"
                    onClick={() => removeRemovalEquipment(index)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                  <div className="grid grid-cols-12 gap-2 pr-8">
                    <div className="col-span-2">
                      <Label>Qty</Label>
                      <QuantityInput value={item.qty} onValueChange={(n) => updateRemovalEquipment(index, "qty", n)}
                        className="h-7 text-xs"
                      />
                    </div>
                    <div className="col-span-5">
                      <Label>Description</Label>
                      <Input
                        value={item.description}
                        onChange={(e) => updateRemovalEquipment(index, "description", e.target.value)}
                        className="h-7 text-xs"
                      />
                    </div>
                    <div className="col-span-3">
                      <Label>Serial</Label>
                      <Input
                        value={item.serial}
                        onChange={(e) => updateRemovalEquipment(index, "serial", e.target.value)}
                        className="h-7 text-xs"
                      />
                    </div>
                    <div className="col-span-2">
                      <Label>Meters</Label>
                      <Input
                        value={item.meters}
                        onChange={(e) => updateRemovalEquipment(index, "meters", e.target.value)}
                        className="h-7 text-xs"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label>Instructions</Label>
                    <Input
                      value={item.instructions}
                      onChange={(e) => updateRemovalEquipment(index, "instructions", e.target.value)}
                      className="h-7 text-xs"
                      placeholder="Removal instructions..."
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>

      <DealTermsOverride
        enabled={!!formData.overrideTerms}
        text={formData.overrideTermsText || ""}
        standardTerms={standardTerms}
        onToggle={(v) => updateField("overrideTerms", v)}
        onChangeText={(v) => updateField("overrideTermsText", v)}
      />
    </div>
  );
}
