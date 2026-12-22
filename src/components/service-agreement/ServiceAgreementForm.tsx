import { calendarDate } from "@/lib/calendarDate";
import { useEffect, useMemo, useRef } from "react";
import { SectionCard, FieldGrid, Field , DealTermsOverride } from "@/components/shared";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Building2, DollarSign, FileSignature, FileText, Package } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { CalendarIcon } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import type { SourceSnapshot } from "@/lib/carryOver";
import type { CompanyAddressFields } from "@/lib/companyAddress";
import { withCapturedDetails } from "@/lib/installation";
import { mainUnits, secondaryDescription, type DocumentLineItem } from "@/lib/documentLineItems";
import {
  agreementTotals,
  calculatedBaseRate,
  completeAgreement,
  editRate,
  emptyRate,
  formatMoney,
  isCoveredByFirst,
  type AgreementQuote,
  type AgreementRate,
  type RateField,
} from "@/lib/serviceAgreement";

/**
 * Supply options shown on the Service Agreement. Each portal configures its own
 * list via the `supply_options` dealer setting (same pattern as meter_methods);
 * portals that have not configured one keep the original paper/staples list.
 */
export const DEFAULT_SUPPLY_OPTIONS = ["Excludes Paper", "Excludes Paper & Staples"];

/** Field label for the supplies dropdown; portals may rename it (Eakes uses "Staples"). */
export const DEFAULT_SUPPLY_LABEL = "Paper & Staples";

/**
 * Drum & Toner options. Unset dealer setting = the original three options
 * (unchanged behaviour). An explicitly empty configured list hides the field,
 * which is how Eakes opts out.
 */
export const DEFAULT_DRUM_TONER_OPTIONS = [
  "Drum & Toner Included MDT",
  "Drum Included MD",
  "Drum Excluded MA",
];

export interface SupplyDealerSettings {
  supply_options?: string[];
  supply_label?: string;
  drum_toner_options?: string[] | null;
}

export function resolveSupplyOptions(dealerSettings?: SupplyDealerSettings | null): string[] {
  const configured = (dealerSettings?.supply_options || []).filter((o) => (o || "").trim());
  return configured.length > 0 ? configured : DEFAULT_SUPPLY_OPTIONS;
}

export function resolveSupplyLabel(dealerSettings?: SupplyDealerSettings | null): string {
  return (dealerSettings?.supply_label || "").trim() || DEFAULT_SUPPLY_LABEL;
}

export function resolveDrumTonerOptions(dealerSettings?: SupplyDealerSettings | null): string[] {
  const configured = dealerSettings?.drum_toner_options;
  if (configured === undefined || configured === null) return DEFAULT_DRUM_TONER_OPTIONS;
  return configured.filter((o) => (o || "").trim());
}

/** First configured option is the default for a new agreement. */
export function supplyDefault(options: string[]): string {
  return options[0] || "";
}

/**
 * Serial shown for an equipment row: what was typed on this agreement wins,
 * then the serial carried on the quote line, then the installation capture.
 */
export function resolveServiceAgreementSerial(
  serials: Record<string, string> | undefined,
  lineItemId: string,
  lineItemSerial?: string,
): string {
  // Emptied by hand counts as an answer, or the field could never be cleared.
  return (serials?.[lineItemId] ?? lineItemSerial ?? "").trim();
}

export function resolveServiceAgreementLocation(
  locations: Record<string, string> | undefined,
  lineItemId: string,
  defaultLocation?: string,
): string {
  return (locations?.[lineItemId] ?? defaultLocation ?? "").trim();
}

export interface ServiceAgreementFormData {
  overrideTerms?: boolean;
  overrideTermsText?: string;
  // Header
  customerNumber: string;
  customerNumberOverride: string;
  meterMethod: string;

  // Ship To
  shipToCompany: string;
  shipToAddress: string;
  shipToCity: string;
  shipToState: string;
  shipToZip: string;
  shipToAttn: string;
  shipToPhone: string;
  shipToEmail: string;

  // Bill To
  billToCompany: string;
  billToAddress: string;
  billToCity: string;
  billToState: string;
  billToZip: string;
  billToAttn: string;
  billToPhone: string;
  billToEmail: string;

  // Terms
  maintenanceType: string;
  paperStaples: string;
  /** Retained so previously saved agreements keep their value; no longer offered. */
  drumToner: string;

  /** Serial typed on this agreement, keyed by line item id. Overrides the quote. */
  serials?: Record<string, string>;
  /** Paperwork location typed per equipment line. */
  locations?: Record<string, string>;
  effectiveDate: Date | null;
  contractLengthMonths: string;
  billingPeriod: "monthly" | "quarterly" | "annual";

  // Rates per line item (keyed by line item ID)
  rates: Record<string, AgreementRate>;
  /** Source values each field was last filled from (see lib/carryOver). */
  sources?: SourceSnapshot;
  termsInclude?: boolean;
  termsTemplateId?: string;
  termsCustomText?: string;
}

/** The machines an agreement covers, with serials captured at installation. */
export function agreementUnits(
  items: DocumentLineItem[],
  installationConfigs?: Record<string, { installedSerial?: string }>,
): DocumentLineItem[] {
  return withCapturedDetails(mainUnits(items), installationConfigs);
}

export const billingPeriodLabel = (period?: string) =>
  period === "quarterly" ? "Quarterly" : period === "annual" ? "Annual" : "Monthly";

interface LabeledContact {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
}

interface LabeledContacts {
  shippingContact: LabeledContact | null;
  apContact: LabeledContact | null;
  itContact: LabeledContact | null;
}

interface ServiceAgreementFormProps {
  standardTerms?: string;
  formData: ServiceAgreementFormData;
  onChange: (data: ServiceAgreementFormData) => void;
  company: (CompanyAddressFields & { name?: string; customerNumber?: string }) | null;
  lineItems: DocumentLineItem[];
  dealerSettings: ({ meter_methods?: string[] } & SupplyDealerSettings) | null;
  /** No agreement has been saved for this deal yet. */
  isNew: boolean;
  labeledContacts: LabeledContacts;
  quoteFormData?: AgreementQuote | null;
  installationConfigs?: Record<string, { installedSerial?: string; idNumber?: string }>;
  equipmentLocationDefault?: string;
}

export function ServiceAgreementForm({
  standardTerms,
  formData,
  onChange,
  company,
  lineItems,
  dealerSettings,
  isNew,
  labeledContacts,
  quoteFormData,
  installationConfigs,
  equipmentLocationDefault,
}: ServiceAgreementFormProps) {
  const meterMethods = dealerSettings?.meter_methods || ["FMAudit", "PrintFleet", "Manual Entry"];
  const supplyOptions = resolveSupplyOptions(dealerSettings);
  const supplyLabel = resolveSupplyLabel(dealerSettings);
  const drumTonerOptions = resolveDrumTonerOptions(dealerSettings);

  const units = useMemo(() => agreementUnits(lineItems, installationConfigs), [lineItems, installationConfigs]);
  const totals = agreementTotals(units, formData.rates, formData.billingPeriod);

  // The one place the agreement is filled from the quote, company and contacts.
  // It runs when one of those changes, never when the rep types, so a value the
  // rep clears or sets to 0 stays that way.
  const formRef = useRef(formData);
  formRef.current = formData;
  useEffect(() => {
    const current = formRef.current;
    const next = completeAgreement(
      current,
      {
        company,
        shippingContact: labeledContacts.shippingContact,
        apContact: labeledContacts.apContact,
        quote: quoteFormData,
        units,
      },
      isNew,
    );
    if (next !== current) onChange(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company, labeledContacts, quoteFormData, units]);

  const updateField = (field: keyof ServiceAgreementFormData, value: any) => {
    onChange({ ...formData, [field]: value });
  };

  const updateSerial = (lineItemId: string, value: string) => {
    onChange({ ...formData, serials: { ...(formData.serials || {}), [lineItemId]: value } });
  };

  const updateLocation = (lineItemId: string, value: string) => {
    onChange({ ...formData, locations: { ...(formData.locations || {}), [lineItemId]: value } });
  };

  const updateRate = (lineItemId: string, field: RateField, typed: string) => {
    const value = field === "includesBW" || field === "includesColor" ? typed.replace(/[^\d,]/g, "") : typed.replace(/[^\d.,$]/g, "");
    onChange({ ...formData, rates: { ...formData.rates, [lineItemId]: editRate(formData.rates[lineItemId], field, value) } });
  };

  const clearManualBaseRate = (lineItemId: string) => {
    const row = { ...(formData.rates[lineItemId] || emptyRate()), baseRateManuallySet: false };
    onChange({ ...formData, rates: { ...formData.rates, [lineItemId]: { ...row, baseRate: calculatedBaseRate(row) } } });
  };

  return (
    <div className="space-y-4">
      {/* Header Section */}
      <SectionCard title="Agreement Details" icon={FileText}>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-2">
            <Label htmlFor="customerNumber">Customer Number</Label>
            <Input
              id="customerNumber"
              value={formData.customerNumberOverride || formData.customerNumber}
              onChange={(e) =>
                onChange({
                  ...formData,
                  customerNumberOverride: e.target.value,
                  // Emptied by hand: do not fall back to HubSpot's number.
                  ...(e.target.value ? {} : { customerNumber: "" }),
                })
              }
              placeholder={company?.customerNumber || "Enter customer number"}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="meterMethod">Meter Method</Label>
            <Select value={formData.meterMethod} onValueChange={(value) => updateField("meterMethod", value)}>
              <SelectTrigger>
                <SelectValue placeholder="Select meter method" />
              </SelectTrigger>
              <SelectContent>
                {meterMethods.map((method) => (
                  <SelectItem key={method} value={method}>
                    {method}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </SectionCard>

      {/* Ship To / Bill To Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Ship To */}
        <SectionCard title="Customer Ship To" icon={Building2}>
          <div className="grid grid-cols-1 gap-3">
            <div className="space-y-1">
              <Label htmlFor="shipToCompany">Company</Label>
              <Input
                id="shipToCompany"
                value={formData.shipToCompany}
                onChange={(e) => updateField("shipToCompany", e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="shipToAddress">Address</Label>
              <Input
                id="shipToAddress"
                value={formData.shipToAddress}
                onChange={(e) => updateField("shipToAddress", e.target.value)}
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label htmlFor="shipToCity">City</Label>
                <Input
                  id="shipToCity"
                  value={formData.shipToCity}
                  onChange={(e) => updateField("shipToCity", e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="shipToState">State</Label>
                <Input
                  id="shipToState"
                  value={formData.shipToState}
                  onChange={(e) => updateField("shipToState", e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="shipToZip">Zip</Label>
                <Input
                  id="shipToZip"
                  value={formData.shipToZip}
                  onChange={(e) => updateField("shipToZip", e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="shipToAttn">Attn</Label>
              <Input
                id="shipToAttn"
                value={formData.shipToAttn}
                onChange={(e) => updateField("shipToAttn", e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="shipToPhone">Phone</Label>
                <Input
                  id="shipToPhone"
                  value={formData.shipToPhone}
                  onChange={(e) => updateField("shipToPhone", e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="shipToEmail">Email</Label>
                <Input
                  id="shipToEmail"
                  value={formData.shipToEmail}
                  onChange={(e) => updateField("shipToEmail", e.target.value)}
                />
              </div>
            </div>
          </div>
        </SectionCard>

        {/* Bill To */}
        <SectionCard title="Customer Bill To" icon={Building2}>
          <div className="grid grid-cols-1 gap-3">
            <div className="space-y-1">
              <Label htmlFor="billToCompany">Company</Label>
              <Input
                id="billToCompany"
                value={formData.billToCompany}
                onChange={(e) => updateField("billToCompany", e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="billToAddress">Address</Label>
              <Input
                id="billToAddress"
                value={formData.billToAddress}
                onChange={(e) => updateField("billToAddress", e.target.value)}
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label htmlFor="billToCity">City</Label>
                <Input
                  id="billToCity"
                  value={formData.billToCity}
                  onChange={(e) => updateField("billToCity", e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="billToState">State</Label>
                <Input
                  id="billToState"
                  value={formData.billToState}
                  onChange={(e) => updateField("billToState", e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="billToZip">Zip</Label>
                <Input
                  id="billToZip"
                  value={formData.billToZip}
                  onChange={(e) => updateField("billToZip", e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="billToAttn">Attn</Label>
              <Input
                id="billToAttn"
                value={formData.billToAttn}
                onChange={(e) => updateField("billToAttn", e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="billToPhone">Phone</Label>
                <Input
                  id="billToPhone"
                  value={formData.billToPhone}
                  onChange={(e) => updateField("billToPhone", e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="billToEmail">Email</Label>
                <Input
                  id="billToEmail"
                  value={formData.billToEmail}
                  onChange={(e) => updateField("billToEmail", e.target.value)}
                />
              </div>
            </div>
          </div>
        </SectionCard>
      </div>

      {/* Terms Section */}
      <SectionCard title="Service Terms" icon={FileSignature}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="space-y-2">
            <Label htmlFor="maintenanceType">Maintenance Type</Label>
            <Select value={formData.maintenanceType} onValueChange={(value) => updateField("maintenanceType", value)}>
              <SelectTrigger>
                <SelectValue placeholder="Select type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Base + Overages">Base + Overages</SelectItem>
                <SelectItem value="CPC (Cost-Per-Copy)">CPC (Cost-Per-Copy)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="paperStaples">{supplyLabel}</Label>
            <Select
              value={formData.paperStaples || supplyDefault(supplyOptions)}
              onValueChange={(value) => updateField("paperStaples", value)}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select option" />
              </SelectTrigger>
              <SelectContent>
                {/* A previously saved value outside the configured list stays
                    selectable until the user picks one of the current options. */}
                {formData.paperStaples && !supplyOptions.includes(formData.paperStaples) && (
                  <SelectItem value={formData.paperStaples}>{formData.paperStaples}</SelectItem>
                )}
                {supplyOptions.map((option) => (
                  <SelectItem key={option} value={option}>{option}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {drumTonerOptions.length > 0 && (
            <div className="space-y-2">
              <Label htmlFor="drumToner">Drum &amp; Toner</Label>
              <Select value={formData.drumToner} onValueChange={(value) => updateField("drumToner", value)}>
                <SelectTrigger>
                  <SelectValue placeholder="Select option" />
                </SelectTrigger>
                <SelectContent>
                  {formData.drumToner && !drumTonerOptions.includes(formData.drumToner) && (
                    <SelectItem value={formData.drumToner}>{formData.drumToner}</SelectItem>
                  )}
                  {drumTonerOptions.map((option) => (
                    <SelectItem key={option} value={option}>{option}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-2">
            <Label>Effective Date</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className={cn(
                    "w-full justify-start text-left font-normal",
                    !formData.effectiveDate && "text-muted-foreground",
                  )}
                >
                  <CalendarIcon className="mr-2 h-4 w-4" />
                  {formData.effectiveDate ? format(formData.effectiveDate, "MM/dd/yyyy") : "Pick a date"}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  selected={formData.effectiveDate || undefined}
                  onSelect={(date) => updateField("effectiveDate", calendarDate(date))}
                  initialFocus
                  className="pointer-events-auto"
                />
              </PopoverContent>
            </Popover>
          </div>
          <div className="space-y-2">
            <Label htmlFor="contractLengthMonths">Contract Length (Months)</Label>
            <Input
              id="contractLengthMonths"
              type="number"
              value={formData.contractLengthMonths}
              onChange={(e) => updateField("contractLengthMonths", e.target.value)}
              placeholder="e.g., 36"
            />
          </div>
        </div>
      </SectionCard>

      {/* Equipment Table */}
      <SectionCard title="Equipment" icon={Package}>
        {units.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No equipment items found. Please add line items on the Quote tab first.
          </p>
        ) : (
          <div className="border rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted">
                <tr>
                  <th className="px-4 py-2 text-left font-medium">Qty</th>
                  <th className="px-4 py-2 text-left font-medium">Model</th>
                  <th className="px-4 py-2 text-left font-medium">Description</th>
                  <th className="px-4 py-2 text-left font-medium">Serial</th>
                   <th className="px-4 py-2 text-left font-medium">Location</th>
                </tr>
              </thead>
              <tbody>
                {units.map((item, index) => (
                  <tr key={item.id} className={index % 2 === 0 ? "bg-background" : "bg-muted/30"}>
                    <td className="px-4 py-2">{item.quantity}</td>
                    <td className="px-4 py-2">{item.name}</td>
                    <td className="px-4 py-2 text-muted-foreground">{secondaryDescription(item) || "-"}</td>
                    <td className="px-4 py-2">
                      <Input
                        className="h-9 w-40 text-sm"
                        value={formData.serials?.[item.id] ?? item.serial}
                        placeholder="Serial"
                        onChange={(e) => updateSerial(item.id, e.target.value)}
                      />
                    </td>
                    <td className="px-4 py-2">
                      <Input
                        className="h-9 min-w-40 text-sm"
                        value={formData.locations?.[item.id] ?? (item.location || equipmentLocationDefault || "")}
                        placeholder="Location"
                        onChange={(e) => updateLocation(item.id, e.target.value)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* Rates Table (Hardware Only) */}
      <SectionCard title="Rates" icon={DollarSign}>
        {/* Billing Period selector (before base-rate fields) */}
        <div className="flex items-center justify-between mb-4 max-w-md">
          <Label htmlFor="billingPeriod">Billing Period</Label>
          <Select
            value={formData.billingPeriod || "monthly"}
            onValueChange={(value) => updateField("billingPeriod", value)}
          >
            <SelectTrigger className="w-40">
              <SelectValue placeholder="Select period" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="monthly">Monthly</SelectItem>
              <SelectItem value="quarterly">Quarterly</SelectItem>
              <SelectItem value="annual">Annual</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {units.length === 0 ? (
          <p className="text-muted-foreground text-sm">No hardware line items available for rates.</p>
        ) : (
          <div className="border rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Model</th>
                  <th className="px-3 py-2 text-left font-medium">Includes (B/W)</th>
                  <th className="px-3 py-2 text-left font-medium">Includes (Color)</th>
                  <th className="px-3 py-2 text-left font-medium">Overages (B/W)</th>
                  <th className="px-3 py-2 text-left font-medium">Overages (Color)</th>
                  <th className="px-3 py-2 text-left font-medium">
                    Base Rate ({billingPeriodLabel(formData.billingPeriod)})
                  </th>
                </tr>
              </thead>
              <tbody>
                {units.map((item, index) => (
                  <tr key={item.id} className={index % 2 === 0 ? "bg-background" : "bg-muted/30"}>
                    <td className="px-3 py-2 font-medium">
                      {item.name}
                      {index > 0 && totals.hasBaseCharge && isCoveredByFirst(formData.rates[item.id]) && (
                        <span className="block text-xs font-normal text-muted-foreground">Included in the charge above</span>
                      )}
                    </td>
                    <td className="px-3 py-1">
                      <Input
                        className="h-8"
                        inputMode="decimal"
                        aria-label={`Included B/W copies for ${item.name}`}
                        value={formData.rates[item.id]?.includesBW ?? ""}
                        onChange={(e) => updateRate(item.id, "includesBW", e.target.value)}
                        placeholder={index > 0 && totals.hasBaseCharge ? "Included" : "0"}
                      />
                    </td>
                    <td className="px-3 py-1">
                      <Input
                        className="h-8"
                        inputMode="decimal"
                        aria-label={`Included color copies for ${item.name}`}
                        value={formData.rates[item.id]?.includesColor ?? ""}
                        onChange={(e) => updateRate(item.id, "includesColor", e.target.value)}
                        placeholder={index > 0 && totals.hasBaseCharge ? "Included" : "0"}
                      />
                    </td>
                    <td className="px-3 py-1">
                      <Input
                        className="h-8"
                        inputMode="decimal"
                        aria-label={`B/W overage rate for ${item.name}`}
                        value={formData.rates[item.id]?.overagesBW ?? ""}
                        onChange={(e) => updateRate(item.id, "overagesBW", e.target.value)}
                        placeholder="0.00"
                      />
                    </td>
                    <td className="px-3 py-1">
                      <Input
                        className="h-8"
                        inputMode="decimal"
                        aria-label={`Color overage rate for ${item.name}`}
                        value={formData.rates[item.id]?.overagesColor ?? ""}
                        onChange={(e) => updateRate(item.id, "overagesColor", e.target.value)}
                        placeholder="0.00"
                      />
                    </td>
                    <td className="px-3 py-1">
                      <div className="space-y-1">
                        <Input
                          className="h-8"
                          inputMode="decimal"
                        aria-label={`Base rate for ${item.name}`}
                        value={formData.rates[item.id]?.baseRate ?? ""}
                          onChange={(e) => updateRate(item.id, "baseRate", e.target.value)}
                          placeholder={index > 0 && totals.hasBaseCharge ? "Included" : "0.00"}
                        />
                        {parseFloat(formData.rates[item.id]?.baseRate || "") > 0 &&
                          Number(formData.rates[item.id]?.includesBW || NaN) === 0 &&
                          Number(formData.rates[item.id]?.includesColor || NaN) === 0 && (
                            <p className="text-xs text-amber-700">Still charged with 0 copies included</p>
                          )}
                        {formData.rates[item.id]?.baseRateManuallySet && (
                          <button
                            type="button"
                            onClick={() => clearManualBaseRate(item.id)}
                            className="text-xs text-muted-foreground hover:text-foreground underline"
                          >
                            Reset to calculated
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {/* Annual total summary */}
        {units.length > 0 && (
          <div className="flex justify-end mt-3 text-sm">
            {totals.hasBaseCharge ? (
              <div className="flex items-center gap-3">
                <span className="text-muted-foreground">
                  Annual Total (
                  {formData.billingPeriod === "quarterly"
                    ? "4 quarters"
                    : formData.billingPeriod === "annual"
                      ? "1 year"
                      : "12 months"}
                  ):
                </span>
                <span className="font-semibold">{formatMoney(totals.perYear)}</span>
              </div>
            ) : (
              <span className="text-muted-foreground">
                No base charge: copies are billed at the overage rates only
              </span>
            )}
          </div>
        )}
      </SectionCard>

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
