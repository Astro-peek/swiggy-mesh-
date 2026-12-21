// =============================================================================
// src/lib/mcp.ts — Read-Only Swiggy Food MCP Adapter (8s Timeout + 3m Cache)
// Seamless fallback to confirmed campus_menu_items (<24h freshness window)
// =============================================================================

import type { DietPattern, DineoutSpotDTO, MealPeriod } from '@/types/api';
import type { CampusMenuItemRow } from '@/lib/db-types';
import type { CandidateDish } from '@/lib/scoring';
import { getServerEnv } from '@/lib/env';
import { getSupabaseAdmin } from '@/lib/supabase';

const MCP_TIMEOUT_MS = 8_000;
const MCP_CACHE_TTL_MS = 3 * 60 * 1000;
const SWIGGY_TOKEN_ENDPOINT = 'https://mcp.swiggy.com/auth/token';

interface McpCacheEntry {
  dishes: CandidateDish[];
  expiresAt: number;
}

const mcpCache = new Map<string, McpCacheEntry>();
let runtimeAccessToken: string | null = null;
let runtimeRefreshToken: string | null = null;

async function refreshSwiggyAccessToken(
  clientId: string,
  refreshToken: string,
  signal: AbortSignal
): Promise<string | null> {
  if (!clientId || !refreshToken) return null;
  try {
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: clientId,
      refresh_token: refreshToken,
    });
    const res = await fetch(SWIGGY_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
    };
    if (json.access_token) {
      runtimeAccessToken = json.access_token;
      if (json.refresh_token) runtimeRefreshToken = json.refresh_token;
      return json.access_token;
    }
  } catch {
    // Ignore refresh errors and fall back to campus menu
  }
  return null;
}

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
    const searchTool =
      tools.find((t) => t.name === 'search_menu') ??
      tools.find((t) => t.name === 'search_restaurants_dineout') ??
      tools.find((t) =>
        /search|restaurant|dineout|food|menu|dish/i.test(String(t.name ?? ''))
      );
    if (!searchTool?.name) return [];

    // 3. Call read-only food/dineout search tool with Swiggy's latitude/longitude schema
    const searchArgs: Record<string, unknown> = {
      query: params.mealPeriod === 'all_day' ? 'thali' : params.mealPeriod,
      latitude: params.lat,
      longitude: params.lng,
    };
    if (searchTool.name === 'search_restaurants_dineout') {
      searchArgs.limit = 5;
    }

    const callRes = await fetch(params.endpointUrl, {
      method: 'POST',
      headers: sessionHeaders,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: searchTool.name,
          arguments: searchArgs,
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
          // Swiggy MCP returns numbered plain-text dish lines; parse them cleanly
          const textDishes = parseSwiggyMcpTextDishes(part.text, params.mealPeriod);
          if (textDishes.length > 0) return textDishes;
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

function parseSwiggyMcpTextDishes(
  text: string,
  mealPeriod: string
): CandidateDish[] {
  const nowIso = new Date().toISOString();
  const normalizedPeriod = normalizeMealPeriod(mealPeriod);
  const dishes: CandidateDish[] = [];

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    // Matches Swiggy search_menu lines like:
    // 1. Anand Special Thali - ₹410 | Veg | 4.4★ | Anand Sweets & Savouries (restaurantId: 15905) (ID: 59069747) [has addons]
    const match = line.match(
      /^\d+\.\s+(.+?)\s+-\s+(?:₹|Rs\.?\s*)(\d+(?:\.\d+)?)\s*\|\s*([^|]+)\|\s*(?:(\d+(?:\.\d+)?)★\s*\|\s*)?(.+?)(?:\s*\(restaurantId:[^)]+\))?(?:\s*\(ID:\s*([^)]+)\))?(?:\s*\[[^\]]+\])?$/i
    );
    if (!match) continue;

    const dishName = match[1].trim();
    const priceInr = Number(match[2]);
    const dietRaw = match[3].trim().toLowerCase().replace('-', '_');
    const ratingVal = match[4] ? Number(match[4]) : null;
    const sourceName = match[5].trim();
    const itemId = (match[6] ?? '').trim() || `swiggy-${dishes.length + 1}`;

    if (!dishName || Number.isNaN(priceInr)) continue;

    dishes.push({
      id: `swiggy-food-${itemId}`,
      source_name: sourceName || 'Swiggy Partner',
      dish_name: dishName,
      price_inr: priceInr,
      category: /thali/i.test(dishName)
        ? 'thali'
        : /biryani|rice|pulao/i.test(dishName)
          ? 'rice'
          : /chai|coffee|shake|lassi|juice/i.test(dishName)
            ? 'beverage'
            : /samosa|chaat|fries|burger|roll|sandwich/i.test(dishName)
              ? 'snacks'
              : 'main',
      diet_type: normalizeDietType(dietRaw),
      meal_period: normalizedPeriod,
      declared_allergens: [],
      allergen_data_verified: false,
      tags: ['swiggy_mcp'],
      last_confirmed_at: nowIso,
      source_origin: 'swiggy_food',
      rating: ratingVal && Number.isFinite(ratingVal) ? ratingVal : null,
    });
  }

  return dishes;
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
        source_origin: 'swiggy_food',
        rating:
          item.rating != null && !Number.isNaN(Number(item.rating))
            ? Number(item.rating)
            : null,
      };
    })
    .filter((d): d is CandidateDish => d !== null);
}

export async function queryCampusFallback(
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
    source_origin: 'campus_menu',
    rating: null,
  }));

  return { dishes, lastConfirmedAt };
}

async function querySingleMcpEndpoint(params: {
  endpointUrl: string;
  apiKey: string;
  refreshToken: string;
  clientId: string;
  lat: number;
  lng: number;
  mealPeriod: string;
  signal: AbortSignal;
}): Promise<CandidateDish[]> {
  const parsedEndpoint = new URL(params.endpointUrl);
  const isLocalHttp =
    parsedEndpoint.protocol === 'http:' &&
    (parsedEndpoint.hostname === 'localhost' ||
      parsedEndpoint.hostname === '127.0.0.1');
  if (parsedEndpoint.protocol !== 'https:' && !isLocalHttp) {
    throw new Error('Insecure non-HTTPS MCP endpoint rejected.');
  }

  const runWithToken = async (token: string): Promise<CandidateDish[]> => {
    if (parsedEndpoint.hostname === 'mcp.swiggy.com') {
      return callSwiggyFoodMcpJsonRpc({
        endpointUrl: params.endpointUrl,
        apiKey: token,
        lat: params.lat,
        lng: params.lng,
        mealPeriod: params.mealPeriod,
        signal: params.signal,
      });
    }

    const url = new URL(params.endpointUrl);
    url.searchParams.set('lat', String(params.lat));
    url.searchParams.set('lng', String(params.lng));
    url.searchParams.set('meal_period', params.mealPeriod);

    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetch(url.toString(), {
      method: 'GET',
      headers,
      signal: params.signal,
    });

    if (res.ok) {
      const json: unknown = await res.json();
      return parseMcpDishes(json);
    }
    if (res.status === 405 || res.status === 406) {
      return callSwiggyFoodMcpJsonRpc({
        endpointUrl: params.endpointUrl,
        apiKey: token,
        lat: params.lat,
        lng: params.lng,
        mealPeriod: params.mealPeriod,
        signal: params.signal,
      });
    }
    throw new Error(`MCP GET HTTP ${res.status}`);
  };

  const activeToken = runtimeAccessToken || params.apiKey;
  try {
    return await runWithToken(activeToken);
  } catch (err) {
    const isUnauthorized =
      err instanceof Error && err.message.includes('HTTP 401');
    const activeRefresh = runtimeRefreshToken || params.refreshToken;
    if (isUnauthorized && activeRefresh && params.clientId) {
      const renewed = await refreshSwiggyAccessToken(
        params.clientId,
        activeRefresh,
        params.signal
      );
      if (renewed) {
        return runWithToken(renewed);
      }
    }
    throw err;
  }
}

/**
 * Queries Swiggy Food & Dineout MCP (strict 8s timeout, 3m in-memory cache)
 * ONLY when location_consent === true AND at least one MCP endpoint is configured.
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
  const configuredEndpoints = [
    env.swiggyMcpEndpointUrl,
    env.swiggyMcpDineoutUrl,
  ].filter((u, idx, arr) => u.length > 0 && arr.indexOf(u) === idx);

  const canCallMcp =
    params.locationConsent === true &&
    configuredEndpoints.length > 0 &&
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
      const settled = await Promise.allSettled(
        configuredEndpoints.map((endpointUrl) =>
          querySingleMcpEndpoint({
            endpointUrl,
            apiKey: env.swiggyMcpApiKey,
            refreshToken: env.swiggyMcpRefreshToken,
            clientId: env.swiggyMcpClientId,
            lat: params.lat!,
            lng: params.lng!,
            mealPeriod: params.mealPeriod,
            signal,
          })
        )
      );

      const seenIds = new Set<string>();
      const dishes: CandidateDish[] = [];
      for (const result of settled) {
        if (result.status === 'fulfilled') {
          for (const dish of result.value) {
            if (!seenIds.has(dish.id)) {
              seenIds.add(dish.id);
              dishes.push(dish);
            }
          }
        } else {
          console.warn(
            '[SwiggyMCP] Endpoint failed, continuing with remaining/fallback:',
            result.reason instanceof Error ? result.reason.message : result.reason
          );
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

// =============================================================================
// Swiggy Dineout MCP — Weekend Campus Hangouts, Details & Table Slots
// =============================================================================

interface DineoutCacheEntry {
  source: 'swiggy_dineout' | 'campus_curated';
  spots: DineoutSpotDTO[];
  expiresAt: number;
}

const dineoutCache = new Map<string, DineoutCacheEntry>();

const CURATED_DINEOUT_FALLBACK: DineoutSpotDTO[] = [
  {
    id: 'curated-chai-courtyard',
    name: 'Campus Courtyard Cafe',
    locality: 'North Gate Plaza',
    rating: 4.5,
    cost_for_two_inr: 450,
    cuisines: ['North Indian', 'Cafe', 'Snacks'],
    offer_text: 'Flat 15% off with Student ID',
    slots: ['13:00', '13:30', '19:30', '20:00', '20:30'],
    source: 'campus_curated',
  },
  {
    id: 'curated-spice-junction',
    name: 'Spice Junction Bistro',
    locality: 'Academic Avenue',
    rating: 4.3,
    cost_for_two_inr: 600,
    cuisines: ['Thali', 'Biryani', 'Chinese'],
    offer_text: 'Group 5+ complimentary starters',
    slots: ['12:30', '13:30', '19:00', '20:00', '21:00'],
    source: 'campus_curated',
  },
  {
    id: 'curated-dosa-hub',
    name: 'South Brew & Dosa Co.',
    locality: 'Hostel Ring Road',
    rating: 4.6,
    cost_for_two_inr: 350,
    cuisines: ['South Indian', 'Filter Coffee'],
    offer_text: '10% off weekend brunch',
    slots: ['11:30', '12:30', '18:30', '19:30'],
    source: 'campus_curated',
  },
];

async function invokeSwiggyMcpTool(params: {
  endpointUrl: string;
  toolName: string;
  args: Record<string, unknown>;
  signal: AbortSignal;
}): Promise<string> {
  const env = getServerEnv();
  const run = async (token: string): Promise<string> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    };
    if (token) headers.Authorization = `Bearer ${token}`;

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
      await fetch(params.endpointUrl, {
        method: 'POST',
        headers: sessionHeaders,
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'notifications/initialized',
        }),
        signal: params.signal,
      }).catch(() => {});

      const callRes = await fetch(params.endpointUrl, {
        method: 'POST',
        headers: sessionHeaders,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: {
            name: params.toolName,
            arguments: params.args,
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
        result?: { content?: Array<{ type?: string; text?: string }> };
      } | null;

      return (callJson?.result?.content ?? [])
        .filter((p) => p.type === 'text' && p.text)
        .map((p) => p.text ?? '')
        .join('\n');
    } finally {
      if (sessionId) {
        await fetch(params.endpointUrl, {
          method: 'DELETE',
          headers: sessionHeaders,
          signal: AbortSignal.timeout(1500),
        }).catch(() => {});
      }
    }
  };

  const activeToken = runtimeAccessToken || env.swiggyMcpApiKey;
  try {
    return await run(activeToken);
  } catch (err) {
    const isUnauthorized =
      err instanceof Error && err.message.includes('HTTP 401');
    const activeRefresh = runtimeRefreshToken || env.swiggyMcpRefreshToken;
    if (isUnauthorized && activeRefresh && env.swiggyMcpClientId) {
      const renewed = await refreshSwiggyAccessToken(
        env.swiggyMcpClientId,
        activeRefresh,
        params.signal
      );
      if (renewed) return run(renewed);
    }
    throw err;
  }
}

function parseDineoutSpotsText(text: string): DineoutSpotDTO[] {
  const spots: DineoutSpotDTO[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    // Matches lines like:
    // 1. Lunch Box - AT -  | 4.6★ | ₹500 for two | Yelahanka (ID: 577863)
    const numMatch = line.match(/^\d+\.\s+(.+?)\s*\(ID:\s*([^)]+)\)\s*$/i);
    if (!numMatch) continue;
    const body = numMatch[1];
    const id = numMatch[2].trim();
    const parts = body.split('|').map((s) => s.trim());
    const namePart = (parts[0] ?? '').replace(/\s*-\s*$/, '').trim();
    if (!namePart) continue;

    let rating: number | null = null;
    let costForTwo: number | null = null;
    let locality = 'Nearby Campus';
    const cuisines: string[] = [];
    let offerText: string | null = null;

    for (let i = 1; i < parts.length; i++) {
      const seg = parts[i];
      if (!seg) continue;
      const rMatch = seg.match(/(\d+(?:\.\d+)?)★/);
      if (rMatch) {
        const n = Number(rMatch[1]);
        rating = n > 0 ? n : null;
        continue;
      }
      const cMatch = seg.match(/(?:₹|Rs\.?\s*)(\d+)/i);
      if (cMatch) {
        costForTwo = Number(cMatch[1]);
        continue;
      }
      if (/off|discount|deal|flat/i.test(seg)) {
        offerText = seg;
        continue;
      }
      if (i === parts.length - 1) {
        locality = seg;
      } else {
        cuisines.push(seg);
      }
    }

    spots.push({
      id,
      name: namePart,
      locality,
      rating,
      cost_for_two_inr: costForTwo,
      cuisines: cuisines.length ? cuisines : ['Dineout'],
      offer_text: offerText,
      slots: [],
      source: 'swiggy_dineout',
    });
  }
  return spots;
}

function extractTimeSlotsFromText(text: string): string[] {
  const matches = text.match(/\b(?:[01]?\d|2[0-3]):[0-5]\d(?:\s?(?:AM|PM))?\b/gi) ?? [];
  return Array.from(new Set(matches.map((s) => s.trim()))).slice(0, 8);
}

export async function fetchSwiggyDineoutSpots(params: {
  lat: number;
  lng: number;
  query: string;
  restaurantId?: string | null;
  dateIst: string;
}): Promise<{
  source: 'swiggy_dineout' | 'campus_curated';
  spots: DineoutSpotDTO[];
  selectedSpotDetails?: { id: string; summary: string; slots: string[] };
}> {
  const env = getServerEnv();
  const endpointUrl = env.swiggyMcpDineoutUrl;
  const cacheKey = `${params.lat.toFixed(3)}:${params.lng.toFixed(3)}:${params.query.toLowerCase()}`;

  let source: 'swiggy_dineout' | 'campus_curated' = 'campus_curated';
  let spots: DineoutSpotDTO[] = CURATED_DINEOUT_FALLBACK;

  const cached = dineoutCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    source = cached.source;
    spots = cached.spots;
  } else if (endpointUrl && env.swiggyMcpApiKey) {
    try {
      const text = await invokeSwiggyMcpTool({
        endpointUrl,
        toolName: 'search_restaurants_dineout',
        args: {
          query: params.query || 'dinner',
          latitude: params.lat,
          longitude: params.lng,
          limit: 6,
        },
        signal: AbortSignal.timeout(MCP_TIMEOUT_MS),
      });
      const parsed = parseDineoutSpotsText(text);
      if (parsed.length > 0) {
        source = 'swiggy_dineout';
        spots = parsed;
        dineoutCache.set(cacheKey, {
          source,
          spots,
          expiresAt: Date.now() + MCP_CACHE_TTL_MS,
        });
      }
    } catch (err) {
      console.warn('[SwiggyDineoutMCP] Falling back to curated campus spots:', err);
    }
  }

  let selectedSpotDetails:
    | { id: string; summary: string; slots: string[] }
    | undefined;

  if (params.restaurantId) {
    const curatedHit = CURATED_DINEOUT_FALLBACK.find(
      (s) => s.id === params.restaurantId
    );
    if (curatedHit || !endpointUrl || !env.swiggyMcpApiKey) {
      selectedSpotDetails = {
        id: params.restaurantId,
        summary: curatedHit
          ? `${curatedHit.name} (${curatedHit.locality}) · ${curatedHit.offer_text ?? 'Student-friendly group seating'}`
          : 'Walk-in and group table seating available near campus.',
        slots: curatedHit?.slots ?? ['13:00', '19:30', '20:30'],
      };
    } else {
      try {
        const signal = AbortSignal.timeout(MCP_TIMEOUT_MS);
        const [detailsRes, slotsRes] = await Promise.allSettled([
          invokeSwiggyMcpTool({
            endpointUrl,
            toolName: 'get_restaurant_details',
            args: {
              restaurantId: params.restaurantId,
              latitude: params.lat,
              longitude: params.lng,
            },
            signal,
          }),
          invokeSwiggyMcpTool({
            endpointUrl,
            toolName: 'get_available_slots',
            args: {
              restaurantId: params.restaurantId,
              date: params.dateIst,
              latitude: params.lat,
              longitude: params.lng,
            },
            signal,
          }),
        ]);

        const detailText =
          detailsRes.status === 'fulfilled' ? detailsRes.value : '';
        const slotText = slotsRes.status === 'fulfilled' ? slotsRes.value : '';
        const slots = extractTimeSlotsFromText(slotText || detailText);
        const firstLines = detailText
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 3)
          .join(' · ');

        selectedSpotDetails = {
          id: params.restaurantId,
          summary:
            firstLines ||
            'Live Swiggy Dineout restaurant details fetched. Check available table slots below.',
          slots,
        };
      } catch (err) {
        console.warn('[SwiggyDineoutMCP] Details/slots lookup fallback:', err);
        selectedSpotDetails = {
          id: params.restaurantId,
          summary: 'Live table slots temporarily unavailable. Walk-in seating may be available.',
          slots: [],
        };
      }
    }
  }

  return { source, spots, selectedSpotDetails };
}

// =============================================================================
// Live Swiggy Food Price Benchmark (10-min Cache) for Savings Calculator
// =============================================================================

interface PriceBenchmarkCache {
  avgPriceInr: number;
  sampleCount: number;
  source: 'swiggy_food' | 'campus_menu';
  expiresAt: number;
}

const benchmarkCache = new Map<string, PriceBenchmarkCache>();

export async function fetchLiveSwiggyPriceBenchmark(params: {
  lat: number | null;
  lng: number | null;
  campusId: string | null;
}): Promise<{
  avgPriceInr: number | null;
  sampleCount: number;
  source: 'swiggy_food' | 'campus_menu';
}> {
  const env = getServerEnv();
  const key = `${params.campusId ?? 'default'}:${params.lat?.toFixed(2) ?? 'x'}:${params.lng?.toFixed(2) ?? 'x'}`;
  const hit = benchmarkCache.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return {
      avgPriceInr: hit.avgPriceInr,
      sampleCount: hit.sampleCount,
      source: hit.source,
    };
  }

  if (env.swiggyMcpEndpointUrl && env.swiggyMcpApiKey && params.lat != null && params.lng != null) {
    try {
      const text = await invokeSwiggyMcpTool({
        endpointUrl: env.swiggyMcpEndpointUrl,
        toolName: 'search_menu',
        args: {
          query: 'thali',
          latitude: params.lat,
          longitude: params.lng,
        },
        signal: AbortSignal.timeout(4500),
      });
      const dishes = parseSwiggyMcpTextDishes(text, 'lunch');
      const prices = dishes
        .map((d) => d.price_inr)
        .filter((p) => Number.isFinite(p) && p >= 40 && p <= 800)
        .sort((a, b) => a - b);
      if (prices.length > 0) {
        const median = prices[Math.floor(prices.length / 2)];
        const avgPriceInr = Math.round(Math.min(250, Math.max(80, median)));
        benchmarkCache.set(key, {
          avgPriceInr,
          sampleCount: prices.length,
          source: 'swiggy_food',
          expiresAt: Date.now() + 10 * 60 * 1000,
        });
        return {
          avgPriceInr,
          sampleCount: prices.length,
          source: 'swiggy_food',
        };
      }
    } catch {
      // Fall through to campus menu benchmark
    }
  }

  const fallback = await queryCampusFallback(params.campusId);
  const prices = fallback.dishes
    .map((d) => d.price_inr)
    .filter((p) => Number.isFinite(p) && p > 0);
  if (prices.length > 0) {
    const avg = Math.round(prices.reduce((a, b) => a + b, 0) / prices.length);
    benchmarkCache.set(key, {
      avgPriceInr: avg,
      sampleCount: prices.length,
      source: 'campus_menu',
      expiresAt: Date.now() + 10 * 60 * 1000,
    });
    return {
      avgPriceInr: avg,
      sampleCount: prices.length,
      source: 'campus_menu',
    };
  }

  return { avgPriceInr: null, sampleCount: 0, source: 'campus_menu' };
}
