import { useState, useRef, useCallback, useEffect, useMemo, lazy, Suspense } from "react";

import { HubSpotProvider, useHubSpot } from "@/hooks/useHubSpot";
import { supabase } from "@/integrations/supabase/client";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { toast } from "sonner";
import html2canvas from "html2canvas";
import jsPDF from "jspdf";
import { PDFDocument } from "pdf-lib";
import {
  FileText,
  ClipboardList,
  FileCheck,
  FileSpreadsheet,
  Receipt,
  MailOpen,
  MapPin,
  UserPlus,
  Truck,
  Trash2,
  Building2,
  User,
  Package,
  Loader2,
  Settings,
  UserCircle,
  Download,
  Eye,
  Save,
  FileSignature,
  Calculator,
  BookTemplate,
  FolderOpen,
  MessageSquarePlus,
  Bug,
  Lightbulb,
  CheckCircle2,
  Clock,
  X,
  AlertCircle,
  Search,
  PanelLeftOpen,
  PanelLeftClose,
} from "lucide-react";
import { QuoteForm, QuoteFormData, type QuotePatch } from "@/components/quote/QuoteForm";
import { QuotePreview } from "@/components/quote/QuotePreview";
import { QuoteAdditionalCosts } from "@/components/quote/QuoteAdditionalCosts";
import { computeCommissionTotals, buyoutFromQuoteConfig } from "@/components/commission/commissionCalc";
import { cn } from "@/lib/utils";
import { canonical } from "@/lib/autosaveQueue";
import { companyWithQuoteEdits } from "@/lib/companyAddress";
import { completeCommission, syncCommissionWithQuote, markCommissionEdits } from "@/lib/commissionSync";
import { documentLineItems } from "@/lib/documentLineItems";
import { installUnits, withCapturedDetails } from "@/lib/installation";
import { completeLease, emptyLease } from "@/lib/leasePrefill";
import { formatPhone } from "@/lib/phone";
import { fitOnePage, inkRows, planPages } from "@/lib/pdfPages";
import { completeAgreement, formatMoney, reviveDate } from "@/lib/serviceAgreement";
import { documentKey, useDocumentAutosave } from "@/hooks/useDocumentAutosave";
import { todayLocalDateString } from "@/lib/dateUtils";
import { normalizeTransactionType } from "@/lib/transactionType";
import { useDocumentEngine } from "@/hooks/useDocumentEngine";
import { quoteRenderPayload, reconcileLineItems, type CrmExtras } from "@/lib/render/payload";
import {
  newCustomerRenderPayload,
  loiRenderPayload,
  installationRenderPayload,
  fmvLeaseRenderPayload,
  leaseFundingRenderPayload,
  serviceAgreementRenderPayload,
  type DocRenderContext,
} from "@/lib/render/documentPayloads";
import { useConfirm } from "@/hooks/useConfirm";
import { SummaryRail, type SummaryMetric } from "@/components/shared";
import { quantumLogo } from "@/assets/quantumLogo";
import { InstallationForm, InstallationFormData } from "@/components/installation/InstallationForm";
import { InstallationPreview } from "@/components/installation/InstallationPreview";
import { ServiceAgreementForm, ServiceAgreementFormData, agreementUnits, resolveSupplyOptions, supplyDefault } from "@/components/service-agreement/ServiceAgreementForm";
import { ServiceAgreementPreview } from "@/components/service-agreement/ServiceAgreementPreview";
import { FMVLeaseForm, FMVLeaseFormData } from "@/components/fmv-lease/FMVLeaseForm";
import { FMVLeasePreview } from "@/components/fmv-lease/FMVLeasePreview";
import { LeaseFundingForm, LeaseFundingFormData } from "@/components/lease-funding/LeaseFundingForm";
import { LeaseFundingPreview } from "@/components/lease-funding/LeaseFundingPreview";
import { LeaseReturnForm, LeaseReturnFormData } from "@/components/lease-return/LeaseReturnForm";
import { LeaseReturnPreview } from "@/components/lease-return/LeaseReturnPreview";
import { LoiForm, LoiFormData } from "@/components/loi/LoiForm";
import { LoiPreview } from "@/components/loi/LoiPreview";
import { InterterritorialForm, InterterritorialFormData } from "@/components/interterritorial/InterterritorialForm";
import { InterterritorialPreview } from "@/components/interterritorial/InterterritorialPreview";
import { NewCustomerForm, NewCustomerFormData } from "@/components/new-customer/NewCustomerForm";
import { NewCustomerPreview } from "@/components/new-customer/NewCustomerPreview";
import RelocationForm, {
  completeRelocation,
  RelocationFormData,
  getDefaultRelocationFormData,
} from "@/components/relocation/RelocationForm";
import RelocationPreview from "@/components/relocation/RelocationPreview";
import { RemovalForm, RemovalFormData, getDefaultRemovalFormData } from "@/components/removal/RemovalForm";
import { RemovalPreview } from "@/components/removal/RemovalPreview";
import {
  CommissionForm,
  CommissionFormData,
  getDefaultCommissionFormData,
} from "@/components/commission/CommissionForm";
import { CommissionPreview } from "@/components/commission/CommissionPreview";
import { CustomDocumentForm, CustomDocumentPreview, DynamicIcon } from "@/components/custom-document";
import type { CustomDocument } from "@/components/admin/types";
import type { FormCustomizationConfig, FormCustomizationMap } from "@/lib/formCustomization";
import { DocumentPacketForm } from "@/components/document-packet/DocumentPacketForm";
const AdminSettings = lazy(() => import("@/pages/admin/AdminSettings"));
import { AuthCallbackNotice, isAuthCallbackUrl } from "@/components/admin/AuthCallbackNotice";
import { BranchSelector } from "@/components/shared/BranchSelector";
import { branchForPayload, resolveBranch, type DealerLocation } from "@/lib/branches";

const documentTypes = [
  { code: "quote", name: "Quote", icon: FileText },
  { code: "commission", name: "Commission", icon: Calculator },
  { code: "installation", name: "Installation", icon: ClipboardList },
  { code: "service_agreement", name: "Service Agreement", icon: FileCheck },
  { code: "fmv_lease", name: "FMV Lease", icon: FileSpreadsheet },
  { code: "lease_funding", name: "Lease Funding", icon: Receipt },
  { code: "loi", name: "Letter of Intent", icon: FileSignature },
  { code: "lease_return", name: "Lease Return", icon: MailOpen },
  { code: "interterritorial", name: "Interterritorial", icon: MapPin },
  { code: "new_customer", name: "New Customer", icon: UserPlus },
  { code: "relocation", name: "Relocation", icon: Truck },
  { code: "equipment_removal", name: "Removal", icon: Trash2 },
];

interface DealerInfo {
  companyName: string;
  address: string;
  phone: string;
  website: string;
  logoUrl?: string;
  termsAndConditions?: string;
}

interface DealerSettings {
  meter_methods?: string[];
  /** Supply options for the Service Agreement dropdown (per portal). */
  supply_options?: string[];
  /** Label for the supplies dropdown (per portal); unset = "Paper & Staples". */
  supply_label?: string;
  /** Drum & Toner options (per portal); explicitly empty hides the field. */
  drum_toner_options?: string[] | null;
  cca_value?: string;
  enabled_forms?: string[];
  /** Document code to open on load (homepage). Empty/absent = first enabled document. */
  default_form?: string;
  /** Portal-configured default lease terms for new quotes (Admin → backend). */
  /**
   * Sales tax rate for estimated tax on documents, e.g. "5.5" or "0.055".
   *
   * Unset means documents print no tax line. The renderer used to assume
   * 8.7%, which put a rate nobody had chosen on customer-facing paperwork.
   */
  sales_tax_rate?: string | number;
  /** Lighter legal copy in template-rendered documents; absent is off. */
  lighten_terms?: boolean;
  /** Lender new quotes start on. Eakes place 98% with one partner. */
  primary_lender?: string;
  default_terms?: { enabled?: boolean; terms?: number[] };
  document_styles?: {
    fontFamily?: string;
    fontColor?: string;
    tableBorderColor?: string;
    tableLineColor?: string;
    fontSizeOffset?: number;
    fontSizeOffsets?: {
      title?: number;
      header?: number;
      body?: number;
      table?: number;
      fine?: number;
    };
  };
  proposal_template_url?: string;
  proposal_template_name?: string;
  form_customization?: FormCustomizationMap;
  /**
   * Per-portal display names for document types, keyed by code.
   *
   * A dealer's word for a document is not ours: Eakes calls the equipment
   * quotation a Lease Agreement. Only the label changes -- the code stays the
   * key for engine modes, templates, saved configurations and stored
   * documents, so renaming is cosmetic and cannot orphan data.
   */
  document_labels?: Record<string, string>;
}

interface DocumentTerms {
  [key: string]: string;
}

// Auto-save debounce delay in milliseconds

/** Where each saved document type sits in the bulk response. */
const CONFIG_FIELDS: Record<string, string> = {
  quote: "quote", service_agreement: "serviceAgreement", fmv_lease: "fmvLease", loi: "loi", lease_return: "leaseReturn",
  interterritorial: "interterritorial", new_customer: "newCustomer", relocation: "relocation", removal: "removal", commission: "commission",
  installation: "installation", lease_funding: "leaseFunding", custom_document: "customDocuments",
};

function DocumentHubContent() {
  const {
    deal,
    company: hubspotCompany,
    contacts,
    lineItems,
    dealOwner,
    labeledContacts,
    companyContacts,
    dealContacts,
    properties,
    loading,
    error,
    portalId,
    userId,
    objectType,
    ticketInfo,
  } = useHubSpot();

  const crmCompany = useMemo(
    () => (hubspotCompany ? { ...hubspotCompany, phone: formatPhone(hubspotCompany.phone) } : hubspotCompany),
    [hubspotCompany],
  );

  // App-wide confirmation dialog (native confirm() is blocked in the sandboxed iframe)
  const confirm = useConfirm();

  // Whether the anchor record is a deal. Deal-only HubSpot write-backs
  // (line-item sync, deal amount/financing updates) are skipped for other
  // anchor objects like projects.
  const isDealAnchor = objectType === "deals";

  // User permissions
  const [userPermissions, setUserPermissions] = useState<{
    role: string;
    can_view: boolean;
    can_edit: boolean;
    can_download: boolean;
    can_generate: boolean;
    is_admin: boolean;
    reason: string;
  }>({
    role: "user",
    can_view: true,
    can_edit: true,
    can_download: true,
    can_generate: true,
    is_admin: false,
    reason: "loading",
  });

  // Whether the in-place (in-iframe) admin settings view is open
  const [showSettings, setShowSettings] = useState(false);

  // Fetch user permissions when deal loads
  useEffect(() => {
    const fetchPermissions = async () => {
      if (!portalId || !userId) return;
      try {
        const { data, error: permError } = await supabase.functions.invoke("get-user-access", {
          body: {
            portalId,
            userId,
            dealStage: deal?.properties?.dealstage || deal?.stage || "",
            pipelineId: deal?.properties?.pipeline || deal?.pipeline || "",
          },
        });
        if (!permError && data) {
          setUserPermissions(data);
        }
      } catch {
        console.warn("Failed to fetch user permissions, defaulting to full access");
      }
    };
    fetchPermissions();
  }, [portalId, userId, deal?.properties?.dealstage, deal?.properties?.pipeline]);

  // Stamp "Last Time App Used" on the deal.
  // Fully isolated and non-blocking by design: this writes ONLY the
  // last_time_app_used property in its own PATCH. If that property does not
  // exist in a given portal (or the call otherwise fails), the error is
  // swallowed and can never affect the real deal update (amount/financing/etc).
  const pushLastAppActivity = useCallback(async () => {
    const currentPortalId = portalId || localStorage.getItem("hs_portal_id");
    const dealId = deal?.hsObjectId;
    if (!currentPortalId || !dealId) return;
    // last_time_app_used is a deal property; projects (including ticket-resolved
    // project anchors) do not have it and HubSpot rejects the PATCH with a 400.
    if (!isDealAnchor) return;
    try {
      await supabase.functions.invoke("hubspot-update-deal", {
        body: {
          portalId: currentPortalId,
          dealId,
          properties: { last_time_app_used: Date.now().toString() },
        },
      });
    } catch {
      // Intentionally ignored: last_time_app_used is best-effort telemetry.
    }
  }, [portalId, deal?.hsObjectId, isDealAnchor]);

  // Write the timestamp once when the app is opened on a deal.
  useEffect(() => {
    if (!portalId || !deal?.hsObjectId) return;
    pushLastAppActivity();
  }, [portalId, deal?.hsObjectId, pushLastAppActivity]);

  // Quote state
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  // When the template engine serves this document, the preview is the actual
  // rendered PDF rather than the React layout. That matters: the two look
  // different, and showing one while generating the other is how you end up
  // demonstrating a document nobody will receive.
  /**
   * The rendered markup for the in-app preview.
   *
   * Not a PDF: Chrome refuses to run its PDF viewer inside a sandboxed iframe,
   * which is what HubSpot serves this app in, so an inline PDF preview fails
   * with a browser error page. This is the same markup the PDF is printed
   * from, so wording, fields and totals match exactly; it reflows to the
   * viewport instead of paginating, so the PDF stays the authority on page
   * breaks.
   */
  const [templatePreviewHtml, setTemplatePreviewHtml] = useState<string | null>(null);
  const [previewRendering, setPreviewRendering] = useState(false);
  const [formData, setFormData] = useState<QuoteFormData | null>(null);
  const [savedConfig, setSavedConfig] = useState<QuoteFormData | null>(null);
  // Changes made to the quote outside its form: a restored version or template
  // replaces it, a new quote number or HubSpot product id is patched in.
  const [quoteReplacement, setQuoteReplacement] = useState<{ rev: number; config: QuoteFormData } | null>(null);
  const [quotePatch, setQuotePatch] = useState<QuotePatch | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);

  // Installation state
  const [installationFormData, setInstallationFormData] = useState<InstallationFormData | null>(null);
  // Every sheet by unit id, saved or not yet saved.
  const [installationSheets, setInstallationSheets] = useState<Record<string, InstallationFormData>>({});
  const installationSheetsRef = useRef(installationSheets);
  installationSheetsRef.current = installationSheets;
  const [installationGenerating, setInstallationGenerating] = useState(false);
  const [installationSaving, setInstallationSaving] = useState(false);
  const [showInstallationPreview, setShowInstallationPreview] = useState(false);
  const installationPreviewRef = useRef<HTMLDivElement>(null);

  // Service Agreement state
  const [serviceAgreementFormData, setServiceAgreementFormData] = useState<ServiceAgreementFormData | null>(null);
  const [hasSavedAgreement, setHasSavedAgreement] = useState(false);
  const [serviceAgreementGenerating, setServiceAgreementGenerating] = useState(false);
  const [serviceAgreementSaving, setServiceAgreementSaving] = useState(false);
  const [showServiceAgreementPreview, setShowServiceAgreementPreview] = useState(false);
  const serviceAgreementPreviewRef = useRef<HTMLDivElement>(null);

  // FMV Lease state
  const [fmvLeaseFormData, setFmvLeaseFormData] = useState<FMVLeaseFormData | null>(null);
  const [fmvLeaseGenerating, setFmvLeaseGenerating] = useState(false);
  const [fmvLeaseSaving, setFmvLeaseSaving] = useState(false);
  const [showFMVLeasePreview, setShowFMVLeasePreview] = useState(false);
  const fmvLeasePreviewRef = useRef<HTMLDivElement>(null);

  // Lease Funding state (per-line-item like Installation)
  const [leaseFundingFormData, setLeaseFundingFormData] = useState<LeaseFundingFormData | null>(null);
  const [leaseFundingSheets, setLeaseFundingSheets] = useState<Record<string, LeaseFundingFormData>>({});
  const [leaseFundingGenerating, setLeaseFundingGenerating] = useState(false);
  const [leaseFundingSaving, setLeaseFundingSaving] = useState(false);
  const [showLeaseFundingPreview, setShowLeaseFundingPreview] = useState(false);
  const leaseFundingPreviewRef = useRef<HTMLDivElement>(null);

  // LOI state
  const [loiFormData, setLoiFormData] = useState<LoiFormData | null>(null);
  const [loiGenerating, setLoiGenerating] = useState(false);
  const [loiSaving, setLoiSaving] = useState(false);
  const [showLoiPreview, setShowLoiPreview] = useState(false);
  const loiPreviewRef = useRef<HTMLDivElement>(null);

  // Lease Return state
  const [leaseReturnFormData, setLeaseReturnFormData] = useState<LeaseReturnFormData | null>(null);
  const [leaseReturnGenerating, setLeaseReturnGenerating] = useState(false);
  const [leaseReturnSaving, setLeaseReturnSaving] = useState(false);
  const [showLeaseReturnPreview, setShowLeaseReturnPreview] = useState(false);
  const leaseReturnPreviewRef = useRef<HTMLDivElement>(null);

  // Interterritorial state
  const [interterritorialFormData, setInterterritorialFormData] = useState<InterterritorialFormData | null>(null);
  const [interterritorialGenerating, setInterterritorialGenerating] = useState(false);
  const [interterritorialSaving, setInterterritorialSaving] = useState(false);
  const [showInterterritorialPreview, setShowInterterritorialPreview] = useState(false);
  const interterritorialPreviewRef = useRef<HTMLDivElement>(null);

  // New Customer state
  const [newCustomerFormData, setNewCustomerFormData] = useState<NewCustomerFormData | null>(null);
  const [newCustomerGenerating, setNewCustomerGenerating] = useState(false);
  const [newCustomerSaving, setNewCustomerSaving] = useState(false);
  const [showNewCustomerPreview, setShowNewCustomerPreview] = useState(false);
  const newCustomerPreviewRef = useRef<HTMLDivElement>(null);

  // Relocation state
  const [relocationFormData, setRelocationFormData] = useState<RelocationFormData | null>(null);
  const [relocationGenerating, setRelocationGenerating] = useState(false);
  const [relocationSaving, setRelocationSaving] = useState(false);
  const [showRelocationPreview, setShowRelocationPreview] = useState(false);
  const relocationPreviewRef = useRef<HTMLDivElement>(null);

  // Removal state
  const [removalFormData, setRemovalFormData] = useState<RemovalFormData | null>(null);
  const [removalGenerating, setRemovalGenerating] = useState(false);
  const [removalSaving, setRemovalSaving] = useState(false);
  const [showRemovalPreview, setShowRemovalPreview] = useState(false);
  const removalPreviewRef = useRef<HTMLDivElement>(null);

  // Commission state
  const [commissionFormData, setCommissionFormData] = useState<CommissionFormData | null>(null);
  const [commissionGenerating, setCommissionGenerating] = useState(false);
  const [commissionSaving, setCommissionSaving] = useState(false);
  const [showCommissionPreview, setShowCommissionPreview] = useState(false);
  const commissionPreviewRef = useRef<HTMLDivElement>(null);

  // Dealer info and settings
  const [dealerInfo, setDealerInfo] = useState<DealerInfo | null>(null);
  const [dealerSettings, setDealerSettings] = useState<DealerSettings>({});
  const [documentTerms, setDocumentTerms] = useState<DocumentTerms>({});
  const [commissionUsers, setCommissionUsers] = useState<
    Array<{ hubspot_user_name: string; hubspot_user_id?: string; commission_percentage: number }>
  >([]);

  /**
   * The portal's own name for a document type, or null when it uses ours.
   *
   * A dealer's word for a document is not ours: Eakes calls the equipment
   * quotation a Lease Agreement. The override is a label only -- the code
   * stays the key for engine modes, templates, saved configurations and
   * stored documents -- so renaming can never orphan data.
   */
  const docRename = (code: string): string | null =>
    dealerSettings?.document_labels?.[code]?.trim() || null;
  const docLabel = (code: string, fallback?: string) =>
    docRename(code) ?? fallback ?? documentTypes.find((d) => d.code === code)?.name ?? code;
  /**
   * A rename reduced to a filename-safe stem, or the caller's own stem.
   *
   * Only a rename changes a filename: unrenamed documents keep the exact
   * stems they have always had. A label of only punctuation falls back too,
   * so a generated file is never named "_2026-09-04.pdf".
   */
  const docFileStem = (code: string, fallback: string) => {
    const rename = docRename(code);
    if (!rename) return fallback;
    return rename.replace(/[^a-zA-Z0-9\s]/g, "").trim().replace(/\s+/g, "_") || fallback;
  };

  // Quote versioning
  const [quoteVersions, setQuoteVersions] = useState<
    Array<{
      id: string;
      version_number: number;
      quote_number: string;
      label: string;
      created_by: string;
      created_at: string;
    }>
  >([]);
  const [currentQuoteNumber, setCurrentQuoteNumber] = useState<string | null>(null);
  const [currentVersionId, setCurrentVersionId] = useState<string | null>(null);
  const [loadingVersions, setLoadingVersions] = useState(false);

  // Quote templates
  const [quoteTemplates, setQuoteTemplates] = useState<
    Array<{
      id: string;
      name: string;
      description: string;
      shared: boolean;
      created_by: string;
      created_by_name: string;
      created_at: string;
    }>
  >([]);
  const [showTemplateDialog, setShowTemplateDialog] = useState(false);
  const [showSaveTemplateDialog, setShowSaveTemplateDialog] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [templateShared, setTemplateShared] = useState(true);

  // Feedback system
  const [feedbackList, setFeedbackList] = useState<
    Array<{
      id: string;
      type: string;
      title: string;
      description: string;
      status: string;
      admin_response: string;
      submitted_by_name: string;
      created_at: string;
      updated_at: string;
    }>
  >([]);
  const [showFeedbackPanel, setShowFeedbackPanel] = useState(false);
  const [showFeedbackForm, setShowFeedbackForm] = useState(false);
  const [feedbackTitle, setFeedbackTitle] = useState("");
  const [feedbackDescription, setFeedbackDescription] = useState("");
  const [feedbackType, setFeedbackType] = useState<"bug" | "feature">("bug");

  // configsLoaded gate: prevents forms from rendering before saved configs are fetched
  const [configsLoaded, setConfigsLoaded] = useState(false);
  const [configsFailed, setConfigsFailed] = useState(false);
  const autosave = useDocumentAutosave(portalId, deal?.hsObjectId);

  // Branch offices for this portal. Empty for portals that have none, which
  // is the normal case: those keep the dealer account address everywhere.
  const [dealerLocations, setDealerLocations] = useState<DealerLocation[]>([]);
  // The rep's explicit branch choice for this record, by location code.
  const [branchOverride, setBranchOverride] = useState<string | null>(null);

  // Custom Documents state
  const [customDocuments, setCustomDocuments] = useState<CustomDocument[]>([]);
  const [customDocFormData, setCustomDocFormData] = useState<Record<string, Record<string, any>>>({});
  const [customDocGenerating, setCustomDocGenerating] = useState<Record<string, boolean>>({});
  const [customDocSaving, setCustomDocSaving] = useState<Record<string, boolean>>({});
  const [showCustomDocPreview, setShowCustomDocPreview] = useState<Record<string, boolean>>({});
  const customDocPreviewRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Phase 1 shell: collapsible nav rail state
  const [navExpanded, setNavExpanded] = useState(false);
  const [navSearch, setNavSearch] = useState("");
  // Active document tab. null = the user hasn't picked one yet, so the app
  // follows the portal's configured homepage (dealerSettings.default_form) or
  // the first enabled document — computed reactively since dealer settings
  // arrive after first render.
  const [selectedTab, setSelectedTab] = useState<string | null>(null);

  // Equipment for every document: the live quote, else HubSpot's line items.
  const quoteItems = formData?.lineItems ?? savedConfig?.lineItems;
  const quoteForDocuments = formData ?? savedConfig;
  const itemsCleared = !!quoteForDocuments?.itemsCleared;
  const quotedItems = useMemo(() => documentLineItems(quoteItems, lineItems, itemsCleared), [quoteItems, lineItems, itemsCleared]);
  // Serials and locations typed on the agreement or an installation sheet
  // belong to the machine, so every other document gets them too.
  const agreementSerials = serviceAgreementFormData?.serials;
  const agreementLocations = serviceAgreementFormData?.locations;
  const itemsForInstallation = useMemo(
    () => withCapturedDetails(quotedItems, undefined, { serials: agreementSerials, locations: agreementLocations }),
    [quotedItems, agreementSerials, agreementLocations],
  );
  const documentItems = useMemo(
    () => withCapturedDetails(quotedItems, installationSheets, { serials: agreementSerials, locations: agreementLocations }),
    [quotedItems, installationSheets, agreementSerials, agreementLocations],
  );
  // The customer as corrected on the quote, for every document but the quote.
  const company = useMemo(
    () => companyWithQuoteEdits(crmCompany, quoteForDocuments),
    [
      crmCompany, quoteForDocuments?.sources, quoteForDocuments?.companyName, quoteForDocuments?.phone, quoteForDocuments?.address,
      quoteForDocuments?.address2, quoteForDocuments?.city, quoteForDocuments?.state, quoteForDocuments?.zip,
    ], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // Only the figures the agreement uses, so typing elsewhere on the quote does
  // not re-run it.
  const agreementQuote = useMemo(
    () =>
      quoteForDocuments
        ? {
            includedBWCopies: quoteForDocuments.includedBWCopies,
            includedColorCopies: quoteForDocuments.includedColorCopies,
            overageBWRate: quoteForDocuments.overageBWRate,
            overageColorRate: quoteForDocuments.overageColorRate,
            serviceBaseRate: quoteForDocuments.serviceBaseRate,
            baseRateManuallySet: quoteForDocuments.baseRateManuallySet,
            serviceBillingPeriod: quoteForDocuments.serviceBillingPeriod || "monthly",
          }
        : null,
    [
      quoteForDocuments?.includedBWCopies,
      quoteForDocuments?.includedColorCopies,
      quoteForDocuments?.overageBWRate,
      quoteForDocuments?.overageColorRate,
      quoteForDocuments?.serviceBaseRate,
      quoteForDocuments?.baseRateManuallySet,
      quoteForDocuments?.serviceBillingPeriod,
    ], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // Most deals have no contact labelled "Shipping". If the deal has exactly one
  // contact, that is who the paperwork is addressed to. With several, guessing
  // would put the wrong name on a document, so it stays blank. The accounts
  // payable contact is never guessed.
  const documentContacts = useMemo(() => {
    type Contact = { firstName?: string; lastName?: string; email?: string; phone?: string } | null | undefined;
    const tidy = (c: Contact) =>
      c
        ? {
            firstName: (c.firstName || "").trim(),
            lastName: (c.lastName || "").trim(),
            email: c.email || "",
            phone: formatPhone(c.phone),
          }
        : null;
    return {
      shippingContact: tidy(labeledContacts?.shippingContact || (contacts?.length === 1 ? contacts[0] : null)),
      apContact: tidy(labeledContacts?.apContact),
      itContact: tidy(labeledContacts?.itContact),
    };
  }, [labeledContacts, contacts]);
  // Custom documents read HubSpot property names; the live quote's values win.
  const customDocItems = useMemo(
    () => documentItems.map((i) => ({ ...(lineItems.find((l) => l.id === i.crmId) || {}), ...i })),
    [documentItems, lineItems],
  );

  // Lease funding, interterritorial and the letter of intent read the lease and
  // the agreement. Those are worked out here so they are complete even when
  // their own tabs were never opened.
  const blankAgreement = useMemo<ServiceAgreementFormData>(
    () => ({
      customerNumber: "",
      customerNumberOverride: "",
      meterMethod: "",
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
      maintenanceType: "",
      paperStaples: supplyDefault(resolveSupplyOptions(dealerSettings)),
      drumToner: "",
      serials: {},
      locations: {},
      effectiveDate: null,
      contractLengthMonths: "",
      billingPeriod: "monthly",
      rates: {},
    }),
    [dealerSettings],
  );
  const currentAgreement = useMemo(
    () =>
      completeAgreement(
        serviceAgreementFormData ?? blankAgreement,
        {
          company,
          shippingContact: documentContacts.shippingContact,
          apContact: documentContacts.apContact,
          quote: agreementQuote,
          units: agreementUnits(quotedItems, installationSheets),
        },
        !hasSavedAgreement,
      ),
    [serviceAgreementFormData, blankAgreement, company, documentContacts, agreementQuote, quotedItems, installationSheets, hasSavedAgreement],
  );
  const currentLease = useMemo<FMVLeaseFormData>(
    () =>
      completeLease(fmvLeaseFormData ?? emptyLease(), {
        company, quote: quoteForDocuments, agreement: serviceAgreementFormData, items: documentItems,
      }),
    [fmvLeaseFormData, company, quoteForDocuments, serviceAgreementFormData, documentItems],
  );
  // Old machines named on the installation sheets or the letter of intent.
  const outgoingEquipment = useMemo(() => {
    const seen = new Set<string>();
    const rows = [
      ...Object.entries(installationSheets).flatMap(([sheet, c]) =>
        (c?.removedEquipment || []).map((e, i) => ({
          id: `inst-${sheet}-${e.id || i}`, qty: String(e.qty || 1), itemNumber: e.itemNumber || "",
          makeModelDescription: e.makeModelDescription || "", serialNumber: e.serial || "",
        })),
      ),
      ...(loiFormData?.equipment || []).map((e, i) => ({
        id: `loi-${i}`, qty: "1", itemNumber: "", makeModelDescription: e.model || "", serialNumber: e.serial || "",
      })),
    ];
    return rows.filter((row) => {
      if (!row.makeModelDescription.trim() && !row.serialNumber.trim()) return false;
      const key = row.serialNumber.trim().toLowerCase() || row.id;
      return !seen.has(key) && !!seen.add(key);
    });
  }, [installationSheets, loiFormData?.equipment]);

  // Keep the commission sheet in step with the quote whether or not its tab is
  // open; the quote page's cost summary reads the same state.
  const quoteForCommission = useMemo(
    () =>
      formData ?? {
        lineItems: documentItems.map((i) => ({ ...i, description: i.name, dealerSource: i.dealer })),
        retailPrice: parseFloat(deal?.amount) || 0,
      },
    [formData, documentItems, deal?.amount],
  );
  useEffect(() => {
    if (!configsLoaded) return;
    setCommissionFormData((prev) =>
      completeCommission(prev || getDefaultCommissionFormData(), {
        company,
        orderNumber: deal?.hsObjectId,
        salesRepresentative: dealOwner ? `${dealOwner.firstName || ""} ${dealOwner.lastName || ""}`.trim() : "",
        quote: quoteForCommission,
        quoteBuyout: buyoutFromQuoteConfig(formData),
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configsLoaded, quoteForCommission, company, deal?.hsObjectId, dealOwner]);

  // The relocation request follows the deal; anything typed on it is kept.
  useEffect(() => {
    if (loading || !configsLoaded) return;
    setRelocationFormData((prev) =>
      completeRelocation(prev || getDefaultRelocationFormData(), {
        company, dealOwner, shippingContact: documentContacts.shippingContact, apContact: documentContacts.apContact, items: documentItems,
      }),
    );
  }, [loading, configsLoaded, company, dealOwner, documentContacts, documentItems]);

  // Load dealer branding + settings (logo, address, T&C, meter methods, custom
  // docs, commission users). Extracted so it can be re-run after the in-app
  // Settings panel saves, without a full reload — it only sets state, never
  // resets configsLoaded, so calling it mid-session won't flash the spinner.
  const loadDealerInfo = useCallback(async () => {
    const currentPortalId = portalId;
    if (!currentPortalId) return;

    try {
      const { data, error } = await supabase.functions.invoke("dealer-account-get", {
        body: { portalId: currentPortalId },
      });

      if (error) {
        console.error("Error fetching dealer info:", error);
        return;
      }

      if (data?.dealer) {
        const d = data.dealer;
        const addressParts = [
          d.address_line1,
          d.address_line2,
          `${d.city || ""}, ${d.state || ""} ${d.zip_code || ""}`,
        ]
          .filter(Boolean)
          .join(", ");

        // Get quote-specific T&C or fall back to default
        const quoteTerms = data.documentTerms?.quote || d.terms_and_conditions || "";

        setDealerInfo({
          companyName: d.company_name || "",
          address: addressParts,
          phone: d.phone || "",
          website: d.website || "",
          logoUrl: d.logo_url || undefined,
          termsAndConditions: quoteTerms,
        });
      }

      // Store document terms
      if (data?.documentTerms) {
        setDocumentTerms(data.documentTerms);
      }

      // Store dealer settings (meter methods, CCA)
      if (data?.dealerSettings) {
        setDealerSettings(data.dealerSettings);
      }

      // Store custom documents
      if (data?.customDocuments) {
        setCustomDocuments(data.customDocuments.filter((doc: CustomDocument) => doc.is_active));
      }

      // Store commission user settings
      if (data?.commissionUsers) {
        setCommissionUsers(data.commissionUsers);
      }

      // Branch offices. Absent or empty means this portal has none.
      setDealerLocations(Array.isArray(data?.dealerLocations) ? data.dealerLocations : []);
    } catch (err) {
      console.error("Failed to fetch dealer info:", err);
    }
  }, [portalId]);

  // Fetch dealer info when portalId is available
  useEffect(() => {
    // Reset portal-specific state to prevent cross-tenant leakage
    setDealerInfo(null);
    setDealerSettings({});
    setDocumentTerms({});
    setCommissionUsers([]);
    setCustomDocuments([]);
    setDealerLocations([]);
    setBranchOverride(null);
    setConfigsLoaded(false);

    loadDealerInfo();
  }, [portalId, loadDealerInfo]);

  /** Saved documents by the key they are saved under. */
  const configurationsByKey = (configs: Record<string, any>): Record<string, unknown> => {
    const byKey: Record<string, unknown> = {};
    Object.entries(CONFIG_FIELDS).forEach(([type, name]) => {
      if (["installation", "lease_funding", "custom_document"].includes(type)) {
        Object.entries(configs[name] || {}).forEach(([part, config]) => (byKey[documentKey(type, part)] = config));
      } else if (configs[name]) byKey[type] = configs[name];
    });
    return byKey;
  };

  // The same deal is often open twice: in two tabs, or by a rep and a manager.
  // Each saves whole documents, so an old copy could undo the other's work.
  // Coming back to this window checks for that before anything is typed.
  const lastCheckRef = useRef(Date.now());
  useEffect(() => {
    const dealId = deal?.hsObjectId;
    if (!portalId || !dealId || !configsLoaded || configsFailed) return;
    const check = async () => {
      if (document.visibilityState === "hidden" || Date.now() - lastCheckRef.current < 10_000) return;
      lastCheckRef.current = Date.now();
      const { data, error } = await supabase.functions.invoke("get-configurations-bulk", { body: { portalId, dealId } });
      if (error || !data?.data || !autosave.isBehind(configurationsByKey(data.data))) return;
      toast.warning("This deal was changed in another window", {
        id: "deal-changed-elsewhere",
        description: "Reload to work on the latest version.",
        duration: Infinity,
        action: { label: "Reload", onClick: () => window.location.reload() },
      });
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [portalId, deal?.hsObjectId, configsLoaded, configsFailed]);

  // Put saved documents into the live forms. Everything is filled in here, not
  // when a tab is opened, so a document can use another one's answers without
  // that tab having been visited first.
  const applyConfigurations = (loaded: Record<string, any>, updatedAt?: Record<string, string>) => {
    const configs: Record<string, any> = { ...loaded, installation: { ...(loaded.installation || {}) }, leaseFunding: { ...(loaded.leaseFunding || {}) }, customDocuments: { ...(loaded.customDocuments || {}) } };
    const field = CONFIG_FIELDS;
    // What the server holds, so that opening a document does not save it again.
    Object.entries(configurationsByKey(configs)).forEach(([key, config]) => autosave.baseline(key, config));
    autosave.setVersions(updatedAt);
    // Work that never reached the server last time, for example because the
    // window was closed while offline.
    const recovered: Array<[string, unknown]> = [];
    const stored = configurationsByKey(configs);
    autosave.readDrafts().forEach(({ key, configuration, updatedAt: draftedAt, base }) => {
      const [type, ...rest] = key.split(":");
      const part = rest.join(":");
      const name = field[type];
      if (!name) return;
      const savedAt = updatedAt?.[key];
      if (savedAt && new Date(savedAt) > new Date(draftedAt)) {
        autosave.dropDraft(key);
        return;
      }
      if (stored[key] && canonical(stored[key]) === canonical(configuration)) {
        // It did arrive; only the confirmation was lost.
        autosave.dropDraft(key);
        return;
      }
      if (base !== undefined && updatedAt && (base ?? null) !== (savedAt ?? null)) autosave.setDraftBase(key, base);
      if (part) configs[name][part] = configuration;
      else configs[name] = configuration;
      recovered.push([key, configuration]);
    });

    if (configs.quote) {
      setSavedConfig(configs.quote);
      setFormData(configs.quote);
      setBranchOverride(configs.quote.branchOverrideCode || null);
    }
    setInstallationSheets(configs.installation);
    setLeaseFundingSheets(configs.leaseFunding);
    if (configs.serviceAgreement) {
      setHasSavedAgreement(true);
      setServiceAgreementFormData({
        ...configs.serviceAgreement,
        rates: configs.serviceAgreement.rates || {},
        effectiveDate: reviveDate(configs.serviceAgreement.effectiveDate),
      });
    }
    if (configs.fmvLease) setFmvLeaseFormData({ ...configs.fmvLease, firstPaymentDate: reviveDate(configs.fmvLease.firstPaymentDate) });
    if (configs.loi) setLoiFormData(configs.loi);
    if (configs.leaseReturn) {
      setLeaseReturnFormData({
        ...configs.leaseReturn,
        leaseEndDate: reviveDate(configs.leaseReturn.leaseEndDate),
        customerSignatureDate: reviveDate(configs.leaseReturn.customerSignatureDate),
        dealerSignatureDate: reviveDate(configs.leaseReturn.dealerSignatureDate),
      });
    }
    if (configs.interterritorial) {
      setInterterritorialFormData({ ...configs.interterritorial, requestedInstallDate: reviveDate(configs.interterritorial.requestedInstallDate) });
    }
    if (configs.newCustomer) setNewCustomerFormData(configs.newCustomer);
    if (configs.relocation) setRelocationFormData(configs.relocation);
    if (configs.removal) setRemovalFormData(configs.removal);
    if (configs.commission) {
      const sheet = markCommissionEdits(configs.commission, configs.quote?.lineItems, updatedAt?.commission, updatedAt?.quote);
      setCommissionFormData({ ...getDefaultCommissionFormData(), ...sheet });
    }
    setCustomDocFormData(configs.customDocuments);

    recovered.forEach(([key, configuration]) => autosave.schedule(key, configuration));
    if (recovered.length > 0) toast.info("Recovered changes from your last session that had not been saved");
  };

  // Load ALL saved configurations in bulk via edge function
  useEffect(() => {
    const loadAllConfigs = async () => {
      const currentPortalId = portalId;
      const dealId = deal?.hsObjectId;

      if (!currentPortalId || !dealId) {
        setConfigsLoaded(true);
        return;
      }

      try {
        const { data, error } = await supabase.functions.invoke("get-configurations-bulk", {
          body: { portalId: currentPortalId, dealId },
        });

        if (error) {
          // Opening the forms empty would let autosave replace saved work.
          console.error("Error loading configurations:", error);
          setConfigsFailed(true);
          return;
        }

        if (data?.data) {
          applyConfigurations(data.data, data.updatedAt);
        }
      } catch (err) {
        console.error("Failed to load configurations:", err);
        setConfigsFailed(true);
      } finally {
        setConfigsLoaded(true);
      }
    };

    if (deal?.hsObjectId) {
      loadAllConfigs();
    } else if (!loading) {
      // No anchor record resolved (e.g. the embed URL is missing portalId or
      // recordId). There's nothing to load — release the configsLoaded gate so
      // the app can show the "no record loaded" screen instead of spinning
      // forever.
      setConfigsLoaded(true);
    }
  }, [portalId, deal?.hsObjectId, loading]);

  // Load quote versions when deal is available
  useEffect(() => {
    if (deal?.hsObjectId && portalId) {
      loadQuoteVersions();
      loadQuoteTemplates();
      loadFeedback();
    }
  }, [portalId, deal?.hsObjectId]);

  // One handler per document: keep the live copy, queue the save.
  const { schedule } = autosave;
  const handleFormChange = useCallback((data: QuoteFormData) => {
    setFormData(data);
    schedule("quote", data);
  }, [schedule]);

  const handleInstallationFormChange = useCallback((data: InstallationFormData) => {
    setInstallationFormData(data);
    const id = data.selectedLineItemId;
    if (!id) return;
    const content = (c?: InstallationFormData) => c && JSON.stringify({ ...c, editedAt: undefined });
    if (content(installationSheetsRef.current[id]) === content(data)) return;
    const sheet = { ...data, editedAt: new Date().toISOString() };
    installationSheetsRef.current = { ...installationSheetsRef.current, [id]: sheet };
    setInstallationSheets(installationSheetsRef.current);
    schedule(documentKey("installation", id), sheet);
  }, [schedule]);

  const handleServiceAgreementFormChange = useCallback((data: ServiceAgreementFormData) => {
    setServiceAgreementFormData(data);
    schedule("service_agreement", data);
  }, [schedule]);

  const handleFMVLeaseFormChange = useCallback((data: FMVLeaseFormData) => {
    setFmvLeaseFormData(data);
    schedule("fmv_lease", data);
  }, [schedule]);

  const handleLeaseFundingFormChange = useCallback((data: LeaseFundingFormData) => {
    setLeaseFundingFormData(data);
    if (!data.selectedLineItemId) return;
    setLeaseFundingSheets((prev) => (prev[data.selectedLineItemId] === data ? prev : { ...prev, [data.selectedLineItemId]: data }));
    schedule(documentKey("lease_funding", data.selectedLineItemId), data);
  }, [schedule]);

  const handleLoiFormChange = useCallback((data: LoiFormData) => {
    setLoiFormData(data);
    schedule("loi", data);
  }, [schedule]);

  const handleLeaseReturnFormChange = useCallback((data: LeaseReturnFormData) => {
    setLeaseReturnFormData(data);
    schedule("lease_return", data);
  }, [schedule]);

  const handleInterterritorialFormChange = useCallback((data: InterterritorialFormData) => {
    setInterterritorialFormData(data);
    schedule("interterritorial", data);
  }, [schedule]);

  const handleNewCustomerFormChange = useCallback((data: NewCustomerFormData) => {
    setNewCustomerFormData(data);
    schedule("new_customer", data);
  }, [schedule]);

  const handleRelocationFormChange = useCallback((data: RelocationFormData) => {
    setRelocationFormData(data);
    schedule("relocation", data);
  }, [schedule]);

  const handleRemovalFormChange = useCallback((data: RemovalFormData) => {
    setRemovalFormData(data);
    schedule("removal", data);
  }, [schedule]);

  const handleCommissionFormChange = useCallback((data: CommissionFormData) => {
    setCommissionFormData(data);
    schedule("commission", data);
  }, [schedule]);

  /** The Save button of a document. */
  const saveDocument = async (
    key: string,
    payload: unknown,
    savedMessage: string,
    setBusy: (busy: boolean) => void,
  ): Promise<boolean> => {
    if (!payload) {
      toast.error("No data to save");
      return false;
    }
    if (!portalId || !deal?.hsObjectId) {
      toast.error("Missing portal or deal information");
      return false;
    }
    setBusy(true);
    const ok = await autosave.saveNow(key, payload);
    setBusy(false);
    if (ok) toast.success(savedMessage);
    else if (autosave.hasConflict(key)) askWhichVersion(key);
    else toast.error("Could not save. Your changes are kept and will be retried.");
    return ok;
  };

  // Shown in the header on every tab: a failed save must not go unnoticed
  // because the rep has moved on to another document.
  const saveFailed = Object.values(autosave.status).includes("error");
  const conflicts = Object.keys(autosave.status).filter((k) => autosave.status[k] === "conflict").join("|");
  const askWhichVersion = (key: string) => {
    toast.warning(`${docLabel(key.split(":")[0])}: someone else changed this while you had it open`, {
      id: `conflict-${key}`,
      description: "Your latest changes are not saved yet. Which version should be kept?",
      duration: Infinity,
      action: {
        label: "Load theirs",
        onClick: async () => {
          await autosave.takeOther(key);
          window.location.reload();
        },
      },
      cancel: { label: "Keep mine", onClick: () => void autosave.keepMine(key) },
    });
  };
  useEffect(() => {
    if (conflicts) conflicts.split("|").forEach(askWhichVersion);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conflicts]);
  const saveBusy = Object.values(autosave.status).some((v) => v === "saving" || v === "pending");

  /** Save state shown on a document's summary card. */
  const saveState = (type: string, part?: string) => autosave.status[documentKey(type, part)] ?? "idle";

  const handleNewCustomerClearAll = useCallback(() => {
    const emptyForm: NewCustomerFormData = {
      companyName: "",
      tradeName: "",
      businessDescription: "",
      taxId: "",
      taxIdState: "",
      yearEstablished: "",
      yearsOwned: "",
      creditRequested: "",
      businessType: "",
      hqAddress: "",
      hqAddress2: "",
      hqCity: "",
      hqState: "",
      hqZip: "",
      hqPhone: "",
      hqFax: "",
      hqEmail: "",
      branchSameAsHq: false,
      branchAddress: "",
      branchAddress2: "",
      branchCity: "",
      branchState: "",
      branchZip: "",
      branchPhone: "",
      branchFax: "",
      branchEmail: "",
      billingSameAsHq: false,
      billingSameAsBranch: false,
      billingAddress: "",
      billingAddress2: "",
      billingCity: "",
      billingState: "",
      billingZip: "",
      billingPhone: "",
      billingFax: "",
      billingEmail: "",
      principalName: "",
      principalTitle: "",
      principalPhone: "",
      principalEmail: "",
      equipmentContactName: "",
      equipmentContactTitle: "",
      equipmentContactPhone: "",
      equipmentContactEmail: "",
      apContactName: "",
      apContactTitle: "",
      apContactPhone: "",
      apContactEmail: "",
      interestOfficeMachines: false,
      interestFurniture: false,
      interestSupplies: false,
      interestOther: "",
      bankReferences: [
        { id: "bank-1", bankName: "", address: "", cityStZip: "", contact: "", phone: "", accountNumber: "" },
        { id: "bank-2", bankName: "", address: "", cityStZip: "", contact: "", phone: "", accountNumber: "" },
      ],
      businessReferences: [
        { id: "biz-1", company: "", contact: "", title: "", phone: "", email: "" },
        { id: "biz-2", company: "", contact: "", title: "", phone: "", email: "" },
      ],
      invoiceDelivery: "email",
      invoiceEmail: "",
      invoiceSecondaryEmail: "",
      paymentMethod: "",
    };
    handleNewCustomerFormChange(emptyForm);
  }, [handleNewCustomerFormChange]);

  const handleNewCustomerSave = () => saveDocument("new_customer", newCustomerFormData, "New customer application saved", setNewCustomerSaving);

  const handleNewCustomerGeneratePDF = async () => {
    if (!newCustomerPreviewRef.current || !newCustomerFormData) {
      toast.error("Please fill in the form first");
      return;
    }
    setNewCustomerGenerating(true);
    try {
      const sanitizedCompanyName = (newCustomerFormData.companyName || "Draft")
        .replace(/[^a-zA-Z0-9\s]/g, "")
        .replace(/\s+/g, "_");
      const fileName = `NewCustomer_${sanitizedCompanyName}_${new Date().toISOString().split("T")[0]}.pdf`;
      const pdfBytes = await producePdfBytes(
        "new_customer",
        newCustomerPreviewRef.current,
        () => newCustomerRenderPayload(
          newCustomerFormData,
          docRenderContext(
            "new_customer",
            newCustomerFormData.overrideTerms
              ? (newCustomerFormData.overrideTermsText || null)
              : (documentTerms.new_customer?.trim() || null),
          ),
        ) as unknown as Record<string, unknown>,
      );
      downloadPdfBytes(pdfBytes, fileName);
      toast.success("PDF generated");
    } catch (err) {
      console.error("PDF error:", err);
      toast.error("Failed to generate PDF");
    } finally {
      setNewCustomerGenerating(false);
    }
  };

  const handleNewCustomerPreview = () => setShowNewCustomerPreview(true);

  const handleRelocationSave = () => saveDocument("relocation", relocationFormData, "Relocation request saved", setRelocationSaving);

  const handleRelocationGeneratePDF = async () => {
    if (!relocationPreviewRef.current || !relocationFormData) {
      toast.error("Please fill in the form first");
      return;
    }
    setRelocationGenerating(true);
    try {
      const pdf = await generateMultiPagePDF(relocationPreviewRef.current);
      const sanitizedCompanyName = (relocationFormData.companyName || "Draft")
        .replace(/[^a-zA-Z0-9\s]/g, "")
        .replace(/\s+/g, "_");
      pdf.save(`Relocation_${sanitizedCompanyName}_${new Date().toISOString().split("T")[0]}.pdf`);
      toast.success("PDF generated");
    } catch (err) {
      console.error("PDF error:", err);
      toast.error("Failed to generate PDF");
    } finally {
      setRelocationGenerating(false);
    }
  };

  const handleRelocationPreview = () => setShowRelocationPreview(true);

  const handleRemovalSave = () => saveDocument("removal", removalFormData, "Removal form saved", setRemovalSaving);

  const handleRemovalGeneratePDF = async () => {
    if (!removalPreviewRef.current || !removalFormData) {
      toast.error("Please fill in the form first");
      return;
    }
    setRemovalGenerating(true);
    try {
      const pdf = await generateMultiPagePDF(removalPreviewRef.current);
      const sanitizedCompanyName = (removalFormData.shipToCustomer || "Draft")
        .replace(/[^a-zA-Z0-9\s]/g, "")
        .replace(/\s+/g, "_");
      pdf.save(`Removal_${sanitizedCompanyName}_${new Date().toISOString().split("T")[0]}.pdf`);
      toast.success("PDF generated");
    } catch (err) {
      console.error("PDF error:", err);
      toast.error("Failed to generate PDF");
    } finally {
      setRemovalGenerating(false);
    }
  };

  const handleRemovalPreview = () => setShowRemovalPreview(true);

  // Write a single Additional Cost field from the Quote page into the shared
  // commission state (same path as the Commission tab, so autosave fires and
  // both views stay consistent).
  const handleQuoteCostChange = (field: keyof CommissionFormData, value: number | string) => {
    const base = commissionFormData || getDefaultCommissionFormData();
    handleCommissionFormChange({ ...base, [field]: value });
  };

  const handleCommissionSave = () => saveDocument("commission", commissionFormData, "Commission worksheet saved", setCommissionSaving);

  // Stamp the deal when a commission document is generated.
  //
  // Stephen's required-document checklist (15 Sep) is a HubSpot workflow that
  // branches on the transaction type and enrols when the commission document
  // exists. The app knew the type all along but never wrote it out, so the
  // workflow had nothing to trigger on. Writes two properties and nothing else.
  //
  // Isolated and non-blocking, like pushLastAppActivity: a portal without these
  // properties gets a 400 that is swallowed, and the rep still gets their PDF.
  // Deal anchors only — projects do not carry these properties.
  const pushCommissionGenerated = useCallback(
    async (rawTransactionType: unknown) => {
      const currentPortalId = portalId || localStorage.getItem("hs_portal_id");
      const dealId = deal?.hsObjectId;
      if (!currentPortalId || !dealId || !isDealAnchor) return;

      const properties: Record<string, string> = { commission_generated_date: Date.now().toString() };
      // Only write a type we recognise — never blank an existing value, and
      // never guess a branch the workflow would collect paperwork from.
      const transactionType = normalizeTransactionType(rawTransactionType);
      if (transactionType) properties.transaction_type = transactionType;

      try {
        await supabase.functions.invoke("hubspot-update-deal", {
          body: { portalId: currentPortalId, dealId, properties },
        });
      } catch {
        // Intentionally ignored: the workflow stamp must never fail a document.
      }
    },
    [portalId, deal?.hsObjectId, isDealAnchor],
  );

  const handleCommissionGeneratePDF = async () => {
    if (!commissionPreviewRef.current || !commissionFormData) {
      toast.error("Please fill in the form first");
      return;
    }
    setCommissionGenerating(true);
    try {
      const pdf = await generateMultiPagePDF(commissionPreviewRef.current);
      const sanitizedName = (commissionFormData.customer || "Draft")
        .replace(/[^a-zA-Z0-9\s]/g, "")
        .replace(/\s+/g, "_");
      pdf.save(`Commission_${sanitizedName}_${new Date().toISOString().split("T")[0]}.pdf`);
      toast.success("PDF generated");
      // Let the required-document workflow know this deal now has a commission
      // document, and what kind of deal it is.
      void pushCommissionGenerated(commissionFormData.transactionType);
    } catch (err) {
      console.error("PDF error:", err);
      toast.error("Failed to generate PDF");
    } finally {
      setCommissionGenerating(false);
    }
  };

  const handleCommissionPreview = () => setShowCommissionPreview(true);

  // LOI handlers
  const handleLoiSave = () => saveDocument("loi", loiFormData, "Letter of Intent saved", setLoiSaving);

  const handleLoiGeneratePDF = async () => {
    if (!loiPreviewRef.current || !loiFormData) {
      toast.error("Please fill in the form first");
      return;
    }
    setLoiGenerating(true);
    try {
      const sanitizedCompanyName = (loiFormData.businessName || "Draft")
        .replace(/[^a-zA-Z0-9\s]/g, "")
        .replace(/\s+/g, "_");
      const fileName = `${docFileStem("loi", "LOI")}_${sanitizedCompanyName}_${new Date().toISOString().split("T")[0]}.pdf`;
      const pdfBytes = await producePdfBytes(
        "loi",
        loiPreviewRef.current,
        () => loiRenderPayload(
          loiFormData,
          docRenderContext(
            "loi",
            loiFormData.termsInclude === false
              ? null
              : (loiFormData.termsCustomText?.trim() || documentTerms.loi?.trim() || null),
          ),
        ) as unknown as Record<string, unknown>,
      );
      await deliverPdfBytes(pdfBytes, fileName, "LOI");
    } catch (err) {
      console.error("PDF error:", err);
      toast.error("Failed to generate PDF");
    } finally {
      setLoiGenerating(false);
    }
  };

  const handleLoiPreview = () => setShowLoiPreview(true);

  const handleSave = async () => {
    if (!formData) {
      toast.error("No data to save");
      return;
    }

    const currentPortalId = portalId;
    const dealId = deal?.hsObjectId;

    if (!currentPortalId || !dealId) {
      toast.error("Missing portal or deal information");
      return;
    }

    setSaving(true);
    let hubspotOk = true;
    try {
      if (!(await autosave.saveNow("quote", formData))) {
        toast.error("Could not save. Your changes are kept and will be retried.");
        return;
      }
      setSavedConfig(formData);

      // Sync line items to HubSpot (replace all).
      // Deal anchors only: HubSpot line items can't associate with projects.
      if (isDealAnchor && formData.lineItems && formData.lineItems.length > 0) {
        // Create HubSpot products for manually-added items (id starts with "new-")
        // that have a model or description filled in
        const manualItems = formData.lineItems.filter(
          (item) => item.id.startsWith("new-") && (item.model || item.description) && !(item as any).hs_product_id,
        );
        const updatedLineItems = [...formData.lineItems];
        if (manualItems.length > 0) {
          const productIds: Record<string, string> = {};
          for (const item of manualItems) {
            try {
              const { data: productData } = await supabase.functions.invoke("hubspot-create-product", {
                body: {
                  portalId: currentPortalId,
                  name: item.description || item.model,
                  sku: item.model,
                  description: item.description,
                  price: item.msrp || item.price,
                  unitCost: item.cost,
                  productType: item.productType || "",
                  dealer: item.dealerSource || "",
                },
              });
              if (productData?.productId) {
                // Update the line item with the HubSpot product ID
                const idx = updatedLineItems.findIndex((li) => li.id === item.id);
                if (idx >= 0) {
                  updatedLineItems[idx] = { ...updatedLineItems[idx], hs_product_id: productData.productId } as any;
                }
                productIds[item.id] = productData.productId;
              }
            } catch (err) {
              console.error("Failed to create product in HubSpot for:", item.model, err);
            }
          }
          // Hand the ids to the quote form. Without this the next save would
          // create the same products in HubSpot again.
          setQuotePatch((prev) => ({ rev: (prev?.rev ?? 0) + 1, productIds }));
        }

        try {
          const { error: syncError } = await supabase.functions.invoke("hubspot-sync-line-items", {
            body: {
              portalId: currentPortalId,
              dealId: dealId,
              // Rows added but never filled in are not products.
              lineItems: updatedLineItems.filter((item) => item.model || item.description).map((item) => ({
                hs_product_id: (item as any).hs_product_id || undefined,
                model: item.model,
                description: item.description,
                quantity: item.quantity,
                price: item.price,
                cost: item.cost,
                dealer: item.dealerSource || "",
                productType: item.productType || "",
                msrp: item.msrp || 0,
                itemNumber: item.itemNumber || "",
              })),
            },
          });

          if (syncError) {
            console.error("Line item sync error:", syncError);
            hubspotOk = false;
          }
        } catch (syncErr) {
          console.error("Line item sync error:", syncErr);
          hubspotOk = false;
        }
      }

      // Update deal properties in HubSpot (amount + financing).
      // Deal anchors only: projects have no amount/financing properties.
      if (isDealAnchor) {
        try {
          const dealProperties: Record<string, string> = {};
          // Only push deal amount for non-rental quotes (rental total is unknown upfront)
          if (formData.leaseProgram !== "rental" && formData.retailPrice > 0) {
            dealProperties.amount = formData.retailPrice.toString();
          }
          if (formData.buyoutFinancingAmount > 0) {
            dealProperties.financing_amount = formData.buyoutFinancingAmount.toString();
          }

          const { error: hubspotError } = await supabase.functions.invoke("hubspot-update-deal", {
            body: {
              portalId: currentPortalId,
              dealId: dealId,
              properties: dealProperties,
            },
          });

          if (hubspotError) {
            console.error("HubSpot deal update error:", hubspotError);
            hubspotOk = false;
          }
        } catch (hsErr) {
          console.error("HubSpot sync error:", hsErr);
          hubspotOk = false;
        }
      }

      // Stamp last-app-activity on save. Isolated from the write above and
      // non-blocking, so a missing property can never fail the save.
      pushLastAppActivity();
      if (hubspotOk) toast.success(`${docLabel("quote")} saved`);
      else toast.warning(`${docLabel("quote")} saved, but HubSpot could not be updated. Save again to retry.`);
    } catch (err) {
      console.error("Save error:", err);
      toast.error("Failed to save configuration");
    } finally {
      setSaving(false);
    }
  };

  const handleInstallationSave = () =>
    saveDocument(
      documentKey("installation", installationFormData?.selectedLineItemId),
      installationFormData?.selectedLineItemId ? installationFormData : null,
      "Installation sheet saved",
      setInstallationSaving,
    );

  // Which engine serves each document type in this portal. A type with no
  // stored mode resolves to native, so an unreachable endpoint keeps serving
  // the existing generator rather than falling into a half-built path.
  const { engineFor } = useDocumentEngine(portalId);

  /**
   * Produce the PDF bytes for a document, through whichever engine is
   * configured for it.
   *
   * The template engine runs server-side (a real Chromium, reached via
   * generate-document, which holds the renderer's token). If anything about
   * it is unavailable or misconfigured, this falls back to the native
   * generator: a rep must never be blocked from producing a document by a
   * half-configured engine. The fallback is deliberately visible, because the
   * native layout looks different from the template one and silently swapping
   * them would be worse than saying so.
   *
   * Attaching stays with the existing caller, so both engines attach exactly
   * once and in the same way.
   */
  const producePdfBytes = async (
    documentCode: string,
    element: HTMLElement,
    buildPayload: () => Record<string, unknown>,
  ): Promise<ArrayBuffer> => {
    if (engineFor(documentCode) === "template") {
      try {
        const { data, error } = await supabase.functions.invoke("generate-document", {
          body: {
            portalId,
            documentCode,
            recordId: deal?.hsObjectId,
            objectType,
            data: buildPayload(),
          },
        });
        if (error) throw error;
        if (!data?.pdfBase64) throw new Error("The renderer returned no document");
        if (data.warnings?.length) console.warn("[template engine]", data.warnings);

        const binary = atob(data.pdfBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return bytes.buffer;
      } catch (err) {
        console.error("Template engine failed; falling back to the native layout", err);
        toast.warning("Template engine unavailable — used the built-in layout instead");
      }
    }
    const pdf = await generateMultiPagePDF(element);
    return pdf.output("arraybuffer");
  };

  /** The shipping contact's name, or null when the deal has none. */
  const shipToName = (): string | null => {
    const c = labeledContacts?.shippingContact;
    if (!c) return null;
    return `${c.firstName ?? ""} ${c.lastName ?? ""}`.trim() || null;
  };

  /** The salesperson number the branch resolver matches rep prefixes against. */
  const salespersonNumber =
    (deal?.salespersonNumber as string | undefined)
    ?? null;

  /**
   * The selling branch: resolved from the salesperson number, unless the rep
   * picked a different one on this record. Null for portals with no branches,
   * which leaves the dealer account address in place.
   */
  const activeBranch = useMemo(() => {
    if (!branchOverride) return resolveBranch(salespersonNumber, dealerLocations);
    return dealerLocations.find((l) => l.code === branchOverride)
      ?? resolveBranch(salespersonNumber, dealerLocations);
  }, [salespersonNumber, dealerLocations, branchOverride]);

  const resolvedBranch = useMemo(
    () => resolveBranch(salespersonNumber, dealerLocations),
    [salespersonNumber, dealerLocations],
  );

  const branchPayload = useMemo(() => branchForPayload(activeBranch), [activeBranch]);

  const documentDealerInfo = useMemo(() => {
    if (!dealerInfo) return null;
    return {
      ...dealerInfo,
      address: branchPayload?.address ?? dealerInfo.address,
      phone: branchPayload?.phone ?? dealerInfo.phone,
    };
  }, [dealerInfo, branchPayload]);

  const equipmentLocationDefault = useMemo(() => {
    const street = [company?.deliveryAddress, company?.deliveryAddress2]
      .map((part) => (part || "").trim())
      .filter(Boolean)
      .join(", ");
    const locality = [company?.deliveryCity, company?.deliveryState]
      .map((part) => (part || "").trim())
      .filter(Boolean)
      .join(", ");
    return [street, locality, company?.deliveryZip]
      .map((part) => (part || "").trim())
      .filter(Boolean)
      .join(" ");
  }, [company?.deliveryAddress, company?.deliveryAddress2, company?.deliveryCity, company?.deliveryState, company?.deliveryZip]);

  const handleBranchOverrideChange = useCallback((code: string | null) => {
    setBranchOverride(code);
    if (formData) handleFormChange({ ...formData, branchOverrideCode: code });
  }, [formData, handleFormChange]);

  /**
   * Values that come off the CRM records rather than off a form: the account
   * number and EIN on the company, the rep's salesperson code, and the meter
   * and signer contacts the deal's association labels identify. Built once so
   * every document prints the same values.
   */
  const crmExtras = (): CrmExtras => ({
    companyAccountNumber: company?.accountNumber ?? null,
    companyFederalEin: company?.federalEin ?? null,
    repCode: salespersonNumber,
    meterContact: dealContacts?.meter ?? null,
    signerContact: dealContacts?.signer ?? null,
  });

  /**
   * The context every non-quote template needs: who the dealer is, what the
   * portal calls this document, the tax rate and the terms.
   */
  const docRenderContext = (code: string, termsText: string | null): DocRenderContext => ({
    dealerInfo: dealerInfo ?? undefined,
    branch: branchPayload,
    deal,
    documentTitle: docRename(code),
    taxRate: dealerSettings.sales_tax_rate ?? null,
    termsText,
    repName: dealOwner
      ? `${dealOwner.firstName ?? ""} ${dealOwner.lastName ?? ""}`.trim() || null
      : null,
    shipToContact: shipToName(),
    today: todayLocalDateString(),
    crm: crmExtras(),
    // QuoteIQ's lease writeback and the deal's line items, for the documents
    // that show lease terms and equipment.
    quoteiq: deal?.quoteiq ?? null,
    lineItems: quoteForDocuments?.lineItems ?? [],
  });

  /** Save the bytes to the rep's machine. Identical for both engines. */
  const downloadPdfBytes = (bytes: ArrayBuffer, fileName: string) => {
    const blob = new Blob([bytes], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  /**
   * Download, then attach to the record exactly once.
   *
   * Both engines hand back bytes, so the attachment is built the same way
   * whichever produced them — the old jsPDF `output("datauristring")` path
   * existed only because the native generator returned a document object.
   */
  const deliverPdfBytes = async (
    bytes: ArrayBuffer,
    fileName: string,
    label: string,
  ) => {
    downloadPdfBytes(bytes, fileName);
    const currentPortalId = portalId;
    const currentDealId = deal?.hsObjectId;
    if (!currentPortalId || !currentDealId) {
      toast.success(`${label} PDF downloaded successfully!`);
      return;
    }
    try {
      const uint8Array = new Uint8Array(bytes);
      let binary = "";
      uint8Array.forEach((byte) => (binary += String.fromCharCode(byte)));
      const pdfBase64 = btoa(binary);
      const { data, error: attachError } = await supabase.functions.invoke("hubspot-attach-file", {
        body: {
          portalId: currentPortalId,
          dealId: currentDealId,
          fileName,
          fileBase64: pdfBase64,
        },
      });
      if (attachError || data?.error) {
        toast.success("PDF downloaded! (Could not attach to deal)");
      } else {
        toast.success("PDF downloaded and attached to deal!");
      }
    } catch (attachErr) {
      console.error("Failed to attach to HubSpot:", attachErr);
      toast.success("PDF downloaded! (Could not attach to deal)");
    }
  };

  // Helper function for multi-page PDF generation
  const generateMultiPagePDF = async (element: HTMLElement): Promise<jsPDF> => {
    const tempContainer = document.createElement("div");
    tempContainer.style.position = "absolute";
    tempContainer.style.left = "-9999px";
    tempContainer.style.top = "0";
    document.body.appendChild(tempContainer);

    const clone = element.cloneNode(true) as HTMLElement;
    tempContainer.appendChild(clone);

    await new Promise((resolve) => setTimeout(resolve, 100));

    // Measure "keep together" regions (e.g. signature / terms blocks) relative to the
    // clone BEFORE rasterizing, so we can avoid splitting them across a page break.
    const cloneRect = clone.getBoundingClientRect();
    const keepTogetherCssRanges: Array<{ top: number; bottom: number }> = [];
    const keepEls = clone.querySelectorAll("[data-pdf-keep-together]");
    keepEls.forEach((el) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      keepTogetherCssRanges.push({ top: r.top - cloneRect.top, bottom: r.bottom - cloneRect.top });
    });

    const canvas = await html2canvas(clone, {
      scale: 2,
      useCORS: true,
      logging: false,
      backgroundColor: "#ffffff",
    });

    // CSS px -> canvas px ratio (html2canvas scale applied)
    const cssToCanvas = cloneRect.width > 0 ? canvas.width / cloneRect.width : 2;

    document.body.removeChild(tempContainer);

    // US Letter dimensions in inches
    const pageWidthIn = 8.5;
    const pageHeightIn = 11;

    // Page margins (Task 10): keep content off the very top/bottom edges on every page.
    const marginTopIn = 0.35;
    const marginBottomIn = 0.5;
    const usableHeightIn = pageHeightIn - marginTopIn - marginBottomIn;

    // Calculate exact pixels-per-inch from the rendered canvas
    const pxPerInch = canvas.width / pageWidthIn;
    const usableHeightPx = Math.floor(pxPerInch * usableHeightIn);

    const pdf = new jsPDF({
      orientation: "portrait",
      unit: "in",
      format: "letter",
    });

    const pixels = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height);
    const rows = pixels ? inkRows(pixels.data, canvas.width, canvas.height) : null;
    // A document a few lines too long is printed slightly smaller rather than
    // sending its signatures to a page of their own.
    const { start, fit } = rows ? fitOnePage(rows, usableHeightPx, Math.round(pxPerInch * 0.1)) : { start: 0, fit: 1 };
    const pages = rows
      ? planPages(
          rows.subarray(start),
          usableHeightPx * fit,
          keepTogetherCssRanges
            .map((r) => ({ top: r.top * cssToCanvas - start, bottom: r.bottom * cssToCanvas - start }))
            .sort((x, y) => x.top - y.top),
        ).map((span) => ({ top: span.top + start, bottom: span.bottom + start }))
      : [{ top: 0, bottom: canvas.height }];

    pages.forEach(({ top, bottom }, index) => {
      if (index > 0) pdf.addPage();
      const height = bottom - top;
      const pageCanvas = document.createElement("canvas");
      pageCanvas.width = canvas.width;
      pageCanvas.height = height;
      const ctx = pageCanvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, height);
      ctx.drawImage(canvas, 0, top, canvas.width, height, 0, 0, canvas.width, height);
      const width = pageWidthIn / fit;
      pdf.addImage(
        pageCanvas.toDataURL("image/jpeg", 0.92),
        "JPEG",
        (pageWidthIn - width) / 2,
        marginTopIn,
        width,
        height / pxPerInch / fit,
      );
    });

    // Page numbering (Task 12): "Page X of Y" in the bottom margin, multi-page only.
    const pageCount = pdf.getNumberOfPages();
    if (pageCount > 1) {
      pdf.setFontSize(8);
      pdf.setTextColor(120);
      for (let i = 1; i <= pageCount; i++) {
        pdf.setPage(i);
        pdf.text(`Page ${i} of ${pageCount}`, pageWidthIn / 2, pageHeightIn - 0.22, { align: "center" });
      }
      pdf.setTextColor(0);
    }

    return pdf;
  };

  // Quote versioning functions
  const loadQuoteVersions = async () => {
    const currentPortalId = portalId;
    const currentDealId = deal?.hsObjectId;
    if (!currentPortalId || !currentDealId) return;

    setLoadingVersions(true);
    try {
      const { data, error } = await supabase.functions.invoke("quote-versions", {
        body: { action: "list_versions", portalId: currentPortalId, dealId: currentDealId },
      });
      if (!error && data) {
        setQuoteVersions(data.versions || []);
        setCurrentQuoteNumber(data.currentQuoteNumber || null);
        setCurrentVersionId(data.currentVersionId || null);
        // Keep the rendered quote number (preview + PDF read formData.quoteNumber)
        // in sync with the canonical versioning number so the app badge, the
        // on-screen preview, and the generated PDF never diverge.
        if (data.currentQuoteNumber) {
          applyQuoteNumber(data.currentQuoteNumber);
        }
      }
    } catch (err) {
      console.error("Failed to load quote versions:", err);
    } finally {
      setLoadingVersions(false);
    }
  };

  const saveQuoteVersion = async (config: any, label?: string): Promise<string | null> => {
    const currentPortalId = portalId;
    const currentDealId = deal?.hsObjectId;
    if (!currentPortalId || !currentDealId) return null;

    try {
      const { data, error } = await supabase.functions.invoke("quote-versions", {
        body: {
          action: "save_version",
          portalId: currentPortalId,
          dealId: currentDealId,
          configuration: config,
          label,
          userId: userId || undefined,
        },
      });
      if (!error && data?.quoteNumber) {
        await loadQuoteVersions();
        return data.quoteNumber;
      }
    } catch (err) {
      console.error("Failed to save quote version:", err);
    }
    return null;
  };

  /** Replace the whole quote, in the open form as well as here. */
  const replaceQuote = (config: QuoteFormData) => {
    setSavedConfig(config);
    handleFormChange(config);
    setQuoteReplacement((prev) => ({ rev: (prev?.rev ?? 0) + 1, config }));
  };

  /** Set the quote number, in the open form as well as here. */
  const applyQuoteNumber = (quoteNumber: string) => {
    setFormData((prev) => (prev && prev.quoteNumber !== quoteNumber ? { ...prev, quoteNumber } : prev));
    setQuotePatch((prev) => ({ rev: (prev?.rev ?? 0) + 1, quoteNumber }));
  };

  const restoreQuoteVersion = async (versionId: string) => {
    const currentPortalId = portalId;
    const currentDealId = deal?.hsObjectId;
    if (!currentPortalId || !currentDealId) return;

    try {
      const { data, error } = await supabase.functions.invoke("quote-versions", {
        body: {
          action: "restore_version",
          portalId: currentPortalId,
          dealId: currentDealId,
          versionId,
          userId: userId || undefined,
        },
      });
      if (!error && data?.configuration) {
        // The versioning backend is the source of truth for the quote number.
        // Overwrite the restored configuration's quoteNumber with the canonical
        // value so the preview/PDF (which read formData.quoteNumber) match the
        // app badge (which reads currentQuoteNumber).
        const canonicalNumber = data.quoteNumber || data.configuration.quoteNumber;
        const restoredConfig = { ...data.configuration, quoteNumber: canonicalNumber };
        // The server has already put this version in place.
        autosave.baseline("quote", data.configuration);
        replaceQuote(restoredConfig);
        setCurrentQuoteNumber(canonicalNumber);
        setCurrentVersionId(versionId);
        toast.success(`Restored ${canonicalNumber}`);
      }
    } catch (err) {
      console.error("Failed to restore version:", err);
      toast.error("Failed to restore version");
    }
  };

  const deleteQuoteVersion = async (versionId: string, quoteNumber: string) => {
    if (
      !(await confirm({
        title: "Delete quote version",
        description: `Delete version ${quoteNumber}? This cannot be undone.`,
        confirmText: "Delete",
      }))
    )
      return;
    const currentPortalId = portalId;
    const currentDealId = deal?.hsObjectId;
    if (!currentPortalId || !currentDealId) return;

    try {
      const { error } = await supabase.functions.invoke("quote-versions", {
        body: {
          action: "delete_version",
          portalId: currentPortalId,
          dealId: currentDealId,
          versionId,
          userId: userId || undefined,
        },
      });
      if (!error) {
        await loadQuoteVersions();
        if (currentVersionId === versionId) {
          setCurrentVersionId(null);
        }
        toast.success(`Deleted ${quoteNumber}`);
      }
    } catch (err) {
      console.error("Failed to delete version:", err);
      toast.error("Failed to delete version");
    }
  };

  // Quote template functions
  const loadQuoteTemplates = async () => {
    const currentPortalId = portalId;
    if (!currentPortalId) return;
    try {
      const { data, error } = await supabase.functions.invoke("quote-templates", {
        body: { action: "list_templates", portalId: currentPortalId, userId: userId || undefined },
      });
      if (!error && data?.templates) {
        setQuoteTemplates(data.templates);
      }
    } catch (err) {
      console.error("Failed to load templates:", err);
    }
  };

  const saveQuoteTemplate = async () => {
    if (!formData || !templateName.trim()) {
      toast.error("Please enter a template name");
      return;
    }
    const currentPortalId = portalId;
    if (!currentPortalId) return;

    try {
      const { error } = await supabase.functions.invoke("quote-templates", {
        body: {
          action: "save_template",
          portalId: currentPortalId,
          name: templateName.trim(),
          configuration: formData,
          shared: templateShared,
          userId: userId || undefined,
          userName: formData.preparedBy || undefined,
        },
      });
      if (!error) {
        toast.success(`Template "${templateName}" saved`);
        setShowSaveTemplateDialog(false);
        setTemplateName("");
        await loadQuoteTemplates();
      } else {
        toast.error("Failed to save template");
      }
    } catch (err) {
      console.error("Failed to save template:", err);
      toast.error("Failed to save template");
    }
  };

  const loadQuoteTemplate = async (templateId: string) => {
    const currentPortalId = portalId;
    if (!currentPortalId) return;

    try {
      const { data, error } = await supabase.functions.invoke("quote-templates", {
        body: { action: "load_template", portalId: currentPortalId, templateId },
      });
      if (!error && data?.configuration) {
        // Merge template config with current customer-specific fields
        const customerFields = {
          quoteNumber: formData?.quoteNumber || "",
          quoteDate: formData?.quoteDate || todayLocalDateString(),
          companyName: formData?.companyName || "",
          address: formData?.address || "",
          address2: formData?.address2 || "",
          city: formData?.city || "",
          state: formData?.state || "",
          zip: formData?.zip || "",
          phone: formData?.phone || "",
          preparedBy: formData?.preparedBy || "",
          preparedByEmail: formData?.preparedByEmail || "",
          preparedByPhone: formData?.preparedByPhone || "",
          rfpNumber: formData?.rfpNumber || "",
          contractNumber: formData?.contractNumber || "",
          showFinancingProvider: formData?.showFinancingProvider ?? true,
        };
        // Drop payment overrides stored in the template: they were hand-typed
        // against the SOURCE deal's pricing, and QuotePreview prefers an override
        // over the recalculated calculatedPayments — so carrying them over freezes
        // the customer-facing lease payment while the in-app quote/commission
        // sections read live cost/price. Clearing them lets QuoteForm re-derive
        // calculatedPayments from this deal's line items. Overrides the rep types
        // AFTER the template load persist, and version restore (restoreQuoteVersion)
        // uses its own path and is unaffected.
        const merged = { ...data.configuration, ...customerFields, paymentOverrides: {} };
        // The customer block above is this deal's own, so its record of where
        // those values came from must be too.
        replaceQuote({ ...merged, sources: formData?.sources } as QuoteFormData);
        setShowTemplateDialog(false);
        toast.success(`Loaded template "${data.template.name}"`);
      }
    } catch (err) {
      console.error("Failed to load template:", err);
      toast.error("Failed to load template");
    }
  };

  const deleteQuoteTemplate = async (templateId: string) => {
    const currentPortalId = portalId;
    if (!currentPortalId) return;

    if (
      !(await confirm({
        title: "Delete template",
        description: "Delete this template? This cannot be undone.",
        confirmText: "Delete",
      }))
    )
      return;

    try {
      const { error } = await supabase.functions.invoke("quote-templates", {
        body: { action: "delete_template", portalId: currentPortalId, templateId },
      });
      if (!error) {
        toast.success("Template deleted");
        await loadQuoteTemplates();
      }
    } catch (err) {
      console.error("Failed to delete template:", err);
    }
  };

  // Feedback system functions
  const loadFeedback = async () => {
    const currentPortalId = portalId;
    if (!currentPortalId) return;
    try {
      const { data, error } = await supabase.functions.invoke("app-feedback", {
        body: { action: "list", portalId: currentPortalId },
      });
      if (!error && data?.feedback) {
        setFeedbackList(data.feedback);
      }
    } catch (err) {
      console.error("Failed to load feedback:", err);
    }
  };

  const submitFeedback = async () => {
    if (!feedbackTitle.trim()) {
      toast.error("Please enter a title");
      return;
    }
    const currentPortalId = portalId;
    if (!currentPortalId) return;

    try {
      const { error } = await supabase.functions.invoke("app-feedback", {
        body: {
          action: "submit",
          portalId: currentPortalId,
          title: feedbackTitle.trim(),
          description: feedbackDescription.trim(),
          type: feedbackType,
          userId: userId || undefined,
          userName: formData?.preparedBy || undefined,
        },
      });
      if (!error) {
        toast.success("Feedback submitted — thank you!");
        setFeedbackTitle("");
        setFeedbackDescription("");
        setShowFeedbackForm(false);
        await loadFeedback();
      } else {
        toast.error("Failed to submit feedback");
      }
    } catch (err) {
      console.error("Failed to submit feedback:", err);
      toast.error("Failed to submit feedback");
    }
  };

  const handleGeneratePDF = async () => {
    if (!previewRef.current || !formData) {
      toast.error(`Please fill in the ${docLabel("quote").toLowerCase()} details first`);
      return;
    }

    // Negative-commission acknowledgment: warn (don't block) before generating a
    // quote whose costs exceed the deal margin. Uses the same shared commission
    // math the Quote page's summary shows.
    if (commissionFormData) {
      const totals = computeCommissionTotals(
        syncCommissionWithQuote(commissionFormData, formData, buyoutFromQuoteConfig(formData)),
      );
      if (totals.isNegativeCommission) {
        const proceed = await confirm({
          title: "Commission is negative",
          description:
            "Costs exceed the deal margin, so commission on this quote is negative. Generate the quote anyway?",
          confirmText: "Generate anyway",
        });
        if (!proceed) return;
      }
    }

    setGenerating(true);
    try {
      // Save first, so the generated document and its version can never capture
      // a stale edit (P1-1).
      if (!(await autosave.saveNow("quote", formData))) {
        toast.error("The quote could not be saved, so no PDF was made. Check your connection and try again.");
        return;
      }

      // Save a new version and get the new quote number
      const newQuoteNumber = await saveQuoteVersion(formData);
      if (newQuoteNumber && formData.quoteNumber !== newQuoteNumber) {
        // Update React state for UI (app badge + on-screen preview)
        applyQuoteNumber(newQuoteNumber);
        setCurrentQuoteNumber(newQuoteNumber);
        // Also directly set the DOM text to avoid any React timing issues at
        // capture time. Patch ALL tagged occurrences, not just the first, so
        // the captured PDF can never show a stale number.
        const quoteNumEls = previewRef.current?.querySelectorAll("[data-quote-number]");
        quoteNumEls?.forEach((el) => {
          el.textContent = newQuoteNumber;
        });
        // Wait for any layout reflow
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 150)));
      }


      // Andrea cannot verify amounts she cannot see disagreeing. QuoteIQ has
      // written duplicated line-item sets before, so a total that does not
      // match the deal is surfaced rather than quietly printed.
      const mismatch = reconcileLineItems(formData.lineItems, deal?.amount);
      if (mismatch) toast.warning(mismatch, { duration: 12000 });

      const sanitizedCompanyName = (formData.companyName || "Draft")
        .replace(/[^a-zA-Z0-9\s]/g, "")
        .replace(/\s+/g, "_");
      const now = new Date();
      const dateStr = now.toISOString().split("T")[0];
      const timeStr = now.toTimeString().slice(0, 5).replace(":", "-");
      const fileName = `${docFileStem("quote", "Quote")}_${sanitizedCompanyName}_${dateStr}_${timeStr}.pdf`;

      const shipTo = labeledContacts?.shippingContact
        ? `${labeledContacts.shippingContact.firstName ?? ""} ${labeledContacts.shippingContact.lastName ?? ""}`.trim()
        : null;
      // The rate factor the rep actually sees for the selected term. Left null
      // when unset, so the document omits it rather than printing a zero.
      const selectedTerm = formData.selectedTerms?.[0];
      const selectedRateFactor = selectedTerm
        ? (formData.rateOverrides?.[selectedTerm] ?? null)
        : null;

      // Proposal template merge is disabled — generate quote PDF only
      const finalPdfBytes: ArrayBuffer = await producePdfBytes(
        "quote",
        previewRef.current,
        () => quoteRenderPayload(formData, {
          dealerInfo: dealerInfo ?? undefined,
          branch: branchPayload,
          deal,
          shipToContact: shipTo || null,
          leasingPartnerName: formData.leasingCompanyId || null,
          rateFactor: selectedRateFactor,
          // QuoteIQ's payment and term, when it has written them.
          quoteiq: deal?.quoteiq ?? null,
          taxRate: dealerSettings.sales_tax_rate ?? null,
          termsText: quoteTermsText(),
          documentTitle: docRename("quote"),
          today: todayLocalDateString(),
          crm: crmExtras(),
        }) as unknown as Record<string, unknown>,
      );

      // Download the final PDF
      const blob = new Blob([finalPdfBytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      const currentPortalId = portalId;
      const currentDealId = deal?.hsObjectId;

      if (currentPortalId && currentDealId) {
        try {
          // Convert to base64 for HubSpot attachment
          const uint8Array = new Uint8Array(finalPdfBytes);
          let binary = "";
          uint8Array.forEach((byte) => (binary += String.fromCharCode(byte)));
          const pdfBase64 = btoa(binary);

          const { data, error: attachError } = await supabase.functions.invoke("hubspot-attach-file", {
            body: {
              portalId: currentPortalId,
              dealId: currentDealId,
              fileName: fileName,
              fileBase64: pdfBase64,
            },
          });

          if (attachError || data?.error) {
            toast.success("PDF downloaded! (Could not attach to deal)");
          } else {
            toast.success("PDF downloaded and attached to deal!");
          }
        } catch (attachErr) {
          console.error("Failed to attach to HubSpot:", attachErr);
          toast.success("PDF downloaded! (Could not attach to deal)");
        }
      } else {
        toast.success(`${docLabel("quote")} PDF downloaded successfully!`);
      }
    } catch (err) {
      console.error("PDF generation error:", err);
      toast.error("Failed to generate PDF");
    } finally {
      setGenerating(false);
    }
  };

  const handleInstallationGeneratePDF = async () => {
    if (!installationPreviewRef.current || !installationFormData || !installationFormData.selectedLineItemId) {
      toast.error("Please select a hardware item and fill in the details first");
      return;
    }

    setInstallationGenerating(true);
    try {
      const sanitizedCompanyName = (installationFormData.shipToCompany || "Draft")
        .replace(/[^a-zA-Z0-9\s]/g, "")
        .replace(/\s+/g, "_");
      const now = new Date();
      const dateStr = now.toISOString().split("T")[0];
      const timeStr = now.toTimeString().slice(0, 5).replace(":", "-");
      const fileName = `${docFileStem("installation", "Installation_Report")}_${sanitizedCompanyName}_Hardware_${dateStr}_${timeStr}.pdf`;

      const pdfBytes = await producePdfBytes(
        "installation",
        installationPreviewRef.current,
        () => installationRenderPayload(
          installationFormData,
          docRenderContext("installation", documentTerms.installation?.trim() || null),
        ) as unknown as Record<string, unknown>,
      );
      await deliverPdfBytes(pdfBytes, fileName, "Installation");
    } catch (err) {
      console.error("PDF generation error:", err);
      toast.error("Failed to generate PDF");
    } finally {
      setInstallationGenerating(false);
    }
  };

  const handlePreview = async () => {
    if (!formData) {
      toast.error(`Please fill in the ${docLabel("quote").toLowerCase()} details first`);
      return;
    }

    // Native engine: the React preview already is the output.
    if (engineFor("quote") !== "template") {
      setShowPreview(true);
      return;
    }

    setPreviewRendering(true);
    try {
      const shipTo = labeledContacts?.shippingContact
        ? `${labeledContacts.shippingContact.firstName ?? ""} ${labeledContacts.shippingContact.lastName ?? ""}`.trim()
        : null;
      const selectedTerm = formData.selectedTerms?.[0];
      const selectedRateFactor = selectedTerm
        ? (formData.rateOverrides?.[selectedTerm] ?? null)
        : null;

      const { data, error } = await supabase.functions.invoke("generate-document", {
        body: {
          portalId,
          documentCode: "quote",
          recordId: deal?.hsObjectId,
          objectType,
          // Preview only: nothing is attached to the record and no file is
          // written anywhere the customer could see.
          attach: false,
          format: "html",
          data: quoteRenderPayload(formData, {
            dealerInfo: dealerInfo ?? undefined,
            branch: branchPayload,
            deal,
            shipToContact: shipTo || null,
            leasingPartnerName: formData.leasingCompanyId || null,
            rateFactor: selectedRateFactor,
            quoteiq: deal?.quoteiq ?? null,
            taxRate: dealerSettings.sales_tax_rate ?? null,
            termsText: quoteTermsText(),
            documentTitle: docRename("quote"),
            today: todayLocalDateString(),
            crm: crmExtras(),
          }) as unknown as Record<string, unknown>,
        },
      });
      if (error) throw error;
      if (!data?.html) throw new Error("The renderer returned no document");
      if (data.warnings?.length) console.warn("[template engine]", data.warnings);

      setTemplatePreviewHtml(data.html as string);
      setShowPreview(true);
    } catch (err) {
      console.error("Template preview failed; showing the built-in layout", err);
      toast.warning("Could not render the template preview — showing the built-in layout");
      setTemplatePreviewHtml(null);
      setShowPreview(true);
    } finally {
      setPreviewRendering(false);
    }
  };

  const handleInstallationPreview = () => {
    if (!installationFormData || !installationFormData.selectedLineItemId) {
      toast.error("Please select a hardware item first");
      return;
    }
    setShowInstallationPreview(true);
  };

  // Service Agreement handlers
  const handleServiceAgreementSave = () => saveDocument("service_agreement", serviceAgreementFormData, "Service agreement saved", setServiceAgreementSaving);

  const handleServiceAgreementGeneratePDF = async () => {
    if (!serviceAgreementPreviewRef.current || !serviceAgreementFormData) {
      toast.error("Please fill in the service agreement details first");
      return;
    }

    setServiceAgreementGenerating(true);
    try {
      const sanitizedCompanyName = (serviceAgreementFormData.shipToCompany || "Draft")
        .replace(/[^a-zA-Z0-9\s]/g, "")
        .replace(/\s+/g, "_");
      const now = new Date();
      const dateStr = now.toISOString().split("T")[0];
      const timeStr = now.toTimeString().slice(0, 5).replace(":", "-");
      const fileName = `${docFileStem("service_agreement", "Service_Agreement")}_${sanitizedCompanyName}_${dateStr}_${timeStr}.pdf`;

      const pdfBytes = await producePdfBytes(
        "service_agreement",
        serviceAgreementPreviewRef.current,
        () => serviceAgreementRenderPayload(
          serviceAgreementFormData,
          docRenderContext(
            "service_agreement",
            serviceAgreementFormData.overrideTerms
              ? (serviceAgreementFormData.overrideTermsText || null)
              : (documentTerms.service_agreement?.trim() || null),
          ),
          {
            quoteRates: quoteForDocuments ?? null,
            crmLines: lineItems ?? null,
            equipmentLocationDefault,
          },
        ) as unknown as Record<string, unknown>,
      );
      await deliverPdfBytes(pdfBytes, fileName, "Service Agreement");
    } catch (err) {
      console.error("PDF generation error:", err);
      toast.error("Failed to generate PDF");
    } finally {
      setServiceAgreementGenerating(false);
    }
  };

  const handleServiceAgreementPreview = () => {
    if (!serviceAgreementFormData) {
      toast.error("Please fill in the service agreement details first");
      return;
    }
    setShowServiceAgreementPreview(true);
  };

  // FMV Lease handlers
  const handleFMVLeaseSave = () => saveDocument("fmv_lease", fmvLeaseFormData, "FMV lease saved", setFmvLeaseSaving);

  const handleFMVLeaseGeneratePDF = async () => {
    if (!fmvLeasePreviewRef.current || !fmvLeaseFormData) {
      toast.error("Please fill in the FMV lease details first");
      return;
    }

    setFmvLeaseGenerating(true);
    try {
      const sanitizedCompanyName = (fmvLeaseFormData.companyLegalName || "Draft")
        .replace(/[^a-zA-Z0-9\s]/g, "")
        .replace(/\s+/g, "_");
      const now = new Date();
      const dateStr = now.toISOString().split("T")[0];
      const timeStr = now.toTimeString().slice(0, 5).replace(":", "-");
      const fileName = `${docFileStem("fmv_lease", "FMV_Lease")}_${sanitizedCompanyName}_${dateStr}_${timeStr}.pdf`;

      const pdfBytes = await producePdfBytes(
        "fmv_lease",
        fmvLeasePreviewRef.current,
        () => fmvLeaseRenderPayload(
          fmvLeaseFormData,
          docRenderContext(
            "fmv_lease",
            fmvLeaseFormData.overrideTerms
              ? (fmvLeaseFormData.overrideTermsText || null)
              : (documentTerms.fmv_lease?.trim() || null),
          ),
        ) as unknown as Record<string, unknown>,
      );
      await deliverPdfBytes(pdfBytes, fileName, "FMV Lease");
    } catch (err) {
      console.error("PDF generation error:", err);
      toast.error("Failed to generate PDF");
    } finally {
      setFmvLeaseGenerating(false);
    }
  };

  const handleFMVLeasePreview = () => {
    if (!fmvLeaseFormData) {
      toast.error("Please fill in the FMV lease details first");
      return;
    }
    setShowFMVLeasePreview(true);
  };

  // Lease Funding handlers
  const handleLeaseFundingSave = () =>
    saveDocument(
      documentKey("lease_funding", leaseFundingFormData?.selectedLineItemId),
      leaseFundingFormData?.selectedLineItemId ? leaseFundingFormData : null,
      "Lease funding form saved",
      setLeaseFundingSaving,
    );

  const handleLeaseFundingGeneratePDF = async () => {
    if (!leaseFundingPreviewRef.current || !leaseFundingFormData || !leaseFundingFormData.selectedLineItemId) {
      toast.error("Please select a hardware item and fill in the details first");
      return;
    }

    setLeaseFundingGenerating(true);
    try {
      const sanitizedCompanyName = (leaseFundingFormData.customerName || "Draft")
        .replace(/[^a-zA-Z0-9\s]/g, "")
        .replace(/\s+/g, "_");
      const now = new Date();
      const dateStr = now.toISOString().split("T")[0];
      const timeStr = now.toTimeString().slice(0, 5).replace(":", "-");
      const fileName = `${docFileStem("lease_funding", "Lease_Funding")}_${sanitizedCompanyName}_${dateStr}_${timeStr}.pdf`;

      const pdfBytes = await producePdfBytes(
        "lease_funding",
        leaseFundingPreviewRef.current,
        () => leaseFundingRenderPayload(
          leaseFundingFormData,
          docRenderContext(
            "lease_funding",
            leaseFundingFormData.termsInclude === false
              ? null
              : (leaseFundingFormData.termsCustomText?.trim()
                || documentTerms.lease_funding?.trim() || null),
          ),
        ) as unknown as Record<string, unknown>,
      );
      await deliverPdfBytes(pdfBytes, fileName, "Lease Funding");
    } catch (err) {
      console.error("PDF generation error:", err);
      toast.error("Failed to generate PDF");
    } finally {
      setLeaseFundingGenerating(false);
    }
  };

  const handleLeaseFundingPreview = () => {
    if (!leaseFundingFormData || !leaseFundingFormData.selectedLineItemId) {
      toast.error("Please select a hardware item first");
      return;
    }
    setShowLeaseFundingPreview(true);
  };

  // Lease Return handlers
  const handleLeaseReturnSave = () => saveDocument("lease_return", leaseReturnFormData, "Lease return letter saved", setLeaseReturnSaving);

  const handleLeaseReturnGeneratePDF = async () => {
    if (!leaseReturnPreviewRef.current || !leaseReturnFormData) {
      toast.error("Please fill in the lease return details first");
      return;
    }

    setLeaseReturnGenerating(true);
    try {
      const pdf = await generateMultiPagePDF(leaseReturnPreviewRef.current);

      const sanitizedCompanyName = (leaseReturnFormData.customerName || "Draft")
        .replace(/[^a-zA-Z0-9\s]/g, "")
        .replace(/\s+/g, "_");
      const now = new Date();
      const dateStr = now.toISOString().split("T")[0];
      const timeStr = now.toTimeString().slice(0, 5).replace(":", "-");
      const fileName = `${docFileStem("lease_return", "Lease_Return")}_${sanitizedCompanyName}_${dateStr}_${timeStr}.pdf`;

      pdf.save(fileName);

      const currentPortalId = portalId;
      const currentDealId = deal?.hsObjectId;

      if (currentPortalId && currentDealId) {
        try {
          const pdfBase64 = pdf.output("datauristring").split(",")[1];

          const { data, error: attachError } = await supabase.functions.invoke("hubspot-attach-file", {
            body: {
              portalId: currentPortalId,
              dealId: currentDealId,
              fileName: fileName,
              fileBase64: pdfBase64,
            },
          });

          if (attachError || data?.error) {
            toast.success("PDF downloaded! (Could not attach to deal)");
          } else {
            toast.success("PDF downloaded and attached to deal!");
          }
        } catch (attachErr) {
          console.error("Failed to attach to HubSpot:", attachErr);
          toast.success("PDF downloaded! (Could not attach to deal)");
        }
      } else {
        toast.success("Lease Return PDF downloaded successfully!");
      }
    } catch (err) {
      console.error("PDF generation error:", err);
      toast.error("Failed to generate PDF");
    } finally {
      setLeaseReturnGenerating(false);
    }
  };

  const handleLeaseReturnPreview = () => {
    if (!leaseReturnFormData) {
      toast.error("Please fill in the lease return details first");
      return;
    }
    setShowLeaseReturnPreview(true);
  };

  // Interterritorial handlers
  const handleInterterritorialSave = () => saveDocument("interterritorial", interterritorialFormData, "Interterritorial form saved", setInterterritorialSaving);

  const handleInterterritorialGeneratePDF = async () => {
    if (!interterritorialPreviewRef.current || !interterritorialFormData) {
      toast.error("Please fill in the interterritorial details first");
      return;
    }

    setInterterritorialGenerating(true);
    try {
      const pdf = await generateMultiPagePDF(interterritorialPreviewRef.current);

      const sanitizedCompanyName = (interterritorialFormData.customerName || "Draft")
        .replace(/[^a-zA-Z0-9\s]/g, "")
        .replace(/\s+/g, "_");
      const now = new Date();
      const dateStr = now.toISOString().split("T")[0];
      const timeStr = now.toTimeString().slice(0, 5).replace(":", "-");
      const fileName = `${docFileStem("interterritorial", "Interterritorial_Request")}_${sanitizedCompanyName}_${dateStr}_${timeStr}.pdf`;

      pdf.save(fileName);

      const currentPortalId = portalId;
      const currentDealId = deal?.hsObjectId;

      if (currentPortalId && currentDealId) {
        try {
          const pdfBase64 = pdf.output("datauristring").split(",")[1];

          const { data, error: attachError } = await supabase.functions.invoke("hubspot-attach-file", {
            body: {
              portalId: currentPortalId,
              dealId: currentDealId,
              fileName: fileName,
              fileBase64: pdfBase64,
            },
          });

          if (attachError || data?.error) {
            toast.success("PDF downloaded! (Could not attach to deal)");
          } else {
            toast.success("PDF downloaded and attached to deal!");
          }
        } catch (attachErr) {
          console.error("Failed to attach to HubSpot:", attachErr);
          toast.success("PDF downloaded! (Could not attach to deal)");
        }
      } else {
        toast.success("Interterritorial PDF downloaded successfully!");
      }
    } catch (err) {
      console.error("PDF generation error:", err);
      toast.error("Failed to generate PDF");
    } finally {
      setInterterritorialGenerating(false);
    }
  };

  const handleInterterritorialPreview = () => {
    if (!interterritorialFormData) {
      toast.error("Please fill in the interterritorial details first");
      return;
    }
    setShowInterterritorialPreview(true);
  };

  // Custom Document handlers
  const handleCustomDocFormChange = useCallback((docId: string, data: Record<string, any>) => {
    setCustomDocFormData((prev) => ({ ...prev, [docId]: data }));
    schedule(documentKey("custom_document", docId), data);
  }, [schedule]);

  const handleCustomDocSave = (docId: string) =>
    saveDocument(
      documentKey("custom_document", docId),
      customDocFormData[docId],
      "Document saved",
      (busy) => setCustomDocSaving((prev) => ({ ...prev, [docId]: busy })),
    );

  const handleCustomDocGeneratePDF = useCallback(
    async (docId: string) => {
      const previewRef = customDocPreviewRefs.current[docId];
      const doc = customDocuments.find((d) => d.id === docId);

      if (!previewRef || !doc) {
        toast.error("Please configure the document first");
        return;
      }

      setCustomDocGenerating((prev) => ({ ...prev, [docId]: true }));
      try {
        const pdf = await generateMultiPagePDF(previewRef);

        const sanitizedName = doc.name.replace(/[^a-zA-Z0-9\s]/g, "").replace(/\s+/g, "_");
        const now = new Date();
        const dateStr = now.toISOString().split("T")[0];
        const fileName = `${sanitizedName}_${dateStr}.pdf`;

        pdf.save(fileName);

        const currentPortalId = portalId;
        const currentDealId = deal?.hsObjectId;

        if (currentPortalId && currentDealId) {
          try {
            const pdfBase64 = pdf.output("datauristring").split(",")[1];
            const { error: attachError } = await supabase.functions.invoke("hubspot-attach-file", {
              body: {
                portalId: currentPortalId,
                dealId: currentDealId,
                fileName,
                fileBase64: pdfBase64,
              },
            });

            if (attachError) {
              toast.success("PDF downloaded! (Could not attach to deal)");
            } else {
              toast.success("PDF downloaded and attached to deal!");
            }
          } catch (attachErr) {
            console.error("Failed to attach to HubSpot:", attachErr);
            toast.success("PDF downloaded! (Could not attach to deal)");
          }
        } else {
          toast.success("PDF downloaded successfully!");
        }
      } catch (err) {
        console.error("PDF generation error:", err);
        toast.error("Failed to generate PDF");
      } finally {
        setCustomDocGenerating((prev) => ({ ...prev, [docId]: false }));
      }
    },
    [customDocuments, portalId, deal?.hsObjectId],
  );

  const handleCustomDocPreview = useCallback((docId: string) => {
    setShowCustomDocPreview((prev) => ({ ...prev, [docId]: true }));
  }, []);

  if (loading || !configsLoaded) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (configsFailed) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <Card className="max-w-md">
          <CardContent className="pt-6 text-center space-y-3">
            <p className="font-semibold">Saved documents could not be loaded</p>
            <p className="text-sm text-muted-foreground">
              Nothing has been changed. The forms stay closed so that empty ones cannot replace your saved work.
            </p>
            <Button onClick={() => window.location.reload()}>Try again</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <Card className="max-w-md">
          <CardContent className="pt-6 text-center">
            <p className="text-destructive mb-2">Failed to load deal data</p>
            <p className="text-sm text-muted-foreground">{error}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  // An auth email link lands here with auth parameters and no HubSpot context.
  // Handle it before the missing-parameter guard below, which would otherwise
  // report a card misconfiguration for what is actually a sign-in redirect.
  if (isAuthCallbackUrl()) {
    return <AuthCallbackNotice />;
  }

  // No anchor record: the embed URL didn't provide the parameters needed to
  // load one. Say exactly what's missing instead of spinning forever — this is
  // the most common misconfiguration when the card is first added to a new
  // record type (e.g. projects).
  if (!deal) {
    const urlParams = new URLSearchParams(window.location.search);
    const missingParams = [
      !(urlParams.get("portalId") || urlParams.get("portal_id")) && "portalId",
      !(urlParams.get("dealId") || urlParams.get("recordId") || urlParams.get("objectId")) && "recordId",
    ].filter(Boolean) as string[];
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <Card className="max-w-md">
          <CardContent className="pt-6 text-center">
            <p className="font-semibold mb-2">No record loaded</p>
            {missingParams.length > 0 ? (
              <p className="text-sm text-muted-foreground">
                The embed URL is missing: <span className="font-mono">{missingParams.join(", ")}</span>. Update the
                HubSpot card URL to pass <span className="font-mono">portalId</span> and{" "}
                <span className="font-mono">recordId</span> (plus <span className="font-mono">objectType=projects</span>{" "}
                when the card is on a project record).
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                The record could not be loaded. Verify this portal has completed the app's HubSpot authorization and
                that the card URL passes the correct <span className="font-mono">objectType</span> for this record.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  // Count hardware items for badge
  const installUnitCount = installUnits(documentItems).length;

  // Per-document status for the nav rail dots.
  // 'in_progress' when a saved config exists for that doc, else 'not_started'.
  // (A future 'ready' state can hook into generation tracking.)
  const started = (type: string): "not_started" | "in_progress" =>
    Object.keys(autosave.status).some((k) => k === type || k.startsWith(`${type}:`)) ? "in_progress" : "not_started";
  const getDocStatus = (code: string): "not_started" | "in_progress" | "ready" => {
    const custom = customDocuments.find((d) => d.code === code);
    if (custom) return started(documentKey("custom_document", custom.id));
    return started(code === "equipment_removal" ? "removal" : code);
  };

  // Nav rail grouping (presentation only; codes map to the same TabsTrigger values)
  const navGroups: { label: string; codes: string[] }[] = [
    // Commission sits directly below Quote — reps bounce between the two constantly.
    // New Customer belongs here: its template is published and its handler is
    // wired, so leaving it out of the rail made a working document unreachable.
    { label: "Sales & onboarding", codes: ["quote", "commission", "new_customer", "loi"] },
    { label: "Lease & finance", codes: ["fmv_lease", "lease_funding", "lease_return"] },
    {
      label: "Service & logistics",
      codes: ["service_agreement", "installation", "relocation", "equipment_removal", "interterritorial"],
    },
  ];
  const isFormEnabled = (code: string) =>
    !dealerSettings.enabled_forms ||
    dealerSettings.enabled_forms.length === 0 ||
    dealerSettings.enabled_forms.includes(code);
  /**
   * The terms that apply to the quote as it currently stands.
   *
   * A per-document override wins, then the dealer's configured terms for the
   * selected lease program. Empty means the document prints no terms section
   * at all rather than prose this app invented.
   */
  const quoteTermsText = (): string | null => {
    if (formData?.overrideTerms) return formData.overrideTermsText || null;
    const program = formData?.leaseProgram ?? "fmv";
    const key = program === "dollar_buyout" ? "quote_dollar_buyout"
      : program === "rental" ? "quote_rental"
      : "quote_fmv";
    return documentTerms[key]?.trim() || documentTerms.quote_fmv?.trim() || null;
  };

  /** A document type, carrying the portal's own label for it. */
  const docByCode = (code: string) => {
    const doc = documentTypes.find((d) => d.code === code);
    return doc ? { ...doc, name: docLabel(code, doc.name) } : undefined;
  };
  const matchesNavSearch = (name: string) => !navSearch || name.toLowerCase().includes(navSearch.toLowerCase());
  const statusDotClass = (status: string) =>
    status === "ready" ? "bg-qbs-green-600" : status === "in_progress" ? "bg-qbs-gold-500" : "bg-qbs-neutral-300";

  // Ordered list of the document codes actually available in this portal, in
  // the same order they appear in the nav rail (groups first, then custom docs,
  // then the pinned Document Packet). Drives the homepage fallback below.
  const orderedEnabledCodes: string[] = [
    ...navGroups.flatMap((g) => g.codes).filter((code) => isFormEnabled(code)),
    ...customDocuments.map((c) => c.code),
    ...(isFormEnabled("document_packet") ? ["document_packet"] : []),
  ];

  // Effective active tab. Priority: the user's in-session pick (if still
  // available) → the portal's configured homepage (default_form, if enabled) →
  // the first enabled document. This replaces the old hardcoded "quote"
  // default, which rendered the quote tab even in portals where quote was
  // disabled.
  const configuredHome = dealerSettings.default_form;
  const homeTab =
    configuredHome && orderedEnabledCodes.includes(configuredHome) ? configuredHome : orderedEnabledCodes[0];
  const effectiveTab =
    selectedTab && orderedEnabledCodes.includes(selectedTab) ? selectedTab : homeTab;

  // Quote-page commission summary: compute on the shared commission costs merged
  // with the quote's live line items / sell total, so it matches the Commission
  // tab (which syncs the same line items) exactly. Display-only; the customer PDF
  // is untouched.
  const quoteCommissionTotals =
    commissionFormData &&
    computeCommissionTotals(syncCommissionWithQuote(commissionFormData, formData, buyoutFromQuoteConfig(formData)));

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-qbs-navy-800 text-white shadow-[0_1px_3px_rgba(27,42,77,0.25)]">
        {/* subtle gold radial glow, top-left */}
        <div
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{ background: "radial-gradient(420px 120px at 0% 0%, rgba(196,155,85,0.18), transparent 70%)" }}
        />
        <div className="relative flex items-center justify-between h-[52px] px-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 flex items-center justify-center shrink-0">
              <img src={quantumLogo} alt="Quantum Document Management" className="h-8 w-8 object-contain" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold tracking-tight leading-tight truncate">
                Quantum Document Management
              </div>
              <div className="text-[11px] text-white/55 leading-tight truncate">Embedded · HubSpot deal record</div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] text-white/80">
              <span className={cn("h-1.5 w-1.5 rounded-full", saveFailed || conflicts ? "bg-amber-400" : "bg-qbs-green-500")} />
              {loading ? "Syncing…" : conflicts ? "Not saved: changed elsewhere" : saveFailed ? "Not saved, retrying" : saveBusy ? "Saving…" : "Synced"}
            </span>
            {/*
              Show Settings for admins, OR when no user roles have been
              configured yet for this portal. Without the second condition the
              app locks everyone out of Settings before roles exist, since
              Settings is where roles are managed. Once roles are configured
              (with at least one admin) this reverts to admin-only automatically.
            */}
            {(userPermissions.is_admin || userPermissions.reason === "no_roles_configured") && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 text-xs text-white/85 hover:text-white hover:bg-white/10"
                onClick={() => setShowSettings(true)}
              >
                <Settings className="h-4 w-4 mr-1" />
                Settings
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Deal-context bar */}
      {deal && (
        <div
          className="border-b border-border px-4 py-2.5"
          style={{ background: "linear-gradient(180deg, #FFFFFF 0%, #F1F4F9 100%)" }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <h2 className="text-[17px] font-bold tracking-tight truncate text-qbs-navy">{deal.dealName}</h2>
              {/* The label when HubSpot gave us one; the raw stage id is a
                  number and reads as noise, so it is only a last resort. */}
              {/* Opened from a ticket: name it, so a rep sees why the queue
                  they are looking at is the project's and not the ticket's. */}
              {ticketInfo && (
                <Badge
                  variant="outline"
                  className="text-[10px] font-medium px-2 py-0.5 rounded-md shrink-0 max-w-[220px] truncate"
                  title={`Opened from ticket: ${ticketInfo.subject}`}
                >
                  Ticket: {ticketInfo.subject}
                </Badge>
              )}
              {(deal.stageLabel || deal.stage) && (
                <Badge className="text-[10px] font-medium px-2 py-0.5 rounded-md shrink-0 bg-qbs-navy text-white hover:bg-qbs-navy">
                  {deal.stageLabel || deal.stage}
                </Badge>
              )}
              {(deal.hsObjectId || deal.id) && (
                <span className="hidden sm:inline font-mono text-[11px] text-muted-foreground shrink-0">
                  #{deal.hsObjectId || deal.id}
                </span>
              )}
            </div>
            {deal.amount && (
              <div className="text-right shrink-0">
                <div className="eyebrow leading-none">Deal Value</div>
                <div className="text-base font-bold text-qbs-navy tabular-nums leading-tight">
                  ${deal.amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>
            )}
          </div>
          <div className="flex items-center flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground mt-1.5">
            <div className="flex items-center gap-1.5">
              <Building2 className="h-3 w-3" />
              <span>{company?.name || "No company"}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <UserCircle className="h-3 w-3" />
              <span>{dealOwner ? `${dealOwner.firstName} ${dealOwner.lastName}` : "No owner"}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <User className="h-3 w-3" />
              <span>{contacts[0] ? `${contacts[0].firstName} ${contacts[0].lastName}` : "No contact"}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Package className="h-3 w-3" />
              <span>
                {quotedItems.length} item{quotedItems.length !== 1 ? "s" : ""}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Permission Banner */}
      {!userPermissions.can_edit && userPermissions.reason !== "loading" && (
        <div
          className="mx-4 mt-3 px-3 py-2 rounded-lg text-xs flex items-center gap-2"
          style={{ background: "var(--qbs-warning-bg)", color: "var(--qbs-gold-700)" }}
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {userPermissions.can_view
            ? "You have view-only access. Document editing and downloads are restricted at this stage."
            : "Access to this deal is restricted. Contact your administrator for access."}
        </div>
      )}

      <Tabs value={effectiveTab} onValueChange={setSelectedTab} className="w-full">
        <div className="flex items-start gap-0">
          {/* Collapsible nav rail (replaces the tab strip) */}
          <aside
            className={`group/rail sticky top-[52px] self-start h-[calc(100vh-52px)] shrink-0 border-r border-border bg-card overflow-hidden flex flex-col transition-[width] duration-200 ease-out ${navExpanded ? "w-[248px]" : "w-[62px] hover:w-[248px]"}`}
          >
            {/* Rail top: pin toggle + search */}
            <div className="flex items-center gap-2 h-[46px] px-[15px] border-b border-border">
              <button
                type="button"
                onClick={() => setNavExpanded((v) => !v)}
                className="h-8 w-8 -ml-1 flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground shrink-0"
                title={navExpanded ? "Collapse navigation" : "Pin navigation open"}
                aria-label="Toggle navigation"
              >
                {navExpanded ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeftOpen className="h-4 w-4" />}
              </button>
              <div
                className={`relative flex-1 transition-opacity duration-150 ${navExpanded ? "opacity-100" : "opacity-0 group-hover/rail:opacity-100"}`}
              >
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <input
                  value={navSearch}
                  onChange={(e) => setNavSearch(e.target.value)}
                  placeholder="Search documents"
                  className="w-full h-8 pl-7 pr-2 rounded-md border border-input bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring/30"
                />
              </div>
            </div>

            {/* Radix requires every TabsTrigger to live inside a TabsList (it mounts the
                RovingFocusGroup). Pin + search stay ABOVE this so arrow-key roving focus
                does not capture their inputs. The list is restyled into a vertical rail. */}
            <TabsList className="!flex !flex-col flex-1 min-h-0 !h-auto !w-full !items-stretch !justify-start !gap-0 !rounded-none !bg-transparent !p-0 !shadow-none">
              <div className="py-2 overflow-y-auto flex-1 min-h-0 w-full">
                {navGroups.map((group) => {
                  const items = group.codes
                    .filter((code) => isFormEnabled(code))
                    .map((code) => docByCode(code))
                    .filter((d): d is { code: string; name: string; icon: typeof FileText } => !!d)
                    .filter((d) => matchesNavSearch(d.name));
                  if (items.length === 0) return null;
                  return (
                    <div key={group.label} className="mb-1.5">
                      <div
                        className={`eyebrow px-4 h-5 flex items-center whitespace-nowrap overflow-hidden transition-opacity duration-150 ${navExpanded ? "opacity-100" : "opacity-0 group-hover/rail:opacity-100"}`}
                      >
                        {group.label}
                      </div>
                      {items.map((doc) => {
                        const Icon = doc.icon;
                        const status = getDocStatus(doc.code);
                        return (
                          <TabsTrigger
                            key={doc.code}
                            value={doc.code}
                            className="group/item relative w-full justify-start rounded-none px-[19px] py-2 h-auto text-xs text-muted-foreground hover:text-foreground hover:bg-muted/60 data-[state=active]:bg-qbs-navy/[0.06] data-[state=active]:text-qbs-navy data-[state=active]:font-semibold data-[state=active]:shadow-none transition-colors"
                          >
                            <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-qbs-gold-500 opacity-0 group-data-[state=active]/item:opacity-100" />
                            <Icon className="h-[18px] w-[18px] shrink-0" />
                            <span
                              className={`ml-3 whitespace-nowrap transition-opacity duration-150 ${navExpanded ? "opacity-100" : "opacity-0 group-hover/rail:opacity-100"}`}
                            >
                              {doc.name}
                            </span>
                            {doc.code === "installation" && installUnitCount > 0 && (
                              <Badge
                                variant="outline"
                                className={`ml-1.5 text-[10px] px-1 py-0 transition-opacity duration-150 ${navExpanded ? "opacity-100" : "opacity-0 group-hover/rail:opacity-100"}`}
                              >
                                {installUnitCount}
                              </Badge>
                            )}
                            <span
                              className={`ml-auto h-1.5 w-1.5 rounded-full shrink-0 ${statusDotClass(status)} transition-opacity duration-150 ${navExpanded ? "opacity-100" : "opacity-0 group-hover/rail:opacity-100"}`}
                            />
                          </TabsTrigger>
                        );
                      })}
                    </div>
                  );
                })}

                {/* Custom documents */}
                {customDocuments.filter((c) => matchesNavSearch(c.name)).length > 0 && (
                  <div className="mb-1.5">
                    <div
                      className={`eyebrow px-4 h-5 flex items-center whitespace-nowrap overflow-hidden transition-opacity duration-150 ${navExpanded ? "opacity-100" : "opacity-0 group-hover/rail:opacity-100"}`}
                    >
                      Custom
                    </div>
                    {customDocuments
                      .filter((c) => matchesNavSearch(c.name))
                      .map((customDoc) => (
                        <TabsTrigger
                          key={customDoc.code}
                          value={customDoc.code}
                          className="group/item relative w-full justify-start rounded-none px-[19px] py-2 h-auto text-xs text-muted-foreground hover:text-foreground hover:bg-muted/60 data-[state=active]:bg-qbs-navy/[0.06] data-[state=active]:text-qbs-navy data-[state=active]:font-semibold data-[state=active]:shadow-none transition-colors"
                        >
                          <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-qbs-gold-500 opacity-0 group-data-[state=active]/item:opacity-100" />
                          <DynamicIcon name={customDoc.icon} className="h-[18px] w-[18px] shrink-0" />
                          <span
                            className={`ml-3 whitespace-nowrap transition-opacity duration-150 ${navExpanded ? "opacity-100" : "opacity-0 group-hover/rail:opacity-100"}`}
                          >
                            {customDoc.name}
                          </span>
                          <span
                            className={`ml-auto h-1.5 w-1.5 rounded-full shrink-0 ${statusDotClass(getDocStatus(customDoc.code))} transition-opacity duration-150 ${navExpanded ? "opacity-100" : "opacity-0 group-hover/rail:opacity-100"}`}
                          />
                        </TabsTrigger>
                      ))}
                  </div>
                )}
              </div>

              {/* Pinned Document Packet footer - now a normal flex child INSIDE the TabsList
                (no longer absolutely positioned) so its trigger stays in the RovingFocusGroup.
                mt-auto pins it to the bottom of the flex column. */}
              {isFormEnabled("document_packet") && (
                <div className="mt-auto shrink-0 w-full h-[52px] border-t border-border bg-card flex items-center">
                  <TabsTrigger
                    value="document_packet"
                    className="group/item relative w-full justify-start rounded-none px-[19px] py-2.5 h-auto text-xs text-qbs-gold-700 hover:bg-qbs-gold-100/60 data-[state=active]:bg-qbs-gold-100 data-[state=active]:text-qbs-gold-700 data-[state=active]:font-semibold data-[state=active]:shadow-none transition-colors"
                  >
                    <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-qbs-gold-500 opacity-0 group-data-[state=active]/item:opacity-100" />
                    <Package className="h-[18px] w-[18px] shrink-0" />
                    <span
                      className={`ml-3 whitespace-nowrap font-medium transition-opacity duration-150 ${navExpanded ? "opacity-100" : "opacity-0 group-hover/rail:opacity-100"}`}
                    >
                      Document Packet
                    </span>
                  </TabsTrigger>
                </div>
              )}
            </TabsList>
          </aside>

          {/* Content area */}
          <div className="flex-1 min-w-0 px-4 py-4">
            {/* Nothing renders for portals without branch offices. Kept inside
                the document workspace so it remains visible in HubSpot's
                narrow iframe instead of being squeezed out of deal metadata. */}
            <div className={dealerLocations.length > 0 ? "mb-4" : undefined}>
              <BranchSelector
                locations={dealerLocations}
                resolved={resolvedBranch}
                active={activeBranch}
                override={branchOverride}
                onOverrideChange={handleBranchOverrideChange}
                disabled={!userPermissions.can_edit}
              />
            </div>
            {/* Quote Tab Content */}
            <TabsContent value="quote" className="mt-0">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold tracking-tight">{docLabel("quote")} Builder</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Configure pricing, equipment, and lease options
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
                  <div className="space-y-4 min-w-0">
                    <QuoteForm
                      standardTerms={dealerInfo?.termsAndConditions}
                      deal={deal}
                      company={crmCompany}
                      contacts={contacts}
                      lineItems={lineItems}
                      dealOwner={dealOwner}
                      onFormChange={handleFormChange}
                      portalId={portalId || undefined}
                      savedConfig={formData || savedConfig || undefined}
                      replacement={quoteReplacement}
                      patch={quotePatch}
                      formCustomization={dealerSettings.form_customization?.quote}
                      defaultTerms={dealerSettings.default_terms}
                      documentLabel={docLabel("quote")}
                      primaryLender={dealerSettings.primary_lender}
                      equipmentLocationDefault={equipmentLocationDefault}
                      branchOverrideCode={branchOverride}
                    />

                    {/* Additional Costs + commission summary — a second view of the
                        shared commission state (DocumentHub commissionFormData).
                        Internal only; never printed on the customer quote PDF. */}
                    {commissionFormData && quoteCommissionTotals && (
                      <QuoteAdditionalCosts
                        commissionData={commissionFormData}
                        totals={quoteCommissionTotals}
                        onCostChange={handleQuoteCostChange}
                      />
                    )}

                    {/* Quote number, versions & actions */}
                    <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="eyebrow text-muted-foreground">{docLabel("quote")} #</span>
                          <span className="text-sm font-bold text-primary bg-primary/5 px-2 py-0.5 rounded truncate">
                            {currentQuoteNumber || formData?.quoteNumber || "—"}
                          </span>
                        </div>
                        {quoteVersions.length > 0 && (
                          <Badge variant="secondary" className="text-[10px] shrink-0">
                            {quoteVersions.length} version{quoteVersions.length !== 1 ? "s" : ""}
                          </Badge>
                        )}
                      </div>

                      {quoteVersions.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {quoteVersions.map((v) => (
                            <div key={v.id} className="relative group inline-flex">
                              <Button
                                variant={v.id === currentVersionId ? "default" : "outline"}
                                size="sm"
                                className={`text-xs h-7 transition-all pr-6 ${v.id === currentVersionId ? "shadow-sm" : "hover:border-primary/50"}`}
                                onClick={() => restoreQuoteVersion(v.id)}
                                disabled={v.id === currentVersionId}
                                title={`Created: ${new Date(v.created_at).toLocaleString()}`}
                              >
                                {v.quote_number}
                                <span className="ml-1 opacity-50 text-[10px]">
                                  {new Date(v.created_at).toLocaleDateString()}
                                </span>
                              </Button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteQuoteVersion(v.id, v.quote_number);
                                }}
                                className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-destructive text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity text-[8px] hover:bg-destructive/80"
                                title={`Delete ${v.quote_number}`}
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground italic">
                          A new quote number will be assigned when you Generate PDF.
                        </p>
                      )}

                      {/* Actions */}
                      <div className="flex items-center gap-2 pt-3 border-t border-border/60">
                        <Button variant="default" size="sm" onClick={handleSave} disabled={saving} className="gap-2">
                          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                          {saving ? "Saving..." : "Save"}
                        </Button>
                        <div className="ml-auto flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-xs"
                            onClick={() => setShowTemplateDialog(true)}
                          >
                            <FolderOpen className="h-3.5 w-3.5 mr-1" />
                            Load template
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-xs"
                            onClick={() => {
                              setTemplateName("");
                              setTemplateShared(true);
                              setShowSaveTemplateDialog(true);
                            }}
                          >
                            <BookTemplate className="h-3.5 w-3.5 mr-1" />
                            Save as template
                          </Button>
                        </div>
                      </div>
                    </div>

                    {/* Save Template Dialog */}
                    {showSaveTemplateDialog && (
                      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
                        <div className="bg-white rounded-xl shadow-2xl p-6 w-96 space-y-4 border animate-in fade-in zoom-in-95 duration-200">
                          <h3 className="text-sm font-semibold">Save as Quote Template</h3>
                          <p className="text-xs text-muted-foreground">
                            Saves the current line items, pricing, markups, accessories, relationships, and lease
                            settings. Customer-specific info (name, address, contact) is excluded.
                          </p>
                          <div>
                            <Label className="text-xs">Template Name</Label>
                            <Input
                              value={templateName}
                              onChange={(e) => setTemplateName(e.target.value)}
                              placeholder="e.g., Canon C5560i + Tray + Finisher"
                              className="h-8 text-sm"
                            />
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              id="templateShared"
                              checked={templateShared}
                              onChange={(e) => setTemplateShared(e.target.checked)}
                            />
                            <Label htmlFor="templateShared" className="text-xs">
                              Share with all reps
                            </Label>
                          </div>
                          <div className="flex gap-2 justify-end">
                            <Button variant="outline" size="sm" onClick={() => setShowSaveTemplateDialog(false)}>
                              Cancel
                            </Button>
                            <Button size="sm" onClick={saveQuoteTemplate} disabled={!templateName.trim()}>
                              Save Template
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Load Template Dialog */}
                    {showTemplateDialog && (
                      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
                        <div className="bg-white rounded-xl shadow-2xl p-6 w-[500px] max-h-[70vh] flex flex-col border animate-in fade-in zoom-in-95 duration-200">
                          <h3 className="text-sm font-semibold mb-3">Load Quote Template</h3>
                          <p className="text-xs text-muted-foreground mb-3">
                            Select a template to pre-fill line items, pricing, and configuration. Your customer info
                            will be preserved.
                          </p>
                          <div className="overflow-y-auto flex-1 space-y-2">
                            {quoteTemplates.length === 0 && (
                              <p className="text-sm text-muted-foreground text-center py-8">
                                No templates saved yet. Use "Save as Template" to create one.
                              </p>
                            )}
                            {quoteTemplates.map((t) => (
                              <div key={t.id} className="flex items-center gap-2 p-2 border rounded hover:bg-muted/50">
                                <div className="flex-1">
                                  <p className="text-sm font-medium">{t.name}</p>
                                  <p className="text-xs text-muted-foreground">
                                    {t.shared ? "Shared" : "Personal"} · by {t.created_by_name || "Unknown"} ·{" "}
                                    {new Date(t.created_at).toLocaleDateString()}
                                  </p>
                                </div>
                                <Button size="sm" className="text-xs" onClick={() => loadQuoteTemplate(t.id)}>
                                  Load
                                </Button>
                                {(t.created_by === userId || !t.created_by) && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-xs text-destructive"
                                    onClick={() => deleteQuoteTemplate(t.id)}
                                  >
                                    Delete
                                  </Button>
                                )}
                              </div>
                            ))}
                          </div>
                          <div className="flex justify-end pt-3 border-t mt-3">
                            <Button variant="outline" size="sm" onClick={() => setShowTemplateDialog(false)}>
                              Close
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                  <SummaryRail
                    title={`${docLabel("quote")} summary`}
                    metrics={(() => {
                      const m: SummaryMetric[] = [];
                      if (formData) {
                        const equip = formData.lineItems.reduce((s, i) => s + (i.price || 0) * (i.quantity || 0), 0);
                        m.push({
                          label: "Equipment total",
                          value: `$${equip.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                          emphasis: true,
                        });
                        (formData.selectedTerms || []).forEach((t) => {
                          const pay = (formData.paymentOverrides?.[t] ?? formData.calculatedPayments?.[t]) || 0;
                          if (pay > 0) m.push({ label: `${t} mo lease`, value: `$${pay.toLocaleString()}/mo` });
                        });
                      }
                      return m;
                    })()}
                    onGenerate={handleGeneratePDF}
                    generating={generating || previewRendering}
                    canGenerate={userPermissions.can_generate}
                    generateLabel="Generate PDF"
                    onPreview={handlePreview}
                    autosave={saving ? "saving" : saveState("quote")}
                  />
                </div>
              </div>
            </TabsContent>

            {/* Installation Tab Content */}
            <TabsContent value="installation" className="mt-0">
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold tracking-tight">Installation Document</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Create an installation document for each hardware item
                  </p>
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
                  <div className="space-y-4 min-w-0">
                    <InstallationForm
                      company={company}
                      dealOwner={dealOwner}
                      meterMethods={dealerSettings.meter_methods || []}
                      ccaValue={dealerSettings.cca_value || ""}
                      portalId={portalId || ""}
                      onFormChange={handleInstallationFormChange}
                      sheets={installationSheets}
                      initialUnitId={installationFormData?.selectedLineItemId}
                      labeledContacts={documentContacts}
                      items={itemsForInstallation}
                      defaultMeterMethod={
                        serviceAgreementFormData?.meterMethod ||
                        documentItems.find((li) => li.meterMethod)?.meterMethod ||
                        ""
                      }
                    />
                    {installationFormData?.selectedLineItemId && (
                      <div className="flex pt-3 border-t">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleInstallationSave}
                          disabled={installationSaving}
                        >
                          {installationSaving ? (
                            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          ) : (
                            <Save className="h-4 w-4 mr-2" />
                          )}
                          {installationSaving ? "Saving..." : "Save"}
                        </Button>
                      </div>
                    )}
                  </div>
                  <SummaryRail
                    title="Installation summary"
                    metrics={[{ label: "Units to install", value: installUnitCount, emphasis: true }]}
                    onGenerate={handleInstallationGeneratePDF}
                    generating={installationGenerating}
                    canGenerate={userPermissions.can_generate && !!installationFormData?.selectedLineItemId}
                    generateHint={
                      userPermissions.can_generate && !installationFormData?.selectedLineItemId
                        ? "Select a unit to generate its installation sheet."
                        : undefined
                    }
                    generateLabel="Generate PDF"
                    onPreview={handleInstallationPreview}
                    autosave={installationFormData ? saveState("installation", installationFormData.selectedLineItemId) : "idle"}
                  />
                </div>
              </div>
            </TabsContent>

            {/* Service Agreement Tab Content */}
            <TabsContent value="service_agreement" className="mt-0">
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold tracking-tight">Service Agreement</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Create a service agreement with maintenance terms and rates
                  </p>
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
                  <div className="space-y-4 min-w-0">
                    <ServiceAgreementForm
                      standardTerms={documentTerms.service_agreement}
                      formData={
                        serviceAgreementFormData || blankAgreement
                      }
                      onChange={handleServiceAgreementFormChange}
                      company={company}
                      lineItems={quotedItems}
                      dealerSettings={dealerSettings}
                      isNew={!hasSavedAgreement}
                      labeledContacts={documentContacts}
                      quoteFormData={agreementQuote}
                      installationConfigs={installationSheets}
                      equipmentLocationDefault={equipmentLocationDefault}
                    />
                    <div className="flex pt-3 border-t">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleServiceAgreementSave}
                        disabled={serviceAgreementSaving}
                      >
                        {serviceAgreementSaving ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4 mr-2" />
                        )}
                        {serviceAgreementSaving ? "Saving..." : "Save"}
                      </Button>
                    </div>
                  </div>
                  <SummaryRail
                    title="Service agreement summary"
                    onGenerate={handleServiceAgreementGeneratePDF}
                    generating={serviceAgreementGenerating}
                    canGenerate={userPermissions.can_generate}
                    generateLabel="Generate PDF"
                    onPreview={handleServiceAgreementPreview}
                    autosave={saveState("service_agreement")}
                  />
                </div>
              </div>
            </TabsContent>

            {/* FMV Lease Tab Content */}
            <TabsContent value="fmv_lease" className="mt-0">
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold tracking-tight">FMV Lease Agreement</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">Create a fair market value lease agreement</p>
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
                  <div className="space-y-4 min-w-0">
                    <FMVLeaseForm
                      standardTerms={documentTerms.fmv_lease}
                      formData={
                        fmvLeaseFormData || (emptyLease() as FMVLeaseFormData)
                      }
                      onChange={handleFMVLeaseFormChange}
                      company={company}
                      lineItems={documentItems}
                      serviceAgreementFormData={serviceAgreementFormData}
                      quoteFormData={quoteForDocuments}
                    />
                    <div className="flex pt-3 border-t">
                      <Button variant="outline" size="sm" onClick={handleFMVLeaseSave} disabled={fmvLeaseSaving}>
                        {fmvLeaseSaving ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4 mr-2" />
                        )}
                        {fmvLeaseSaving ? "Saving..." : "Save"}
                      </Button>
                    </div>
                  </div>
                  <SummaryRail
                    title="FMV lease summary"
                    metrics={[
                      {
                        label: "Monthly payment",
                        value: fmvLeaseFormData?.paymentAmount ? formatMoney(fmvLeaseFormData.paymentAmount) : "-",
                        emphasis: true,
                      },
                    ]}
                    onGenerate={handleFMVLeaseGeneratePDF}
                    generating={fmvLeaseGenerating}
                    canGenerate={userPermissions.can_generate}
                    generateLabel="Generate PDF"
                    onPreview={handleFMVLeasePreview}
                    autosave={saveState("fmv_lease")}
                  />
                </div>
              </div>
            </TabsContent>

            {/* Lease Funding Tab Content */}
            <TabsContent value="lease_funding" className="mt-0">
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold tracking-tight">Lease Funding Document</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Create a lease funding document for each hardware item
                  </p>
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
                  <div className="space-y-4 min-w-0">
                    <LeaseFundingForm
                      company={company}
                      lineItems={documentItems}
                      dealOwner={dealOwner}
                      fmvLeaseFormData={currentLease}
                      portalId={portalId || undefined}
                      onFormChange={handleLeaseFundingFormChange}
                      sheets={leaseFundingSheets}
                      initialUnitId={leaseFundingFormData?.selectedLineItemId}
                    />
                    <div className="flex pt-3 border-t">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleLeaseFundingSave}
                        disabled={leaseFundingSaving}
                      >
                        {leaseFundingSaving ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4 mr-2" />
                        )}
                        {leaseFundingSaving ? "Saving..." : "Save"}
                      </Button>
                    </div>
                  </div>
                  <SummaryRail
                    title="Lease funding summary"
                    metrics={[
                      {
                        label: "Monthly payment",
                        value: leaseFundingFormData?.monthlyPayment ? formatMoney(leaseFundingFormData.monthlyPayment) : "-",
                        emphasis: true,
                      },
                    ]}
                    onGenerate={handleLeaseFundingGeneratePDF}
                    generating={leaseFundingGenerating}
                    canGenerate={userPermissions.can_generate}
                    generateLabel="Generate PDF"
                    onPreview={handleLeaseFundingPreview}
                    autosave={leaseFundingFormData ? saveState("lease_funding", leaseFundingFormData.selectedLineItemId) : "idle"}
                  />
                </div>
              </div>
            </TabsContent>

            {/* Letter of Intent Tab Content */}
            <TabsContent value="loi" className="mt-0">
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold tracking-tight">Letter of Intent</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">Create a letter of intent for the deal</p>
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
                  <div className="space-y-4 min-w-0">
                    <LoiForm
                      company={company}
                      dealOwner={dealOwner}
                      fmvLeaseFormData={currentLease}
                      labeledContacts={documentContacts}
                      portalId={portalId || undefined}
                      onFormChange={handleLoiFormChange}
                      savedConfig={loiFormData || undefined}
                    />
                    <div className="flex pt-3 border-t">
                      <Button variant="outline" size="sm" onClick={handleLoiSave} disabled={loiSaving}>
                        {loiSaving ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4 mr-2" />
                        )}
                        {loiSaving ? "Saving..." : "Save"}
                      </Button>
                    </div>
                  </div>
                  <SummaryRail
                    title="Letter of intent summary"
                    onGenerate={handleLoiGeneratePDF}
                    generating={loiGenerating}
                    canGenerate={userPermissions.can_generate}
                    generateLabel="Generate PDF"
                    onPreview={handleLoiPreview}
                    autosave={saveState("loi")}
                  />
                </div>
              </div>
            </TabsContent>

            {/* Lease Return Tab Content */}
            <TabsContent value="lease_return" className="mt-0">
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold tracking-tight">Lease Return Letter</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Create a lease return letter for equipment being returned to the leasing company
                  </p>
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
                  <div className="space-y-4 min-w-0">
                    <LeaseReturnForm
                      deal={deal}
                      company={company}
                      dealOwner={dealOwner}
                      quoteFormData={
                        formData
                          ? {
                              paymentAmount: formData.paymentAmount,
                              paymentsRemaining: formData.paymentsRemaining,
                              earlyTerminationFee: formData.earlyTerminationFee,
                              returnShipping: formData.returnShipping,
                            }
                          : null
                      }
                      fmvLeaseFormData={
                        fmvLeaseFormData
                          ? {
                              companyLegalName: fmvLeaseFormData.companyLegalName,
                            }
                          : null
                      }
                      portalId={portalId || undefined}
                      onFormChange={handleLeaseReturnFormChange}
                      savedConfig={leaseReturnFormData}
                    />
                    <div className="flex pt-3 border-t">
                      <Button variant="outline" size="sm" onClick={handleLeaseReturnSave} disabled={leaseReturnSaving}>
                        {leaseReturnSaving ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4 mr-2" />
                        )}
                        {leaseReturnSaving ? "Saving..." : "Save"}
                      </Button>
                    </div>
                  </div>
                  <SummaryRail
                    title="Lease return summary"
                    onGenerate={handleLeaseReturnGeneratePDF}
                    generating={leaseReturnGenerating}
                    canGenerate={userPermissions.can_generate}
                    generateLabel="Generate PDF"
                    onPreview={handleLeaseReturnPreview}
                    autosave={saveState("lease_return")}
                  />
                </div>
              </div>
            </TabsContent>

            {/* Interterritorial Tab Content */}
            <TabsContent value="interterritorial" className="mt-0">
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold tracking-tight">Interterritorial Agreement</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Coordinate service between home and servicing dealers
                  </p>
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
                  <div className="space-y-4 min-w-0">
                    <InterterritorialForm
                      standardTerms={documentTerms.interterritorial}
                      formData={
                        interterritorialFormData || {
                          requestedInstallDate: null,
                          originatingName: "",
                          originatingBillTo: "",
                          originatingPhone: "",
                          originatingAttn: "",
                          originatingEmail: "",
                          originatingCca: "",
                          installingName: "",
                          installingAddress: "",
                          installingPhone: "",
                          installingAttn: "",
                          installingEmail: "",
                          installingCca: "",
                          installingDealerNumber: "",
                          customerName: "",
                          customerAddress: "",
                          customerPhone: "",
                          customerAttn: "",
                          customerEmail: "",
                          customerFax: "",
                          equipmentItems: [],
                          serviceBaseCharge: "",
                          serviceIncludes: "",
                          serviceOverageBW: "",
                          serviceOverageColor: "",
                          serviceFrequency: "Monthly",
                          serviceBillTo: "Originating Dealer",
                          removalEquipment: [],
                        }
                      }
                      onChange={handleInterterritorialFormChange}
                      dealerInfo={dealerInfo}
                      dealerSettings={dealerSettings}
                      dealOwner={dealOwner}
                      company={company}
                      customerContact={documentContacts.shippingContact}
                      lineItems={documentItems}
                      fmvLeaseFormData={currentLease}
                      serviceAgreementFormData={currentAgreement}
                      quoteFormData={quoteForDocuments}
                      canEditCost={userPermissions.is_admin}
                    />
                    <div className="flex pt-3 border-t">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleInterterritorialSave}
                        disabled={interterritorialSaving}
                      >
                        {interterritorialSaving ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4 mr-2" />
                        )}
                        {interterritorialSaving ? "Saving..." : "Save"}
                      </Button>
                    </div>
                  </div>
                  <SummaryRail
                    title="Interterritorial summary"
                    onGenerate={handleInterterritorialGeneratePDF}
                    generating={interterritorialGenerating}
                    canGenerate={userPermissions.can_generate}
                    generateLabel="Generate PDF"
                    onPreview={handleInterterritorialPreview}
                    autosave={saveState("interterritorial")}
                  />
                </div>
              </div>
            </TabsContent>

            {/* New Customer Tab Content */}
            <TabsContent value="new_customer" className="mt-0">
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold tracking-tight">New Customer Application</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Create a new customer application form for credit/account setup
                  </p>
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
                  <div className="space-y-4 min-w-0">
                    <NewCustomerForm
                      standardTerms={documentTerms.new_customer}
                      formData={
                        newCustomerFormData || {
                          companyName: "",
                          tradeName: "",
                          businessDescription: "",
                          taxId: "",
                          taxIdState: "",
                          yearEstablished: "",
                          yearsOwned: "",
                          creditRequested: "",
                          businessType: "",
                          hqAddress: "",
                          hqAddress2: "",
                          hqCity: "",
                          hqState: "",
                          hqZip: "",
                          hqPhone: "",
                          hqFax: "",
                          hqEmail: "",
                          branchSameAsHq: false,
                          branchAddress: "",
                          branchAddress2: "",
                          branchCity: "",
                          branchState: "",
                          branchZip: "",
                          branchPhone: "",
                          branchFax: "",
                          branchEmail: "",
                          billingSameAsHq: false,
                          billingSameAsBranch: false,
                          billingAddress: "",
                          billingAddress2: "",
                          billingCity: "",
                          billingState: "",
                          billingZip: "",
                          billingPhone: "",
                          billingFax: "",
                          billingEmail: "",
                          principalName: "",
                          principalTitle: "",
                          principalPhone: "",
                          principalEmail: "",
                          equipmentContactName: "",
                          equipmentContactTitle: "",
                          equipmentContactPhone: "",
                          equipmentContactEmail: "",
                          apContactName: "",
                          apContactTitle: "",
                          apContactPhone: "",
                          apContactEmail: "",
                          interestOfficeMachines: false,
                          interestFurniture: false,
                          interestSupplies: false,
                          interestOther: "",
                          bankReferences: [],
                          businessReferences: [],
                          invoiceDelivery: "email",
                          invoiceEmail: "",
                          invoiceSecondaryEmail: "",
                          paymentMethod: "",
                        }
                      }
                      onChange={handleNewCustomerFormChange}
                      company={company}
                      labeledContacts={documentContacts}
                      savedConfig={null}
                      onClearAll={handleNewCustomerClearAll}
                    />
                    <div className="flex pt-3 border-t">
                      <Button variant="outline" size="sm" onClick={handleNewCustomerSave} disabled={newCustomerSaving}>
                        {newCustomerSaving ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4 mr-2" />
                        )}
                        {newCustomerSaving ? "Saving..." : "Save"}
                      </Button>
                    </div>
                  </div>
                  <SummaryRail
                    title="New customer summary"
                    onGenerate={handleNewCustomerGeneratePDF}
                    generating={newCustomerGenerating}
                    canGenerate={userPermissions.can_generate}
                    generateLabel="Generate PDF"
                    onPreview={handleNewCustomerPreview}
                    autosave={saveState("new_customer")}
                  />
                </div>
              </div>
            </TabsContent>

            {/* Relocation Tab Content */}
            <TabsContent value="relocation" className="mt-0">
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold tracking-tight">Relocation Request</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">Request equipment relocation to a new location</p>
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
                  <div className="space-y-4 min-w-0">
                    <RelocationForm formData={relocationFormData} onChange={handleRelocationFormChange} />
                    <div className="flex pt-3 border-t">
                      <Button variant="outline" size="sm" onClick={handleRelocationSave} disabled={relocationSaving}>
                        {relocationSaving ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4 mr-2" />
                        )}
                        {relocationSaving ? "Saving..." : "Save"}
                      </Button>
                    </div>
                  </div>
                  <SummaryRail
                    title="Relocation summary"
                    onGenerate={handleRelocationGeneratePDF}
                    generating={relocationGenerating}
                    canGenerate={userPermissions.can_generate}
                    generateLabel="Generate PDF"
                    onPreview={handleRelocationPreview}
                    autosave={saveState("relocation")}
                  />
                </div>
              </div>
            </TabsContent>

            {/* Removal Tab Content */}
            <TabsContent value="equipment_removal" className="mt-0">
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold tracking-tight">Equipment Removal Receipt</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Create an equipment removal receipt for equipment being picked up
                  </p>
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
                  <div className="space-y-4 min-w-0">
                    <RemovalForm
                      company={company}
                      labeledContacts={documentContacts}
                      dealOwner={dealOwner}
                      lineItems={documentItems}
                      outgoing={outgoingEquipment}
                      onFormChange={handleRemovalFormChange}
                      savedConfig={removalFormData}
                    />
                    <div className="flex pt-3 border-t">
                      <Button variant="outline" size="sm" onClick={handleRemovalSave} disabled={removalSaving}>
                        {removalSaving ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4 mr-2" />
                        )}
                        {removalSaving ? "Saving..." : "Save"}
                      </Button>
                    </div>
                  </div>
                  <SummaryRail
                    title="Equipment removal summary"
                    onGenerate={handleRemovalGeneratePDF}
                    generating={removalGenerating}
                    canGenerate={userPermissions.can_generate}
                    generateLabel="Generate PDF"
                    onPreview={handleRemovalPreview}
                    autosave={saveState("removal")}
                  />
                </div>
              </div>
            </TabsContent>

            {/* Commission Tab Content */}
            <TabsContent value="commission" className="mt-0">
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold tracking-tight">Commission Worksheet</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">Calculate sales commissions for this deal</p>
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
                  <div className="space-y-4 min-w-0">
                    <CommissionForm
                      deal={deal}
                      company={company}
                      contacts={contacts}
                      lineItems={lineItems}
                      dealOwner={dealOwner}
                      portalId={portalId}
                      onFormChange={handleCommissionFormChange}
                      // Hydrate from the live shared commission state (which the
                      // Quote-page Additional Costs section also writes) so edits
                      // made there are reflected when the Commission tab mounts —
                      // falling back to the persisted saved config.
                      savedConfig={commissionFormData}
                      quoteConfig={quoteForCommission}
                      lease={{ term: currentLease.termInMonths, payment: currentLease.paymentFrequency === "monthly" ? currentLease.paymentAmount : "" }}
                      commissionUsers={commissionUsers}
                    />
                    <div className="flex pt-3 border-t">
                      <Button variant="outline" size="sm" onClick={handleCommissionSave} disabled={commissionSaving}>
                        {commissionSaving ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4 mr-2" />
                        )}
                        {commissionSaving ? "Saving..." : "Save"}
                      </Button>
                    </div>
                  </div>
                  <SummaryRail
                    title="Commission summary"
                    metrics={[
                      {
                        label: "Commission rate",
                        value: `${commissionFormData?.commissionPercentage ?? 0}%`,
                        emphasis: true,
                      },
                    ]}
                    onGenerate={handleCommissionGeneratePDF}
                    generating={commissionGenerating}
                    canGenerate={userPermissions.can_generate}
                    generateLabel="Generate PDF"
                    onPreview={handleCommissionPreview}
                    autosave={saveState("commission")}
                  />
                </div>
              </div>
            </TabsContent>

            {/* Custom Document Tabs Content */}
            {customDocuments.map((customDoc) => (
              <TabsContent key={customDoc.code} value={customDoc.code} className="mt-0">
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2">
                      <DynamicIcon name={customDoc.icon} className="h-5 w-5" />
                      {customDoc.name}
                    </CardTitle>
                    {customDoc.description && <CardDescription>{customDoc.description}</CardDescription>}
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <CustomDocumentForm
                      document={customDoc}
                      formData={customDocFormData[customDoc.id] || {}}
                      onChange={(data) => handleCustomDocFormChange(customDoc.id, data)}
                      company={company}
                      deal={deal}
                      dealOwner={dealOwner}
                      lineItems={customDocItems}
                      labeledContacts={labeledContacts}
                      companyContacts={companyContacts || undefined}
                      properties={properties || undefined}
                    />
                    <div className="flex gap-2 pt-4 border-t">
                      <Button
                        variant="outline"
                        onClick={() => handleCustomDocSave(customDoc.id)}
                        disabled={customDocSaving[customDoc.id]}
                      >
                        {customDocSaving[customDoc.id] ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4 mr-2" />
                        )}
                        {customDocSaving[customDoc.id] ? "Saving..." : "Save"}
                      </Button>
                      <Button
                        className="flex-1"
                        onClick={() => handleCustomDocGeneratePDF(customDoc.id)}
                        disabled={customDocGenerating[customDoc.id]}
                      >
                        {customDocGenerating[customDoc.id] ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Download className="h-4 w-4 mr-2" />
                        )}
                        {customDocGenerating[customDoc.id] ? "Generating..." : "Generate PDF"}
                      </Button>
                      <Button variant="outline" onClick={() => handleCustomDocPreview(customDoc.id)}>
                        <Eye className="h-4 w-4 mr-2" />
                        Preview
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>
            ))}

            {/* Document Packet Tab Content */}
            <TabsContent value="document_packet" className="mt-0">
              <DocumentPacketForm
                portalId={portalId || ""}
                dealId={deal?.hsObjectId || ""}
                dealName={deal?.properties?.dealname || deal?.dealname || ""}
                companyName={company?.properties?.name || company?.name || ""}
              />
            </TabsContent>
          </div>
        </div>
      </Tabs>

      {/* Hidden preview for Quote PDF generation */}
      <div className="hidden">
        {formData && (
          <QuotePreview
            ref={previewRef}
            formData={formData}
            dealerInfo={
              formData?.overrideTerms
                ? ({ ...(dealerInfo || {}), termsAndConditions: formData.overrideTermsText || "" } as any)
                : documentDealerInfo || undefined
            }
            documentStyles={dealerSettings.document_styles}
            formCustomization={dealerSettings.form_customization?.quote}
            documentTerms={
              formData?.overrideTerms
                ? {
                    ...documentTerms,
                    quote_fmv: formData.overrideTermsText || "",
                    quote_dollar_buyout: formData.overrideTermsText || "",
                    quote_rental: formData.overrideTermsText || "",
                  }
                : documentTerms
            }
          />
        )}
      </div>

      {/* Hidden preview for Installation PDF generation */}
      <div className="hidden">
        {installationFormData && (
          <InstallationPreview
            ref={installationPreviewRef}
            formData={installationFormData}
            dealerInfo={
              dealerInfo
                ? {
                    companyName: dealerInfo.companyName,
                    address: dealerInfo.address,
                    phone: dealerInfo.phone,
                    website: dealerInfo.website,
                    logoUrl: dealerInfo.logoUrl,
                  }
                : undefined
            }
            removalReceiptTerms={documentTerms.installation_removal_receipt}
            deliveryAcceptanceTerms={documentTerms.installation_delivery_acceptance}
            documentStyles={dealerSettings.document_styles}
          />
        )}
      </div>

      {/* Quote Preview Dialog */}
      <Dialog
        open={showPreview}
        onOpenChange={(open) => {
          setShowPreview(open);
          if (!open) setTemplatePreviewHtml(null);
        }}
      >
        <DialogContent className="max-w-4xl max-h-[90vh] p-0">
          <DialogHeader className="p-4 pb-0">
            <DialogTitle className="flex items-center gap-2">
              {docLabel("quote")} Preview
              {templatePreviewHtml && (
                <span className="text-xs font-normal text-muted-foreground">
                  · the real rendered output — download for exact page breaks
                </span>
              )}
            </DialogTitle>
          </DialogHeader>
          {templatePreviewHtml ? (
            <div className="p-4 pt-2">
              {/*
                srcDoc, not a blob URL: Chrome will not run its PDF viewer in a
                sandboxed iframe, which is what HubSpot serves this app in.
                sandbox="" keeps the document inert -- no scripts, no forms, no
                same-origin access -- which costs nothing, as this is static
                print markup.
              */}
              <iframe
                srcDoc={templatePreviewHtml}
                sandbox=""
                title={`Rendered ${docLabel("quote").toLowerCase()}`}
                className="w-full h-[calc(90vh-120px)] border rounded bg-white"
              />
            </div>
          ) : (
          <ScrollArea className="max-h-[calc(90vh-80px)]">
            <div className="p-4 flex justify-center">
              {formData && (
                <div className="shadow-lg border">
                  <QuotePreview
                    formData={formData}
                    dealerInfo={
                      formData?.overrideTerms
                        ? ({ ...(dealerInfo || {}), termsAndConditions: formData.overrideTermsText || "" } as any)
                        : documentDealerInfo || undefined
                    }
                    documentStyles={dealerSettings.document_styles}
                    formCustomization={dealerSettings.form_customization?.quote}
                    documentTerms={
                      formData?.overrideTerms
                        ? {
                            ...documentTerms,
                            quote_fmv: formData.overrideTermsText || "",
                            quote_dollar_buyout: formData.overrideTermsText || "",
                            quote_rental: formData.overrideTermsText || "",
                          }
                        : documentTerms
                    }
                  />
                </div>
              )}
            </div>
          </ScrollArea>
          )}
        </DialogContent>
      </Dialog>

      {/* Installation Preview Dialog */}
      <Dialog open={showInstallationPreview} onOpenChange={setShowInstallationPreview}>
        <DialogContent className="max-w-4xl max-h-[90vh] p-0">
          <DialogHeader className="p-4 pb-0">
            <DialogTitle>Installation Document Preview</DialogTitle>
          </DialogHeader>
          <ScrollArea className="max-h-[calc(90vh-80px)]">
            <div className="p-4 flex justify-center">
              {installationFormData && (
                <div className="shadow-lg border">
                  <InstallationPreview
                    formData={installationFormData}
                    dealerInfo={
                      dealerInfo
                        ? {
                            companyName: dealerInfo.companyName,
                            address: dealerInfo.address,
                            phone: dealerInfo.phone,
                            website: dealerInfo.website,
                            logoUrl: dealerInfo.logoUrl,
                          }
                        : undefined
                    }
                    removalReceiptTerms={documentTerms.installation_removal_receipt}
                    deliveryAcceptanceTerms={documentTerms.installation_delivery_acceptance}
                    documentStyles={dealerSettings.document_styles}
                  />
                </div>
              )}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>

      {/* Hidden preview for Service Agreement PDF generation */}
      <div className="hidden">
        {serviceAgreementFormData && (
          <ServiceAgreementPreview
            ref={serviceAgreementPreviewRef}
            formData={serviceAgreementFormData}
            dealerInfo={
              documentDealerInfo
                ? {
                    company_name: documentDealerInfo.companyName,
                    address_line1: documentDealerInfo.address,
                    phone: documentDealerInfo.phone,
                    website: documentDealerInfo.website,
                    logo_url: documentDealerInfo.logoUrl,
                  }
                : undefined
            }
            lineItems={quotedItems}
            termsAndConditions={
              serviceAgreementFormData?.overrideTerms
                ? serviceAgreementFormData?.overrideTermsText || ""
                : documentTerms.service_agreement
            }
            documentStyles={dealerSettings.document_styles}
            installationConfigs={installationSheets}
            supplyOptions={dealerSettings.supply_options}
            supplyLabel={dealerSettings.supply_label}
            drumTonerOptions={dealerSettings.drum_toner_options}
            equipmentLocationDefault={equipmentLocationDefault}
          />
        )}
      </div>

      {/* Service Agreement Preview Dialog */}
      <Dialog open={showServiceAgreementPreview} onOpenChange={setShowServiceAgreementPreview}>
        <DialogContent className="max-w-4xl max-h-[90vh] p-0">
          <DialogHeader className="p-4 pb-0">
            <DialogTitle>Service Agreement Preview</DialogTitle>
          </DialogHeader>
          <ScrollArea className="max-h-[calc(90vh-80px)]">
            <div className="p-4 flex justify-center">
              {serviceAgreementFormData && (
                <div className="shadow-lg border">
                  <ServiceAgreementPreview
                    formData={serviceAgreementFormData}
                    dealerInfo={
                      documentDealerInfo
                        ? {
                            company_name: documentDealerInfo.companyName,
                            address_line1: documentDealerInfo.address,
                            phone: documentDealerInfo.phone,
                            website: documentDealerInfo.website,
                            logo_url: documentDealerInfo.logoUrl,
                          }
                        : undefined
                    }
                    lineItems={quotedItems}
                    termsAndConditions={
                      serviceAgreementFormData?.overrideTerms
                        ? serviceAgreementFormData?.overrideTermsText || ""
                        : documentTerms.service_agreement
                    }
                    documentStyles={dealerSettings.document_styles}
                    installationConfigs={installationSheets}
                    supplyOptions={dealerSettings.supply_options}
                    supplyLabel={dealerSettings.supply_label}
                    drumTonerOptions={dealerSettings.drum_toner_options}
                      equipmentLocationDefault={equipmentLocationDefault}
                  />
                </div>
              )}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>

      {/* Hidden preview for FMV Lease PDF generation */}
      <div className="hidden">
        {fmvLeaseFormData && (
          <FMVLeasePreview
            ref={fmvLeasePreviewRef}
            formData={fmvLeaseFormData}
            dealerInfo={
              documentDealerInfo
                ? {
                    company_name: documentDealerInfo.companyName,
                    address_line1: documentDealerInfo.address,
                    phone: documentDealerInfo.phone,
                    website: documentDealerInfo.website,
                    logo_url: documentDealerInfo.logoUrl,
                  }
                : undefined
            }
            termsAndConditions={
              fmvLeaseFormData?.overrideTerms ? fmvLeaseFormData?.overrideTermsText || "" : documentTerms.fmv_lease
            }
          />
        )}
      </div>

      {/* FMV Lease Preview Dialog */}
      <Dialog open={showFMVLeasePreview} onOpenChange={setShowFMVLeasePreview}>
        <DialogContent className="max-w-4xl max-h-[90vh] p-0">
          <DialogHeader className="p-4 pb-0">
            <DialogTitle>FMV Lease Agreement Preview</DialogTitle>
          </DialogHeader>
          <ScrollArea className="max-h-[calc(90vh-80px)]">
            <div className="p-4 flex justify-center">
              {fmvLeaseFormData && (
                <div className="shadow-lg border">
                  <FMVLeasePreview
                    formData={fmvLeaseFormData}
                    dealerInfo={
                      documentDealerInfo
                        ? {
                            company_name: documentDealerInfo.companyName,
                            address_line1: documentDealerInfo.address,
                            phone: documentDealerInfo.phone,
                            website: documentDealerInfo.website,
                            logo_url: documentDealerInfo.logoUrl,
                          }
                        : undefined
                    }
                    termsAndConditions={
                      fmvLeaseFormData?.overrideTerms
                        ? fmvLeaseFormData?.overrideTermsText || ""
                        : documentTerms.fmv_lease
                    }
                  />
                </div>
              )}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>

      {/* Hidden preview for Lease Funding PDF generation */}
      <div className="hidden">
        {leaseFundingFormData && (
          <LeaseFundingPreview
            ref={leaseFundingPreviewRef}
            formData={leaseFundingFormData}
            dealerInfo={
              dealerInfo
                ? {
                    company_name: dealerInfo.companyName,
                    address_line1: dealerInfo.address,
                    phone: dealerInfo.phone,
                    website: dealerInfo.website,
                    logo_url: dealerInfo.logoUrl,
                  }
                : undefined
            }
          />
        )}
      </div>

      {/* Lease Funding Preview Dialog */}
      <Dialog open={showLeaseFundingPreview} onOpenChange={setShowLeaseFundingPreview}>
        <DialogContent className="max-w-4xl max-h-[90vh] p-0">
          <DialogHeader className="p-4 pb-0">
            <DialogTitle>Lease Funding Document Preview</DialogTitle>
          </DialogHeader>
          <ScrollArea className="max-h-[calc(90vh-80px)]">
            <div className="p-4 flex justify-center">
              {leaseFundingFormData && (
                <div className="shadow-lg border">
                  <LeaseFundingPreview
                    formData={leaseFundingFormData}
                    dealerInfo={
                      dealerInfo
                        ? {
                            company_name: dealerInfo.companyName,
                            address_line1: dealerInfo.address,
                            phone: dealerInfo.phone,
                            website: dealerInfo.website,
                            logo_url: dealerInfo.logoUrl,
                          }
                        : undefined
                    }
                  />
                </div>
              )}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>

      {/* Hidden preview for LOI PDF generation */}
      <div className="hidden">{loiFormData && <LoiPreview ref={loiPreviewRef} formData={loiFormData} />}</div>

      {/* LOI Preview Dialog */}
      <Dialog open={showLoiPreview} onOpenChange={setShowLoiPreview}>
        <DialogContent className="max-w-4xl max-h-[90vh] p-0">
          <DialogHeader className="p-4 pb-0">
            <DialogTitle>Letter of Intent Preview</DialogTitle>
          </DialogHeader>
          <ScrollArea className="max-h-[calc(90vh-80px)]">
            <div className="p-4 flex justify-center">
              {loiFormData && (
                <div className="shadow-lg border">
                  <LoiPreview formData={loiFormData} />
                </div>
              )}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>

      {/* Hidden preview for Lease Return PDF generation */}
      <div className="hidden">
        {leaseReturnFormData && (
          <LeaseReturnPreview
            ref={leaseReturnPreviewRef}
            formData={leaseReturnFormData}
            dealerInfo={
              dealerInfo
                ? {
                    company_name: dealerInfo.companyName,
                    address_line1: dealerInfo.address,
                    phone: dealerInfo.phone,
                    website: dealerInfo.website,
                    logo_url: dealerInfo.logoUrl,
                  }
                : undefined
            }
          />
        )}
      </div>

      {/* Lease Return Preview Dialog */}
      <Dialog open={showLeaseReturnPreview} onOpenChange={setShowLeaseReturnPreview}>
        <DialogContent className="max-w-4xl max-h-[90vh] p-0">
          <DialogHeader className="p-4 pb-0">
            <DialogTitle>Lease Return Letter Preview</DialogTitle>
          </DialogHeader>
          <ScrollArea className="max-h-[calc(90vh-80px)]">
            <div className="p-4 flex justify-center">
              {leaseReturnFormData && (
                <div className="shadow-lg border">
                  <LeaseReturnPreview
                    formData={leaseReturnFormData}
                    dealerInfo={
                      dealerInfo
                        ? {
                            company_name: dealerInfo.companyName,
                            address_line1: dealerInfo.address,
                            phone: dealerInfo.phone,
                            website: dealerInfo.website,
                            logo_url: dealerInfo.logoUrl,
                          }
                        : undefined
                    }
                  />
                </div>
              )}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>

      {/* Hidden preview for Interterritorial PDF generation */}
      <div className="hidden">
        {interterritorialFormData && (
          <InterterritorialPreview
            ref={interterritorialPreviewRef}
            formData={interterritorialFormData}
            dealerInfo={
              dealerInfo
                ? {
                    companyName: dealerInfo.companyName,
                    address: dealerInfo.address,
                    phone: dealerInfo.phone,
                    website: dealerInfo.website,
                    logoUrl: dealerInfo.logoUrl,
                  }
                : undefined
            }
            termsAndConditions={
              interterritorialFormData?.overrideTerms
                ? interterritorialFormData?.overrideTermsText || ""
                : documentTerms.interterritorial
            }
          />
        )}
      </div>

      {/* Interterritorial Preview Dialog */}
      <Dialog open={showInterterritorialPreview} onOpenChange={setShowInterterritorialPreview}>
        <DialogContent className="max-w-4xl max-h-[90vh] p-0">
          <DialogHeader className="p-4 pb-0">
            <DialogTitle>Interterritorial Request Preview</DialogTitle>
          </DialogHeader>
          <ScrollArea className="max-h-[calc(90vh-80px)]">
            <div className="p-4 flex justify-center">
              {interterritorialFormData && (
                <div className="shadow-lg border">
                  <InterterritorialPreview
                    formData={interterritorialFormData}
                    dealerInfo={
                      dealerInfo
                        ? {
                            companyName: dealerInfo.companyName,
                            address: dealerInfo.address,
                            phone: dealerInfo.phone,
                            website: dealerInfo.website,
                            logoUrl: dealerInfo.logoUrl,
                          }
                        : undefined
                    }
                    termsAndConditions={
                      interterritorialFormData?.overrideTerms
                        ? interterritorialFormData?.overrideTermsText || ""
                        : documentTerms.interterritorial
                    }
                  />
                </div>
              )}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>

      {/* Hidden preview for New Customer PDF generation */}
      <div className="hidden">
        {newCustomerFormData && (
          <NewCustomerPreview
            ref={newCustomerPreviewRef}
            formData={newCustomerFormData}
            dealerInfo={
              dealerInfo
                ? {
                    companyName: dealerInfo.companyName,
                    address: dealerInfo.address,
                    phone: dealerInfo.phone,
                    logoUrl: dealerInfo.logoUrl,
                  }
                : undefined
            }
            termsAndConditions={
              newCustomerFormData?.overrideTerms
                ? newCustomerFormData?.overrideTermsText || ""
                : documentTerms.new_customer
            }
          />
        )}
      </div>

      {/* New Customer Preview Dialog */}
      <Dialog open={showNewCustomerPreview} onOpenChange={setShowNewCustomerPreview}>
        <DialogContent className="max-w-4xl max-h-[90vh] p-0">
          <DialogHeader className="p-4 pb-0">
            <DialogTitle>New Customer Application Preview</DialogTitle>
          </DialogHeader>
          <ScrollArea className="max-h-[calc(90vh-80px)]">
            <div className="p-4 flex justify-center">
              {newCustomerFormData && (
                <div className="shadow-lg border">
                  <NewCustomerPreview
                    formData={newCustomerFormData}
                    dealerInfo={
                      dealerInfo
                        ? {
                            companyName: dealerInfo.companyName,
                            address: dealerInfo.address,
                            phone: dealerInfo.phone,
                            logoUrl: dealerInfo.logoUrl,
                          }
                        : undefined
                    }
                    termsAndConditions={
                      newCustomerFormData?.overrideTerms
                        ? newCustomerFormData?.overrideTermsText || ""
                        : documentTerms.new_customer
                    }
                  />
                </div>
              )}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>

      {/* Hidden preview for Relocation PDF generation */}
      <div className="hidden">
        {relocationFormData && (
          <RelocationPreview
            ref={relocationPreviewRef}
            formData={relocationFormData}
            dealerInfo={
              dealerInfo
                ? {
                    name: dealerInfo.companyName,
                    address: dealerInfo.address.split(",")[0] || "",
                    city: dealerInfo.address.split(",").slice(1).join(",").trim(),
                    state: "",
                    zip: "",
                    phone: dealerInfo.phone,
                    website: dealerInfo.website,
                    logoUrl: dealerInfo.logoUrl,
                  }
                : undefined
            }
          />
        )}
      </div>

      {/* Relocation Preview Dialog */}
      <Dialog open={showRelocationPreview} onOpenChange={setShowRelocationPreview}>
        <DialogContent className="max-w-4xl max-h-[90vh] p-0">
          <DialogHeader className="p-4 pb-0">
            <DialogTitle>Relocation Request Preview</DialogTitle>
          </DialogHeader>
          <ScrollArea className="max-h-[calc(90vh-80px)]">
            <div className="p-4 flex justify-center">
              {relocationFormData && (
                <div className="shadow-lg border">
                  <RelocationPreview
                    formData={relocationFormData}
                    dealerInfo={
                      dealerInfo
                        ? {
                            name: dealerInfo.companyName,
                            address: dealerInfo.address.split(",")[0] || "",
                            city: dealerInfo.address.split(",").slice(1).join(",").trim(),
                            state: "",
                            zip: "",
                            phone: dealerInfo.phone,
                            website: dealerInfo.website,
                            logoUrl: dealerInfo.logoUrl,
                          }
                        : undefined
                    }
                  />
                </div>
              )}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>

      {/* Hidden preview for Removal PDF generation */}
      <div className="hidden">
        {removalFormData && (
          <RemovalPreview
            ref={removalPreviewRef}
            formData={removalFormData}
            dealerInfo={
              dealerInfo
                ? {
                    company_name: dealerInfo.companyName,
                    address_line1: dealerInfo.address,
                    phone: dealerInfo.phone,
                    website: dealerInfo.website,
                    logo_url: dealerInfo.logoUrl,
                  }
                : undefined
            }
          />
        )}
      </div>

      {/* Removal Preview Dialog */}
      <Dialog open={showRemovalPreview} onOpenChange={setShowRemovalPreview}>
        <DialogContent className="max-w-4xl max-h-[90vh] p-0">
          <DialogHeader className="p-4 pb-0">
            <DialogTitle>Equipment Removal Preview</DialogTitle>
          </DialogHeader>
          <ScrollArea className="max-h-[calc(90vh-80px)]">
            <div className="p-4 flex justify-center">
              {removalFormData && (
                <div className="shadow-lg border">
                  <RemovalPreview
                    formData={removalFormData}
                    dealerInfo={
                      dealerInfo
                        ? {
                            company_name: dealerInfo.companyName,
                            address_line1: dealerInfo.address,
                            phone: dealerInfo.phone,
                            website: dealerInfo.website,
                            logo_url: dealerInfo.logoUrl,
                          }
                        : undefined
                    }
                  />
                </div>
              )}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>

      {/* Hidden preview for Commission PDF generation */}
      <div className="hidden">
        {commissionFormData && (
          <CommissionPreview
            ref={commissionPreviewRef}
            formData={commissionFormData}
            dealerInfo={
              dealerInfo
                ? {
                    companyName: dealerInfo.companyName,
                    address: dealerInfo.address,
                    phone: dealerInfo.phone,
                    website: dealerInfo.website,
                    logoUrl: dealerInfo.logoUrl,
                  }
                : undefined
            }
          />
        )}
      </div>

      {/* Commission Preview Dialog */}
      <Dialog open={showCommissionPreview} onOpenChange={setShowCommissionPreview}>
        <DialogContent className="max-w-4xl max-h-[90vh] p-0">
          <DialogHeader className="p-4 pb-0">
            <DialogTitle>Commission Worksheet Preview</DialogTitle>
          </DialogHeader>
          <ScrollArea className="max-h-[calc(90vh-80px)]">
            <div className="p-4 flex justify-center">
              {commissionFormData && (
                <div className="shadow-lg border">
                  <CommissionPreview
                    formData={commissionFormData}
                    dealerInfo={
                      dealerInfo
                        ? {
                            companyName: dealerInfo.companyName,
                            address: dealerInfo.address,
                            phone: dealerInfo.phone,
                            website: dealerInfo.website,
                            logoUrl: dealerInfo.logoUrl,
                          }
                        : undefined
                    }
                  />
                </div>
              )}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>

      {/* Custom Document TabsContent, Previews and Dialogs */}
      {customDocuments.map((customDoc) => (
        <div key={customDoc.id}>
          {/* Hidden preview for PDF generation */}
          <div className="hidden">
            <CustomDocumentPreview
              ref={(el) => {
                customDocPreviewRefs.current[customDoc.id] = el;
              }}
              document={customDoc}
              formData={customDocFormData[customDoc.id] || {}}
              dealerInfo={
                dealerInfo
                  ? {
                      companyName: dealerInfo.companyName,
                      address: dealerInfo.address,
                      phone: dealerInfo.phone,
                      website: dealerInfo.website,
                      logoUrl: dealerInfo.logoUrl,
                    }
                  : undefined
              }
            />
          </div>

          {/* Preview Dialog */}
          <Dialog
            open={showCustomDocPreview[customDoc.id] || false}
            onOpenChange={(open) => setShowCustomDocPreview((prev) => ({ ...prev, [customDoc.id]: open }))}
          >
            <DialogContent className="max-w-4xl max-h-[90vh] p-0">
              <DialogHeader className="p-4 pb-0">
                <DialogTitle>{customDoc.name} Preview</DialogTitle>
              </DialogHeader>
              <ScrollArea className="max-h-[calc(90vh-80px)]">
                <div className="p-4 flex justify-center">
                  <div className="shadow-lg border">
                    <CustomDocumentPreview
                      document={customDoc}
                      formData={customDocFormData[customDoc.id] || {}}
                      dealerInfo={
                        dealerInfo
                          ? {
                              companyName: dealerInfo.companyName,
                              address: dealerInfo.address,
                              phone: dealerInfo.phone,
                              website: dealerInfo.website,
                              logoUrl: dealerInfo.logoUrl,
                            }
                          : undefined
                      }
                    />
                  </div>
                </div>
              </ScrollArea>
            </DialogContent>
          </Dialog>
        </div>
      ))}

      {/* Feedback Floating Button */}
      <button
        onClick={() => {
          setShowFeedbackPanel(true);
          loadFeedback();
        }}
        className="fixed bottom-4 right-4 z-40 bg-primary text-white rounded-xl p-2.5 shadow-md hover:bg-primary/90 hover:shadow-lg transition-all duration-200"
        title="Submit Feedback"
      >
        <MessageSquarePlus className="h-5 w-5" />
      </button>

      {/* Feedback Panel */}
      {showFeedbackPanel && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="absolute inset-0 bg-black/20 backdrop-blur-[2px]"
            onClick={() => setShowFeedbackPanel(false)}
          />
          <div className="relative w-[400px] max-w-full bg-card border-l border-border/60 shadow-2xl flex flex-col h-full">
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-border/60">
              <div>
                <h2 className="text-sm font-semibold tracking-tight">Feedback & Requests</h2>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {feedbackList.length} item{feedbackList.length !== 1 ? "s" : ""}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <Button size="sm" onClick={() => setShowFeedbackForm(true)}>
                  <MessageSquarePlus className="h-3.5 w-3.5 mr-1" />
                  New
                </Button>
                <button
                  onClick={() => setShowFeedbackPanel(false)}
                  className="p-1.5 hover:bg-muted rounded-lg transition-colors"
                >
                  <X className="h-4 w-4 text-muted-foreground" />
                </button>
              </div>
            </div>

            {/* New Feedback Form */}
            {showFeedbackForm && (
              <div className="p-4 border-b border-border/60 bg-muted/30 space-y-3">
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant={feedbackType === "bug" ? "default" : "outline"}
                    onClick={() => setFeedbackType("bug")}
                  >
                    <Bug className="h-3 w-3 mr-1" />
                    Bug
                  </Button>
                  <Button
                    size="sm"
                    variant={feedbackType === "feature" ? "default" : "outline"}
                    onClick={() => setFeedbackType("feature")}
                  >
                    <Lightbulb className="h-3 w-3 mr-1" />
                    Feature Request
                  </Button>
                </div>
                <Input
                  value={feedbackTitle}
                  onChange={(e) => setFeedbackTitle(e.target.value)}
                  placeholder="Brief title..."
                  className="h-8"
                />
                <textarea
                  value={feedbackDescription}
                  onChange={(e) => setFeedbackDescription(e.target.value)}
                  placeholder="Describe the issue or request in detail..."
                  className="w-full h-20 text-sm border border-border/80 rounded-lg p-2.5 resize-none focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 transition-colors placeholder:text-muted-foreground/60"
                />
                <div className="flex gap-1.5 justify-end">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setShowFeedbackForm(false);
                      setFeedbackTitle("");
                      setFeedbackDescription("");
                    }}
                  >
                    Cancel
                  </Button>
                  <Button size="sm" onClick={submitFeedback} disabled={!feedbackTitle.trim()}>
                    Submit
                  </Button>
                </div>
              </div>
            )}

            {/* Feedback List */}
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {feedbackList.length === 0 && (
                <div className="text-center py-16 text-muted-foreground">
                  <MessageSquarePlus className="h-6 w-6 mx-auto mb-3 opacity-20" />
                  <p className="text-xs font-medium">No feedback yet</p>
                  <p className="text-[11px] mt-0.5 opacity-70">Click "New" to submit the first one</p>
                </div>
              )}
              {feedbackList.map((item) => (
                <div
                  key={item.id}
                  className="border border-border/60 rounded-xl p-3 hover:bg-muted/20 transition-colors"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="mt-0.5 shrink-0">
                      {item.type === "bug" ? (
                        <div className="h-5 w-5 rounded-md bg-red-50 flex items-center justify-center">
                          <Bug className="h-3 w-3 text-red-500" />
                        </div>
                      ) : (
                        <div className="h-5 w-5 rounded-md bg-amber-50 flex items-center justify-center">
                          <Lightbulb className="h-3 w-3 text-amber-500" />
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="text-[13px] font-medium truncate">{item.title}</span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded-md font-medium shrink-0 ${
                            item.status === "new"
                              ? "bg-blue-50 text-blue-600"
                              : item.status === "in_progress"
                                ? "bg-amber-50 text-amber-600"
                                : item.status === "resolved"
                                  ? "bg-green-50 text-green-600"
                                  : "bg-gray-50 text-gray-500"
                          }`}
                        >
                          {item.status === "new"
                            ? "New"
                            : item.status === "in_progress"
                              ? "In Progress"
                              : item.status === "resolved"
                                ? "Resolved"
                                : item.status}
                        </span>
                      </div>
                      {item.description && (
                        <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{item.description}</p>
                      )}
                      <div className="flex items-center gap-1.5 mt-2 text-[10px] text-muted-foreground/70">
                        <span>{item.submitted_by_name || "Unknown"}</span>
                        <span className="opacity-40">·</span>
                        <span>{new Date(item.created_at).toLocaleDateString()}</span>
                      </div>
                      {item.admin_response && (
                        <div className="mt-2 p-2.5 bg-green-50/80 border border-green-100 rounded-lg text-xs">
                          <span className="font-medium text-green-700">Response: </span>
                          <span className="text-green-800">{item.admin_response}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {showSettings && (
        <div className="fixed inset-0 z-[60] overflow-auto bg-background">
          <Suspense
            fallback={
              <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
                Loading settings…
              </div>
            }
          >
            <AdminSettings
              embedded
              portalId={portalId || undefined}
              onBack={() => {
                setShowSettings(false);
                // Refresh branding/settings so the preview reflects changes
                // saved in Settings without requiring a full card reload.
                loadDealerInfo();
              }}
            />
          </Suspense>
        </div>
      )}
    </div>
  );
}

export default function DocumentHub() {
  return (
    <HubSpotProvider>
      <DocumentHubContent />
    </HubSpotProvider>
  );
}
