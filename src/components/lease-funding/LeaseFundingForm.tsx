import { calendarDate } from "@/lib/calendarDate";
import { useState, useEffect, useMemo } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { CalendarIcon, Package, FileText, DollarSign, FileSignature } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard, FieldGrid, Field } from "@/components/shared";
import { Badge } from "@/components/ui/badge";

import { carryFields, type SourceSnapshot } from "@/lib/carryOver";
import { cityStateZip, oneLineAddress, shipToAddress, type CompanyAddressFields } from "@/lib/companyAddress";
import { mainUnits, type DocumentLineItem } from "@/lib/documentLineItems";
import { makeModel } from "@/lib/leasePrefill";
import { reviveDate } from "@/lib/serviceAgreement";

export interface LeaseFundingFormData {
  selectedLineItemId: string;
  date: Date | null;
  customerName: string;
  locationBranch: string;
  salesRepresentative: string;
  equipmentMakeModel: string;
  idNumber: string;
  serialNumber: string;
  leaseVendor: string;
  leaseType: string;
  termLength: string;
  monthlyPayment: string;
  rate: string;
  invoiceFundingAmount: string;
  invoiceFundingAmountOverridden: boolean;
  /** Source values each field was last filled from (see lib/carryOver). */
  sources?: SourceSnapshot;
  termsInclude?: boolean;
  termsTemplateId?: string;
  termsCustomText?: string;
}

interface Company extends CompanyAddressFields {
  name?: string;
}

interface DealOwner {
  firstName?: string;
  lastName?: string;
}

interface FMVLeaseFormData {
  companyLegalName?: string;
  equipmentAddress?: string;
  equipmentCity?: string;
  equipmentState?: string;
  equipmentZip?: string;
  termInMonths?: string;
  paymentAmount?: string;
}

interface LeaseFundingFormProps {
  company: Company | null;
  lineItems: DocumentLineItem[];
  dealOwner: DealOwner | null;
  fmvLeaseFormData: FMVLeaseFormData | null;
  portalId?: string;
  onFormChange: (data: LeaseFundingFormData) => void;
  /** Every funding form of this deal by unit id, including unsaved edits. */
  sheets: Record<string, LeaseFundingFormData>;
  /** Unit that was open last, so coming back to the tab reopens it. */
  initialUnitId?: string;
}

interface ExpandedLineItem {
  id: string;
  originalItem: DocumentLineItem;
  instanceIndex: number;
  totalInstances: number;
  displayName: string;
}

const LEASE_TYPES = [
  { value: "FMV", label: "FMV" },
  { value: "$1-Out", label: "$1-Out" },
  { value: "Rental", label: "Rental" },
];

export function LeaseFundingForm({
  company,
  lineItems,
  dealOwner,
  fmvLeaseFormData,
  portalId,
  onFormChange,
  sheets,
  initialUnitId,
}: LeaseFundingFormProps) {
  const [leasingCompanies, setLeasingCompanies] = useState<string[]>([]);
  const [loadingCompanies, setLoadingCompanies] = useState(false);

  const expandedLineItems = useMemo((): ExpandedLineItem[] => {
    return mainUnits(lineItems).flatMap((item) => {
      const qty = Math.max(1, item.quantity || 1);
      return Array.from({ length: qty }, (_, i) => ({
        id: `${item.id}_${i}`,
        originalItem: item,
        instanceIndex: i,
        totalInstances: qty,
        displayName: qty > 1 ? `${item.name} (${i + 1} of ${qty})` : item.name,
      }));
    });
  }, [lineItems]);

  /** Fill a unit's form from the lease, company and quote; edits are kept. */
  const complete = (form: LeaseFundingFormData, unit: ExpandedLineItem): LeaseFundingFormData => {
    const lease = fmvLeaseFormData;
    const location = lease?.equipmentAddress?.trim()
      ? [
          lease.equipmentAddress,
          cityStateZip(lease.equipmentCity, lease.equipmentState, lease.equipmentZip),
        ]
          .filter(Boolean)
          .join(", ")
      : oneLineAddress(shipToAddress(company));
    return carryFields(form, {
      customerName: lease?.companyLegalName || company?.name,
      locationBranch: location,
      salesRepresentative: dealOwner ? `${dealOwner.firstName || ""} ${dealOwner.lastName || ""}`.trim() : "",
      equipmentMakeModel: makeModel(unit.originalItem),
      serialNumber:
        unit.originalItem.unitSerials?.[unit.instanceIndex] ?? (unit.totalInstances === 1 ? unit.originalItem.serial : ""),
      termLength: lease?.termInMonths,
      monthlyPayment: lease?.paymentAmount,
    });
  };

  const openUnit = (unit: ExpandedLineItem, from?: LeaseFundingFormData): LeaseFundingFormData => {
    const item = unit.originalItem;
    const saved = sheets[unit.id] || (item.crmId ? sheets[`${item.crmId}_${unit.instanceIndex}`] : undefined);
    const base: LeaseFundingFormData = {
      date: calendarDate(new Date()),
      customerName: "",
      locationBranch: "",
      salesRepresentative: "",
      equipmentMakeModel: "",
      idNumber: "",
      serialNumber: "",
      leaseVendor: from?.leaseVendor || "",
      leaseType: from?.leaseType || "FMV",
      termLength: "",
      monthlyPayment: "",
      rate: from?.rate || "",
      invoiceFundingAmount: "",
      invoiceFundingAmountOverridden: false,
      ...(saved || {}),
      selectedLineItemId: unit.id,
    };
    base.date = reviveDate(base.date);
    return complete(base, unit);
  };

  const [formData, setFormData] = useState<LeaseFundingFormData | null>(() => {
    const first = expandedLineItems.find((u) => u.id === initialUnitId) || expandedLineItems[0];
    return first ? openUnit(first) : null;
  });

  useEffect(() => {
    const fetchLeasingCompanies = async () => {
      if (!portalId) return;

      setLoadingCompanies(true);
      try {
        const { data, error } = await supabase.functions.invoke("get-rate-factors", {
          body: { portalId },
        });

        if (error) {
          console.error("Error fetching leasing companies:", error);
          return;
        }

        if (data?.leasingCompanies) {
          setLeasingCompanies(data.leasingCompanies);
        }
      } catch (err) {
        console.error("Failed to fetch leasing companies:", err);
      } finally {
        setLoadingCompanies(false);
      }
    };

    fetchLeasingCompanies();
  }, [portalId]);

  // Equipment can arrive after this tab opens; later changes are followed.
  useEffect(() => {
    if (expandedLineItems.length === 0) return;
    setFormData((prev) => {
      const unit = expandedLineItems.find((u) => u.id === prev?.selectedLineItemId);
      return prev && unit ? complete(prev, unit) : openUnit(expandedLineItems[0]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandedLineItems, fmvLeaseFormData, company, dealOwner]);

  // Funding amount = payment / rate factor, until it is typed by hand.
  useEffect(() => {
    if (!formData || formData.invoiceFundingAmountOverridden) return;
    const payment = parseFloat((formData.monthlyPayment || "").replace(/[^0-9.]/g, "")) || 0;
    const rate = parseFloat(formData.rate) || 0;
    if (payment <= 0 || rate <= 0) return;
    const amount = (payment / rate).toFixed(2);
    if (amount !== formData.invoiceFundingAmount) {
      setFormData((prev) => prev && { ...prev, invoiceFundingAmount: amount });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData?.monthlyPayment, formData?.rate, formData?.invoiceFundingAmountOverridden]);

  useEffect(() => {
    if (formData) onFormChange(formData);
  }, [formData, onFormChange]);

  const updateField = (field: keyof LeaseFundingFormData, value: any) => {
    setFormData(
      (prev) =>
        prev && {
          ...prev,
          [field]: value,
          ...(field === "invoiceFundingAmount" ? { invoiceFundingAmountOverridden: true } : {}),
        },
    );
  };

  // The form being left is already in `sheets` and queued under its own id.
  const handleLineItemChange = (unitId: string) => {
    const unit = expandedLineItems.find((u) => u.id === unitId);
    if (unit) setFormData((prev) => openUnit(unit, prev || undefined));
  };

  if (!formData) {
    return (
      <SectionCard title="Equipment" icon={Package}>
        <p className="text-sm text-muted-foreground">Add equipment on the Quote tab first.</p>
      </SectionCard>
    );
  }

  return (
    <div className="space-y-4">
      {/* Hardware Item Selector */}
      {expandedLineItems.length > 0 && (
        <SectionCard
          title="Select Hardware Item"
          icon={Package}
          description="Choose which hardware unit this funding form covers"
          action={
            <Badge variant="secondary">
              {expandedLineItems.length} hardware item{expandedLineItems.length !== 1 ? "s" : ""}
            </Badge>
          }
        >
          <Select value={formData.selectedLineItemId} onValueChange={handleLineItemChange}>
            <SelectTrigger className="h-9 text-sm">
              <SelectValue placeholder="Select a hardware item" />
            </SelectTrigger>
            <SelectContent>
              {expandedLineItems.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.displayName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SectionCard>
      )}

      {/* Lease Information */}
      <SectionCard title="Lease Information" icon={FileText} description="Date, rep, customer, and equipment location">
        <div className="space-y-4">
          <FieldGrid columns={2}>
            <Field label="Date">
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className={cn(
                      "w-full h-9 justify-start text-left font-normal",
                      !formData.date && "text-muted-foreground",
                    )}
                  >
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    {formData.date ? format(formData.date, "MM/dd/yyyy") : "Select date"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={formData.date || undefined}
                    onSelect={(date) => updateField("date", calendarDate(date))}
                    initialFocus
                    className="pointer-events-auto"
                  />
                </PopoverContent>
              </Popover>
            </Field>
            <Field label="Sales Representative">
              <Input
                id="salesRep"
                value={formData.salesRepresentative}
                onChange={(e) => updateField("salesRepresentative", e.target.value)}
                className="h-9 text-sm"
              />
            </Field>
          </FieldGrid>
          <Field label="Customer Name">
            <Input
              id="customerName"
              value={formData.customerName}
              onChange={(e) => updateField("customerName", e.target.value)}
              className="h-9 text-sm"
            />
          </Field>
          <Field label="Location / Branch (Equipment)">
            <Input
              id="locationBranch"
              value={formData.locationBranch}
              onChange={(e) => updateField("locationBranch", e.target.value)}
              className="h-9 text-sm"
            />
          </Field>
        </div>
      </SectionCard>

      {/* Equipment */}
      <SectionCard title="Equipment" icon={Package} description="Equipment and identifiers being funded">
        <div className="space-y-4">
          <Field label="Equipment Make / Model">
            <Input
              id="equipmentMakeModel"
              value={formData.equipmentMakeModel}
              onChange={(e) => updateField("equipmentMakeModel", e.target.value)}
              className="h-9 text-sm"
            />
          </Field>
          <FieldGrid columns={2}>
            <Field label="ID Number">
              <Input
                id="idNumber"
                value={formData.idNumber}
                onChange={(e) => updateField("idNumber", e.target.value)}
                className="h-9 text-sm"
                placeholder="Enter ID number"
              />
            </Field>
            <Field label="Serial Number">
              <Input
                id="serialNumber"
                value={formData.serialNumber}
                onChange={(e) => updateField("serialNumber", e.target.value)}
                className="h-9 text-sm"
                placeholder="Enter serial number"
              />
            </Field>
          </FieldGrid>
        </div>
      </SectionCard>

      {/* Lease Terms */}
      <SectionCard title="Lease Terms" icon={DollarSign} description="Vendor, type, term, payment, and funding amount">
        <div className="space-y-4">
          <FieldGrid columns={2}>
            <Field label="Lease Vendor">
              <Select value={formData.leaseVendor} onValueChange={(value) => updateField("leaseVendor", value)}>
                <SelectTrigger id="leaseVendor" className="h-9 text-sm">
                  <SelectValue placeholder={loadingCompanies ? "Loading..." : "Select lease vendor"} />
                </SelectTrigger>
                <SelectContent>
                  {leasingCompanies.length > 0 ? (
                    leasingCompanies.map((company) => (
                      <SelectItem key={company} value={company}>
                        {company}
                      </SelectItem>
                    ))
                  ) : (
                    <SelectItem value="none" disabled>
                      No vendors available
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Lease Type">
              <Select value={formData.leaseType} onValueChange={(value) => updateField("leaseType", value)}>
                <SelectTrigger id="leaseType" className="h-9 text-sm">
                  <SelectValue placeholder="Select lease type" />
                </SelectTrigger>
                <SelectContent>
                  {LEASE_TYPES.map((type) => (
                    <SelectItem key={type.value} value={type.value}>
                      {type.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </FieldGrid>
          <FieldGrid columns={2}>
            <Field label="Term Length (Months)">
              <Input
                id="termLength"
                type="number"
                value={formData.termLength}
                onChange={(e) => updateField("termLength", e.target.value)}
                className="h-9 text-sm"
                placeholder="e.g., 36"
              />
            </Field>
            <Field label="Monthly Payment">
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">$</span>
                <Input
                  id="monthlyPayment"
                  value={formData.monthlyPayment}
                  onChange={(e) => updateField("monthlyPayment", e.target.value)}
                  className="pl-7 h-9 text-sm"
                  placeholder="0.00"
                />
              </div>
            </Field>
          </FieldGrid>
          <FieldGrid columns={2}>
            <Field label="Rate Factor">
              <Input
                id="rate"
                value={formData.rate}
                onChange={(e) => updateField("rate", e.target.value)}
                className="h-9 text-sm"
                placeholder="e.g., 0.032"
              />
            </Field>
            <Field label={`Invoice/Funding Amount${formData.invoiceFundingAmountOverridden ? "  (overridden)" : ""}`}>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">$</span>
                <Input
                  id="invoiceFundingAmount"
                  value={formData.invoiceFundingAmount}
                  onChange={(e) => updateField("invoiceFundingAmount", e.target.value)}
                  className="pl-7 h-9 text-sm"
                  placeholder="0.00"
                />
              </div>
            </Field>
          </FieldGrid>
        </div>
      </SectionCard>

    </div>
  );
}
