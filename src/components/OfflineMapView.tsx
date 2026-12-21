import React, {useMemo, useState} from 'react';
import {Compass, LocateFixed, Minus, Plus, WifiOff} from 'lucide-react';
import type {
  CachedRouteSnapshot,
  DeliveryStop,
  DepotLocation,
  LatLngPoint,
} from '../types/delivery';
import {
  bearingToCardinalFr,
  calculateBearingDegrees,
  formatDistance,
  haversineDistanceMeters,
} from '../utils/geo';

interface OfflineMapViewProps {
  depot: DepotLocation | null;
  stops: DeliveryStop[];
  routeSnapshot: CachedRouteSnapshot | null;
  userPosition: LatLngPoint | null;
  userHeading: number | null;
  selectedStopId: string | null;
  activeStopId: string | null;
  onSelectStop: (id: string) => void;
  reason: 'manual' | 'network';
  onSwitchOnline?: () => void;
}

const SVG_W = 800;
const SVG_H = 600;
const PAD = 72;

/**
 * Interactive SVG schematic GPS canvas used when offline (manual offline mode
 * or lost connectivity). Renders cached polyline geometry, numbered stop pins,
 * compass heading, and live Haversine distance to the next stop.
 */
export const OfflineMapView: React.FC<OfflineMapViewProps> = ({
  depot,
  stops,
  routeSnapshot,
  userPosition,
  userHeading,
  selectedStopId,
  activeStopId,
  onSelectStop,
  reason,
  onSwitchOnline,
}) => {
  const [zoom, setZoom] = useState(1);

  const allPoints = useMemo<LatLngPoint[]>(() => {
    const pts: LatLngPoint[] = [];
    if (depot?.location) pts.push(depot.location);
    for (const s of stops) {
      if (s.location) pts.push(s.location);
    }
    if (userPosition) pts.push(userPosition);
    if (routeSnapshot?.pathPoints?.length) {
      for (const p of routeSnapshot.pathPoints) pts.push(p);
    }
    return pts;
  }, [depot, stops, userPosition, routeSnapshot]);

  const projection = useMemo(() => {
    if (allPoints.length === 0) return null;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (const p of allPoints) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    }

    const centerLat = (minLat + maxLat) / 2;
    const centerLng = (minLng + maxLng) / 2;
    const cosLat = Math.cos((centerLat * Math.PI) / 180) || 1;

    const rawSpanX = Math.max((maxLng - minLng) * cosLat, 0.008);
    const rawSpanY = Math.max(maxLat - minLat, 0.008);

    const usableW = (SVG_W - PAD * 2) * zoom;
    const usableH = (SVG_H - PAD * 2) * zoom;
    const scale = Math.min(usableW / rawSpanX, usableH / rawSpanY);

    const project = (pt: LatLngPoint) => ({
      x: SVG_W / 2 + (pt.lng - centerLng) * cosLat * scale,
      y: SVG_H / 2 - (pt.lat - centerLat) * scale,
    });

    const scaleBarMeters = (() => {
      const approxMetersFor100Px = ((100 / scale) * 111320) || 1000;
      const steps = [100, 200, 500, 1000, 2000, 5000, 10000, 20000];
      return steps.find((s) => s >= approxMetersFor100Px * 0.65) ?? 5000;
    })();

    const scaleBarPx = Math.max(
      40,
      Math.min(180, (scaleBarMeters / 111320) * scale)
    );

    return {project, scaleBarMeters, scaleBarPx};
  }, [allPoints, zoom]);

  const activeStop = useMemo(
    () => stops.find((s) => s.id === activeStopId && s.location) ?? null,
    [stops, activeStopId]
  );

  const compassInfo = useMemo(() => {
    const origin = userPosition ?? depot?.location ?? null;
    if (!origin || !activeStop?.location) return null;
    const dist = haversineDistanceMeters(origin, activeStop.location);
    const bearing = calculateBearingDegrees(origin, activeStop.location);
    return {
      dist,
      bearing,
      cardinal: bearingToCardinalFr(bearing),
    };
  }, [userPosition, depot, activeStop]);

  const polylineStr = useMemo(() => {
    if (!projection) return '';
    if (routeSnapshot?.pathPoints && routeSnapshot.pathPoints.length >= 2) {
      return routeSnapshot.pathPoints
        .map((p) => {
          const xy = projection.project(p);
          return `${xy.x.toFixed(1)},${xy.y.toFixed(1)}`;
        })
        .join(' ');
    }
    const pts: LatLngPoint[] = [];
    if (depot?.location) pts.push(depot.location);
    for (const s of stops) {
      if (s.location) pts.push(s.location);
    }
    if (pts.length < 2) return '';
    return pts
      .map((p) => {
        const xy = projection.project(p);
        return `${xy.x.toFixed(1)},${xy.y.toFixed(1)}`;
      })
      .join(' ');
  }, [projection, routeSnapshot, depot, stops]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-100 dark:bg-slate-950 select-none">
      {/* Subtle tactical cartographic grid background */}
      <svg
        className="h-full w-full"
        viewBox={`0 0 ${SVG_W} ${SVG_H}`}
        preserveAspectRatio="xMidYMid slice"
        role="img"
        aria-label="Carte schématique hors-ligne de la tournée"
      >
        <defs>
          <pattern id="offlineGrid" width="48" height="48" patternUnits="userSpaceOnUse">
            <path
              d="M 48 0 L 0 0 0 48"
              fill="none"
              className="stroke-slate-200 dark:stroke-slate-800/80"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect width={SVG_W} height={SVG_H} fill="url(#offlineGrid)" />

        {/* Cached route polyline */}
        {polylineStr && (
          <>
            <polyline
              points={polylineStr}
              fill="none"
              className="stroke-white dark:stroke-slate-900"
              strokeWidth="10"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.7"
            />
            <polyline
              points={polylineStr}
              fill="none"
              stroke={routeSnapshot?.source === 'google_routes' ? '#1D4ED8' : '#475569'}
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={routeSnapshot?.source === 'google_routes' ? undefined : '8 6'}
            />
          </>
        )}

        {/* Active vector guidance line from user/depot to active stop */}
        {projection && activeStop?.location && (userPosition || depot?.location) && (
          (() => {
            const p1 = projection.project(userPosition ?? depot!.location);
            const p2 = projection.project(activeStop.location);
            return (
              <line
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke="#2563EB"
                strokeWidth="2.5"
                strokeDasharray="5 5"
                opacity="0.65"
              />
            );
          })()
        )}

        {/* Depot pin */}
        {projection && depot?.location && (
          (() => {
            const p = projection.project(depot.location);
            return (
              <g transform={`translate(${p.x}, ${p.y})`}>
                <circle r="15" className="fill-slate-900 dark:fill-white stroke-white dark:stroke-slate-900" strokeWidth="3" />
                <text
                  textAnchor="middle"
                  dy="4"
                  className="fill-white dark:fill-slate-900 text-[10px] font-bold font-mono"
                >
                  D
                </text>
                <text
                  y="28"
                  textAnchor="middle"
                  className="fill-slate-700 dark:fill-slate-300 text-[11px] font-semibold"
                >
                  {depot.label}
                </text>
              </g>
            );
          })()
        )}

        {/* Delivery stop nodes */}
        {projection &&
          stops.map((stop, idx) => {
            if (!stop.location) return null;
            const p = projection.project(stop.location);
            const isSelected = stop.id === selectedStopId;
            const isActive = stop.id === activeStopId;
            const fill =
              stop.status === 'delivered'
                ? '#15803D'
                : stop.status === 'failed'
                  ? '#B91C1C'
                  : isActive
                    ? '#1D4ED8'
                    : stop.priority === 'urgent'
                      ? '#B45309'
                      : '#FFFFFF';
            const textFill =
              stop.status === 'pending' && !isActive && stop.priority !== 'urgent'
                ? '#0F172A'
                : '#FFFFFF';
            const stroke =
              stop.status === 'pending' && !isActive && stop.priority !== 'urgent'
                ? '#1D4ED8'
                : '#FFFFFF';

            return (
              <g
                key={stop.id}
                transform={`translate(${p.x}, ${p.y})`}
                onClick={() => onSelectStop(stop.id)}
                className="cursor-pointer"
              >
                {(isActive || isSelected) && (
                  <circle r="24" fill="#2563EB" opacity="0.18" />
                )}
                <circle r={isActive ? 17 : 14} fill={fill} stroke={stroke} strokeWidth="2.5" />
                <text
                  textAnchor="middle"
                  dy="4"
                  fill={textFill}
                  className="text-[11px] font-bold font-mono tabular-nums"
                >
                  {idx + 1}
                </text>
                <text
                  y={isActive ? 31 : 27}
                  textAnchor="middle"
                  className="fill-slate-800 dark:fill-slate-200 text-[10px] font-semibold"
                >
                  {(stop.clientName || stop.address).slice(0, 18)}
                </text>
              </g>
            );
          })}

        {/* User live GPS position marker */}
        {projection && userPosition && (
          (() => {
            const p = projection.project(userPosition);
            return (
              <g transform={`translate(${p.x}, ${p.y}) rotate(${userHeading ?? 0})`}>
                <circle r="18" fill="#2563EB" opacity="0.22" />
                <circle r="10" fill="#2563EB" stroke="#FFFFFF" strokeWidth="2.5" />
                <polygon points="0,-6 4,4 0,2 -4,4" fill="#FFFFFF" />
              </g>
            );
          })()
        )}
      </svg>

      {/* Top status strip inside offline canvas */}
      <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto inline-flex items-center gap-2 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-amber-300 dark:border-amber-700/70 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300 shadow-sm backdrop-blur-sm">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>
            {reason === 'manual'
              ? 'Carte schématique hors-ligne'
              : 'Réseau indisponible · Vue hors-ligne'}
          </span>
        </div>

        {reason === 'manual' && onSwitchOnline && (
          <button
            type="button"
            onClick={onSwitchOnline}
            className="pointer-events-auto min-h-[36px] px-3 py-1.5 rounded-xl bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 shadow-sm cursor-pointer whitespace-nowrap shrink-0"
          >
            Repasser en ligne
          </button>
        )}
      </div>

      {/* Empty state if no coordinates cached */}
      {allPoints.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center p-6 pointer-events-none">
          <div className="max-w-sm rounded-2xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 p-6 text-center shadow-sm">
            <Compass className="w-8 h-8 text-slate-400 mx-auto" />
            <h3 className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
              Aucun point géolocalisé en cache
            </h3>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Ajoutez vos arrêts avec coordonnées GPS ou préparez votre tournée en ligne avant de passer en mode hors-ligne.
            </p>
          </div>
        </div>
      )}

      {/* Compass heading readout to active stop */}
      {compassInfo && activeStop && (
        <div className="absolute bottom-4 left-4 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 shadow-sm backdrop-blur-sm">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Prochain arrêt à vol d’oiseau
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white font-mono tabular-nums">
            <Compass className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            <span>{formatDistance(compassInfo.dist)}</span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span className="font-sans text-xs font-semibold text-slate-700 dark:text-slate-300">
              {compassInfo.cardinal} ({Math.round(compassInfo.bearing)}°)
            </span>
          </div>
        </div>
      )}

      {/* Scale & Zoom controls */}
      <div className="absolute bottom-4 right-4 flex flex-col items-end gap-2">
        {projection && (
          <div className="flex flex-col items-end gap-1 rounded-lg bg-white/90 dark:bg-slate-900/90 px-2 py-1 text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800">
            <span>{formatDistance(projection.scaleBarMeters)}</span>
            <div
              className="h-1 bg-slate-700 dark:bg-slate-300 rounded-full"
              style={{width: `${projection.scaleBarPx}px`}}
            />
          </div>
        )}
        <div className="flex items-center gap-1 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 p-1 shadow-sm">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.25).toFixed(2)))}
            aria-label="Dézoomer"
            className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            aria-label="Recentrer"
            className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <LocateFixed className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
            aria-label="Zoomer"
            className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
