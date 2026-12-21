import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import type {MapMouseEvent} from '@vis.gl/react-google-maps';
import {Flag, Navigation, Phone, ExternalLink} from 'lucide-react';
import type {
  CachedRouteSnapshot,
  DeliveryStop,
  DepotLocation,
  LatLngPoint,
  RouteLegInfo,
  RouteSettings,
  RouteStepInfo,
} from '../types/delivery';
import {buildExternalGoogleMapsUrl, downsamplePath, formatDistance, formatDuration} from '../utils/geo';

interface GoogleMapViewProps {
  tourId: string;
  depot: DepotLocation | null;
  stops: DeliveryStop[];
  settings: RouteSettings;
  userPosition: LatLngPoint | null;
  userHeading: number | null;
  selectedStopId: string | null;
  activeStopId: string | null;
  pickMode: 'none' | 'depot' | 'stop';
  optimizeNonce: number;
  routeSnapshot: CachedRouteSnapshot | null;
  onSelectStop: (id: string | null) => void;
  onMapPick: (point: LatLngPoint) => void;
  onRouteComputed: (snapshot: CachedRouteSnapshot, optimizedOrder?: string[]) => void;
  onRouteError: (msg: string | null) => void;
  onQuickStatus: (stop: DeliveryStop, action: 'delivered' | 'failed') => void;
  onRouteLoadingChange: (loading: boolean) => void;
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

function serializePt(pt?: LatLngPoint | null): string {
  if (!pt) return '';
  return `${pt.lat.toFixed(5)},${pt.lng.toFixed(5)}`;
}

function getLatLngLiteral(
  pt: google.maps.LatLng | google.maps.LatLngLiteral | null | undefined
): LatLngPoint | undefined {
  if (!pt) return undefined;
  const lat = typeof pt.lat === 'function' ? pt.lat() : pt.lat;
  const lng = typeof pt.lng === 'function' ? pt.lng() : pt.lng;
  if (typeof lat === 'number' && typeof lng === 'number') return {lat, lng};
  return undefined;
}

interface RouteControllerProps {
  tourId: string;
  depot: DepotLocation | null;
  stops: DeliveryStop[];
  settings: RouteSettings;
  optimizeNonce: number;
  routeSnapshot: CachedRouteSnapshot | null;
  onRouteComputed: (snapshot: CachedRouteSnapshot, optimizedOrder?: string[]) => void;
  onRouteError: (msg: string | null) => void;
  onRouteLoadingChange: (loading: boolean) => void;
}

/**
 * Manages Route.computeRoutes() requests, native polyline overlays in useRef,
 * traffic layer, and viewport fitting with strict primitive dependencies.
 */
const RouteController: React.FC<RouteControllerProps> = ({
  tourId,
  depot,
  stops,
  settings,
  optimizeNonce,
  routeSnapshot,
  onRouteComputed,
  onRouteError,
  onRouteLoadingChange,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const mapsLib = useMapsLibrary('maps');
  const coreLib = useMapsLibrary('core');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const trafficLayerRef = useRef<google.maps.TrafficLayer | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const lastOptimizeNonceRef = useRef<number>(optimizeNonce);
  const inFlightRef = useRef<{key: string; promise: ComputeRoutesPromise} | null>(null);

  const stopsRef = useRef(stops);
  const depotRef = useRef(depot);
  const settingsRef = useRef(settings);
  const onRouteComputedRef = useRef(onRouteComputed);
  const onRouteErrorRef = useRef(onRouteError);
  const onRouteLoadingChangeRef = useRef(onRouteLoadingChange);

  useEffect(() => {
    stopsRef.current = stops;
    depotRef.current = depot;
    settingsRef.current = settings;
    onRouteComputedRef.current = onRouteComputed;
    onRouteErrorRef.current = onRouteError;
    onRouteLoadingChangeRef.current = onRouteLoadingChange;
  });

  // Manage live TrafficLayer
  useEffect(() => {
    if (!map || !mapsLib) return;
    if (!trafficLayerRef.current) {
      trafficLayerRef.current = new mapsLib.TrafficLayer();
    }
    trafficLayerRef.current.setMap(settings.showTraffic ? map : null);
    return () => {
      trafficLayerRef.current?.setMap(null);
    };
  }, [map, mapsLib, settings.showTraffic]);

  const locatedStops = useMemo(() => stops.filter((s) => !!s.location), [stops]);

  const originKey = depot?.location
    ? serializePt(depot.location)
    : locatedStops[0]?.location
      ? serializePt(locatedStops[0].location)
      : '';

  const destinationPoint = settings.returnToDepot && depot?.location
    ? depot.location
    : locatedStops.length > 0
      ? locatedStops[locatedStops.length - 1].location ?? null
      : null;

  const destinationKey = serializePt(destinationPoint);

  const intermediateStops = useMemo(() => {
    if (locatedStops.length === 0) return [];
    if (depot?.location) {
      return settings.returnToDepot ? locatedStops : locatedStops.slice(0, -1);
    }
    return locatedStops.slice(1, -1);
  }, [depot, locatedStops, settings.returnToDepot]);

  const intermediatesKey = intermediateStops
    .map((s) => `${s.id}@${serializePt(s.location)}`)
    .join('|');

  const routeKey = [
    tourId,
    originKey,
    destinationKey,
    intermediatesKey,
    settings.travelMode,
    settings.returnToDepot ? '1' : '0',
    settings.avoidTolls ? '1' : '0',
    settings.avoidHighways ? '1' : '0',
    `opt:${optimizeNonce}`,
  ].join('::');

  // If we already have a cached path from offline mode and no live route yet, draw subtle fallback
  useEffect(() => {
    if (!map || !mapsLib) return;
    if (polylinesRef.current.length > 0) return;
    if (!routeSnapshot?.pathPoints || routeSnapshot.pathPoints.length < 2) return;
    if (routeSnapshot.source !== 'offline_estimate') return;

    const poly = new mapsLib.Polyline({
      path: routeSnapshot.pathPoints,
      geodesic: true,
      strokeColor: '#64748B',
      strokeOpacity: 0.75,
      strokeWeight: 4,
      map,
    });
    polylinesRef.current = [poly];
  }, [map, mapsLib, routeSnapshot]);

  // Fit bounds when stops change initially even before a route is computed
  const hasFitInitialRef = useRef<string | null>(null);
  useEffect(() => {
    if (!map || !coreLib) return;
    const pointsKey = `${tourId}:${serializePt(depot?.location)}:${locatedStops
      .map((s) => serializePt(s.location))
      .join(',')}`;
    if (pointsKey === hasFitInitialRef.current) return;
    const pts: LatLngPoint[] = [];
    if (depot?.location) pts.push(depot.location);
    for (const s of locatedStops) {
      if (s.location) pts.push(s.location);
    }
    if (pts.length === 0) return;
    hasFitInitialRef.current = pointsKey;
    if (pts.length === 1) {
      map.setCenter(pts[0]);
      map.setZoom(14);
      return;
    }
    const bounds = new coreLib.LatLngBounds();
    pts.forEach((p) => bounds.extend(p));
    map.fitBounds(bounds, {top: 72, right: 48, bottom: 120, left: 48});
  }, [map, coreLib, tourId, depot, locatedStops]);

  useEffect(() => {
    const canRoute =
      !!originKey &&
      !!destinationKey &&
      (depot?.location ? locatedStops.length >= 1 : locatedStops.length >= 2);

    if (!canRoute) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      inFlightRef.current = null;
      onRouteErrorRef.current(null);
      onRouteLoadingChangeRef.current(false);
      return;
    }

    if (!routesLib || !map) return;

    if (lastFetchedKeyRef.current === routeKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      onRouteLoadingChangeRef.current(false);
      return;
    }

    const shouldOptimize =
      optimizeNonce !== lastOptimizeNonceRef.current && intermediateStops.length >= 2;

    let cancelled = false;
    let activePromise: ComputeRoutesPromise;

    if (inFlightRef.current?.key === routeKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];

      const currentDepot = depotRef.current;
      const currentSettings = settingsRef.current;
      const currentLocated = stopsRef.current.filter((s) => !!s.location);

      const origin: LatLngPoint = currentDepot?.location ?? currentLocated[0].location!;
      const destination: LatLngPoint =
        currentSettings.returnToDepot && currentDepot?.location
          ? currentDepot.location
          : currentLocated[currentLocated.length - 1].location!;

      const intermediatesList = currentDepot?.location
        ? currentSettings.returnToDepot
          ? currentLocated
          : currentLocated.slice(0, -1)
        : currentLocated.slice(1, -1);

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin,
        destination,
        ...(intermediatesList.length > 0
          ? {
              intermediates: intermediatesList.map((s) => ({
                location: s.location!,
              })),
            }
          : {}),
        travelMode: currentSettings.travelMode,
        language: 'fr',
        region: 'FR',
        ...(currentSettings.avoidTolls || currentSettings.avoidHighways
          ? {
              routeModifiers: {
                avoidTolls: currentSettings.avoidTolls,
                avoidHighways: currentSettings.avoidHighways,
              },
            }
          : {}),
        ...(shouldOptimize ? {optimizeWaypointOrder: true} : {}),
        fields: [
          'path',
          'distanceMeters',
          'durationMillis',
          'viewport',
          'legs',
          'optimizedIntermediateWaypointIndices',
        ],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = {key: routeKey, promise: activePromise};
    }

    onRouteErrorRef.current(null);
    onRouteLoadingChangeRef.current(true);

    activePromise
      .then(({routes}) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === routeKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = routeKey;
        lastOptimizeNonceRef.current = optimizeNonce;
        onRouteLoadingChangeRef.current(false);

        if (!routes || routes.length === 0) {
          onRouteErrorRef.current('Aucun itinéraire trouvé pour ces arrêts.');
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#1D4ED8',
            strokeOpacity: 0.92,
            strokeWeight: 5,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport, {top: 72, right: 48, bottom: 120, left: 48});
        }

        const currentDepot = depotRef.current;
        const currentSettings = settingsRef.current;
        const currentLocated = stopsRef.current.filter((s) => !!s.location);

        const optIndices = primaryRoute.optimizedIntermediateWaypointIndices;
        let orderedStopIds = currentLocated.map((s) => s.id);
        if (shouldOptimize && Array.isArray(optIndices) && optIndices.length > 0) {
          const intermediatesList = currentDepot?.location
            ? currentSettings.returnToDepot
              ? currentLocated
              : currentLocated.slice(0, -1)
            : currentLocated.slice(1, -1);

          const reorderedIntermediates = optIndices
            .map((i) => intermediatesList[i])
            .filter(Boolean);

          if (currentDepot?.location) {
            orderedStopIds = currentSettings.returnToDepot
              ? reorderedIntermediates.map((s) => s.id)
              : [
                  ...reorderedIntermediates.map((s) => s.id),
                  currentLocated[currentLocated.length - 1].id,
                ];
          } else {
            orderedStopIds = [
              currentLocated[0].id,
              ...reorderedIntermediates.map((s) => s.id),
              currentLocated[currentLocated.length - 1].id,
            ];
          }
        }

        // Extract clean leg/step summaries for offline reading & Turn-by-Turn view
        const orderedStopObjects = orderedStopIds
          .map((id) => currentLocated.find((s) => s.id === id))
          .filter((s): s is DeliveryStop => !!s);

        const legs: RouteLegInfo[] = (primaryRoute.legs ?? []).map((leg, legIdx) => {
          const fromLabel =
            legIdx === 0
              ? currentDepot?.label ?? orderedStopObjects[0]?.clientName ?? 'Départ'
              : orderedStopObjects[currentDepot?.location ? legIdx - 1 : legIdx]?.clientName ??
                `Arrêt ${legIdx}`;

          const targetStop = currentDepot?.location
            ? orderedStopObjects[legIdx]
            : orderedStopObjects[legIdx + 1];

          const toLabel =
            targetStop?.clientName ||
            targetStop?.address ||
            (currentSettings.returnToDepot && currentDepot ? currentDepot.label : 'Destination');

          const steps: RouteStepInfo[] = (leg.steps ?? []).map((step) => ({
            instruction: step.instructions || 'Poursuivre sur la route',
            maneuver: step.maneuver ? String(step.maneuver) : undefined,
            distanceMeters: step.distanceMeters ?? 0,
            durationSeconds: Math.round((step.staticDurationMillis ?? 0) / 1000),
            startLocation: getLatLngLiteral(step.startLocation),
            endLocation: getLatLngLiteral(step.endLocation),
          }));

          return {
            fromLabel,
            toStopId: targetStop?.id,
            toLabel,
            distanceMeters: leg.distanceMeters ?? 0,
            durationSeconds: Math.round((leg.durationMillis ?? 0) / 1000),
            steps,
          };
        });

        const rawPath: LatLngPoint[] = (primaryRoute.path ?? [])
          .map((pt) => getLatLngLiteral(pt))
          .filter((p): p is LatLngPoint => !!p);

        const now = new Date();
        const expires = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

        const snapshot: CachedRouteSnapshot = {
          tourId,
          source: 'google_routes',
          travelMode: currentSettings.travelMode,
          returnToDepot: currentSettings.returnToDepot,
          avoidTolls: currentSettings.avoidTolls,
          avoidHighways: currentSettings.avoidHighways,
          totalDistanceMeters: primaryRoute.distanceMeters ?? 0,
          totalDurationSeconds: Math.round((primaryRoute.durationMillis ?? 0) / 1000),
          orderedStopIds,
          pathPoints: downsamplePath(rawPath, 200),
          legs,
          savedAt: now.toISOString(),
          expiresAt: expires.toISOString(),
        };

        onRouteComputedRef.current(
          snapshot,
          shouldOptimize && Array.isArray(optIndices) && optIndices.length > 0
            ? orderedStopIds
            : undefined
        );
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === routeKey) {
          inFlightRef.current = null;
        }
        // Latch failed key so we never auto-retry 429/403/400
        lastFetchedKeyRef.current = routeKey;
        lastOptimizeNonceRef.current = optimizeNonce;
        onRouteLoadingChangeRef.current(false);

        const msg = String(err);
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('429')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          onRouteErrorRef.current('Quota de calcul d’itinéraire atteint. Mode estimation hors-ligne disponible.');
        } else {
          console.error('Route.computeRoutes failed:', err);
          onRouteErrorRef.current(
            'Impossible de calculer l’itinéraire Google Maps. Vérifiez les adresses ou utilisez le mode hors-ligne.'
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    routesLib,
    map,
    routeKey,
    originKey,
    destinationKey,
    intermediateStops.length,
    locatedStops.length,
    depot,
    optimizeNonce,
    tourId,
  ]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      trafficLayerRef.current?.setMap(null);
    };
  }, []);

  return null;
};

export const GoogleMapView: React.FC<GoogleMapViewProps> = ({
  tourId,
  depot,
  stops,
  settings,
  userPosition,
  userHeading,
  selectedStopId,
  activeStopId,
  pickMode,
  optimizeNonce,
  routeSnapshot,
  onSelectStop,
  onMapPick,
  onRouteComputed,
  onRouteError,
  onQuickStatus,
  onRouteLoadingChange,
}) => {
  const [infoStopId, setInfoStopId] = useState<string | null>(selectedStopId);

  useEffect(() => {
    setInfoStopId(selectedStopId);
  }, [selectedStopId]);

  const initialCenter = useMemo<LatLngPoint>(() => {
    if (depot?.location) return depot.location;
    if (userPosition) return userPosition;
    const first = stops.find((s) => s.location);
    if (first?.location) return first.location;
    // Neutral European default (Paris center) only for initial empty map view before user picks/searches
    return {lat: 48.8566, lng: 2.3522};
  }, [depot, userPosition, stops]);

  const selectedStop = useMemo(
    () => stops.find((s) => s.id === infoStopId && s.location) ?? null,
    [stops, infoStopId]
  );

  const selectedStopLeg = useMemo(() => {
    if (!selectedStop || !routeSnapshot) return null;
    return routeSnapshot.legs.find((l) => l.toStopId === selectedStop.id) ?? null;
  }, [selectedStop, routeSnapshot]);

  const handleMapClick = (e: MapMouseEvent) => {
    const ll = e.detail?.latLng;
    if (!ll) return;
    if (pickMode !== 'none') {
      onMapPick({lat: ll.lat, lng: ll.lng});
      return;
    }
    setInfoStopId(null);
    onSelectStop(null);
  };

  return (
    <div className="relative h-full w-full">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        defaultCenter={initialCenter}
        defaultZoom={12}
        gestureHandling="greedy"
        fullscreenControl={false}
        streetViewControl={false}
        mapTypeControl={false}
        onClick={handleMapClick}
        className={`h-full w-full ${pickMode !== 'none' ? 'cursor-crosshair' : ''}`}
      >
        <RouteController
          tourId={tourId}
          depot={depot}
          stops={stops}
          settings={settings}
          optimizeNonce={optimizeNonce}
          routeSnapshot={routeSnapshot}
          onRouteComputed={onRouteComputed}
          onRouteError={onRouteError}
          onRouteLoadingChange={onRouteLoadingChange}
        />

        {/* Depot Marker */}
        {depot?.location && (
          <AdvancedMarker
            position={depot.location}
            title={depot.label}
            zIndex={40}
          >
            <div className="flex items-center justify-center w-9 h-9 rounded-full bg-slate-900 text-white border-2 border-white shadow-lg">
              <Flag className="w-4 h-4" />
            </div>
          </AdvancedMarker>
        )}

        {/* Delivery Stop Numbered Markers */}
        {stops.map((stop, idx) => {
          if (!stop.location) return null;
          const isActive = stop.id === activeStopId;
          const isSelected = stop.id === infoStopId;
          const bgClass =
            stop.status === 'delivered'
              ? 'bg-emerald-700 text-white border-white'
              : stop.status === 'failed'
                ? 'bg-red-700 text-white border-white'
                : isActive
                  ? 'bg-blue-700 text-white border-white scale-110 ring-4 ring-blue-500/30'
                  : stop.priority === 'urgent'
                    ? 'bg-amber-600 text-white border-white'
                    : 'bg-white text-slate-900 border-blue-700';

          return (
            <AdvancedMarker
              key={stop.id}
              position={stop.location}
              title={`${idx + 1}. ${stop.clientName || stop.address}`}
              zIndex={isActive ? 50 : isSelected ? 45 : 20 + idx}
              onClick={() => {
                setInfoStopId(stop.id);
                onSelectStop(stop.id);
              }}
            >
              <button
                type="button"
                className={`flex items-center justify-center min-w-[34px] h-[34px] px-2 rounded-full border-2 shadow-md font-mono text-xs font-bold tabular-nums transition-transform cursor-pointer ${bgClass}`}
              >
                {idx + 1}
              </button>
            </AdvancedMarker>
          );
        })}

        {/* User Live GPS Marker */}
        {userPosition && (
          <AdvancedMarker position={userPosition} title="Ma position GPS" zIndex={60}>
            <div className="relative flex items-center justify-center w-9 h-9">
              <div className="w-8 h-8 rounded-full bg-blue-600/20 flex items-center justify-center">
                <div
                  className="w-5 h-5 rounded-full bg-blue-600 border-2 border-white shadow-md flex items-center justify-center"
                  style={
                    userHeading != null
                      ? {transform: `rotate(${userHeading}deg)`}
                      : undefined
                  }
                >
                  <Navigation className="w-3 h-3 text-white fill-white" />
                </div>
              </div>
            </div>
          </AdvancedMarker>
        )}

        {/* Selected Stop InfoWindow */}
        {selectedStop && selectedStop.location && (
          <InfoWindow
            position={selectedStop.location}
            pixelOffset={[0, -32]}
            onCloseClick={() => {
              setInfoStopId(null);
              onSelectStop(null);
            }}
          >
            <div className="min-w-[220px] max-w-[270px] p-1 text-slate-900">
              <div className="text-sm font-bold leading-snug">
                {selectedStop.orderIndex + 1}. {selectedStop.clientName || 'Client'}
              </div>
              <div className="text-xs text-slate-600 mt-0.5 leading-snug">
                {selectedStop.address}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 font-mono tabular-nums">
                <span>{selectedStop.parcels} colis</span>
                {selectedStop.timeWindow && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{selectedStop.timeWindow}</span>
                  </>
                )}
                {selectedStopLeg && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      {formatDistance(selectedStopLeg.distanceMeters)} ·{' '}
                      {formatDuration(selectedStopLeg.durationSeconds)}
                    </span>
                  </>
                )}
              </div>
              {selectedStop.notes && (
                <div className="mt-1.5 text-xs text-slate-700 bg-slate-100 rounded-md px-2 py-1">
                  {selectedStop.notes}
                </div>
              )}
              <div className="mt-2.5 flex items-center gap-1.5">
                {selectedStop.status === 'pending' && (
                  <>
                    <button
                      type="button"
                      onClick={() => onQuickStatus(selectedStop, 'delivered')}
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 cursor-pointer"
                    >
                      Livré
                    </button>
                    <button
                      type="button"
                      onClick={() => onQuickStatus(selectedStop, 'failed')}
                      className="px-2.5 py-1.5 rounded-lg bg-red-50 text-red-700 border border-red-200 text-xs font-semibold hover:bg-red-100 cursor-pointer"
                    >
                      Absent
                    </button>
                  </>
                )}
                {selectedStop.phone && (
                  <a
                    href={`tel:${selectedStop.phone}`}
                    className="p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
                    title="Appeler"
                  >
                    <Phone className="w-3.5 h-3.5" />
                  </a>
                )}
                <a
                  href={buildExternalGoogleMapsUrl(
                    selectedStop,
                    userPosition ?? depot?.location,
                    settings.travelMode
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-1.5 rounded-lg border border-slate-200 text-blue-700 hover:bg-blue-50"
                  title="Ouvrir dans Google Maps"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </InfoWindow>
        )}
      </GoogleMap>
    </div>
  );
};
