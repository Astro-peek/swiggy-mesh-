// =============================================================================
// src/lib/mcp.ts — Read-Only Swiggy Food MCP Adapter (8s Timeout + 3m Cache)
// Seamless fallback to confirmed campus_menu_items (<24h freshness window)
// =============================================================================

import type { DietPattern, MealPeriod } from '@/types/api';
import type { CampusMenuItemRow } from '@/lib/db-types';
import type { CandidateDish } from '@/lib/scoring';
import { getServerEnv } from '@/lib/env';
import { getSupabaseAdmin } from '@/lib/supabase';

const MCP_TIMEOUT_MS = 8_000;
const MCP_CACHE_TTL_MS = 3 * 60 * 1000;

interface McpCacheEntry {
  dishes: CandidateDish[];
  expiresAt: number;
}

const mcpCache = new Map<string, McpCacheEntry>();

export interface DiscoveryFetchResult {
  source: 'swiggy_mcp' | 'campus_fallback';
  fallbackUsed: boolean;
  lastConfirmedAt: string | null;
  dishes: CandidateDish[];
}

function normalizeDietType(raw: unknown): DietPattern {
  const val = String(raw ?? 'veg').toLowerCase();
  if (
    val === 'veg' ||
    val === 'vegan' ||
    val === 'jain' ||
    val === 'eggetarian' ||
    val === 'non_veg'
  ) {
    return val;
  }
  return 'veg';
}

function normalizeMealPeriod(raw: unknown): MealPeriod {
  const val = String(raw ?? 'all_day').toLowerCase();
  if (
    val === 'breakfast' ||
    val === 'lunch' ||
    val === 'snacks' ||
    val === 'dinner' ||
    val === 'all_day'
  ) {
    return val;
  }
  return 'all_day';
}

function parseMcpResponseBody(rawText: string, contentType: string): unknown {
  if (contentType.includes('text/event-stream')) {
    const dataLines = rawText
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter((chunk) => chunk && chunk !== '[DONE]');
    for (let i = dataLines.length - 1; i >= 0; i--) {
      try {
        return JSON.parse(dataLines[i]);
      } catch {
        // Ignore non-JSON SSE lines
      }
    }
    return null;
  }
  try {
    return JSON.parse(rawText);
  } catch {
    return null;
  }
}

async function callSwiggyFoodMcpJsonRpc(params: {
  endpointUrl: string;
  apiKey: string;
  lat: number;
  lng: number;
  mealPeriod: string;
  signal: AbortSignal;
}): Promise<CandidateDish[]> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (params.apiKey) {
    headers.Authorization = `Bearer ${params.apiKey}`;
  }

  // 1. Streamable HTTP MCP initialize handshake
  const initRes = await fetch(params.endpointUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'swiggy-mess-plus', version: '1.0.0' },
      },
    }),
    signal: params.signal,
  });

  if (!initRes.ok) {
    throw new Error(`MCP initialize HTTP ${initRes.status}`);
  }

  const sessionId = initRes.headers.get('mcp-session-id');
  const sessionHeaders: Record<string, string> = sessionId
    ? { ...headers, 'mcp-session-id': sessionId }
    : headers;

  try {
    // Complete MCP handshake notification
    await fetch(params.endpointUrl, {
      method: 'POST',
      headers: sessionHeaders,
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'notifications/initialized',
      }),
      signal: params.signal,
    }).catch(() => {});

    // 2. Discover available read-only food tools
    const listRes = await fetch(params.endpointUrl, {
      method: 'POST',
      headers: sessionHeaders,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: {},
      }),
      signal: params.signal,
    });
    if (!listRes.ok) {
      throw new Error(`MCP tools/list HTTP ${listRes.status}`);
    }

    const listJson = parseMcpResponseBody(
      await listRes.text(),
      listRes.headers.get('content-type') ?? ''
    ) as { result?: { tools?: Array<{ name?: string }> } } | null;

    const tools = listJson?.result?.tools ?? [];
    const searchTool = tools.find((t) =>
      /search|restaurant|food|menu|dish/i.test(String(t.name ?? ''))
    );
    if (!searchTool?.name) return [];

    // 3. Call read-only food search tool
    const callRes = await fetch(params.endpointUrl, {
      method: 'POST',
      headers: sessionHeaders,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: searchTool.name,
          arguments: {
            query: params.mealPeriod === 'all_day' ? 'meal' : params.mealPeriod,
            lat: params.lat,
            lng: params.lng,
          },
        },
      }),
      signal: params.signal,
    });
    if (!callRes.ok) {
      throw new Error(`MCP tools/call HTTP ${callRes.status}`);
    }

    const callJson = parseMcpResponseBody(
      await callRes.text(),
      callRes.headers.get('content-type') ?? ''
    ) as {
      result?: { content?: Array<{ type?: string; text?: string }>; structuredContent?: unknown };
    } | null;

    if (callJson?.result?.structuredContent) {
      const structured = parseMcpDishes(callJson.result.structuredContent);
      if (structured.length > 0) return structured;
    }

    for (const part of callJson?.result?.content ?? []) {
      if (part.type === 'text' && part.text) {
        try {
          const parsed = parseMcpDishes(JSON.parse(part.text));
          if (parsed.length > 0) return parsed;
        } catch {
          // Ignore non-JSON text block
        }
      }
    }
    return [];
  } finally {
    if (sessionId) {
      await fetch(params.endpointUrl, {
        method: 'DELETE',
        headers: sessionHeaders,
        signal: AbortSignal.timeout(1500),
      }).catch(() => {});
    }
  }
}

function parseMcpDishes(payload: unknown): CandidateDish[] {
  const obj = payload as {
    items?: unknown[];
    dishes?: unknown[];
    data?: { items?: unknown[]; dishes?: unknown[] };
  };
  const rawList =
    obj?.items ?? obj?.dishes ?? obj?.data?.items ?? obj?.data?.dishes ?? [];

  if (!Array.isArray(rawList)) return [];

  const nowIso = new Date().toISOString();
  return rawList
    .map((entry, idx): CandidateDish | null => {
      if (!entry || typeof entry !== 'object') return null;
      const item = entry as Record<string, unknown>;
      const dishName = String(item.dish_name ?? item.name ?? '').trim();
      const priceInr = Number(item.price_inr ?? item.price ?? 0);
      if (!dishName || Number.isNaN(priceInr) || priceInr < 0) return null;

      return {
        id: String(item.id ?? `mcp-${idx}`),
        source_name: String(
          item.source_name ?? item.restaurant_name ?? 'Swiggy Partner'
        ),
        dish_name: dishName,
        price_inr: priceInr,
        category: String(item.category ?? 'main'),
        diet_type: normalizeDietType(item.diet_type),
        meal_period: normalizeMealPeriod(item.meal_period),
        declared_allergens: Array.isArray(item.declared_allergens)
          ? item.declared_allergens.map(String)
          : [],
        allergen_data_verified: Boolean(item.allergen_data_verified ?? false),
        tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
        last_confirmed_at: String(item.last_confirmed_at ?? nowIso),
      };
    })
    .filter((d): d is CandidateDish => d !== null);
}

async function queryCampusFallback(
  campusId: string | null
): Promise<{ dishes: CandidateDish[]; lastConfirmedAt: string | null }> {
  const supabase = getSupabaseAdmin();
  const cutoff24hIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  let query = supabase
    .from('campus_menu_items')
    .select('*')
    .eq('is_confirmed', true)
    .gte('last_confirmed_at', cutoff24hIso)
    .order('last_confirmed_at', { ascending: false })
    .limit(100);

  if (campusId) {
    query = query.eq('campus_id', campusId);
  }

  const { data, error } = await query;
  if (error || !data) {
    return { dishes: [], lastConfirmedAt: null };
  }

  const rows = data as CampusMenuItemRow[];
  const lastConfirmedAt = rows[0]?.last_confirmed_at ?? null;

  const dishes: CandidateDish[] = rows.map((row) => ({
    id: row.id,
    source_name: row.source_name,
    dish_name: row.dish_name,
    price_inr: Number(row.price_inr),
    category: row.category,
    diet_type: row.diet_type,
    meal_period: row.meal_period,
    declared_allergens: row.declared_allergens ?? [],
    allergen_data_verified: Boolean(row.allergen_data_verified),
    tags: row.tags ?? [],
    last_confirmed_at: row.last_confirmed_at ?? row.created_at,
  }));

  return { dishes, lastConfirmedAt };
}

/**
 * Queries Swiggy Food MCP (strict 8s timeout, 3m in-memory cache) ONLY when
 * location_consent === true AND SWIGGY_MCP_ENDPOINT_URL is configured.
 * On missing consent, missing URL, timeout, or HTTP error, seamlessly falls back
 * to confirmed campus_menu_items (<24h).
 */
export async function fetchDiscoveryCandidates(params: {
  campusId: string | null;
  locationConsent: boolean;
  mealPeriod: string;
  lat?: number | null;
  lng?: number | null;
}): Promise<DiscoveryFetchResult> {
  const env = getServerEnv();

  const canCallMcp =
    params.locationConsent === true &&
    env.swiggyMcpEndpointUrl.length > 0 &&
    params.lat != null &&
    params.lng != null;

  if (canCallMcp) {
    const cacheKey = `${params.lat!.toFixed(3)}:${params.lng!.toFixed(3)}:${params.mealPeriod}`;
    const cached = mcpCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        source: 'swiggy_mcp',
        fallbackUsed: false,
        lastConfirmedAt: null,
        dishes: cached.dishes,
      };
    }

    try {
      const signal = AbortSignal.timeout(MCP_TIMEOUT_MS);
      const parsedEndpoint = new URL(env.swiggyMcpEndpointUrl);
      const isLocalHttp =
        parsedEndpoint.protocol === 'http:' &&
        (parsedEndpoint.hostname === 'localhost' || parsedEndpoint.hostname === '127.0.0.1');
      if (parsedEndpoint.protocol !== 'https:' && !isLocalHttp) {
        throw new Error('Insecure non-HTTPS MCP endpoint rejected.');
      }
      let dishes: CandidateDish[] = [];

      if (parsedEndpoint.hostname === 'mcp.swiggy.com') {
        dishes = await callSwiggyFoodMcpJsonRpc({
          endpointUrl: env.swiggyMcpEndpointUrl,
          apiKey: env.swiggyMcpApiKey,
          lat: params.lat!,
          lng: params.lng!,
          mealPeriod: params.mealPeriod,
          signal,
        });
      } else {
        const url = new URL(env.swiggyMcpEndpointUrl);
        url.searchParams.set('lat', String(params.lat));
        url.searchParams.set('lng', String(params.lng));
        url.searchParams.set('meal_period', params.mealPeriod);

        const headers: Record<string, string> = {
          Accept: 'application/json',
        };
        if (env.swiggyMcpApiKey) {
          headers.Authorization = `Bearer ${env.swiggyMcpApiKey}`;
        }

        const res = await fetch(url.toString(), {
          method: 'GET',
          headers,
          signal,
        });

        if (res.ok) {
          const json: unknown = await res.json();
          dishes = parseMcpDishes(json);
        } else if (res.status === 405 || res.status === 406) {
          dishes = await callSwiggyFoodMcpJsonRpc({
            endpointUrl: env.swiggyMcpEndpointUrl,
            apiKey: env.swiggyMcpApiKey,
            lat: params.lat!,
            lng: params.lng!,
            mealPeriod: params.mealPeriod,
            signal,
          });
        }
      }

      if (dishes.length > 0) {
        mcpCache.set(cacheKey, {
          dishes,
          expiresAt: Date.now() + MCP_CACHE_TTL_MS,
        });
        return {
          source: 'swiggy_mcp',
          fallbackUsed: false,
          lastConfirmedAt: null,
          dishes,
        };
      }
    } catch (err) {
      console.warn('[SwiggyMCP] Falling back to confirmed campus menu:', err);
    }

    // MCP attempted and failed/timed out -> campus fallback with fallbackUsed = true
    const fallback = await queryCampusFallback(params.campusId);
    return {
      source: 'campus_fallback',
      fallbackUsed: true,
      lastConfirmedAt: fallback.lastConfirmedAt,
      dishes: fallback.dishes,
    };
  }

  // No location consent or MCP endpoint not configured -> campus fallback
  const fallback = await queryCampusFallback(params.campusId);
  return {
    source: 'campus_fallback',
    fallbackUsed: true,
    lastConfirmedAt: fallback.lastConfirmedAt,
    dishes: fallback.dishes,
  };
}
