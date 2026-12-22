import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { normalizeAnchorObjectType } from '../_shared/validation.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface BulkGetConfigRequest {
  portalId: string;
  dealId: string;
  /** Anchor CRM object the app is mounted on ('deals' default, or 'projects'). */
  objectType?: string;
}

// Validate portal ID format (numeric, reasonable length)
function validatePortalId(portalId: string): boolean {
  return /^\d{1,20}$/.test(portalId);
}

// Validate deal ID format (numeric, reasonable length)
function validateDealId(dealId: string): boolean {
  return /^\d{1,20}$/.test(dealId);
}

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { portalId, dealId, objectType: rawObjectType }: BulkGetConfigRequest = await req.json();

    // Anchor object type: which CRM object the record ID belongs to
    const objectType = normalizeAnchorObjectType(rawObjectType);
    if (!objectType) {
      return new Response(
        JSON.stringify({ error: 'Unsupported objectType' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Validate required fields
    if (!portalId || !dealId) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields: portalId, dealId' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Validate format
    if (!validatePortalId(portalId)) {
      return new Response(
        JSON.stringify({ error: 'Invalid portal ID format' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!validateDealId(dealId)) {
      return new Response(
        JSON.stringify({ error: 'Invalid deal ID format' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    // Verify portal authentication - ensure the portal has a valid HubSpot token
    const { data: token, error: tokenError } = await supabase
      .from('hubspot_tokens')
      .select('portal_id')
      .eq('portal_id', portalId)
      .maybeSingle();

    if (tokenError) {
      console.error('Token verification error:', tokenError);
      return new Response(
        JSON.stringify({ error: 'Failed to verify portal authentication' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!token) {
      return new Response(
        JSON.stringify({ error: 'Portal not authenticated. Please complete HubSpot OAuth first.' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Fetch all configurations in parallel
    const [
      quoteResult,
      installationResult,
      serviceAgreementResult,
      fmvLeaseResult,
      leaseFundingResult,
      loiResult,
      leaseReturnResult,
      interterritorialResult,
      newCustomerResult,
      relocationResult,
      removalResult,
      commissionResult,
      customDocResult,
    ] = await Promise.all([
      supabase
        .from('quote_configurations')
        .select('configuration, updated_at')
        .eq('portal_id', portalId)
        .eq('deal_id', dealId)
        .eq('object_type', objectType)
        .maybeSingle(),
      supabase
        .from('installation_configurations')
        .select('line_item_id, configuration, updated_at')
        .eq('portal_id', portalId)
        .eq('deal_id', dealId)
        .eq('object_type', objectType),
      supabase
        .from('service_agreement_configurations')
        .select('configuration, updated_at')
        .eq('portal_id', portalId)
        .eq('deal_id', dealId)
        .eq('object_type', objectType)
        .maybeSingle(),
      supabase
        .from('fmv_lease_configurations')
        .select('configuration, updated_at')
        .eq('portal_id', portalId)
        .eq('deal_id', dealId)
        .eq('object_type', objectType)
        .maybeSingle(),
      supabase
        .from('lease_funding_configurations')
        .select('line_item_id, configuration, updated_at')
        .eq('portal_id', portalId)
        .eq('deal_id', dealId)
        .eq('object_type', objectType),
      supabase
        .from('loi_configurations')
        .select('configuration, updated_at')
        .eq('portal_id', portalId)
        .eq('deal_id', dealId)
        .eq('object_type', objectType)
        .maybeSingle(),
      supabase
        .from('lease_return_configurations')
        .select('configuration, updated_at')
        .eq('portal_id', portalId)
        .eq('deal_id', dealId)
        .eq('object_type', objectType)
        .maybeSingle(),
      supabase
        .from('interterritorial_configurations')
        .select('configuration, updated_at')
        .eq('portal_id', portalId)
        .eq('deal_id', dealId)
        .eq('object_type', objectType)
        .maybeSingle(),
      supabase
        .from('new_customer_configurations')
        .select('configuration, updated_at')
        .eq('portal_id', portalId)
        .eq('deal_id', dealId)
        .eq('object_type', objectType)
        .maybeSingle(),
      supabase
        .from('relocation_configurations')
        .select('configuration, updated_at')
        .eq('portal_id', portalId)
        .eq('deal_id', dealId)
        .eq('object_type', objectType)
        .maybeSingle(),
      supabase
        .from('removal_configurations')
        .select('configuration, updated_at')
        .eq('portal_id', portalId)
        .eq('deal_id', dealId)
        .eq('object_type', objectType)
        .maybeSingle(),
      supabase
        .from('commission_configurations')
        .select('configuration, updated_at')
        .eq('portal_id', portalId)
        .eq('deal_id', dealId)
        .eq('object_type', objectType)
        .maybeSingle(),
      supabase
        .from('custom_document_configurations')
        .select('custom_document_id, configuration, updated_at')
        .eq('portal_id', portalId)
        .eq('deal_id', dealId)
        .eq('object_type', objectType),
    ]);

    // Build installation configs map
    const installationConfigs: Record<string, unknown> = {};
    if (installationResult.data) {
      installationResult.data.forEach((row: { line_item_id: string; configuration: unknown }) => {
        installationConfigs[row.line_item_id] = row.configuration;
      });
    }

    // Build lease funding configs map
    const leaseFundingConfigs: Record<string, unknown> = {};
    if (leaseFundingResult.data) {
      leaseFundingResult.data.forEach((row: { line_item_id: string; configuration: unknown }) => {
        leaseFundingConfigs[row.line_item_id] = row.configuration;
      });
    }

    // Build custom document configs map
    const customDocConfigs: Record<string, unknown> = {};
    if (customDocResult.data) {
      customDocResult.data.forEach((row: { custom_document_id: string; configuration: unknown }) => {
        customDocConfigs[row.custom_document_id] = row.configuration;
      });
    }

    const response = {
      quote: quoteResult.data?.configuration || null,
      installation: installationConfigs,
      serviceAgreement: serviceAgreementResult.data?.configuration || null,
      fmvLease: fmvLeaseResult.data?.configuration || null,
      leaseFunding: leaseFundingConfigs,
      loi: loiResult.data?.configuration || null,
      leaseReturn: leaseReturnResult.data?.configuration || null,
      interterritorial: interterritorialResult.data?.configuration || null,
      newCustomer: newCustomerResult.data?.configuration || null,
      relocation: relocationResult.data?.configuration || null,
      removal: removalResult.data?.configuration || null,
      commission: commissionResult.data?.configuration || null,
      customDocuments: customDocConfigs,
    };

    // When each document was last saved, so the app can tell whether work it
    // kept on a rep's computer is newer than what is stored here.
    const updatedAt: Record<string, string> = {};
    const note = (key: string, row: { updated_at?: string | null } | null | undefined) => {
      if (row?.updated_at) updatedAt[key] = row.updated_at;
    };
    note('quote', quoteResult.data); note('service_agreement', serviceAgreementResult.data);
    note('fmv_lease', fmvLeaseResult.data); note('loi', loiResult.data); note('lease_return', leaseReturnResult.data);
    note('interterritorial', interterritorialResult.data); note('new_customer', newCustomerResult.data);
    note('relocation', relocationResult.data); note('removal', removalResult.data); note('commission', commissionResult.data);
    (installationResult.data ?? []).forEach((r: any) => note(`installation:${r.line_item_id}`, r));
    (leaseFundingResult.data ?? []).forEach((r: any) => note(`lease_funding:${r.line_item_id}`, r));
    (customDocResult.data ?? []).forEach((r: any) => note(`custom_document:${r.custom_document_id}`, r));

    // A failed read must not look like "nothing saved": the app would open an
    // empty form and autosave it over the real one.
    const failed = [
      quoteResult, installationResult, serviceAgreementResult, fmvLeaseResult, leaseFundingResult, loiResult, leaseReturnResult,
      interterritorialResult, newCustomerResult, relocationResult, removalResult, commissionResult, customDocResult,
    ].find((r) => r.error);
    if (failed) {
      console.error('Configuration read failed:', failed.error);
      return new Response(
        JSON.stringify({ error: 'Failed to load saved documents' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ data: response, updatedAt }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error in get-configurations-bulk:', error);
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
