import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { auditLog } from '../_shared/audit-log.ts';
import { normalizeAnchorObjectType } from '../_shared/validation.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface SaveConfigRequest {
  portalId: string;
  dealId: string;
  /** Anchor CRM object the app is mounted on ('deals' default, or 'projects'). */
  objectType?: string;
  configType: 'quote' | 'installation' | 'service_agreement' | 'fmv_lease' | 'lease_funding' | 'loi' | 'lease_return' | 'interterritorial' | 'new_customer' | 'relocation' | 'removal' | 'commission' | 'custom_document';
  lineItemId?: string;
  customDocumentId?: string;
  configuration: Record<string, unknown>;
  /**
   * updated_at of the copy the caller last saw; null when it saw none. When
   * given, a document changed since then is returned instead of overwritten.
   * Callers that do not send it save unconditionally, as before.
   */
  baseUpdatedAt?: string | null;
}

// Validate portal ID format (numeric, reasonable length)
function validatePortalId(portalId: string): boolean {
  return /^\d{1,20}$/.test(portalId);
}

// Validate deal ID format (numeric, reasonable length)
function validateDealId(dealId: string): boolean {
  return /^\d{1,20}$/.test(dealId);
}

const tableMap: Record<string, string> = {
  'quote': 'quote_configurations',
  'installation': 'installation_configurations',
  'service_agreement': 'service_agreement_configurations',
  'fmv_lease': 'fmv_lease_configurations',
  'lease_funding': 'lease_funding_configurations',
  'loi': 'loi_configurations',
  'lease_return': 'lease_return_configurations',
  'interterritorial': 'interterritorial_configurations',
  'new_customer': 'new_customer_configurations',
  'relocation': 'relocation_configurations',
  'removal': 'removal_configurations',
  'commission': 'commission_configurations',
  'custom_document': 'custom_document_configurations',
};

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { portalId, dealId, objectType: rawObjectType, configType, lineItemId, customDocumentId, configuration, baseUpdatedAt }: SaveConfigRequest = await req.json();

    // Anchor object type: which CRM object the record ID belongs to
    const objectType = normalizeAnchorObjectType(rawObjectType);
    if (!objectType) {
      return new Response(
        JSON.stringify({ error: 'Unsupported objectType' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Validate required fields
    if (!portalId || !dealId || !configType || !configuration) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields: portalId, dealId, configType, configuration' }),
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

    // Validate config type
    if (!tableMap[configType]) {
      return new Response(
        JSON.stringify({ error: 'Invalid configuration type' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Validate configuration is an object
    if (typeof configuration !== 'object' || configuration === null) {
      return new Response(
        JSON.stringify({ error: 'Configuration must be an object' }),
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

    // Build save data
    const tableName = tableMap[configType];
    const dataToSave: Record<string, unknown> = {
      portal_id: portalId,
      deal_id: dealId,
      object_type: objectType,
      configuration,
      updated_at: new Date().toISOString(),
    };

    // For line-item-based configs, include line_item_id
    if ((configType === 'installation' || configType === 'lease_funding') && lineItemId) {
      dataToSave.line_item_id = lineItemId;
    }

    // For custom document configs, include custom_document_id
    if (configType === 'custom_document' && customDocumentId) {
      dataToSave.custom_document_id = customDocumentId;
    }

    // Determine conflict columns based on config type
    let onConflict: string;
    if (configType === 'installation' || configType === 'lease_funding') {
      onConflict = 'portal_id,deal_id,line_item_id,object_type';
    } else if (configType === 'custom_document') {
      onConflict = 'portal_id,deal_id,custom_document_id,object_type';
    } else {
      onConflict = 'portal_id,deal_id,object_type';
    }

    const sameRow = (query: any) => {
      let q = query.eq('portal_id', portalId).eq('deal_id', dealId).eq('object_type', objectType);
      if (dataToSave.line_item_id) q = q.eq('line_item_id', dataToSave.line_item_id);
      if (dataToSave.custom_document_id) q = q.eq('custom_document_id', dataToSave.custom_document_id);
      return q;
    };
    const conflictReply = async () => {
      const { data: current, error } = await sameRow(supabase.from(tableName).select('configuration, updated_at')).maybeSingle();
      if (error || !current) return null;
      return new Response(
        JSON.stringify({ conflict: true, configuration: current.configuration, updatedAt: current.updated_at }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    };

    let saved: { updated_at: string } | null = null;
    let saveError: unknown = null;
    if (baseUpdatedAt === undefined) {
      const result = await supabase.from(tableName).upsert(dataToSave, { onConflict }).select('updated_at').maybeSingle();
      saved = result.data;
      saveError = result.error;
    } else {
      // One statement checks the version and writes, so two people saving at
      // the same moment cannot both succeed.
      if (baseUpdatedAt !== null) {
        const result = await sameRow(supabase.from(tableName).update(dataToSave))
          .eq('updated_at', baseUpdatedAt).select('updated_at').maybeSingle();
        saved = result.data;
        saveError = result.error;
      }
      if (!saved && !saveError) {
        const reply = await conflictReply();
        if (reply) return reply;
        // Nothing stored (or deleted meanwhile): add it. Losing a race to
        // another first save fails on the unique key and is a conflict too.
        const result = await supabase.from(tableName).insert(dataToSave).select('updated_at').maybeSingle();
        saved = result.data;
        saveError = result.error;
        if ((saveError as { code?: string } | null)?.code === '23505') {
          const raced = await conflictReply();
          if (raced) return raced;
        }
      }
    }

    if (saveError) {
      console.error('Save error:', saveError);
      return new Response(
        JSON.stringify({ error: 'Failed to save configuration' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`Saved ${configType} configuration for portal ${portalId}, deal ${dealId}`);

    // Audit log the save (fire and forget)
    auditLog(supabase, portalId, 'configuration_saved', configType, dealId, {
      configType,
      lineItemId: lineItemId || undefined,
      customDocumentId: customDocumentId || undefined,
    });

    return new Response(
      JSON.stringify({ success: true, updatedAt: saved?.updated_at }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error in save-configuration:', error);
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
