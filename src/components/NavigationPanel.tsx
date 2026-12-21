import React from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  CornerUpLeft,
  CornerUpRight,
  ExternalLink,
  Navigation,
  Phone,
  Play,
  Square,
  XCircle,
  ArrowUp,
} from 'lucide-react';
import type {
  CachedRouteSnapshot,
  DeliveryStop,
  DepotLocation,
  LatLngPoint,
  RouteSettings,
} from '../types/delivery';
import {
  buildExternalGoogleMapsUrl,
  formatDistance,
  formatDuration,
  formatEtaClock,
  haversineDistanceMeters,
} from '../utils/geo';

interface NavigationPanelProps {
  depot: DepotLocation | null;
  stops: DeliveryStop[];
  activeStop: DeliveryStop | null;
  routeSnapshot: CachedRouteSnapshot | null;
  settings: RouteSettings;
  userPosition: LatLngPoint | null;
  isTrackingGps: boolean;
  isSimulating: boolean;
  gpsError: string | null;
  onStartGps: () => void;
  onStopGps: () => void;
  onToggleSimulation: () => void;
  onMarkStatus: (stop: DeliveryStop, mode: 'delivered' | 'failed') => void;
  onSelectStop: (id: string) => void;
}

function ManeuverIcon({maneuver}: {maneuver?: string}) {
  const m = (maneuver ?? '').toUpperCase();
  if (m.includes('LEFT')) return <CornerUpLeft className="w-5 h-5" />;
  if (m.includes('RIGHT')) return <CornerUpRight className="w-5 h-5" />;
  if (m.includes('MERGE') || m.includes('RAMP')) return <ArrowUpRight className="w-5 h-5" />;
  return <ArrowUp className="w-5 h-5" />;
}

export const NavigationPanel: React.FC<NavigationPanelProps> = ({
  depot,
  stops,
  activeStop,
  routeSnapshot,
  settings,
  userPosition,
  isTrackingGps,
  isSimulating,
  gpsError,
  onStartGps,
  onStopGps,
  onToggleSimulation,
  onMarkStatus,
  onSelectStop,
}) => {
  const activeLeg =
    activeStop && routeSnapshot
      ? routeSnapshot.legs.find((l) => l.toStopId === activeStop.id) ?? null
      : null;

  const liveDistance =
    activeStop?.location && (userPosition || depot?.location)
      ? haversineDistanceMeters(userPosition ?? depot!.location, activeStop.location)
      : activeLeg?.distanceMeters ?? null;

  const pendingCount = stops.filter((s) => s.status === 'pending').length;

  return (
    <div className="space-y-5 pb-20 lg:pb-6">
      {/* Live GPS Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={isTrackingGps ? onStopGps : onStartGps}
          className={`flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            isTrackingGps
              ? 'bg-red-700 text-white hover:bg-red-800'
              : 'bg-blue-700 text-white hover:bg-blue-800'
          }`}
        >
          {isTrackingGps ? (
            <>
              <Square className="w-3.5 h-3.5 fill-current" />
              Arrêter GPS
            </>
          ) : (
            <>
              <Navigation className="w-4 h-4" />
              Activer GPS
            </>
          )}
        </button>

        {stops.some((s) => s.location) && (
          <button
            type="button"
            onClick={onToggleSimulation}
            className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
              isSimulating
                ? 'border-blue-700 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {isSimulating ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isSimulating ? 'Stop simu' : 'Simuler'}
          </button>
        )}
      </div>

      {gpsError && (
        <div role="alert" className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
          {gpsError}
        </div>
      )}

      {/* Next Stop Hero Card */}
      {activeStop ? (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-blue-700 dark:text-blue-400">
                Prochain arrêt ({activeStop.orderIndex + 1}/{stops.length})
              </div>
              <h3 className="mt-1 text-lg font-bold text-slate-900 dark:text-white leading-snug">
                {activeStop.clientName || 'Client'}
              </h3>
              <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400 leading-snug">
                {activeStop.address}
              </p>
            </div>
            <div className="text-right shrink-0 font-mono tabular-nums">
              <div className="text-lg font-bold text-slate-900 dark:text-white">
                {liveDistance !== null ? formatDistance(liveDistance) : '—'}
              </div>
              {activeLeg && (
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {formatDuration(activeLeg.durationSeconds)} · {formatEtaClock(activeLeg.durationSeconds)}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
            <span>{activeStop.parcels} colis</span>
            {activeStop.timeWindow && (
              <>
                <span aria-hidden="true">·</span>
                <span>Créneau {activeStop.timeWindow}</span>
              </>
            )}
            {activeStop.priority === 'urgent' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-sans font-semibold text-amber-700 dark:text-amber-400">
                  Urgent
                </span>
              </>
            )}
          </div>

          {activeStop.notes && (
            <div className="rounded-xl bg-slate-100 dark:bg-slate-900 px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-300">
              {activeStop.notes}
            </div>
          )}

          {/* Primary delivery validation actions */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onMarkStatus(activeStop, 'delivered')}
              className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 active:scale-[0.98] transition-all cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              Livré
            </button>
            <button
              type="button"
              onClick={() => onMarkStatus(activeStop, 'failed')}
              className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-sm font-semibold hover:bg-red-100 dark:hover:bg-red-900/50 transition-colors cursor-pointer"
            >
              <XCircle className="w-4 h-4" />
              Absent
            </button>
          </div>

          {/* Quick call & external Google Maps handoff */}
          <div className="flex items-center gap-2 pt-1">
            {activeStop.phone && (
              <a
                href={`tel:${activeStop.phone}`}
                className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Phone className="w-3.5 h-3.5" />
                Appeler
              </a>
            )}
            <a
              href={buildExternalGoogleMapsUrl(
                activeStop,
                userPosition ?? depot?.location,
                settings.travelMode
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200 dark:border-blue-900 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Ouvrir dans Google Maps
            </a>
          </div>
        </section>
      ) : (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-6 text-center">
          <CheckCircle2 className="w-8 h-8 text-emerald-700 dark:text-emerald-400 mx-auto" />
          <h3 className="mt-2.5 text-sm font-bold text-slate-900 dark:text-white">
            {stops.length === 0 ? 'Aucune livraison programmée' : 'Tournée terminée'}
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {stops.length === 0
              ? 'Ajoutez vos arrêts depuis l’onglet Tournée pour démarrer le guidage GPS.'
              : 'Tous les arrêts de cette tournée ont été traités.'}
          </p>
        </div>
      )}

      {/* Turn-by-turn steps for the active leg */}
      {activeLeg && activeLeg.steps.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-900 dark:text-white">
              Instructions de guidage ({activeLeg.steps.length} étapes)
            </h4>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {routeSnapshot?.source === 'google_routes' ? 'Google Routes' : 'Cap hors-ligne'}
            </span>
          </div>
          <ol className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
            {activeLeg.steps.map((step, idx) => (
              <li key={idx} className="px-4 py-3 flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0 mt-0.5">
                  <ManeuverIcon maneuver={step.maneuver} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100 leading-snug">
                    {step.instruction}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {formatDistance(step.distanceMeters)}
                    {step.durationSeconds > 0 && ` · ${formatDuration(step.durationSeconds)}`}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Remaining queue preview */}
      {pendingCount > 1 && (
        <section className="space-y-2">
          <h4 className="text-xs font-bold text-slate-900 dark:text-white">
            Arrêts suivants ({pendingCount - 1})
          </h4>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
            {stops
              .filter((s) => s.status === 'pending' && s.id !== activeStop?.id)
              .slice(0, 5)
              .map((stop) => (
                <button
                  key={stop.id}
                  type="button"
                  onClick={() => onSelectStop(stop.id)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-900 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-mono text-xs font-bold tabular-nums flex items-center justify-center shrink-0">
                      {stop.orderIndex + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {stop.clientName || stop.address}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {stop.address}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                    {stop.parcels} col.
                  </span>
                </button>
              ))}
          </div>
        </section>
      )}
    </div>
  );
};
