import { useState, useEffect, useMemo, useRef } from "react";
import { Input } from "@/components/ui/input";
import { QuantityInput } from "@/components/shared/QuantityInput";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Plus,
  Trash2,
  AlertTriangle,
  X,
  Package,
  Scissors,
  ChevronDown,
  ChevronRight,
  GripVertical,
  FileText,
  Building2,
  Settings2,
  DollarSign,
  Wrench,
  ReceiptText,
  FileSignature,
  Printer,
  Unlink,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { supabase } from "@/integrations/supabase/client";
import { ProductSearchModal, HubSpotProduct } from "./ProductSearchModal";
import { getLabel, isSectionVisible, type FormCustomizationConfig } from "@/lib/formCustomization";
import { todayLocalDateString } from "@/lib/dateUtils";
import {
  priceFromCostMarkup,
  markupFromCostPrice,
  paymentFromRate,
  rateFromPayment,
  buyoutFromQuoteConfig,
} from "@/lib/pricing";
import { SectionCard, FieldGrid, Field, EmptyState, DealTermsOverride, FromHubSpotPill } from "@/components/shared";
import { carryFields, type SourceSnapshot } from "@/lib/carryOver";
import { rememberRepPhone, rememberedRepPhone } from "@/lib/repPhone";

export interface QuoteLineItem {
  id: string;
  quantity: number;
  model: string;
  description: string;
  price: number;
  cost: number;
  markupPercent: number;
  msrp: number;
  dealerSource: string;
  hs_product_id?: string;
  productType?: string;
  parentLineItemId?: string;
  /** Intentionally not paired to a hardware unit (billed on its own). */
  standalone?: boolean;
  itemNumber?: string;
  /**
   * HubSpot's `hs_sku`, or null on a line that has none.
   *
   * Carried because its ABSENCE is the discriminator: on Eakes' deals every
   * genuine equipment line has a SKU and every line that must not reach a
   * customer (BUYOUT, Chart 0/Zone 3) has none. `model` cannot stand in for
   * it -- it falls back to the line's name, so a SKU-less line arrives here
   * looking populated.
   */
  sku?: string | null;
  serial?: string;
  /** Paperwork location for this unit; editable independently of serial. */
  location?: string;
  equipmentId?: string;
}
export interface QuoteFormData {
  overrideTerms?: boolean;
  overrideTermsText?: string;
  /** Dealer location selected for this deal's paperwork; absent means resolved automatically. */
  branchOverrideCode?: string | null;
  /** HubSpot values each field was last filled from (see lib/carryOver). */
  sources?: SourceSnapshot;
  quoteNumber: string;
  quoteDate: string;
  preparedBy: string;
  preparedByPhone: string;
  preparedByEmail: string;
  companyName: string;
  address: string;
  address2: string;
  city: string;
  state: string;
  zip: string;
  phone: string;
  lineItems: QuoteLineItem[];
  /** Every line was deleted on purpose; HubSpot's copy must not refill it. */
  itemsCleared?: boolean;
  retailPrice: number;
  cashDiscountPercent?: number;
  cashDiscount?: number;
  selectedTerms: number[];
  serviceBaseRate: number;
  serviceBillingPeriod: "monthly" | "quarterly" | "annual";
  includedBWCopies: number;
  includedColorCopies: number;
  overageBWRate: number;
  overageColorRate: number;
  baseRateManuallySet: boolean;
  // Configuration fields
  leasingCompanyId: string;
  priceDisplay: "both" | "purchase_only" | "lease_only";
  equipmentDisplay: "itemized" | "total_only";
  leasingPriceType: "without_buyout" | "with_buyout";
  /** QuoteIQ's `locked_for_term` from the deal; editable like everything else. */
  lockedForTerm?: string;
  leaseProgram: "fmv" | "dollar_buyout" | "rental";
  // Special Pricing Tier (deal-level)
  specialPricingTier: string;
  // Contract number (shown on quote when populated)
  contractNumber: string;
  // RFP number (shown on quote/proposal cover when populated)
  rfpNumber: string;
  showFinancingProvider: boolean;
  // Buyout fields
  earlyTerminationFee: number;
  returnShipping: number;
  paymentsRemaining: number;
  paymentAmount: number;
  buyoutFinancingAmount: number;
  // Calculated payments (from dynamic rates)
  calculatedPayments: Record<number, number>;
  // Manual payment overrides per term (null = use calculated)
  paymentOverrides: Record<number, number | null>;
  // Manual rate-factor overrides per term (null = use rate sheet / default).
  // Rate and payment are two views of one lease: editing either derives the
  // other (Addendum A1), so an entry here is always mirrored in paymentOverrides.
  rateOverrides: Record<number, number | null>;
  // Total buyout override
  totalBuyoutManuallySet?: boolean;
  totalBuyoutOverride?: number;
  // Terms & conditions (form capture only; QuotePreview is intentionally untouched, so
  // these are stored/autosaved but do not render into the generated PDF in this phase)
  termsInclude?: boolean;
  termsTemplateId?: string;
  termsCustomText?: string;
}

export interface QuotePatch {
  rev: number;
  quoteNumber?: string;
  /** HubSpot product ids created for hand-typed lines, by line id. */
  productIds?: Record<string, string>;
}

interface QuoteFormProps {
  standardTerms?: string;
  deal: any;
  company: any;
  contacts: any[];
  lineItems: any[];
  dealOwner: any;
  onFormChange: (data: QuoteFormData) => void;
  portalId?: string;
  savedConfig?: QuoteFormData;
  /** A restored version or loaded template, replacing the open quote. */
  replacement?: { rev: number; config: QuoteFormData } | null;
  /** Values set outside the form after a save. */
  patch?: QuotePatch | null;
  formCustomization?: FormCustomizationConfig;
  /** Portal-configured default lease terms (Admin → backend). When enabled, new
   *  quotes pre-select these terms if the chosen funder offers them. */
  defaultTerms?: { enabled?: boolean; terms?: number[] };
  /** What this portal calls this document, e.g. "Lease Agreement". */
  documentLabel?: string;
  /**
   * The lender new quotes should start on.
   *
   * Eakes place 98% of their leasing with one partner and go elsewhere only on
   * a decline, so starting on the first name in an alphabetical list makes the
   * common case the one that needs correcting.
   */
  primaryLender?: string;
  /** Temporary default until QuoteIQ supplies a dedicated per-line field. */
  equipmentLocationDefault?: string;
  branchOverrideCode?: string | null;
}

interface RateFactor {
  id: string;
  leasing_company: string;
  lease_program: string;
  min_amount: number | null;
  max_amount: number | null;
  term_months: number;
  rate_factor: number;
}

// Currency input formatter
const formatCurrency = (value: number): string => {
  return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const parseCurrency = (value: string): number => {
  return parseFloat(value.replace(/[^0-9.-]/g, "")) || 0;
};

// Default fallback rate factors if no rate sheet uploaded
// Render a rate factor compactly (e.g. 0.02190 -> "0.0219"), blank when unset.
const formatRateFactor = (r: number): string =>
  r > 0 ? r.toFixed(5).replace(/0+$/, "").replace(/\.$/, "") : "";

/**
 * QuoteIQ writes a free-text lease type on the deal; the form works in three
 * programs. Unrecognised wording leaves the rep's own selection alone.
 */
function leaseProgramFromType(raw: string | null): "fmv" | "dollar_buyout" | "rental" | null {
  const v = (raw ?? "").toLowerCase();
  if (!v) return null;
  if (v.includes("rent")) return "rental";
  if (v.includes("fmv") || v.includes("fair market")) return "fmv";
  if (v.includes("$1") || v.includes("buyout") || v.includes("dollar") || v.includes("out")) return "dollar_buyout";
  return null;
}

/** Match the deal's funder name against the portal's configured list. */
function matchLeasingCompany(provider: string | null, companies: string[]): string | null {
  const want = (provider ?? "").trim().toLowerCase();
  if (!want) return null;
  return (
    companies.find((c) => c.trim().toLowerCase() === want) ||
    companies.find((c) => {
      const have = c.trim().toLowerCase();
      return have.includes(want) || want.includes(have);
    }) ||
    null
  );
}

const DEFAULT_RATE_FACTORS: Record<number, number> = {
  12: 0.088,
  24: 0.046,
  36: 0.032,
  48: 0.026,
  60: 0.022,
  72: 0.019,
};

export function QuoteForm({
  standardTerms,
  deal,
  company,
  lineItems,
  dealOwner,
  onFormChange,
  portalId,
  savedConfig: configAtOpen,
  replacement,
  patch,
  formCustomization,
  defaultTerms,
  documentLabel,
  primaryLender,
  equipmentLocationDefault,
  branchOverrideCode,
}: QuoteFormProps) {
  const hasInitializedRef = useRef(false);
  // The quote as it was when this tab opened. The form owns its state from
  // then on, so a finished autosave can never write over newer typing.
  const [savedConfig, setSavedConfig] = useState(configAtOpen);
  const savedConfigRef = useRef(savedConfig);
  // The portal's name for this document, for anything user-facing.
  const docName = documentLabel?.trim() || "Quote";
  const leasingCompanyIdRef = useRef("");
  const primaryLenderRef = useRef<string | undefined>(primaryLender);
  primaryLenderRef.current = primaryLender;
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [formData, setFormData] = useState<QuoteFormData>({
    quoteNumber: "",
    quoteDate: todayLocalDateString(),
    preparedBy: "",
    preparedByPhone: "",
    preparedByEmail: "",
    companyName: "",
    address: "",
    address2: "",
    city: "",
    state: "",
    zip: "",
    phone: "",
    lineItems: [],
    retailPrice: 0,
    cashDiscountPercent: 0,
    cashDiscount: 0,
    selectedTerms: [],
    serviceBaseRate: 0,
    serviceBillingPeriod: "monthly",
    includedBWCopies: 0,
    includedColorCopies: 0,
    overageBWRate: 0,
    overageColorRate: 0,
    baseRateManuallySet: false,
    // Configuration defaults
    leasingCompanyId: "",
    priceDisplay: "both",
    equipmentDisplay: "total_only",
    leasingPriceType: "without_buyout",
    leaseProgram: "fmv",
    specialPricingTier: "",
    contractNumber: "",
    rfpNumber: "",
    showFinancingProvider: false,
    // Buyout defaults
    earlyTerminationFee: 0,
    returnShipping: 0,
    paymentsRemaining: 0,
    paymentAmount: 0,
    buyoutFinancingAmount: 0,
    calculatedPayments: {},
    paymentOverrides: {},
    rateOverrides: {},
    termsInclude: false,
    termsTemplateId: "",
    termsCustomText: "",
    overrideTerms: false,
    overrideTermsText: "",
  });

  // Local state for payment override text inputs
  const [paymentOverrideTexts, setPaymentOverrideTexts] = useState<Record<number, string>>({});
  const [rateOverrideTexts, setRateOverrideTexts] = useState<Record<number, string>>({});

  // Local string state for overage inputs to allow typing "0.0123" naturally
  const [overageBWText, setOverageBWText] = useState("");
  const [overageColorText, setOverageColorText] = useState("");
  // Local string state for buyout fields to allow natural number entry
  const [buyoutFinancingText, setBuyoutFinancingText] = useState("");
  const [earlyTerminationFeeText, setEarlyTerminationFeeText] = useState("");
  const [returnShippingText, setReturnShippingText] = useState("");
  const [paymentAmountText, setPaymentAmountText] = useState("");

  // Rate sheet data
  const [rateFactors, setRateFactors] = useState<RateFactor[]>([]);
  const [leasingCompanies, setLeasingCompanies] = useState<string[]>([]);
  const [hasRateSheet, setHasRateSheet] = useState(false);

  // Pricing tiers
  const [pricingTiers, setPricingTiers] = useState<
    Array<{ id: string; name: string; prices: Array<{ product_model: string; rep_cost: number }> }>
  >([]);
  const [originalCosts, setOriginalCosts] = useState<Record<string, number>>({});
  const [productSearchOpen, setProductSearchOpen] = useState(false);

  // Keep refs in sync for stale closure prevention
  useEffect(() => {
    savedConfigRef.current = savedConfig;
  }, [savedConfig]);
  useEffect(() => {
    leasingCompanyIdRef.current = formData.leasingCompanyId;
  }, [formData.leasingCompanyId]);

  // Fetch rate factors from database
  useEffect(() => {
    const fetchRateFactors = async () => {
      const currentPortalId = portalId;
      if (!currentPortalId) return;

      try {
        const { data, error } = await supabase.functions.invoke("get-rate-factors", {
          body: { portalId: currentPortalId },
        });

        if (error) {
          console.error("Failed to fetch rate factors:", error);
          return;
        }

        // The lender list and the rate sheet are separate concerns. A dealer who
        // quotes from an external system still has to name the lender on the
        // paperwork, so the list is applied whether or not rates came back --
        // gating it on rateFactors is what left the picker empty.
        const companies: string[] = data?.leasingCompanies || [];
        setLeasingCompanies(companies);
        setHasRateSheet((data?.rateFactors?.length ?? 0) > 0);

        if (data?.rateFactors?.length > 0) {
          setRateFactors(data.rateFactors);
        }

        // Start on the portal's primary lender when it offers one, else the
        // first available. Refs avoid a stale closure.
        if (!leasingCompanyIdRef.current && !savedConfigRef.current?.leasingCompanyId && companies.length > 0) {
          // The funder on the deal wins over the portal default: it is the one
          // the customer was actually quoted with.
          const fromDeal = matchLeasingCompany(dealLeaseRef.current?.provider ?? null, companies);
          const preferred = (primaryLenderRef.current ?? "").trim();
          const initial = fromDeal || (preferred && companies.includes(preferred) ? preferred : companies[0]);
          setFormData((prev) => ({ ...prev, leasingCompanyId: initial }));
        }
      } catch (err) {
        console.error("Failed to fetch rate factors:", err);
      }
    };

    fetchRateFactors();
  }, [portalId]);

  // Fetch pricing tiers
  useEffect(() => {
    const fetchPricingTiers = async () => {
      const currentPortalId = portalId;
      if (!currentPortalId) return;
      try {
        const { data } = await supabase.functions.invoke("pricing-tiers-get", {
          body: { portalId: currentPortalId },
        });
        if (data?.tiers) {
          setPricingTiers(data.tiers);
        }
      } catch (err) {
        console.error("Failed to fetch pricing tiers:", err);
      }
    };
    fetchPricingTiers();
  }, [portalId]);

  // Handle pricing tier change — apply tier prices to all line items
  const handlePricingTierChange = (tierName: string) => {
    if (!formData.specialPricingTier || formData.specialPricingTier === "Standard") {
      const costs: Record<string, number> = {};
      formData.lineItems.forEach((item) => {
        costs[item.id] = item.cost;
      });
      setOriginalCosts(costs);
    }

    if (tierName === "Standard" || !tierName) {
      setFormData((prev) => ({
        ...prev,
        specialPricingTier: tierName,
        contractNumber: "",
        rfpNumber: "",
        showFinancingProvider: false,
        lineItems: prev.lineItems.map((item) => {
          const origCost = originalCosts[item.id] ?? item.cost;
          const newPrice =
            origCost > 0 && item.markupPercent > 0 ? priceFromCostMarkup(origCost, item.markupPercent) : item.msrp || item.price;
          return { ...item, cost: origCost, price: Math.round(newPrice * 100) / 100 };
        }),
      }));
      return;
    }

    const tier = pricingTiers.find((t) => t.name === tierName);
    if (!tier) return;

    setFormData((prev) => ({
      ...prev,
      specialPricingTier: tierName,
      contractNumber: "",
      rfpNumber: "",
      showFinancingProvider: false,
      lineItems: prev.lineItems.map((item) => {
        const priceMatch = tier.prices.find((p) => item.model.toLowerCase() === p.product_model.toLowerCase());
        if (priceMatch) {
          const newCost = priceMatch.rep_cost;
          const newPrice = item.markupPercent > 0 ? priceFromCostMarkup(newCost, item.markupPercent) : item.price;
          return { ...item, cost: newCost, price: Math.round(newPrice * 100) / 100 };
        }
        return item;
      }),
    }));
  };

  // ---- Lease values written to the deal by QuoteIQ -------------------------
  // These used to be re-keyed by hand. They pre-fill the lease section; every
  // one of them stays editable, and a manual edit is never overwritten.
  const dealLease = useMemo(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const q: any = deal?.quoteiq ?? {};
    const text = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
    const positive = (v: unknown) => {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    const term = positive(q.termMonths);
    return {
      provider: text(q.provider),
      termMonths: term !== null ? Math.round(term) : null,
      program: leaseProgramFromType(text(q.type)),
      payment: positive(q.payment),
      lockedForTerm: text(q.lockedForTerm),
    };
  }, [deal?.quoteiq]);

  const dealLeaseRef = useRef(dealLease);
  dealLeaseRef.current = dealLease;

  /** The deal's provider matched against the portal's configured funder list. */
  const matchedLeaseProvider = useMemo(
    () => matchLeasingCompany(dealLease.provider, leasingCompanies),
    [dealLease.provider, leasingCompanies],
  );

  // Get available terms for selected company and program
  const availableTermsBase = useMemo(() => {
    // Rental is always month-to-month - offer common rental terms
    if (formData.leaseProgram === "rental") {
      return [1, 3, 6, 12, 24, 36];
    }

    if (!hasRateSheet || !formData.leasingCompanyId) {
      return [12, 24, 36, 48, 60, 72]; // Default terms
    }

    const programKey = formData.leaseProgram === "fmv" ? "FMV" : "$1";
    const terms = rateFactors
      .filter((r) => r.leasing_company === formData.leasingCompanyId && r.lease_program === programKey)
      .map((r) => r.term_months);

    return [...new Set(terms)].sort((a, b) => a - b);
  }, [rateFactors, formData.leasingCompanyId, formData.leaseProgram, hasRateSheet]);

  // The term the customer was actually quoted is offered even when the rate
  // sheet doesn't carry it, so reading it off the deal can never drop it.
  const availableTerms = useMemo(() => {
    const quoted = dealLease.termMonths;
    if (!quoted || availableTermsBase.includes(quoted)) return availableTermsBase;
    return [...availableTermsBase, quoted].sort((a, b) => a - b);
  }, [availableTermsBase, dealLease.termMonths]);

  // Pre-fill the lease section from the deal, once. Anything the rep has
  // already saved wins, and every value stays editable afterwards.
  const leaseAutofillRef = useRef(false);
  useEffect(() => {
    if (leaseAutofillRef.current) return;
    const hasAnything =
      dealLease.provider || dealLease.termMonths || dealLease.program || dealLease.payment || dealLease.lockedForTerm;
    if (!hasAnything) return;
    // Wait for the funder list before matching a provider against it.
    if (dealLease.provider && leasingCompanies.length === 0) return;

    leaseAutofillRef.current = true;
    const saved = savedConfigRef.current;

    setFormData((prev) => {
      const next = { ...prev };
      if (matchedLeaseProvider && !saved?.leasingCompanyId) next.leasingCompanyId = matchedLeaseProvider;
      if (dealLease.program && !saved?.leaseProgram) next.leaseProgram = dealLease.program;
      if (dealLease.termMonths && !(saved?.selectedTerms?.length ?? 0)) next.selectedTerms = [dealLease.termMonths];
      if (dealLease.lockedForTerm && !saved?.lockedForTerm) next.lockedForTerm = dealLease.lockedForTerm;
      const term = dealLease.termMonths;
      if (dealLease.payment && term && !saved?.paymentOverrides?.[term]) {
        next.paymentOverrides = { ...prev.paymentOverrides, [term]: dealLease.payment };
      }
      return next;
    });

    const term = dealLease.termMonths;
    if (dealLease.payment && term && !saved?.paymentOverrides?.[term]) {
      setPaymentOverrideTexts((prev) => ({ ...prev, [term]: String(dealLease.payment) }));
    }
  }, [dealLease, matchedLeaseProvider, leasingCompanies]);

  /** Put a field back to the value QuoteIQ wrote on the deal. */
  const resetLeaseFieldToDeal = (field: "leasingCompanyId" | "leaseProgram" | "term" | "payment" | "lockedForTerm") => {
    setFormData((prev) => {
      const next = { ...prev };
      if (field === "leasingCompanyId" && matchedLeaseProvider) next.leasingCompanyId = matchedLeaseProvider;
      if (field === "leaseProgram" && dealLease.program) next.leaseProgram = dealLease.program;
      if (field === "term" && dealLease.termMonths) next.selectedTerms = [dealLease.termMonths];
      if (field === "lockedForTerm") next.lockedForTerm = dealLease.lockedForTerm ?? "";
      if (field === "payment" && dealLease.payment && dealLease.termMonths) {
        next.paymentOverrides = { ...prev.paymentOverrides, [dealLease.termMonths]: dealLease.payment };
      }
      return next;
    });
    if (field === "payment" && dealLease.payment && dealLease.termMonths) {
      setPaymentOverrideTexts((prev) => ({ ...prev, [dealLease.termMonths!]: String(dealLease.payment) }));
    }
  };

  /** Renders the green marker plus a reset control for a deal-sourced field. */
  const dealFieldBadge = (
    present: boolean,
    matches: boolean,
    field: "leasingCompanyId" | "leaseProgram" | "term" | "payment" | "lockedForTerm",
  ) =>
    present ? (
      <span className="inline-flex items-center gap-1">
        <FromHubSpotPill label="From deal" />
        {!matches && (
          <button
            type="button"
            onClick={() => resetLeaseFieldToDeal(field)}
            className="text-[10px] underline text-muted-foreground hover:text-foreground"
            title="Use the value from the deal"
          >
            reset
          </button>
        )}
      </span>
    ) : null;

  // Check if the selected company has any rates for the selected program
  const hasRatesForSelection = useMemo(() => {
    if (formData.leaseProgram === "rental") return true; // Rental doesn't need rate sheets
    if (!hasRateSheet || !formData.leasingCompanyId) return true; // No warning needed if no rate sheet
    return availableTerms.length > 0;
  }, [hasRateSheet, formData.leasingCompanyId, availableTerms]);

  // The buyout used for the "with buyout" amount financed. Shared with the
  // commission's Total Cost (see lib/pricing) so a hand-typed Total Buyout moves
  // the customer's payment and the dealer's cost by the same amount. Deriving it
  // here from the individual fields alone is what let a typed total reach Total
  // Cost while the payment was priced as if there were no buyout.
  const totalBuyoutForCalc = buyoutFromQuoteConfig(formData);

  // Amount financed for the lease math — the single base used both to derive
  // payments from rate factors and to convert between rate and payment
  // (Addendum A1). Rate↔payment must use this exact value so the two agree.
  const getBaseAmount = (): number => {
    let baseAmount = formData.retailPrice;
    if (formData.leasingPriceType === "with_buyout") {
      baseAmount = baseAmount + totalBuyoutForCalc;
    }
    return baseAmount;
  };

  // Calculate lease payment using database rates
  const calculateLeasePayment = (term: number): number => {
    const baseAmount = getBaseAmount();

    if (!hasRateSheet || !formData.leasingCompanyId) {
      // Fall back to default rates
      const rateFactor = DEFAULT_RATE_FACTORS[term] || 0.025;
      return Math.round(baseAmount * rateFactor);
    }

    const programKey = formData.leaseProgram === "fmv" ? "FMV" : "$1";

    // Find matching rate factor
    const matchingRate = rateFactors.find(
      (r) =>
        r.leasing_company === formData.leasingCompanyId &&
        r.lease_program === programKey &&
        r.term_months === term &&
        (r.min_amount === null || baseAmount >= r.min_amount) &&
        (r.max_amount === null || baseAmount <= r.max_amount),
    );

    if (matchingRate) {
      return Math.round(baseAmount * matchingRate.rate_factor);
    }

    // If no amount tier match, try without amount constraints
    const fallbackRate = rateFactors.find(
      (r) =>
        r.leasing_company === formData.leasingCompanyId && r.lease_program === programKey && r.term_months === term,
    );

    if (fallbackRate) {
      return Math.round(baseAmount * fallbackRate.rate_factor);
    }

    // Final fallback to default
    return Math.round(baseAmount * (DEFAULT_RATE_FACTORS[term] || 0.025));
  };

  // Get the effective payment for a term (override or calculated)
  const getEffectivePayment = (term: number): number => {
    const override = formData.paymentOverrides[term];
    if (override !== null && override !== undefined && override > 0) {
      return override;
    }
    return formData.calculatedPayments[term] || calculateLeasePayment(term);
  };

  // Effective rate factor for a term (Addendum A1). An explicit rate override
  // wins; otherwise it is the rate implied by the effective payment (which may
  // itself be a payment override) against the amount financed.
  const getEffectiveRate = (term: number): number => {
    const override = formData.rateOverrides?.[term];
    if (override !== null && override !== undefined && override > 0) {
      return override;
    }
    const base = getBaseAmount();
    return base > 0 ? rateFromPayment(base, getEffectivePayment(term)) : 0;
  };

  // Handle payment override change — also derives and stores the matching rate
  // so the two views of the lease stay in agreement.
  const handlePaymentOverrideChange = (term: number, value: string) => {
    setPaymentOverrideTexts((prev) => ({ ...prev, [term]: value }));
    const num = parseFloat(value.replace(/[^0-9.-]/g, ""));
    const base = getBaseAmount();
    if (!isNaN(num) && num > 0) {
      const derivedRate = rateFromPayment(base, num);
      setRateOverrideTexts((prev) => ({ ...prev, [term]: derivedRate > 0 ? String(derivedRate) : "" }));
      setFormData((prev) => ({
        ...prev,
        paymentOverrides: { ...prev.paymentOverrides, [term]: num },
        rateOverrides: { ...prev.rateOverrides, [term]: derivedRate > 0 ? derivedRate : null },
      }));
    } else if (value === "") {
      setRateOverrideTexts((prev) => ({ ...prev, [term]: "" }));
      setFormData((prev) => ({
        ...prev,
        paymentOverrides: { ...prev.paymentOverrides, [term]: null },
        rateOverrides: { ...prev.rateOverrides, [term]: null },
      }));
    }
  };

  // Handle rate override change — editing the rate derives the monthly payment
  // (rounded to whole dollars, matching calculateLeasePayment). Both values are
  // stored so the quote, preview/PDF and commission worksheet agree.
  const handleRateOverrideChange = (term: number, value: string) => {
    setRateOverrideTexts((prev) => ({ ...prev, [term]: value }));
    const rate = parseFloat(value.replace(/[^0-9.]/g, ""));
    const base = getBaseAmount();
    if (!isNaN(rate) && rate > 0) {
      const payment = Math.round(paymentFromRate(base, rate));
      setPaymentOverrideTexts((prev) => ({ ...prev, [term]: payment > 0 ? String(payment) : "" }));
      setFormData((prev) => ({
        ...prev,
        rateOverrides: { ...prev.rateOverrides, [term]: rate },
        paymentOverrides: { ...prev.paymentOverrides, [term]: payment > 0 ? payment : null },
      }));
    } else if (value === "") {
      setPaymentOverrideTexts((prev) => ({ ...prev, [term]: "" }));
      setFormData((prev) => ({
        ...prev,
        rateOverrides: { ...prev.rateOverrides, [term]: null },
        paymentOverrides: { ...prev.paymentOverrides, [term]: null },
      }));
    }
  };

  // Clear both the payment and rate override for a term (they are one lease).
  const clearPaymentOverride = (term: number) => {
    setPaymentOverrideTexts((prev) => ({ ...prev, [term]: "" }));
    setRateOverrideTexts((prev) => ({ ...prev, [term]: "" }));
    setFormData((prev) => ({
      ...prev,
      paymentOverrides: { ...prev.paymentOverrides, [term]: null },
      rateOverrides: { ...prev.rateOverrides, [term]: null },
    }));
  };

  // Update calculated payments when relevant values change
  useEffect(() => {
    const payments: Record<number, number> = {};
    formData.selectedTerms.forEach((term) => {
      payments[term] = calculateLeasePayment(term);
    });

    // Only update if different to avoid infinite loop
    const currentPayments = JSON.stringify(formData.calculatedPayments);
    const newPayments = JSON.stringify(payments);
    if (currentPayments !== newPayments) {
      setFormData((prev) => ({ ...prev, calculatedPayments: payments }));
    }
  }, [
    formData.selectedTerms,
    formData.retailPrice,
    formData.buyoutFinancingAmount,
    formData.leasingCompanyId,
    formData.leaseProgram,
    formData.leasingPriceType,
    formData.paymentAmount,
    formData.paymentsRemaining,
    formData.earlyTerminationFee,
    formData.returnShipping,
    // A hand-typed Total Buyout changes the amount financed too, so it has to
    // re-price the terms — without these the payment kept the old value.
    formData.totalBuyoutManuallySet,
    formData.totalBuyoutOverride,
    rateFactors,
  ]);

  // Preferred default term selection. When the portal has configured default
  // terms (Admin → backend, toggle on), pre-select those the chosen funder
  // actually offers (capped at the 3-term max); otherwise fall back to the first
  // three available. This keeps Marko's rule intact — never offers a term a
  // leasing company doesn't provide.
  const pickDefaultTerms = (available: number[]): number[] => {
    if (defaultTerms?.enabled && Array.isArray(defaultTerms.terms) && defaultTerms.terms.length > 0) {
      const preferred = defaultTerms.terms.filter((t) => available.includes(t)).slice(0, 3);
      if (preferred.length > 0) return preferred;
    }
    return available.slice(0, 3);
  };

  // Reset selected terms when company or program changes (but not during initial load if we have saved terms)
  useEffect(() => {
    // Skip if we have saved config with terms and haven't initialized yet
    if (savedConfig?.selectedTerms?.length > 0 && !hasInitializedRef.current) {
      return;
    }

    if (availableTerms.length > 0 && formData.selectedTerms.length === 0) {
      // Auto-select the portal's configured default terms (if the funder offers
      // them), else the first three available.
      setFormData((prev) => ({ ...prev, selectedTerms: pickDefaultTerms(availableTerms) }));
    } else if (availableTerms.length > 0) {
      // Filter out any selected terms that are no longer available
      const validTerms = formData.selectedTerms.filter((t) => availableTerms.includes(t));
      if (validTerms.length !== formData.selectedTerms.length) {
        setFormData((prev) => ({
          ...prev,
          selectedTerms: validTerms.length > 0 ? validTerms : pickDefaultTerms(availableTerms),
        }));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availableTerms, savedConfig, defaultTerms]);

  // Calculate total buyout (for display)
  const totalBuyout = totalBuyoutForCalc;

  /** Refill the free-text money inputs, clearing any the config leaves at 0. */
  const restoreInputTexts = (config: QuoteFormData) => {
    const show = (v: unknown) => (Number(v) > 0 ? String(v) : "");
    setOverageBWText(show(config.overageBWRate));
    setOverageColorText(show(config.overageColorRate));
    setBuyoutFinancingText(show(config.buyoutFinancingAmount));
    setEarlyTerminationFeeText(show(config.earlyTerminationFee));
    setReturnShippingText(show(config.returnShipping));
    setPaymentAmountText(show(config.paymentAmount));
  };

  useEffect(() => {
    if (hasInitializedRef.current) return;

    // Get retail price from deal amount
    const dealAmount = parseFloat(deal?.amount) || 0;

    // Start with HubSpot data - use delivery address for quote (Ship To)
    const hubspotData = {
      quoteNumber: deal?.hsObjectId || "",
      preparedBy: dealOwner ? `${dealOwner.firstName || ""} ${dealOwner.lastName || ""}`.trim() : "",
      preparedByEmail: dealOwner?.email || "",
      preparedByPhone: dealOwner?.phone || "",
      companyName: company?.name || "",
      address: company?.address || "",
      address2: company?.address2 || "",
      city: company?.city || "",
      state: company?.state || "",
      zip: company?.zip || "",
      phone: company?.phone || "",
      lineItems: lineItems.map((item: any) => ({
        id: item.id,
        quantity: item.quantity,
        model: item.model || item.sku || "",
        sku: item.sku ?? null,
        description: item.description || item.name || "",
        cost: item.cost || 0,
        markupPercent: 0,
        price: item.price || 0,
        msrp: item.price || 0,
        dealerSource:
          item.dealer || item.properties?.dealer || item.properties?.manufacturer || item.properties?.vendor || "",
        productType: item.category || "",
        parentLineItemId: "",
        itemNumber: item.itemNumber || item.properties?.item_number || "",
        serial: item.serial || item.properties?.serial_number || "",
        location: item.location || item.properties?.location || equipmentLocationDefault || "",
        equipmentId: item.equipmentId || item.properties?.equipment_id || "",
      })),
      retailPrice: dealAmount,
    };

    const crmSources = {
      preparedBy: hubspotData.preparedBy,
      preparedByEmail: hubspotData.preparedByEmail,
      preparedByPhone: hubspotData.preparedByPhone || rememberedRepPhone(portalId, hubspotData.preparedByEmail),
      companyName: hubspotData.companyName,
      address: hubspotData.address,
      address2: hubspotData.address2,
      city: hubspotData.city,
      state: hubspotData.state,
      zip: hubspotData.zip,
      phone: hubspotData.phone,
    };

    // If we have saved config, merge it with HubSpot data
    if (savedConfig) {
      // Use saved retailPrice if available, otherwise fall back to HubSpot deal amount
      const cleared = !!savedConfig.itemsCleared && !savedConfig.lineItems?.length;
      const retailPriceToUse = cleared ? 0 : savedConfig.retailPrice || hubspotData.retailPrice;
      // Use saved line items directly — don't merge by index with HubSpot items
      // since versions may have completely different line items
      const savedLineItems = (savedConfig.lineItems?.length > 0 || cleared ? savedConfig.lineItems : hubspotData.lineItems).map(
        (item: any) => {
          const freshItem = hubspotData.lineItems.find((hi: any) => hi.id === item.id);
          return {
            ...item,
            cost: item.cost ?? 0,
            markupPercent: item.markupPercent ?? 0,
            msrp: item.msrp ?? item.price ?? 0,
            dealerSource: item.dealerSource || freshItem?.dealerSource || "",
            itemNumber: item.itemNumber || freshItem?.itemNumber || "",
            location: item.location ?? freshItem?.location ?? equipmentLocationDefault ?? "",
          };
        },
      );
      // Customer and rep details follow HubSpot until they are edited here.
      // Quotes saved before edits were tracked take HubSpot's values once.
      const tracked: QuoteFormData = { ...savedConfig };
      if (!tracked.sources) {
        (Object.keys(crmSources) as (keyof typeof crmSources)[]).forEach((k) => {
          if (crmSources[k]) tracked[k] = crmSources[k];
        });
      }
      setFormData((prev) =>
        carryFields(
          {
            ...prev,
            ...tracked,
            // The quote number is managed by versioning.
            quoteNumber: savedConfig.quoteNumber || hubspotData.quoteNumber,
            lineItems: savedLineItems,
            retailPrice: retailPriceToUse,
            calculatedPayments: savedConfig.calculatedPayments || {},
          },
          crmSources,
        ),
      );

      // Also restore text states for inputs
      restoreInputTexts(savedConfig);

      // Restore per-term payment/rate override input text so saved overrides
      // stay visibly populated after reload (Addendum A1). formData.paymentOverrides
      // / rateOverrides are already carried in via the ...savedConfig spread above.
      const savedPayOverrides = (savedConfig.paymentOverrides || {}) as Record<number, number | null>;
      const payTexts: Record<number, string> = {};
      Object.entries(savedPayOverrides).forEach(([term, val]) => {
        if (val != null && val > 0) payTexts[Number(term)] = String(val);
      });
      if (Object.keys(payTexts).length) setPaymentOverrideTexts(payTexts);

      const savedRateOverrides = (savedConfig.rateOverrides || {}) as Record<number, number | null>;
      const rateTexts: Record<number, string> = {};
      Object.entries(savedRateOverrides).forEach(([term, val]) => {
        if (val != null && val > 0) rateTexts[Number(term)] = String(val);
      });
      if (Object.keys(rateTexts).length) setRateOverrideTexts(rateTexts);
    } else {
      setFormData((prev) => carryFields({ ...prev, quoteNumber: hubspotData.quoteNumber, lineItems: hubspotData.lineItems, retailPrice: hubspotData.retailPrice }, crmSources));
    }

    hasInitializedRef.current = true;
  }, [deal, company, dealOwner, lineItems, savedConfig]);

  // A restored version or loaded template replaces the open quote. The deal's
  // own customer and rep details stay.
  const appliedReplacementRef = useRef(replacement?.rev ?? 0);
  useEffect(() => {
    if (!replacement || replacement.rev === appliedReplacementRef.current) return;
    appliedReplacementRef.current = replacement.rev;
    const config = replacement.config;
    setSavedConfig(config);
    savedConfigRef.current = config;
    setFormData((prev) => ({
      ...prev,
      ...config,
      lineItems: (config.lineItems?.length > 0 ? config.lineItems : prev.lineItems).map((item) => ({
        ...item,
        cost: item.cost ?? 0,
        markupPercent: item.markupPercent ?? 0,
        msrp: item.msrp ?? item.price ?? 0,
        dealerSource: item.dealerSource || "",
        location: item.location ?? equipmentLocationDefault ?? "",
      })),
      companyName: prev.companyName || config.companyName,
      address: prev.address || config.address,
      address2: prev.address ? prev.address2 : config.address2,
      city: prev.city || config.city,
      state: prev.state || config.state,
      zip: prev.zip || config.zip,
      phone: prev.phone || config.phone,
      preparedBy: prev.preparedBy || config.preparedBy,
      preparedByEmail: prev.preparedByEmail || config.preparedByEmail,
      preparedByPhone: prev.preparedByPhone || config.preparedByPhone,
      sources: prev.sources,
    }));
    restoreInputTexts(config);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replacement]);

  // A new quote number, or HubSpot ids for products typed by hand.
  useEffect(() => {
    if (!patch) return;
    setFormData((prev) => {
      const ids = patch.productIds || {};
      const lineItems = prev.lineItems.some((li) => ids[li.id] && !li.hs_product_id)
        ? prev.lineItems.map((li) => (ids[li.id] ? { ...li, hs_product_id: ids[li.id] } : li))
        : prev.lineItems;
      const quoteNumber = patch.quoteNumber || prev.quoteNumber;
      return lineItems === prev.lineItems && quoteNumber === prev.quoteNumber ? prev : { ...prev, lineItems, quoteNumber };
    });
  }, [patch]);

  // Auto-recalculate retailPrice when line items change (skip for rentals — total is unknown)
  useEffect(() => {
    if (!formData.lineItems || (formData.lineItems.length === 0 && !formData.itemsCleared)) return;
    if (formData.leaseProgram === "rental") return;
    const total = formData.lineItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
    setFormData((prev) => {
      if (Math.abs(total - prev.retailPrice) > 0.01) {
        return { ...prev, retailPrice: total };
      }
      return prev;
    });
  }, [formData.lineItems, formData.itemsCleared, formData.leaseProgram]);

  // Auto-calculate base rate when service values change (if not manually set)
  useEffect(() => {
    if (!formData.baseRateManuallySet) {
      const calculatedBaseRate =
        formData.includedBWCopies * formData.overageBWRate + formData.includedColorCopies * formData.overageColorRate;
      if (calculatedBaseRate !== formData.serviceBaseRate) {
        setFormData((prev) => ({ ...prev, serviceBaseRate: calculatedBaseRate }));
      }
    }
  }, [
    formData.includedBWCopies,
    formData.includedColorCopies,
    formData.overageBWRate,
    formData.overageColorRate,
    formData.baseRateManuallySet,
  ]);

  // The first pass still holds the empty defaults; the filled-in quote follows.
  const isFirstPassRef = useRef(true);
  useEffect(() => {
    if (isFirstPassRef.current) {
      isFirstPassRef.current = false;
      return;
    }
    onFormChange({ ...formData, branchOverrideCode: branchOverrideCode ?? null });
  }, [formData, onFormChange, branchOverrideCode]);

  const updateField = <K extends keyof QuoteFormData>(field: K, value: QuoteFormData[K]) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };
  const updateLineItem = (index: number, field: keyof QuoteLineItem, value: string | number) => {
    setFormData((prev) => {
      const newItems = [...prev.lineItems];
      newItems[index] = { ...newItems[index], [field]: value };
      // Auto-recalculate sell price when cost or markupPercent changes
      if (field === "cost" || field === "markupPercent") {
        const cost = field === "cost" ? (value as number) : newItems[index].cost;
        const markup = field === "markupPercent" ? (value as number) : newItems[index].markupPercent;
        newItems[index].price = priceFromCostMarkup(cost, markup);
      }
      // Reverse: back-calculate markup % when price is manually set
      if (field === "price") {
        newItems[index].markupPercent = markupFromCostPrice(newItems[index].cost, value as number);
      }
      return { ...prev, lineItems: newItems };
    });
  };
  const addLineItem = () => {
    setFormData((prev) => ({
      ...prev,
      lineItems: [
        ...prev.lineItems,
        {
          id: `new-${Date.now()}`,
          quantity: 1,
          model: "",
          description: "",
          price: 0,
          cost: 0,
          markupPercent: 0,
          msrp: 0,
          dealerSource: "",
          productType: "",
          parentLineItemId: "",
          itemNumber: "",
          location: equipmentLocationDefault || "",
        },
      ],
    }));
  };
  const removeLineItem = (index: number) => {
    setFormData((prev) => {
      const newItems = prev.lineItems.filter((_, i) => i !== index);
      return { ...prev, lineItems: newItems, itemsCleared: newItems.length === 0 };
    });
  };
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const moveLineItem = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || toIndex < 0 || toIndex >= formData.lineItems.length) return;
    setFormData((prev) => {
      const items = [...prev.lineItems];
      const [moved] = items.splice(fromIndex, 1);
      items.splice(toIndex, 0, moved);
      return { ...prev, lineItems: items };
    });
  };

  // Split a multi-quantity line item into individual units so each can be linked to different hardware
  const splitLineItem = (index: number) => {
    setFormData((prev) => {
      const item = prev.lineItems[index];
      if (!item || item.quantity <= 1) return prev;
      const splitItems: QuoteLineItem[] = Array.from({ length: item.quantity }, (_, i) => ({
        ...item,
        id: `${item.id}-split-${i + 1}-${Date.now()}`,
        quantity: 1,
        parentLineItemId: "",
      }));
      const newItems = [...prev.lineItems];
      newItems.splice(index, 1, ...splitItems);
      return { ...prev, lineItems: newItems };
    });
  };

  const handleAddProductFromLibrary = (product: HubSpotProduct, tierCost?: number) => {
    const cost = tierCost ?? product.cost;
    const newItem: QuoteLineItem = {
      id: `hs-${product.id}-${Date.now()}`,
      quantity: 1,
      model: product.sku || product.name,
      description: product.name,
      price:
        cost > 0 && formData.lineItems.length > 0 && formData.lineItems[0]?.markupPercent > 0
          ? priceFromCostMarkup(cost, formData.lineItems[0].markupPercent)
          : product.price,
      cost,
      markupPercent: formData.lineItems.length > 0 ? formData.lineItems[0]?.markupPercent || 0 : 0,
      msrp: product.price,
      dealerSource: product.dealer || "",
      hs_product_id: product.id,
      productType: product.productType || "",
      parentLineItemId: "",
      itemNumber: product.itemNumber || "",
      location: equipmentLocationDefault || "",
    };
    setFormData((prev) => ({ ...prev, lineItems: [...prev.lineItems, newItem] }));
  };

  // Adds a blank hardware line that renders as its own unit card.
  const addHardwareUnit = () => {
    setFormData((prev) => ({
      ...prev,
      lineItems: [
        ...prev.lineItems,
        {
          id: `hw-${Date.now()}`,
          quantity: 1,
          model: "",
          description: "",
          price: 0,
          cost: 0,
          markupPercent: 0,
          msrp: 0,
          dealerSource: "",
          productType: "Hardware",
          parentLineItemId: "",
          itemNumber: "",
          location: equipmentLocationDefault || "",
        },
      ],
    }));
  };

  // Adds a new accessory line already paired to the given hardware unit.
  const addAccessoryToUnit = (hardwareId: string) => {
    setFormData((prev) => ({
      ...prev,
      lineItems: [
        ...prev.lineItems,
        {
          id: `acc-${Date.now()}`,
          quantity: 1,
          model: "",
          description: "",
          price: 0,
          cost: 0,
          markupPercent: 0,
          msrp: 0,
          dealerSource: "",
          productType: "Accessory",
          parentLineItemId: hardwareId,
          itemNumber: "",
          location: equipmentLocationDefault || "",
        },
      ],
    }));
  };

  // Adds a new item that is intentionally standalone (not paired to any unit).
  const addStandaloneItem = () => {
    setFormData((prev) => ({
      ...prev,
      lineItems: [
        ...prev.lineItems,
        {
          id: `item-${Date.now()}`,
          quantity: 1,
          model: "",
          description: "",
          price: 0,
          cost: 0,
          markupPercent: 0,
          msrp: 0,
          dealerSource: "",
          productType: "",
          parentLineItemId: "",
          standalone: true,
          itemNumber: "",
          location: equipmentLocationDefault || "",
        },
      ],
    }));
  };

  // Handle the "Pair with..." selector: a hardware id pairs (and clears the
  // standalone flag); the sentinel promotes the item to intentional standalone.
  const STANDALONE_VALUE = "__standalone__";
  const pairItem = (index: number, value: string) => {
    setFormData((prev) => {
      const items = [...prev.lineItems];
      const it = { ...items[index] };
      if (value === STANDALONE_VALUE) {
        it.parentLineItemId = "";
        it.standalone = true;
      } else {
        it.parentLineItemId = value;
        it.standalone = false;
      }
      items[index] = it;
      return { ...prev, lineItems: items };
    });
  };

  const toggleTerm = (term: number) => {
    setFormData((prev) => {
      const t = prev.selectedTerms;
      if (t.includes(term)) {
        return t.length > 1 ? { ...prev, selectedTerms: t.filter((x) => x !== term) } : prev;
      }
      return t.length < 3 ? { ...prev, selectedTerms: [...t, term].sort((a, b) => a - b) } : prev;
    });
  };

  const handleBaseRateChange = (value: number) => {
    setFormData((prev) => ({ ...prev, serviceBaseRate: value, baseRateManuallySet: true }));
  };

  const clearManualBaseRate = () => {
    const calculatedBaseRate =
      formData.includedBWCopies * formData.overageBWRate + formData.includedColorCopies * formData.overageColorRate;
    setFormData((prev) => ({ ...prev, serviceBaseRate: calculatedBaseRate, baseRateManuallySet: false }));
  };

  return (
    <>
      <div className="space-y-4">
        {/* Quote Details + Prepared For (paired) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          {/* Quote Details */}
          {isSectionVisible(formCustomization, "customerInfo") && (
            <SectionCard title={`${docName} Details`} icon={FileText} description={`${docName} metadata and the preparing sales rep`}>
              <FieldGrid columns={2}>
                <Field label={getLabel(formCustomization, "quoteDate", "Quote Date")}>
                  <Input
                    type="date"
                    value={formData.quoteDate}
                    onChange={(e) => updateField("quoteDate", e.target.value)}
                    className="h-9 text-sm"
                  />
                </Field>
                <Field label={getLabel(formCustomization, "preparedBy", "Prepared By")}>
                  <Input
                    value={formData.preparedBy}
                    onChange={(e) => updateField("preparedBy", e.target.value)}
                    className="h-9 text-sm"
                  />
                </Field>
                <Field label="Sales Rep Email">
                  <Input
                    type="email"
                    value={formData.preparedByEmail}
                    onChange={(e) => updateField("preparedByEmail", e.target.value)}
                    className="h-9 text-sm"
                  />
                </Field>
                <Field label="Sales Rep Phone">
                  <Input
                    type="tel"
                    value={formData.preparedByPhone}
                    onChange={(e) => updateField("preparedByPhone", e.target.value)}
                    onBlur={(e) => rememberRepPhone(portalId, formData.preparedByEmail, e.target.value)}
                    className="h-9 text-sm"
                  />
                  {!formData.preparedByPhone?.trim() && (
                    <p className="text-[11px] text-muted-foreground mt-1">
                      Not in Settings yet. Type it once and it is filled in on your next quotes.
                    </p>
                  )}
                </Field>
              </FieldGrid>
            </SectionCard>
          )}

          {/* Prepared For */}
          {isSectionVisible(formCustomization, "customerInfo") && (
            <SectionCard
              title="Prepared For"
              icon={Building2}
              fromHubSpot
              description="Customer billing details from the deal"
            >
              <FieldGrid columns={2}>
                <Field label={getLabel(formCustomization, "companyName", "Company Name")}>
                  <Input
                    value={formData.companyName}
                    onChange={(e) => updateField("companyName", e.target.value)}
                    className="h-9 text-sm"
                  />
                </Field>
                <Field label={getLabel(formCustomization, "phone", "Phone")}>
                  <Input
                    value={formData.phone}
                    onChange={(e) => updateField("phone", e.target.value)}
                    className="h-9 text-sm"
                  />
                </Field>
                <Field label={getLabel(formCustomization, "address", "Address")}>
                  <Input
                    value={formData.address}
                    onChange={(e) => updateField("address", e.target.value)}
                    className="h-9 text-sm"
                  />
                </Field>
                <Field label="Address Line 2">
                  <Input
                    value={formData.address2}
                    onChange={(e) => updateField("address2", e.target.value)}
                    className="h-9 text-sm"
                  />
                </Field>
                <Field label="City">
                  <Input
                    value={formData.city}
                    onChange={(e) => updateField("city", e.target.value)}
                    className="h-9 text-sm"
                  />
                </Field>
                <div className="grid grid-cols-2 gap-3 min-w-0">
                  <Field label="State">
                    <Input
                      value={formData.state}
                      onChange={(e) => updateField("state", e.target.value)}
                      className="h-9 text-sm"
                    />
                  </Field>
                  <Field label="Zip">
                    <Input
                      value={formData.zip}
                      onChange={(e) => updateField("zip", e.target.value)}
                      className="h-9 text-sm"
                    />
                  </Field>
                </div>
              </FieldGrid>
            </SectionCard>
          )}
        </div>

        {/* Equipment - pairing-centric layout */}
        {isSectionVisible(formCustomization, "equipment") &&
          (() => {
            const items = formData.lineItems;
            const indexById = new Map(items.map((li, i) => [li.id, i] as const));
            const hardwareUnits = items.filter((li) => (li.productType || "").toLowerCase() === "hardware");
            const hardwareIds = new Set(hardwareUnits.map((h) => h.id));
            const childrenOf = (hwId: string) =>
              items.filter((li) => li.parentLineItemId === hwId && (li.productType || "").toLowerCase() !== "hardware");
            const isLoose = (li: QuoteLineItem) =>
              (li.productType || "").toLowerCase() !== "hardware" &&
              (!li.parentLineItemId || !hardwareIds.has(li.parentLineItemId));
            const standaloneItems = items.filter((li) => isLoose(li) && li.standalone === true);
            const unassigned = items.filter((li) => isLoose(li) && li.standalone !== true);
            const money = (n: number) =>
              `$${(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
            const isExpanded = (id: string) => expandedRows.has(id);
            const toggle = (id: string) =>
              setExpandedRows((prev) => {
                const next = new Set(prev);
                next.has(id) ? next.delete(id) : next.add(id);
                return next;
              });

            const typeSelect = (item: QuoteLineItem, idx: number) => (
              <Select value={item.productType || ""} onValueChange={(v) => updateLineItem(idx, "productType", v)}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Hardware">Hardware</SelectItem>
                  <SelectItem value="Accessory">Accessory</SelectItem>
                  <SelectItem value="Software">Software</SelectItem>
                  <SelectItem value="Service">Service</SelectItem>
                  <SelectItem value="Consumable">Consumable</SelectItem>
                  <SelectItem value="Supplies">Supplies</SelectItem>
                  <SelectItem value="Misc">Misc.</SelectItem>
                </SelectContent>
              </Select>
            );

            const priceInput = (item: QuoteLineItem, idx: number) => (
              <div className="relative">
                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={item.price}
                  onChange={(e) => updateLineItem(idx, "price", parseFloat(e.target.value) || 0)}
                  className="h-9 text-sm pl-6"
                />
              </div>
            );

            const pricingTrio = (item: QuoteLineItem, idx: number) => (
              <FieldGrid columns={3}>
                <Field label="MSRP">
                  <div className="relative">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={item.msrp || 0}
                      onChange={(e) => updateLineItem(idx, "msrp", parseFloat(e.target.value) || 0)}
                      className="h-9 text-sm pl-6"
                    />
                  </div>
                </Field>
                <Field label="Rep Cost">
                  <div className="relative">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={item.cost}
                      onChange={(e) => updateLineItem(idx, "cost", parseFloat(e.target.value) || 0)}
                      className="h-9 text-sm pl-6"
                    />
                  </div>
                </Field>
                <Field label="Markup %">
                  <div className="relative">
                    <Input
                      type="number"
                      min="0"
                      step="1"
                      value={item.markupPercent}
                      onChange={(e) => updateLineItem(idx, "markupPercent", parseFloat(e.target.value) || 0)}
                      className="h-9 text-sm pr-7"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground text-xs">%</span>
                  </div>
                </Field>
              </FieldGrid>
            );

            const advancedFields = (item: QuoteLineItem, idx: number) => (
              <div className="mt-3 pt-3 border-t border-border/60 space-y-3">
                <FieldGrid columns={2}>
                  <Field label="Item #" hint="For ordering">
                    <Input
                      value={item.itemNumber || ""}
                      onChange={(e) => updateLineItem(idx, "itemNumber", e.target.value)}
                      className="h-9 text-sm"
                      placeholder="Item number"
                    />
                  </Field>
                  <Field label="Pricing Source">
                    <Input
                      value={item.dealerSource}
                      onChange={(e) => updateLineItem(idx, "dealerSource", e.target.value)}
                      className="h-9 text-sm"
                      placeholder="Pricing Source"
                    />
                  </Field>
                  <Field label="Serial #" hint="Prints on the agreement">
                    <Input
                      value={item.serial || ""}
                      onChange={(e) => updateLineItem(idx, "serial", e.target.value)}
                      className="h-9 text-sm"
                      placeholder="Serial number"
                    />
                  </Field>
                  <Field label="Location" hint="Prints on the agreement">
                    <Input
                      value={item.location || ""}
                      onChange={(e) => updateLineItem(idx, "location", e.target.value)}
                      className="h-9 text-sm"
                      placeholder="Equipment location"
                    />
                  </Field>
                </FieldGrid>
                <Field label="Description">
                  <Input
                    value={item.description}
                    onChange={(e) => updateLineItem(idx, "description", e.target.value)}
                    className="h-9 text-sm"
                    placeholder="Product description..."
                  />
                </Field>
                <div className="flex items-center gap-3">
                  <Label className="text-xs text-muted-foreground shrink-0 w-16">Markup</Label>
                  <Slider
                    value={[Math.min(item.markupPercent || 0, 200)]}
                    min={0}
                    max={200}
                    step={1}
                    onValueChange={(vals) => updateLineItem(idx, "markupPercent", vals[0])}
                    className="flex-1"
                  />
                  <span className="text-xs font-medium tabular-nums w-12 text-right">
                    {(item.markupPercent || 0).toFixed(0)}%
                  </span>
                </div>
              </div>
            );

            const looseRow = (item: QuoteLineItem, idx: number) => {
              const pairValue = item.standalone
                ? STANDALONE_VALUE
                : item.parentLineItemId && hardwareIds.has(item.parentLineItemId)
                  ? item.parentLineItemId
                  : "";
              return (
                <div key={item.id} className="rounded-md border border-border bg-background">
                  <div className="flex items-center gap-2 px-2 py-1.5">
                    <div className="w-28 shrink-0">{typeSelect(item, idx)}</div>
                    <Input
                      value={item.model}
                      onChange={(e) => updateLineItem(idx, "model", e.target.value)}
                      placeholder="Model / item"
                      className="h-8 text-sm flex-1 min-w-0"
                    />
                    <QuantityInput value={item.quantity} onValueChange={(n) => updateLineItem(idx, "quantity", n)}
                      className="h-8 text-sm w-14 shrink-0"
                      title="Qty"
                    />
                    <div className="w-28 shrink-0">{priceInput(item, idx)}</div>
                    <Select value={pairValue} onValueChange={(v) => pairItem(idx, v)}>
                      <SelectTrigger className="h-8 text-xs w-40 shrink-0">
                        <SelectValue placeholder="Pair with..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={STANDALONE_VALUE}>Leave uncoupled (standalone)</SelectItem>
                        {hardwareUnits.map((hw) => (
                          <SelectItem key={hw.id} value={hw.id}>
                            {hw.model || hw.description || "Hardware unit"}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <button
                      type="button"
                      onClick={() => toggle(item.id)}
                      className="h-8 w-6 flex items-center justify-center text-muted-foreground hover:text-foreground rounded hover:bg-muted/50 shrink-0"
                      title="More detail"
                    >
                      {isExpanded(item.id) ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                    </button>
                    {item.quantity > 1 && hardwareUnits.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => splitLineItem(idx)}
                        className="h-8 w-8 p-0 text-qbs-navy shrink-0"
                        title="Split into individual units to pair separately"
                      >
                        <Scissors className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removeLineItem(idx)}
                      className="h-8 w-8 p-0 text-destructive shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  {isExpanded(item.id) && (
                    <div className="px-2 pb-2">
                      {pricingTrio(item, idx)}
                      {advancedFields(item, idx)}
                    </div>
                  )}
                </div>
              );
            };

            return (
              <SectionCard
                title="Equipment"
                icon={Package}
                description="Hardware units with their paired add-ons"
                action={
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={addHardwareUnit}>
                      <Plus className="h-3 w-3 mr-1" />
                      Add hardware
                    </Button>
                    <Button type="button" variant="default" size="sm" onClick={() => setProductSearchOpen(true)}>
                      <Package className="h-3 w-3 mr-1" />
                      Add from catalog
                    </Button>
                  </div>
                }
              >
                {items.length === 0 ? (
                  <EmptyState
                    icon={Package}
                    title="No equipment yet"
                    description="Add a hardware unit, then pair accessories, software, supplies, or service to it. You can also pull products from the catalog."
                    actionLabel="Add hardware"
                    onAction={addHardwareUnit}
                  />
                ) : (
                  <div className="space-y-3">
                    {/* Hardware unit cards */}
                    {hardwareUnits.map((hw) => {
                      const hwIdx = indexById.get(hw.id)!;
                      const kids = childrenOf(hw.id);
                      return (
                        <div
                          key={hw.id}
                          className={`rounded-lg border border-border bg-card overflow-hidden ${dragIndex === hwIdx ? "opacity-40" : ""} transition-opacity`}
                          draggable
                          onDragStart={(e) => {
                            setDragIndex(hwIdx);
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          onDragOver={(e) => {
                            if (dragIndex === null) return;
                            e.preventDefault();
                            e.dataTransfer.dropEffect = "move";
                          }}
                          onDrop={(e) => {
                            if (dragIndex === null) return;
                            e.preventDefault();
                            moveLineItem(dragIndex, hwIdx);
                            setDragIndex(null);
                          }}
                          onDragEnd={() => setDragIndex(null)}
                        >
                          {/* unit header */}
                          <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border/60 bg-qbs-navy/[0.035]">
                            <span
                              className="cursor-grab text-muted-foreground/70 hover:text-foreground"
                              title="Drag to reorder"
                            >
                              <GripVertical className="h-3.5 w-3.5" />
                            </span>
                            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-qbs-navy/[0.08] text-qbs-navy shrink-0">
                              <Printer className="h-3.5 w-3.5" />
                            </span>
                            <Input
                              value={hw.model}
                              onChange={(e) => updateLineItem(hwIdx, "model", e.target.value)}
                              placeholder="Hardware model"
                              className="h-8 text-sm font-semibold flex-1 min-w-0 border-transparent bg-transparent px-1 focus-visible:border-input focus-visible:bg-background"
                            />
                            <span className="text-xs text-muted-foreground hidden sm:inline">Line total</span>
                            <span className="text-sm font-semibold tabular-nums text-qbs-navy whitespace-nowrap">
                              {money(hw.price * hw.quantity)}
                            </span>
                            <button
                              type="button"
                              onClick={() => toggle(hw.id)}
                              className="h-8 w-7 flex items-center justify-center text-muted-foreground hover:text-foreground rounded hover:bg-muted/50"
                              title="More detail"
                            >
                              {isExpanded(hw.id) ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => removeLineItem(hwIdx)}
                              className="h-8 w-8 p-0 text-destructive shrink-0"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>

                          {/* unit body */}
                          <div className="p-3 space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-[10rem_5rem_1fr] gap-3 min-w-0">
                              <Field label="Type">{typeSelect(hw, hwIdx)}</Field>
                              <Field label="Qty">
                                <QuantityInput value={hw.quantity} onValueChange={(n) => updateLineItem(hwIdx, "quantity", n)}
                                  className="h-9 text-sm"
                                />
                              </Field>
                              <Field label="Your Price">{priceInput(hw, hwIdx)}</Field>
                            </div>
                            {pricingTrio(hw, hwIdx)}
                            {isExpanded(hw.id) && advancedFields(hw, hwIdx)}

                            {/* Paired add-ons on a gold connector rail */}
                            <div className="pt-1">
                              <div className="eyebrow mb-2">
                                Paired add-ons{kids.length > 0 ? ` (${kids.length})` : ""}
                              </div>
                              {kids.length > 0 && (
                                <div className="ml-2 border-l-2 border-qbs-gold-500 pl-3 space-y-2">
                                  {kids.map((kid) => {
                                    const kIdx = indexById.get(kid.id)!;
                                    return (
                                      <div key={kid.id} className="rounded-md border border-border bg-background">
                                        <div className="flex items-center gap-2 px-2 py-1.5">
                                          <div className="w-28 shrink-0">{typeSelect(kid, kIdx)}</div>
                                          <Input
                                            value={kid.model}
                                            onChange={(e) => updateLineItem(kIdx, "model", e.target.value)}
                                            placeholder="Model / item"
                                            className="h-8 text-sm flex-1 min-w-0"
                                          />
                                          <QuantityInput value={kid.quantity} onValueChange={(n) => updateLineItem(kIdx, "quantity", n)}
                                            className="h-8 text-sm w-14 shrink-0"
                                            title="Qty"
                                          />
                                          <div className="w-28 shrink-0">{priceInput(kid, kIdx)}</div>
                                          <button
                                            type="button"
                                            onClick={() => toggle(kid.id)}
                                            className="h-8 w-6 flex items-center justify-center text-muted-foreground hover:text-foreground rounded hover:bg-muted/50 shrink-0"
                                            title="More detail"
                                          >
                                            {isExpanded(kid.id) ? (
                                              <ChevronDown className="h-3.5 w-3.5" />
                                            ) : (
                                              <ChevronRight className="h-3.5 w-3.5" />
                                            )}
                                          </button>
                                          <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => updateLineItem(kIdx, "parentLineItemId", "")}
                                            className="h-8 w-8 p-0 text-muted-foreground shrink-0"
                                            title="Unpair from this unit"
                                          >
                                            <Unlink className="h-3.5 w-3.5" />
                                          </Button>
                                          <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => removeLineItem(kIdx)}
                                            className="h-8 w-8 p-0 text-destructive shrink-0"
                                          >
                                            <Trash2 className="h-3.5 w-3.5" />
                                          </Button>
                                        </div>
                                        {isExpanded(kid.id) && (
                                          <div className="px-2 pb-2">
                                            {pricingTrio(kid, kIdx)}
                                            {advancedFields(kid, kIdx)}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => addAccessoryToUnit(hw.id)}
                                className="mt-2 h-8 text-xs text-qbs-navy hover:bg-qbs-navy/[0.06]"
                              >
                                <Plus className="h-3 w-3 mr-1" />
                                Add accessory to this unit
                              </Button>
                            </div>
                          </div>
                        </div>
                      );
                    })}

                    {/* Standalone items (intentionally not paired) */}
                    {standaloneItems.length > 0 && (
                      <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-foreground/80">
                          <Package className="h-3.5 w-3.5 shrink-0" />
                          Standalone items
                          <span className="font-normal text-muted-foreground">
                            Not paired to a hardware unit. Billed on their own.
                          </span>
                        </div>
                        {standaloneItems.map((item) => looseRow(item, indexById.get(item.id)!))}
                      </div>
                    )}

                    {/* Unassigned add-ons */}
                    {unassigned.length > 0 && (
                      <div
                        className="rounded-lg border border-qbs-gold-300 bg-qbs-warning-bg/60 p-3 space-y-2"
                        style={{ background: "var(--qbs-warning-bg)" }}
                      >
                        <div className="flex items-center gap-2 text-xs font-semibold text-qbs-gold-700">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          Unassigned add-ons
                          <span className="font-normal text-qbs-gold-700/80">
                            Pair with a hardware unit, or mark as standalone to bill on its own.
                          </span>
                        </div>
                        {unassigned.map((item) => looseRow(item, indexById.get(item.id)!))}
                      </div>
                    )}

                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={addHardwareUnit}
                        className="h-8 text-xs text-muted-foreground"
                      >
                        <Plus className="h-3 w-3 mr-1" />
                        Add hardware unit
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={addStandaloneItem}
                        className="h-8 text-xs text-muted-foreground"
                      >
                        <Plus className="h-3 w-3 mr-1" />
                        Add standalone item
                      </Button>
                    </div>
                  </div>
                )}
              </SectionCard>
            );
          })()}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          {/* Configuration */}
          <SectionCard
            title="Configuration"
            icon={Settings2}
            description="Deal references, document display, and leasing setup"
          >
            <div className="space-y-4">
              <FieldGrid columns={2}>
                <Field label="Contract Number">
                  <Input
                    value={formData.contractNumber}
                    onChange={(e) => updateField("contractNumber", e.target.value)}
                    className="h-9 text-sm"
                    placeholder="e.g., DIR-CPO-5428"
                  />
                </Field>
                <Field label="RFP Number">
                  <Input
                    value={formData.rfpNumber}
                    onChange={(e) => updateField("rfpNumber", e.target.value)}
                    className="h-9 text-sm"
                    placeholder="e.g., RFP-2568"
                  />
                </Field>
                <Field label="Price Display">
                  <Select
                    value={formData.priceDisplay}
                    onValueChange={(v) => updateField("priceDisplay", v as "both" | "purchase_only" | "lease_only")}
                  >
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="both">Purchase &amp; Lease</SelectItem>
                      <SelectItem value="purchase_only">Purchase Only</SelectItem>
                      <SelectItem value="lease_only">Lease Only</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Equipment Display">
                  <Select
                    value={formData.equipmentDisplay || "total_only"}
                    onValueChange={(v) => updateField("equipmentDisplay", v as "itemized" | "total_only")}
                  >
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="itemized">Itemized Pricing</SelectItem>
                      <SelectItem value="total_only">Total Only</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              </FieldGrid>
              <FieldGrid columns={2}>
                <Field label="Leasing Company">
                  <Select value={formData.leasingCompanyId} onValueChange={(v) => updateField("leasingCompanyId", v)}>
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue placeholder="Select leasing company" />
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
                          None set up &mdash; add them in Admin &rarr; backend
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                  {dealFieldBadge(
                    Boolean(matchedLeaseProvider),
                    formData.leasingCompanyId === matchedLeaseProvider,
                    "leasingCompanyId",
                  )}
                </Field>
                <Field label="Lease Program">
                  <Select
                    value={formData.leaseProgram}
                    onValueChange={(v) => updateField("leaseProgram", v as "fmv" | "dollar_buyout" | "rental")}
                  >
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="fmv">FMV (Fair Market Value)</SelectItem>
                      <SelectItem value="dollar_buyout">$1 Buyout</SelectItem>
                      <SelectItem value="rental">Rental (Month-to-Month)</SelectItem>
                    </SelectContent>
                  </Select>
                  {dealFieldBadge(
                    Boolean(dealLease.program),
                    formData.leaseProgram === dealLease.program,
                    "leaseProgram",
                  )}
                </Field>
                <Field label="Leasing Price">
                  <Select
                    value={formData.leasingPriceType}
                    onValueChange={(v) => updateField("leasingPriceType", v as "without_buyout" | "with_buyout")}
                  >
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="without_buyout">Without Buyout</SelectItem>
                      <SelectItem value="with_buyout">With Buyout</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Financing line">
                  <label className="flex items-center gap-2 h-9 cursor-pointer">
                    <Switch
                      checked={formData.showFinancingProvider}
                      onCheckedChange={(c) => updateField("showFinancingProvider", c)}
                    />
                    <span className="text-xs text-muted-foreground">Show "Financing provided by"</span>
                  </label>
                </Field>
                <Field label="Locked for term" hint="From the deal; edit if it differs">
                  <Input
                    value={formData.lockedForTerm ?? ""}
                    onChange={(e) => updateField("lockedForTerm", e.target.value)}
                    className="h-9 text-sm"
                    placeholder="e.g. Yes"
                  />
                  {dealFieldBadge(
                    Boolean(dealLease.lockedForTerm),
                    (formData.lockedForTerm ?? "") === (dealLease.lockedForTerm ?? ""),
                    "lockedForTerm",
                  )}
                </Field>
              </FieldGrid>
            </div>
          </SectionCard>

          {/* Pricing */}
          {isSectionVisible(formCustomization, "pricing") && (
            <SectionCard
              title="Pricing"
              icon={DollarSign}
              description="Sell price and lease terms with per-term overrides"
            >
              <div className="space-y-4 min-w-0">
                <div className="space-y-3 max-w-sm">
                  <Field
                    label={
                      formData.leaseProgram === "rental"
                        ? "Total Sell Price (optional for rentals)"
                        : getLabel(formCustomization, "retailPrice", "Total Sell Price")
                    }
                  >
                    <CurrencyInput
                      value={formData.retailPrice}
                      onChange={(v) => updateField("retailPrice", v)}
                      className="h-9 text-sm"
                      prefix={true}
                      placeholder={formData.leaseProgram === "rental" ? "Enter after rental ends" : undefined}
                    />
                  </Field>
                </div>
                <div>
                  <Label className="text-xs mb-2 block">
                    {formData.leaseProgram === "fmv"
                      ? "FMV"
                      : formData.leaseProgram === "rental"
                        ? "Rental"
                        : "$1 Buyout"}{" "}
                    {formData.leaseProgram === "rental" ? "Term" : "Lease Terms (up to 3)"}
                  </Label>

                  {!hasRatesForSelection && hasRateSheet && formData.leasingCompanyId && (
                    <Alert className="mb-3 bg-amber-50 border-amber-200">
                      <AlertTriangle className="h-4 w-4 text-amber-600" />
                      <AlertDescription className="text-amber-800 text-xs">
                        No rates available for <strong>{formData.leasingCompanyId}</strong> with{" "}
                        <strong>
                          {formData.leaseProgram === "fmv"
                            ? "FMV"
                            : formData.leaseProgram === "rental"
                              ? "Rental"
                              : "$1 Buyout"}
                        </strong>{" "}
                        program. Please select a different leasing company or lease program.
                      </AlertDescription>
                    </Alert>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {availableTerms.map((t) => (
                      <Button
                        key={t}
                        type="button"
                        variant={formData.selectedTerms.includes(t) ? "default" : "outline"}
                        size="sm"
                        onClick={() => toggleTerm(t)}
                        disabled={!formData.selectedTerms.includes(t) && formData.selectedTerms.length >= 3}
                        className="h-7 text-xs"
                      >
                        {t} mo
                      </Button>
                    ))}
                    {dealFieldBadge(
                      Boolean(dealLease.termMonths),
                      formData.selectedTerms.length === 1 && formData.selectedTerms[0] === dealLease.termMonths,
                      "term",
                    )}
                  </div>
                  {dealLease.payment !== null && dealLease.termMonths !== null && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Deal payment for {dealLease.termMonths} months: $
                      {dealLease.payment.toLocaleString()}/mo{" "}
                      <button
                        type="button"
                        onClick={() => resetLeaseFieldToDeal("payment")}
                        className="underline hover:text-foreground"
                      >
                        use this
                      </button>
                    </p>
                  )}
                  <div className="mt-3 space-y-2">
                    {formData.selectedTerms.map((t) => {
                      const calculatedPayment = calculateLeasePayment(t);
                      const hasOverride =
                        formData.paymentOverrides[t] !== null &&
                        formData.paymentOverrides[t] !== undefined &&
                        formData.paymentOverrides[t]! > 0;
                      const effectivePayment = getEffectivePayment(t);
                      // Rate factor implied by the rate-sheet/default payment (baseline)
                      // and the effective rate (after any override), both derived from
                      // the same amount financed as the payment (Addendum A1).
                      const base = getBaseAmount();
                      const sheetRate = base > 0 ? rateFromPayment(base, calculatedPayment) : 0;
                      const effectiveRate = getEffectiveRate(t);
                      return (
                        <div
                          key={t}
                          className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm bg-muted/50 rounded-lg px-3 py-2"
                        >
                          <span className="min-w-[70px]">{t} months</span>
                          <span
                            className={`font-medium min-w-[90px] ${hasOverride ? "text-muted-foreground line-through" : ""}`}
                          >
                            ${(calculatedPayment ?? 0).toLocaleString()}/mo
                          </span>

                          {/* Editable rate factor — no approval gate (Addendum A1) */}
                          <div className="flex items-center gap-1">
                            <span className="text-xs text-muted-foreground">Rate:</span>
                            <Input
                              type="text"
                              inputMode="decimal"
                              value={rateOverrideTexts[t] || ""}
                              onChange={(e) => handleRateOverrideChange(t, e.target.value)}
                              placeholder={formatRateFactor(sheetRate) || "0.0000"}
                              className="h-7 w-20 text-xs text-right"
                            />
                          </div>

                          <div className="flex items-center gap-1 ml-auto">
                            <span className="text-xs text-muted-foreground">Payment:</span>
                            <div className="relative w-24">
                              <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-xs">
                                $
                              </span>
                              <Input
                                type="text"
                                value={paymentOverrideTexts[t] || ""}
                                onChange={(e) => handlePaymentOverrideChange(t, e.target.value)}
                                placeholder={(calculatedPayment ?? 0).toLocaleString()}
                                className="h-7 text-xs pl-5 pr-7"
                              />
                              {hasOverride && (
                                <button
                                  type="button"
                                  onClick={() => clearPaymentOverride(t)}
                                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                                  title="Clear override"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </div>

                          {hasOverride && (
                            <div className="flex items-center gap-2 basis-full justify-end">
                              <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-primary">
                                Override
                              </span>
                              <span className="text-xs text-muted-foreground">
                                rate {formatRateFactor(effectiveRate) || "—"}
                              </span>
                              <span className="font-medium text-primary min-w-[80px] text-right">
                                ${(effectivePayment ?? 0).toLocaleString()}/mo
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </SectionCard>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          {/* Service Agreement */}
          {isSectionVisible(formCustomization, "serviceAgreement") && (
            <SectionCard
              title="Service Agreement"
              icon={Wrench}
              description="Included volume, overage rates, and base rate"
            >
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
                <FieldGrid columns={2}>
                  <Field label={getLabel(formCustomization, "includedBWCopies", "Included B/W")}>
                    <Input
                      type="number"
                      min="0"
                      value={formData.includedBWCopies || ""}
                      onChange={(e) => updateField("includedBWCopies", parseInt(e.target.value) || 0)}
                      className="h-9 text-sm"
                      placeholder="15000"
                    />
                  </Field>
                  <Field label={getLabel(formCustomization, "includedColorCopies", "Included Color")}>
                    <Input
                      type="number"
                      min="0"
                      value={formData.includedColorCopies || ""}
                      onChange={(e) => updateField("includedColorCopies", parseInt(e.target.value) || 0)}
                      className="h-9 text-sm"
                      placeholder="5000"
                    />
                  </Field>
                </FieldGrid>
                <FieldGrid columns={2}>
                  <Field label={getLabel(formCustomization, "overageBWRate", "Overage B/W Rate")}>
                    <div className="relative">
                      <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
                      <Input
                        type="text"
                        value={overageBWText}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === "" || /^\d*\.?\d*$/.test(val)) {
                            setOverageBWText(val);
                            const num = parseFloat(val);
                            if (!isNaN(num)) {
                              updateField("overageBWRate", num);
                            } else if (val === "") {
                              updateField("overageBWRate", 0);
                            }
                          }
                        }}
                        onBlur={() => {
                          if (overageBWText === "" || overageBWText === ".") {
                            setOverageBWText("");
                            updateField("overageBWRate", 0);
                          } else {
                            const num = parseFloat(overageBWText);
                            if (!isNaN(num)) {
                              setOverageBWText(num === 0 ? "" : String(num));
                            }
                          }
                        }}
                        className="h-9 text-sm pl-5"
                        placeholder="0.0108"
                      />
                    </div>
                  </Field>
                  <Field label={getLabel(formCustomization, "overageColorRate", "Overage Color Rate")}>
                    <div className="relative">
                      <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
                      <Input
                        type="text"
                        value={overageColorText}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === "" || /^\d*\.?\d*$/.test(val)) {
                            setOverageColorText(val);
                            const num = parseFloat(val);
                            if (!isNaN(num)) {
                              updateField("overageColorRate", num);
                            } else if (val === "") {
                              updateField("overageColorRate", 0);
                            }
                          }
                        }}
                        onBlur={() => {
                          if (overageColorText === "" || overageColorText === ".") {
                            setOverageColorText("");
                            updateField("overageColorRate", 0);
                          } else {
                            const num = parseFloat(overageColorText);
                            if (!isNaN(num)) {
                              setOverageColorText(num === 0 ? "" : String(num));
                            }
                          }
                        }}
                        className="h-9 text-sm pl-5"
                        placeholder="0.065"
                      />
                    </div>
                  </Field>
                </FieldGrid>
              </div>
              <div className="mt-4 p-3 bg-muted/50 rounded-lg">
                <div className="flex justify-between items-center mb-3">
                  <span className="text-sm font-medium">Billing Period</span>
                  <Select
                    value={formData.serviceBillingPeriod || "monthly"}
                    onValueChange={(value) =>
                      setFormData((prev) => ({
                        ...prev,
                        serviceBillingPeriod: value as "monthly" | "quarterly" | "annual",
                      }))
                    }
                  >
                    <SelectTrigger className="h-8 w-40 text-sm">
                      <SelectValue placeholder="Select period" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="monthly">Monthly</SelectItem>
                      <SelectItem value="quarterly">Quarterly</SelectItem>
                      <SelectItem value="annual">Annual</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">
                      {(() => {
                        const periodLabel =
                          formData.serviceBillingPeriod === "quarterly"
                            ? "per quarter"
                            : formData.serviceBillingPeriod === "annual"
                              ? "per year"
                              : "per month";
                        return getLabel(formCustomization, "serviceBaseRate", `Base Rate (${periodLabel})`);
                      })()}
                    </span>
                    {formData.baseRateManuallySet && (
                      <button
                        type="button"
                        onClick={clearManualBaseRate}
                        className="text-xs text-muted-foreground hover:text-foreground underline"
                      >
                        Reset to calculated
                      </button>
                    )}
                  </div>
                  <div className="relative w-32">
                    <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
                    <Input
                      type="number"
                      step="0.01"
                      value={formData.serviceBaseRate || ""}
                      onChange={(e) => handleBaseRateChange(parseFloat(e.target.value) || 0)}
                      className="h-8 text-sm pl-5 font-medium"
                    />
                  </div>
                </div>
                <div className="flex justify-between items-center mt-2 pt-2 border-t border-border">
                  <span className="text-sm font-medium text-muted-foreground">Annual Total</span>
                  <span className="text-sm font-semibold">
                    $
                    {(() => {
                      const periodsPerYear =
                        formData.serviceBillingPeriod === "quarterly"
                          ? 4
                          : formData.serviceBillingPeriod === "annual"
                            ? 1
                            : 12;
                      const annual = (formData.serviceBaseRate || 0) * periodsPerYear;
                      return annual.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                    })()}
                  </span>
                </div>
              </div>
            </SectionCard>
          )}

          {/* Buyout Information */}
          {isSectionVisible(formCustomization, "buyout") && (
            <SectionCard
              title="Buyout Information"
              icon={ReceiptText}
              description="Existing-lease buyout inputs and total"
            >
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
                <FieldGrid columns={2}>
                  <Field label="Payments Remaining">
                    <Input
                      type="number"
                      min="0"
                      value={formData.paymentsRemaining || ""}
                      onChange={(e) => updateField("paymentsRemaining", parseInt(e.target.value) || 0)}
                      className="h-9 text-sm"
                      placeholder="0"
                    />
                  </Field>
                  <Field label="Current Payment">
                    <div className="relative">
                      <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
                      <Input
                        type="text"
                        value={paymentAmountText}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === "" || /^\d*\.?\d*$/.test(val)) {
                            setPaymentAmountText(val);
                            const num = parseFloat(val);
                            if (!isNaN(num)) updateField("paymentAmount", num);
                            else if (val === "") updateField("paymentAmount", 0);
                          }
                        }}
                        className="h-9 text-sm pl-5"
                        placeholder="0.00"
                      />
                    </div>
                  </Field>
                </FieldGrid>
                <FieldGrid columns={2}>
                  <Field label="Early Term. Fee">
                    <div className="relative">
                      <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
                      <Input
                        type="text"
                        value={earlyTerminationFeeText}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === "" || /^\d*\.?\d*$/.test(val)) {
                            setEarlyTerminationFeeText(val);
                            const num = parseFloat(val);
                            if (!isNaN(num)) updateField("earlyTerminationFee", num);
                            else if (val === "") updateField("earlyTerminationFee", 0);
                          }
                        }}
                        className="h-9 text-sm pl-5"
                        placeholder="0.00"
                      />
                    </div>
                  </Field>
                  <Field label="Return Shipping">
                    <div className="relative">
                      <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
                      <Input
                        type="text"
                        value={returnShippingText}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === "" || /^\d*\.?\d*$/.test(val)) {
                            setReturnShippingText(val);
                            const num = parseFloat(val);
                            if (!isNaN(num)) updateField("returnShipping", num);
                            else if (val === "") updateField("returnShipping", 0);
                          }
                        }}
                        className="h-9 text-sm pl-5"
                        placeholder="0.00"
                      />
                    </div>
                  </Field>
                </FieldGrid>
              </div>
              <div className="mt-4 p-3 bg-muted/50 rounded-lg">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">Total Buyout</span>
                    {formData.totalBuyoutManuallySet && (
                      <button
                        type="button"
                        onClick={() => updateField("totalBuyoutManuallySet", false)}
                        className="text-xs text-muted-foreground hover:text-foreground underline"
                      >
                        Reset to calculated
                      </button>
                    )}
                  </div>
                  <div className="relative w-32">
                    <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
                    <Input
                      type="number"
                      step="0.01"
                      value={
                        formData.totalBuyoutManuallySet && formData.totalBuyoutOverride !== undefined
                          ? formData.totalBuyoutOverride
                          : totalBuyout
                      }
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        updateField("totalBuyoutOverride", val);
                        updateField("totalBuyoutManuallySet", true);
                      }}
                      className="h-8 text-sm pl-5 font-medium"
                    />
                  </div>
                </div>
              </div>
            </SectionCard>
          )}
        </div>

        <DealTermsOverride
          enabled={!!formData.overrideTerms}
          text={formData.overrideTermsText || ""}
          standardTerms={standardTerms}
          onToggle={(v) => updateField("overrideTerms", v)}
          onChangeText={(v) => updateField("overrideTermsText", v)}
        />
      </div>

      <ProductSearchModal
        open={productSearchOpen}
        onOpenChange={setProductSearchOpen}
        portalId={portalId || ""}
        selectedTier={formData.specialPricingTier}
        pricingTiers={pricingTiers}
        onAddProduct={handleAddProductFromLibrary}
      />
    </>
  );
}
