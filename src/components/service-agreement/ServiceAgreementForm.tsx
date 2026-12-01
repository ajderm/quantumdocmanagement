import { useState, useEffect, useRef } from "react";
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
  const override = (serials?.[lineItemId] ?? "").trim();
  if (override) return override;
  return (lineItemSerial ?? "").trim();
}

export function resolveServiceAgreementLocation(
  locations: Record<string, string> | undefined,
  lineItemId: string,
  defaultLocation?: string,
): string {
  const override = (locations?.[lineItemId] ?? "").trim();
  return override || (defaultLocation ?? "").trim();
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
  rates: Record<
    string,
    {
      includesBW: string;
      includesColor: string;
      overagesBW: string;
      overagesColor: string;
      baseRate: string;
      baseRateManuallySet?: boolean;
    }
  >;
  termsInclude?: boolean;
  termsTemplateId?: string;
  termsCustomText?: string;
}

interface LineItem {
  id: string;
  name: string;
  quantity: number;
  price: number;
  description?: string;
  category?: string;
  serial?: string;
  model?: string;
  itemNumber?: string;
  parentLineItemId?: string;
}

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

interface QuoteFormData {
  includedBWCopies: string;
  includedColorCopies: string;
  overageBWRate: string;
  overageColorRate: string;
  serviceBaseRate: string;
  serviceBillingPeriod?: string;
}

interface ServiceAgreementFormProps {
  standardTerms?: string;
  formData: ServiceAgreementFormData;
  onChange: (data: ServiceAgreementFormData) => void;
  company: {
    name?: string;
    customerNumber?: string;
    // Ship To (Delivery) Address
    deliveryAddress?: string;
    deliveryAddress2?: string;
    deliveryCity?: string;
    deliveryState?: string;
    deliveryZip?: string;
    // Bill To (AP) Address
    apAddress?: string;
    apAddress2?: string;
    apCity?: string;
    apState?: string;
    apZip?: string;
    // Fallback address
    address?: string;
    address2?: string;
    city?: string;
    state?: string;
    zip?: string;
  } | null;
  lineItems: LineItem[];
  dealerSettings: ({ meter_methods?: string[] } & SupplyDealerSettings) | null;
  savedConfig: ServiceAgreementFormData | null;
  labeledContacts: LabeledContacts;
  quoteFormData?: QuoteFormData | null;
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
  savedConfig,
  labeledContacts,
  quoteFormData,
  installationConfigs,
  equipmentLocationDefault,
}: ServiceAgreementFormProps) {
  const meterMethods = dealerSettings?.meter_methods || ["FMAudit", "PrintFleet", "Manual Entry"];
  const supplyOptions = resolveSupplyOptions(dealerSettings);
  const supplyLabel = resolveSupplyLabel(dealerSettings);
  const drumTonerOptions = resolveDrumTonerOptions(dealerSettings);

  // Filter to main units only (exclude accessories) for the rates table
  const hardwareLineItems = (() => {
    const hw = lineItems.filter((item) => item.category?.toLowerCase() === "hardware");
    // If no items are explicitly typed as hardware, show all items that aren't accessories
    let filtered: LineItem[];
    if (hw.length === 0) {
      const nonAccessories = lineItems.filter(
        (item) => item.category?.toLowerCase() !== "accessory" && !item.parentLineItemId,
      );
      filtered = nonAccessories.length > 0 ? nonAccessories : lineItems;
    } else {
      filtered = hw;
    }
    // Enrich with serial numbers from installation configs
    if (installationConfigs) {
      return filtered.map((item) => {
        const installData = installationConfigs[item.id];
        if (installData?.installedSerial && !item.serial) {
          return { ...item, serial: installData.installedSerial };
        }
        return item;
      });
    }
    return filtered;
  })();

  // Track if we've done initial setup
  const hasInitializedRef = useRef(false);

  // Initialize form data from saved config, company, contacts, and quote data
  useEffect(() => {
    if (hasInitializedRef.current) return;
    if (savedConfig && !company) {
      onChange(savedConfig);
      hasInitializedRef.current = true;
      return;
    }
    if (!company && !savedConfig) return;

    const pick = (...vals: Array<string | undefined | null>) => vals.map((v) => (v ?? "").trim()).find(Boolean) || "";

    const buildAddress = (line1?: string | null, line2?: string | null) => {
      const a1 = (line1 ?? "").trim();
      const a2 = (line2 ?? "").trim();
      if (!a1 && !a2) return "";
      if (a1 && a2) return `${a1}, ${a2}`;
      return a1 || a2;
    };

    const fillIfEmpty = (current: string, next: string) => (current?.trim() ? current : next);

    const base = savedConfig ? { ...formData, ...savedConfig } : { ...formData };

    const shipToContact = labeledContacts.shippingContact;
    const billToContact = labeledContacts.apContact;

    const initialRates: ServiceAgreementFormData["rates"] = {};
    hardwareLineItems.forEach((item) => {
      initialRates[item.id] = {
        includesBW: quoteFormData?.includedBWCopies || "",
        includesColor: quoteFormData?.includedColorCopies || "",
        overagesBW: quoteFormData?.overageBWRate || "",
        overagesColor: quoteFormData?.overageColorRate || "",
        baseRate: quoteFormData?.serviceBaseRate || "",
      };
    });

    const shipToAddress =
      company &&
      pick(
        buildAddress(company.deliveryAddress, company.deliveryAddress2),
        buildAddress(company.address, company.address2),
      );
    const shipToCity = company ? pick(company.deliveryCity, company.city) : "";
    const shipToState = company ? pick(company.deliveryState, company.state) : "";
    const shipToZip = company ? pick(company.deliveryZip, company.zip) : "";

    const billToAddress =
      company &&
      pick(buildAddress(company.apAddress, company.apAddress2), buildAddress(company.address, company.address2));
    const billToCity = company ? pick(company.apCity, company.city) : "";
    const billToState = company ? pick(company.apState, company.state) : "";
    const billToZip = company ? pick(company.apZip, company.zip) : "";

    const nextRates = base.rates && Object.keys(base.rates).length > 0 ? base.rates : initialRates;

    onChange({
      ...base,
      customerNumber: fillIfEmpty(base.customerNumber, company?.customerNumber || ""),
      shipToCompany: fillIfEmpty(base.shipToCompany, company?.name || ""),
      shipToAddress: fillIfEmpty(base.shipToAddress, shipToAddress || ""),
      shipToCity: fillIfEmpty(base.shipToCity, shipToCity),
      shipToState: fillIfEmpty(base.shipToState, shipToState),
      shipToZip: fillIfEmpty(base.shipToZip, shipToZip),
      shipToAttn: fillIfEmpty(
        base.shipToAttn,
        shipToContact ? `${shipToContact.firstName || ""} ${shipToContact.lastName || ""}`.trim() : "",
      ),
      shipToPhone: fillIfEmpty(base.shipToPhone, shipToContact?.phone || ""),
      shipToEmail: fillIfEmpty(base.shipToEmail, shipToContact?.email || ""),
      billToCompany: fillIfEmpty(base.billToCompany, company?.name || ""),
      billToAddress: fillIfEmpty(base.billToAddress, billToAddress || ""),
      billToCity: fillIfEmpty(base.billToCity, billToCity),
      billToState: fillIfEmpty(base.billToState, billToState),
      billToZip: fillIfEmpty(base.billToZip, billToZip),
      billToAttn: fillIfEmpty(
        base.billToAttn,
        billToContact ? `${billToContact.firstName || ""} ${billToContact.lastName || ""}`.trim() : "",
      ),
      billToPhone: fillIfEmpty(base.billToPhone, billToContact?.phone || ""),
      billToEmail: fillIfEmpty(base.billToEmail, billToContact?.email || ""),
      // A saved agreement keeps its own billing period. Otherwise follow the
      // quote: `base.billingPeriod` always holds the parent's "monthly"
      // default, so preferring it meant the quote's period never applied.
      billingPeriod:
        savedConfig?.billingPeriod ||
        (quoteFormData?.serviceBillingPeriod as "monthly" | "quarterly" | "annual") ||
        base.billingPeriod ||
        "monthly",
      rates: nextRates,
    });

    hasInitializedRef.current = true;
  }, [savedConfig, company, labeledContacts, quoteFormData, hardwareLineItems]);

  // Keep the rates table in step with the quote's service section.
  // The initialisation above runs once, so a rate set on the quote after the
  // agreement was first opened (or saved) never reached the agreement, and a
  // hardware line added to the quote later had no row at all. This fills only
  // values that are blank, or "0" when the quote now has a real figure, so
  // anything typed on the agreement itself is never overwritten.
  const quoteRateValues = {
    includesBW: quoteFormData?.includedBWCopies ?? "",
    includesColor: quoteFormData?.includedColorCopies ?? "",
    overagesBW: quoteFormData?.overageBWRate ?? "",
    overagesColor: quoteFormData?.overageColorRate ?? "",
    baseRate: quoteFormData?.serviceBaseRate ?? "",
  };
  const hardwareIdsKey = hardwareLineItems.map((item) => item.id).join("|");
  useEffect(() => {
    if (!hasInitializedRef.current || !quoteFormData) return;

    const isFillable = (current: string | undefined, next: string) => {
      const cur = (current ?? "").trim();
      const nxt = (next ?? "").trim();
      if (!nxt) return false;
      if (!cur) return true;
      const curNum = Number(cur);
      const nxtNum = Number(nxt);
      return cur !== nxt && !Number.isNaN(curNum) && curNum === 0 && !Number.isNaN(nxtNum) && nxtNum !== 0;
    };

    const currentRates = formData.rates || {};
    let changed = false;
    const nextRates: ServiceAgreementFormData["rates"] = { ...currentRates };

    hardwareLineItems.forEach((item) => {
      const row = { ...(currentRates[item.id] || { includesBW: "", includesColor: "", overagesBW: "", overagesColor: "", baseRate: "" }) };
      (Object.keys(quoteRateValues) as Array<keyof typeof quoteRateValues>).forEach((field) => {
        if (field === "baseRate" && row.baseRateManuallySet) return;
        if (isFillable(row[field], quoteRateValues[field])) {
          row[field] = quoteRateValues[field];
          changed = true;
        }
      });
      if (!currentRates[item.id]) changed = true;
      nextRates[item.id] = row;
    });

    if (changed) {
      onChange({ ...formData, rates: nextRates });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    hardwareIdsKey,
    formData.rates,
    quoteRateValues.includesBW,
    quoteRateValues.includesColor,
    quoteRateValues.overagesBW,
    quoteRateValues.overagesColor,
    quoteRateValues.baseRate,
  ]);

  // Backfill addresses from company if left blank
  useEffect(() => {
    if (!company) return;

    const pick = (...vals: Array<string | undefined | null>) => vals.map((v) => (v ?? "").trim()).find(Boolean) || "";

    const buildAddress = (line1?: string | null, line2?: string | null) => {
      const a1 = (line1 ?? "").trim();
      const a2 = (line2 ?? "").trim();
      if (!a1 && !a2) return "";
      if (a1 && a2) return `${a1}, ${a2}`;
      return a1 || a2;
    };

    const shipToAddress = pick(
      buildAddress(company.deliveryAddress, company.deliveryAddress2),
      buildAddress(company.address, company.address2),
    );
    const shipToCity = pick(company.deliveryCity, company.city);
    const shipToState = pick(company.deliveryState, company.state);
    const shipToZip = pick(company.deliveryZip, company.zip);
    const billToAddress = pick(
      buildAddress(company.apAddress, company.apAddress2),
      buildAddress(company.address, company.address2),
    );
    const billToCity = pick(company.apCity, company.city);
    const billToState = pick(company.apState, company.state);
    const billToZip = pick(company.apZip, company.zip);

    const patch: Partial<ServiceAgreementFormData> = {};
    if (!formData.shipToCompany?.trim() && company.name) patch.shipToCompany = company.name;
    if (!formData.billToCompany?.trim() && company.name) patch.billToCompany = company.name;
    if (!formData.shipToAddress?.trim() && shipToAddress) patch.shipToAddress = shipToAddress;
    if (!formData.shipToCity?.trim() && shipToCity) patch.shipToCity = shipToCity;
    if (!formData.shipToState?.trim() && shipToState) patch.shipToState = shipToState;
    if (!formData.shipToZip?.trim() && shipToZip) patch.shipToZip = shipToZip;
    if (!formData.billToAddress?.trim() && billToAddress) patch.billToAddress = billToAddress;
    if (!formData.billToCity?.trim() && billToCity) patch.billToCity = billToCity;
    if (!formData.billToState?.trim() && billToState) patch.billToState = billToState;
    if (!formData.billToZip?.trim() && billToZip) patch.billToZip = billToZip;

    if (Object.keys(patch).length > 0) {
      onChange({ ...formData, ...patch });
    }
  }, [
    company,
    formData.shipToCompany,
    formData.billToCompany,
    formData.shipToAddress,
    formData.shipToCity,
    formData.shipToState,
    formData.shipToZip,
    formData.billToAddress,
    formData.billToCity,
    formData.billToState,
    formData.billToZip,
  ]);

  // Backfill contact fields
  useEffect(() => {
    if (!labeledContacts) return;

    const patch: Partial<ServiceAgreementFormData> = {};
    const shipToContact = labeledContacts.shippingContact;
    if (shipToContact) {
      if (!formData.shipToAttn?.trim()) {
        const name = `${shipToContact.firstName || ""} ${shipToContact.lastName || ""}`.trim();
        if (name) patch.shipToAttn = name;
      }
      if (!formData.shipToPhone?.trim() && shipToContact.phone) patch.shipToPhone = shipToContact.phone;
      if (!formData.shipToEmail?.trim() && shipToContact.email) patch.shipToEmail = shipToContact.email;
    }

    const billToContact = labeledContacts.apContact;
    if (billToContact) {
      if (!formData.billToAttn?.trim()) {
        const name = `${billToContact.firstName || ""} ${billToContact.lastName || ""}`.trim();
        if (name) patch.billToAttn = name;
      }
      if (!formData.billToPhone?.trim() && billToContact.phone) patch.billToPhone = billToContact.phone;
      if (!formData.billToEmail?.trim() && billToContact.email) patch.billToEmail = billToContact.email;
    }

    if (Object.keys(patch).length > 0) {
      onChange({ ...formData, ...patch });
    }
  }, [
    labeledContacts,
    formData.shipToAttn,
    formData.shipToPhone,
    formData.shipToEmail,
    formData.billToAttn,
    formData.billToPhone,
    formData.billToEmail,
  ]);

  const updateField = (field: keyof ServiceAgreementFormData, value: any) => {
    onChange({ ...formData, [field]: value });
  };

  const updateSerial = (lineItemId: string, value: string) => {
    onChange({ ...formData, serials: { ...(formData.serials || {}), [lineItemId]: value } });
  };

  const updateLocation = (lineItemId: string, value: string) => {
    onChange({ ...formData, locations: { ...(formData.locations || {}), [lineItemId]: value } });
  };

  const updateRate = (lineItemId: string, field: string, value: string) => {
    const currentRate = formData.rates[lineItemId] || {
      includesBW: "",
      includesColor: "",
      overagesBW: "",
      overagesColor: "",
      baseRate: "",
    };
    const updatedRate = { ...currentRate, [field]: value };

    // Auto-calculate baseRate if not manually set and we're updating includes/overages
    if (field !== "baseRate") {
      const includesBW = parseFloat(updatedRate.includesBW) || 0;
      const includesColor = parseFloat(updatedRate.includesColor) || 0;
      const overagesBW = parseFloat(updatedRate.overagesBW) || 0;
      const overagesColor = parseFloat(updatedRate.overagesColor) || 0;

      // Calculate: (Includes BW * Overage BW) + (Includes Color * Overage Color)
      const calculatedBaseRate = includesBW * overagesBW + includesColor * overagesColor;

      // Only auto-update if not manually set
      if (!updatedRate.baseRateManuallySet) {
        updatedRate.baseRate = calculatedBaseRate > 0 ? calculatedBaseRate.toFixed(2) : "";
      }
    } else {
      // User is manually setting the base rate
      updatedRate.baseRateManuallySet = true;
    }

    onChange({
      ...formData,
      rates: {
        ...formData.rates,
        [lineItemId]: updatedRate,
      },
    });
  };

  const clearManualBaseRate = (lineItemId: string) => {
    const currentRate = formData.rates[lineItemId] || {
      includesBW: "",
      includesColor: "",
      overagesBW: "",
      overagesColor: "",
      baseRate: "",
    };
    const includesBW = parseFloat(currentRate.includesBW) || 0;
    const includesColor = parseFloat(currentRate.includesColor) || 0;
    const overagesBW = parseFloat(currentRate.overagesBW) || 0;
    const overagesColor = parseFloat(currentRate.overagesColor) || 0;
    const calculatedBaseRate = includesBW * overagesBW + includesColor * overagesColor;

    onChange({
      ...formData,
      rates: {
        ...formData.rates,
        [lineItemId]: {
          ...currentRate,
          baseRate: calculatedBaseRate > 0 ? calculatedBaseRate.toFixed(2) : "",
          baseRateManuallySet: false,
        },
      },
    });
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
              onChange={(e) => updateField("customerNumberOverride", e.target.value)}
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
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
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
                  {formData.effectiveDate ? format(formData.effectiveDate, "PPP") : "Pick a date"}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  selected={formData.effectiveDate || undefined}
                  onSelect={(date) => updateField("effectiveDate", date)}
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
        {hardwareLineItems.length === 0 ? (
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
                {hardwareLineItems.map((item, index) => (
                  <tr key={item.id} className={index % 2 === 0 ? "bg-background" : "bg-muted/30"}>
                    <td className="px-4 py-2">{item.quantity}</td>
                    <td className="px-4 py-2">{item.name}</td>
                    <td className="px-4 py-2">{item.description || "-"}</td>
                    <td className="px-4 py-2">
                      <Input
                        className="h-9 w-40 text-sm"
                        value={resolveServiceAgreementSerial(formData.serials, item.id, item.serial)}
                        placeholder="Serial"
                        onChange={(e) => updateSerial(item.id, e.target.value)}
                      />
                    </td>
                    <td className="px-4 py-2">
                      <Input
                        className="h-9 min-w-40 text-sm"
                        value={resolveServiceAgreementLocation(formData.locations, item.id, equipmentLocationDefault)}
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
        {hardwareLineItems.length === 0 ? (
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
                    Base Rate (
                    {formData.billingPeriod === "quarterly"
                      ? "Quarterly"
                      : formData.billingPeriod === "annual"
                        ? "Annual"
                        : "Monthly"}
                    )
                  </th>
                </tr>
              </thead>
              <tbody>
                {hardwareLineItems.map((item, index) => (
                  <tr key={item.id} className={index % 2 === 0 ? "bg-background" : "bg-muted/30"}>
                    <td className="px-3 py-2 font-medium">{item.name}</td>
                    <td className="px-3 py-1">
                      <Input
                        className="h-8"
                        value={formData.rates[item.id]?.includesBW || ""}
                        onChange={(e) => updateRate(item.id, "includesBW", e.target.value)}
                        placeholder="0"
                      />
                    </td>
                    <td className="px-3 py-1">
                      <Input
                        className="h-8"
                        value={formData.rates[item.id]?.includesColor || ""}
                        onChange={(e) => updateRate(item.id, "includesColor", e.target.value)}
                        placeholder="0"
                      />
                    </td>
                    <td className="px-3 py-1">
                      <Input
                        className="h-8"
                        value={formData.rates[item.id]?.overagesBW || ""}
                        onChange={(e) => updateRate(item.id, "overagesBW", e.target.value)}
                        placeholder="0.00"
                      />
                    </td>
                    <td className="px-3 py-1">
                      <Input
                        className="h-8"
                        value={formData.rates[item.id]?.overagesColor || ""}
                        onChange={(e) => updateRate(item.id, "overagesColor", e.target.value)}
                        placeholder="0.00"
                      />
                    </td>
                    <td className="px-3 py-1">
                      <div className="space-y-1">
                        <Input
                          className="h-8"
                          value={formData.rates[item.id]?.baseRate || ""}
                          onChange={(e) => updateRate(item.id, "baseRate", e.target.value)}
                          placeholder="0.00"
                        />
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
        {hardwareLineItems.length > 0 && (
          <div className="flex justify-end mt-3">
            <div className="flex items-center gap-3 text-sm">
              <span className="text-muted-foreground">
                Annual Total (
                {formData.billingPeriod === "quarterly"
                  ? "4 quarters"
                  : formData.billingPeriod === "annual"
                    ? "1 year"
                    : "12 months"}
                ):
              </span>
              <span className="font-semibold">
                {(() => {
                  const periodsPerYear =
                    formData.billingPeriod === "quarterly" ? 4 : formData.billingPeriod === "annual" ? 1 : 12;
                  const totalBase = hardwareLineItems.reduce((sum, item) => {
                    const rate = formData.rates[item.id]?.baseRate;
                    return sum + (rate ? parseFloat(String(rate)) || 0 : 0);
                  }, 0);
                  const annual = totalBase * periodsPerYear;
                  return annual > 0
                    ? new Intl.NumberFormat("en-US", {
                        style: "currency",
                        currency: "USD",
                        minimumFractionDigits: 2,
                      }).format(annual)
                    : "-";
                })()}
              </span>
            </div>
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
