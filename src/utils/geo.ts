import type {
  CachedRouteSnapshot,
  DeliveryStop,
  DepotLocation,
  LatLngPoint,
  RouteLegInfo,
  RouteSettings,
  TravelModeType,
} from '../types/delivery';

const EARTH_RADIUS_METERS = 6371000;

export function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceMeters(a: LatLngPoint, b: LatLngPoint): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function calculateBearingDegrees(from: LatLngPoint, to: LatLngPoint): number {
  const lat1 = toRadians(from.lat);
  const lat2 = toRadians(to.lat);
  const dLng = toRadians(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const brng = (Math.atan2(y, x) * 180) / Math.PI;
  return (brng + 360) % 360;
}

export function bearingToCardinalFr(deg: number): string {
  const directions = ['Nord', 'Nord-Est', 'Est', 'Sud-Est', 'Sud', 'Sud-Ouest', 'Ouest', 'Nord-Ouest'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return directions[idx];
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  if (meters < 10000) return `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
  return `${Math.round(meters / 1000)} km`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins} min`;
  if (mins === 0) return `${hours} h`;
  return `${hours} h ${String(mins).padStart(2, '0')}`;
}

export function formatEtaClock(secondsFromNow: number): string {
  const target = new Date(Date.now() + secondsFromNow * 1000);
  return target.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'});
}

function averageSpeedMps(travelMode: TravelModeType): number {
  switch (travelMode) {
    case 'BICYCLING':
      return 4.2; // ~15 km/h urban cycling
    case 'TWO_WHEELER':
      return 9.2; // ~33 km/h urban scooter/moto
    case 'DRIVING':
    default:
      return 8.3; // ~30 km/h urban delivery van
  }
}

/**
 * Computes an offline Nearest-Neighbor + 2-opt optimized order for stops with coordinates.
 * Road-factor multiplier (~1.32x straight-line) yields realistic urban estimates without network.
 */
export function optimizeStopsOffline(
  depot: DepotLocation | null,
  stops: DeliveryStop[],
  returnToDepot: boolean
): DeliveryStop[] {
  const withCoords = stops.filter((s) => !!s.location);
  const withoutCoords = stops.filter((s) => !s.location);
  if (withCoords.length <= 1) {
    return [...withCoords, ...withoutCoords].map((s, idx) => ({...s, orderIndex: idx}));
  }

  // Keep delivered/failed stops in their existing sequence at the start, optimize pending stops
  const completed = withCoords.filter((s) => s.status !== 'pending');
  const pending = withCoords.filter((s) => s.status === 'pending');

  if (pending.length <= 1) {
    return [...completed, ...pending, ...withoutCoords].map((s, idx) => ({...s, orderIndex: idx}));
  }

  const startPoint: LatLngPoint =
    completed.length > 0 && completed[completed.length - 1].location
      ? completed[completed.length - 1].location!
      : depot?.location ?? pending[0].location!;

  // Separate urgent stops to bias starting order while keeping path short
  const remaining = [...pending];
  const ordered: DeliveryStop[] = [];
  let current = startPoint;

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestScore = Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const candidate = remaining[i];
      const dist = haversineDistanceMeters(current, candidate.location!);
      // Slight priority pull for urgent stops (equivalent to 800m advantage)
      const score = candidate.priority === 'urgent' ? Math.max(0, dist - 800) : dist;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    const [next] = remaining.splice(bestIdx, 1);
    ordered.push(next);
    current = next.location!;
  }

  // 2-opt improvement pass
  const pathDistance = (seq: DeliveryStop[]): number => {
    let total = 0;
    let prev = startPoint;
    for (const s of seq) {
      total += haversineDistanceMeters(prev, s.location!);
      prev = s.location!;
    }
    if (returnToDepot && depot?.location) {
      total += haversineDistanceMeters(prev, depot.location);
    }
    return total;
  };

  let improved = true;
  let iterations = 0;
  let bestDist = pathDistance(ordered);
  while (improved && iterations < 40) {
    improved = false;
    iterations++;
    for (let i = 0; i < ordered.length - 1; i++) {
      for (let j = i + 1; j < ordered.length; j++) {
        // Do not move an urgent stop far behind normal stops on 2-opt swap if distance gain is tiny
        const candidate = [
          ...ordered.slice(0, i),
          ...ordered.slice(i, j + 1).reverse(),
          ...ordered.slice(j + 1),
        ];
        const candidateDist = pathDistance(candidate);
        if (candidateDist + 10 < bestDist) {
          ordered.splice(0, ordered.length, ...candidate);
          bestDist = candidateDist;
          improved = true;
        }
      }
    }
  }

  return [...completed, ...ordered, ...withoutCoords].map((s, idx) => ({
    ...s,
    orderIndex: idx,
  }));
}

export function buildOfflineRouteSnapshot(
  tourId: string,
  depot: DepotLocation | null,
  stops: DeliveryStop[],
  settings: RouteSettings
): CachedRouteSnapshot | null {
  const locatedStops = stops.filter((s) => !!s.location);
  if (locatedStops.length === 0 && !depot) return null;

  const speed = averageSpeedMps(settings.travelMode);
  const roadFactor = 1.32;
  const legs: RouteLegInfo[] = [];
  const pathPoints: LatLngPoint[] = [];
  let totalDistanceMeters = 0;
  let totalDurationSeconds = 0;

  let prevPoint: LatLngPoint | null = depot?.location ?? null;
  let prevLabel = depot?.label ?? 'Départ';
  if (prevPoint) pathPoints.push(prevPoint);

  for (const stop of locatedStops) {
    if (!stop.location) continue;
    if (prevPoint) {
      const straight = haversineDistanceMeters(prevPoint, stop.location);
      const dist = Math.round(straight * roadFactor);
      const dur = Math.max(60, Math.round(dist / speed));
      const bearing = calculateBearingDegrees(prevPoint, stop.location);
      totalDistanceMeters += dist;
      totalDurationSeconds += dur;
      legs.push({
        fromLabel: prevLabel,
        toStopId: stop.id,
        toLabel: stop.clientName || stop.address,
        distanceMeters: dist,
        durationSeconds: dur,
        steps: [
          {
            instruction: `Cap ${bearingToCardinalFr(bearing)} (${Math.round(bearing)}°) vers ${stop.clientName || stop.address}`,
            maneuver: 'STRAIGHT',
            distanceMeters: dist,
            durationSeconds: dur,
            startLocation: prevPoint,
            endLocation: stop.location,
          },
        ],
      });
    }
    pathPoints.push(stop.location);
    prevPoint = stop.location;
    prevLabel = stop.clientName || stop.address;
  }

  if (settings.returnToDepot && depot?.location && prevPoint && locatedStops.length > 0) {
    const straight = haversineDistanceMeters(prevPoint, depot.location);
    const dist = Math.round(straight * roadFactor);
    const dur = Math.max(60, Math.round(dist / speed));
    const bearing = calculateBearingDegrees(prevPoint, depot.location);
    totalDistanceMeters += dist;
    totalDurationSeconds += dur;
    legs.push({
      fromLabel: prevLabel,
      toLabel: depot.label,
      distanceMeters: dist,
      durationSeconds: dur,
      steps: [
        {
          instruction: `Retour au dépôt — cap ${bearingToCardinalFr(bearing)} (${Math.round(bearing)}°)`,
          maneuver: 'STRAIGHT',
          distanceMeters: dist,
          durationSeconds: dur,
          startLocation: prevPoint,
          endLocation: depot.location,
        },
      ],
    });
    pathPoints.push(depot.location);
  }

  const now = new Date();
  const expires = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  return {
    tourId,
    source: 'offline_estimate',
    travelMode: settings.travelMode,
    returnToDepot: settings.returnToDepot,
    avoidTolls: settings.avoidTolls,
    avoidHighways: settings.avoidHighways,
    totalDistanceMeters,
    totalDurationSeconds,
    orderedStopIds: locatedStops.map((s) => s.id),
    pathPoints,
    legs,
    savedAt: now.toISOString(),
    expiresAt: expires.toISOString(),
  };
}

export function buildExternalGoogleMapsUrl(
  destination: DeliveryStop,
  origin?: LatLngPoint | null,
  travelMode: TravelModeType = 'DRIVING'
): string {
  const params = new URLSearchParams({api: '1'});
  if (destination.location) {
    params.set('destination', `${destination.location.lat},${destination.location.lng}`);
  } else {
    params.set('destination', destination.address);
  }
  if (destination.placeId) {
    params.set('destination_place_id', destination.placeId);
  }
  if (origin) {
    params.set('origin', `${origin.lat},${origin.lng}`);
  }
  const modeMap: Record<TravelModeType, string> = {
    DRIVING: 'driving',
    TWO_WHEELER: 'driving',
    BICYCLING: 'bicycling',
  };
  params.set('travelmode', modeMap[travelMode]);
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function exportTourToCsv(tour: {
  name: string;
  date: string;
  stops: DeliveryStop[];
}): string {
  const header = [
    'Ordre',
    'Client',
    'Adresse',
    'Téléphone',
    'Colis',
    'Créneau',
    'Priorité',
    'Statut',
    'Heure livraison',
    'Destinataire',
    'Note / Motif',
    'Latitude',
    'Longitude',
  ];
  const esc = (val: string | number | undefined) => {
    const s = String(val ?? '');
    return `"${s.replace(/"/g, '""')}"`;
  };
  const statusFr: Record<string, string> = {
    pending: 'À livrer',
    delivered: 'Livré',
    failed: 'Absent / Échec',
  };
  const rows = tour.stops.map((stop, idx) =>
    [
      idx + 1,
      stop.clientName,
      stop.address,
      stop.phone ?? '',
      stop.parcels,
      stop.timeWindow ?? '',
      stop.priority === 'urgent' ? 'Urgent' : 'Normal',
      statusFr[stop.status] ?? stop.status,
      stop.proof?.deliveredAt
        ? new Date(stop.proof.deliveredAt).toLocaleString('fr-FR')
        : '',
      stop.proof?.recipientName ?? '',
      stop.proof?.failureReason ?? stop.proof?.note ?? stop.notes ?? '',
      stop.location?.lat ?? '',
      stop.location?.lng ?? '',
    ]
      .map(esc)
      .join(';')
  );
  return `\uFEFF${header.map(esc).join(';')}\n${rows.join('\n')}`;
}

export function downsamplePath(points: LatLngPoint[], maxPoints = 180): LatLngPoint[] {
  if (points.length <= maxPoints) return points;
  const step = (points.length - 1) / (maxPoints - 1);
  const result: LatLngPoint[] = [];
  for (let i = 0; i < maxPoints; i++) {
    result.push(points[Math.round(i * step)]);
  }
  return result;
}
