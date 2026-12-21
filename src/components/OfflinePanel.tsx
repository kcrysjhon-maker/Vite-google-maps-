import React from 'react';
import {
  CheckCircle2,
  Database,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {CachedRouteSnapshot, SyncAction} from '../types/delivery';
import {estimateStorageUsageKb} from '../utils/storage';
import {PWAInstallButton} from './PWAInstallButton';

interface OfflinePanelProps {
  networkOnline: boolean;
  manualOffline: boolean;
  effectiveOffline: boolean;
  routeSnapshot: CachedRouteSnapshot | null;
  syncQueue: SyncAction[];
  onToggleManualOffline: (val: boolean) => void;
  onSaveOfflineSnapshot: () => void;
  onSyncNow: () => void;
  onClearMapsCache: () => void;
}

export const OfflinePanel: React.FC<OfflinePanelProps> = ({
  networkOnline,
  manualOffline,
  effectiveOffline,
  routeSnapshot,
  syncQueue,
  onToggleManualOffline,
  onSaveOfflineSnapshot,
  onSyncNow,
  onClearMapsCache,
}) => {
  const storageKb = estimateStorageUsageKb();

  const savedLabel = routeSnapshot
    ? new Date(routeSnapshot.savedAt).toLocaleString('fr-FR', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  const expiresDays = routeSnapshot
    ? Math.max(
        0,
        Math.ceil((new Date(routeSnapshot.expiresAt).getTime() - Date.now()) / (24 * 3600 * 1000))
      )
    : null;

  return (
    <div className="space-y-6 pb-20 lg:pb-6">
      {/* Connectivity & Manual Switch */}
      <section className="space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Mode de connexion
        </h3>
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => onToggleManualOffline(false)}
            className={`min-h-[44px] flex items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
              !manualOffline
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Wifi className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            En ligne
          </button>
          <button
            type="button"
            onClick={() => onToggleManualOffline(true)}
            className={`min-h-[44px] flex items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
              manualOffline
                ? 'bg-amber-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <WifiOff className="w-4 h-4" />
            Hors-ligne
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
          <span>
            Réseau détecté : <strong className="text-slate-900 dark:text-slate-100">{networkOnline ? 'Connecté' : 'Déconnecté'}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Mode actif :{' '}
            <strong className={effectiveOffline ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}>
              {effectiveOffline ? 'Hors-ligne' : 'En ligne'}
            </strong>
          </span>
        </div>
      </section>

      {/* Cached Tour Snapshot */}
      <section className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Sauvegarde hors-ligne de la tournée
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {storageKb} Ko utilisés
          </span>
        </div>

        {routeSnapshot ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {routeSnapshot.source === 'google_routes'
                  ? 'Tracé Google Routes enregistré'
                  : 'Estimation locale hors-ligne prête'}
              </span>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums space-y-1">
              <div>Mis à jour : {savedLabel}</div>
              <div>
                {routeSnapshot.orderedStopIds.length} arrêts · {routeSnapshot.pathPoints.length} points de tracé · {routeSnapshot.legs.length} segments
              </div>
              {expiresDays !== null && (
                <div>Expiration du cache cartographique : {expiresDays} j restants</div>
              )}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Aucun tracé sauvegardé pour cette tournée. Enregistrez une sauvegarde locale pour consulter vos arrêts, codes d’accès et instructions hors réseau.
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onSaveOfflineSnapshot}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] flex-1 px-4 py-2 text-sm font-semibold rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
          >
            <Database className="w-4 h-4 shrink-0" />
            Enregistrer pour hors-ligne
          </button>
          <button
            type="button"
            onClick={onClearMapsCache}
            title="Effacer le cache cartographique Google Maps"
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-4 h-4 shrink-0" />
            Vider cache
          </button>
        </div>
      </section>

      {/* Sync Queue */}
      <section className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            File de synchronisation
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {syncQueue.length} action{syncQueue.length > 1 ? 's' : ''} en attente
          </span>
        </div>

        {syncQueue.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Toutes vos validations, preuves et modifications sont synchronisées localement.
          </p>
        ) : (
          <>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 max-h-48 overflow-y-auto thin-scroll">
              {syncQueue.slice(0, 12).map((item) => (
                <li key={item.id} className="px-3.5 py-2.5 text-xs">
                  <div className="font-medium text-slate-900 dark:text-slate-100">
                    {item.summary}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                    {new Date(item.createdAt).toLocaleTimeString('fr-FR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                </li>
              ))}
            </ul>
            <button
              type="button"
              disabled={effectiveOffline}
              onClick={onSyncNow}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold rounded-xl bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-45 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              {effectiveOffline
                ? 'Repassez en ligne pour synchroniser'
                : 'Synchroniser et recalculer la tournée'}
            </button>
          </>
        )}
      </section>

      {/* Install PWA */}
      <section className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Application installable (PWA)
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          Installez TournéeGo sur votre écran d’accueil pour un lancement immédiat même sans couverture réseau pendant vos tournées.
        </p>
        <PWAInstallButton />
      </section>

      {/* Compliance & Privacy Note */}
      <section className="pt-5 border-t border-slate-200 dark:border-slate-800 flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
        <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-slate-400" />
        <p>
          La géolocalisation n’est activée qu’à votre demande et peut être arrêtée à tout moment. Les coordonnées issues de Google Maps sont conservées localement au maximum 30 jours, conformément aux{' '}
          <a
            href="https://cloud.google.com/maps-platform/terms?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-slate-800 dark:hover:text-slate-200"
          >
            conditions d’utilisation Google Maps Platform
          </a>{' '}
          et aux{' '}
          <a
            href="https://maps.google.com/help/terms_maps/?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-slate-800 dark:hover:text-slate-200"
          >
            conditions finales Google Maps
          </a>
          .
        </p>
      </section>
    </div>
  );
};
