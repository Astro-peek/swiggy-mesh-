import type { NextRequest } from 'next/server';
import type { DiscoveryDineoutResponse } from '@/types/api';
import type { CampusRow } from '@/lib/db-types';
import { requireRole } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { fetchSwiggyDineoutSpots } from '@/lib/mcp';
import { getIstToday } from '@/lib/ist';
import { apiSuccess, handleRouteError } from '@/lib/response';

const DEFAULT_LAT = 12.9716;
const DEFAULT_LNG = 77.5946;

export async function GET(req: NextRequest) {
  try {
    const { profile } = await requireRole(req, ['student', 'ops']);
    const supabase = getSupabaseAdmin();

    const searchParams = req.nextUrl.searchParams;
    const query = (searchParams.get('q') ?? 'dinner').trim().slice(0, 60) || 'dinner';
    const restaurantId = (searchParams.get('restaurant_id') ?? '').trim() || null;
    const dateIst = (searchParams.get('date') ?? '').trim() || getIstToday();

    let lat = DEFAULT_LAT;
    let lng = DEFAULT_LNG;

    if (profile.campus_id) {
      const { data } = await supabase
        .from('campuses')
        .select('lat, lng')
        .eq('id', profile.campus_id)
        .maybeSingle();
      const campus = data as Pick<CampusRow, 'lat' | 'lng'> | null;
      if (campus?.lat != null && campus?.lng != null) {
        lat = Number(campus.lat);
        lng = Number(campus.lng);
      }
    }

    const result = await fetchSwiggyDineoutSpots({
      lat,
      lng,
      query,
      restaurantId,
      dateIst,
    });

    const payload: DiscoveryDineoutResponse = {
      source: result.source,
      spots: result.spots,
      ...(result.selectedSpotDetails
        ? { selected_spot_details: result.selectedSpotDetails }
        : {}),
    };

    return apiSuccess(payload, {
      fallbackUsed: result.source !== 'swiggy_dineout',
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
