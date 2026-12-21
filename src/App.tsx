import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {APIProvider} from '@vis.gl/react-google-maps';
import {
  ArrowDown,
  ArrowUp,
  Bike,
  Car,
  CheckCircle2,
  Clock,
  Crosshair,
  Download,
  ExternalLink,
  Flag,
  History,
  List,
  Loader2,
  Map as MapIcon,
  MapPin,
  Moon,
  Navigation,
  Pencil,
  Phone,
  Plus,
  Route,
  Sun,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import {AddStopModal} from './components/AddStopModal';
import {AddressAutocomplete, type SelectedAddress} from './components/AddressAutocomplete';
import {BatchImportModal} from './components/BatchImportModal';
import {GoogleMapView} from './components/GoogleMapView';
import {NavigationPanel} from './components/NavigationPanel';
import {OfflineMapView} from './components/OfflineMapView';
import {OfflinePanel} from './components/OfflinePanel';
import {StopProofModal} from './components/StopProofModal';
import {useOnlineStatus} from './hooks/useOnlineStatus';
import type {
  AppTab,
  CachedRouteSnapshot,
  DailyTour,
  DeliveryProof,
  DeliveryStop,
  LatLngPoint,
  StopPriority,
  StopStatus,
  SyncAction,
  TravelModeType,
} from './types/delivery';
import {
  buildExternalGoogleMapsUrl,
  buildOfflineRouteSnapshot,
  calculateBearingDegrees,
  exportTourToCsv,
  formatDistance,
  formatDuration,
  optimizeStopsOffline,
} from './utils/geo';
import {
  clearCachedMapsGeometry,
  createNewTour,
  loadActiveTourId,
  loadManualOffline,
  loadSyncQueue,
  loadTheme,
  loadTours,
  saveActiveTourId,
  saveManualOffline,
  saveSyncQueue,
  saveTheme,
  saveTours,
} from './utils/storage';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() ?? '';

interface AppWorkspaceProps {
  apiKeyAvailable: boolean;
}

const AppWorkspace: React.FC<AppWorkspaceProps> = ({apiKeyAvailable}) => {
  const networkOnline = useOnlineStatus();

  const [tours, setTours] = useState<DailyTour[]>(() => loadTours());
  const [activeTourId, setActiveTourId] = useState<string>(() => {
    const loaded = loadTours();
    const savedId = loadActiveTourId();
    return loaded.some((t) => t.id === savedId) ? savedId! : loaded[0].id;
  });
  const [syncQueue, setSyncQueue] = useState<SyncAction[]>(() => loadSyncQueue());
  const [manualOffline, setManualOffline] = useState<boolean>(() => loadManualOffline());
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadTheme());
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  const [activeTab, setActiveTab] = useState<AppTab>('route');
  const [mobileView, setMobileView] = useState<'panel' | 'map'>('panel');
  const [stopFilter, setStopFilter] = useState<'all' | StopStatus>('all');
  const [depotInput, setDepotInput] = useState('');
  const [showDepotSearch, setShowDepotSearch] = useState(false);

  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [pickMode, setPickMode] = useState<'none' | 'depot' | 'stop'>('none');
  const [prefilledLocation, setPrefilledLocation] = useState<LatLngPoint | null>(null);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingStop, setEditingStop] = useState<DeliveryStop | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [proofModal, setProofModal] = useState<{
    stop: DeliveryStop;
    mode: 'delivered' | 'failed';
  } | null>(null);

  const [optimizeNonce, setOptimizeNonce] = useState(0);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Live GPS & simulation state
  const [userPosition, setUserPosition] = useState<LatLngPoint | null>(null);
  const [userHeading, setUserHeading] = useState<number | null>(null);
  const [isTrackingGps, setIsTrackingGps] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const simTimerRef = useRef<number | null>(null);

  const effectiveOffline = manualOffline || !networkOnline || !apiKeyAvailable;

  // Apply dark mode class to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    saveTheme(theme);
  }, [theme]);

  // Persist local data
  useEffect(() => {
    saveTours(tours);
  }, [tours]);

  useEffect(() => {
    saveActiveTourId(activeTourId);
  }, [activeTourId]);

  useEffect(() => {
    saveSyncQueue(syncQueue);
  }, [syncQueue]);

  useEffect(() => {
    saveManualOffline(manualOffline);
  }, [manualOffline]);

  // Global quota exceeded event listener (Case A)
  useEffect(() => {
    const handleQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuota);
  }, []);

  const showToast = useCallback((message: string) => {
    setToastMsg(message);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 3200);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  const activeTour = useMemo(
    () => tours.find((t) => t.id === activeTourId) ?? tours[0],
    [tours, activeTourId]
  );

  const updateActiveTour = useCallback(
    (updater: (tour: DailyTour) => DailyTour) => {
      setTours((prev) =>
        prev.map((t) =>
          t.id === activeTourId ? {...updater(t), updatedAt: new Date().toISOString()} : t
        )
      );
    },
    [activeTourId]
  );

  const enqueueSync = useCallback(
    (type: SyncAction['type'], summary: string, stopId?: string) => {
      if (!effectiveOffline) return;
      const action: SyncAction = {
        id: `sync_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        tourId: activeTourId,
        type,
        stopId,
        summary,
        createdAt: new Date().toISOString(),
      };
      setSyncQueue((prev) => [action, ...prev].slice(0, 80));
    },
    [effectiveOffline, activeTourId]
  );

  const activePendingStop = useMemo(
    () => activeTour.stops.find((s) => s.status === 'pending') ?? null,
    [activeTour.stops]
  );

  const filteredStops = useMemo(() => {
    if (stopFilter === 'all') return activeTour.stops;
    return activeTour.stops.filter((s) => s.status === stopFilter);
  }, [activeTour.stops, stopFilter]);

  const stats = useMemo(() => {
    const total = activeTour.stops.length;
    const delivered = activeTour.stops.filter((s) => s.status === 'delivered').length;
    const failed = activeTour.stops.filter((s) => s.status === 'failed').length;
    const pending = total - delivered - failed;
    const parcels = activeTour.stops.reduce((acc, s) => acc + s.parcels, 0);
    return {total, delivered, failed, pending, parcels};
  }, [activeTour.stops]);

  // Keep offline estimate snapshot fresh whenever offline or route has no Google snapshot
  const refreshOfflineSnapshot = useCallback(
    (tour: DailyTour) => {
      const snap = buildOfflineRouteSnapshot(tour.id, tour.depot, tour.stops, tour.settings);
      updateActiveTour((t) => ({...t, routeSnapshot: snap}));
    },
    [updateActiveTour]
  );

  // Clean up GPS watcher and simulation on unmount
  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      if (simTimerRef.current !== null) {
        window.clearInterval(simTimerRef.current);
      }
    };
  }, []);

  const stopGps = useCallback(() => {
    if (watchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setIsTrackingGps(false);
  }, []);

  const startGps = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setGpsError('La géolocalisation n’est pas disponible sur cet appareil.');
      return;
    }
    setGpsError(null);
    setIsSimulating(false);
    if (simTimerRef.current !== null) {
      window.clearInterval(simTimerRef.current);
      simTimerRef.current = null;
    }
    setIsTrackingGps(true);
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        setUserPosition({lat: pos.coords.latitude, lng: pos.coords.longitude});
        if (pos.coords.heading != null && Number.isFinite(pos.coords.heading)) {
          setUserHeading(pos.coords.heading);
        }
        setGpsError(null);
      },
      (err) => {
        setGpsError(
          err.code === err.PERMISSION_DENIED
            ? 'Accès GPS refusé. Autorisez la localisation dans votre navigateur.'
            : 'Signal GPS indisponible pour le moment.'
        );
        stopGps();
      },
      {enableHighAccuracy: true, maximumAge: 5000, timeout: 12000}
    );
  }, [stopGps]);

  const useCurrentPositionAsDepot = useCallback(() => {
    if (!('geolocation' in navigator)) {
      showToast('Géolocalisation non supportée sur ce navigateur.');
      return;
    }
    showToast('Recherche de votre position GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const loc = {lat: pos.coords.latitude, lng: pos.coords.longitude};
        setUserPosition(loc);
        updateActiveTour((t) => ({
          ...t,
          depot: {
            label: 'Ma position actuelle',
            address: `${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}`,
            location: loc,
            cachedAt: new Date().toISOString(),
          },
        }));
        setShowDepotSearch(false);
        showToast('Point de départ défini sur votre position GPS.');
      },
      () => {
        showToast('Impossible d’obtenir votre position GPS.');
      },
      {enableHighAccuracy: true, timeout: 10000}
    );
  }, [updateActiveTour, showToast]);

  // Simulate moving along route path points for desktop preview/testing
  const toggleSimulation = useCallback(() => {
    if (isSimulating) {
      if (simTimerRef.current !== null) {
        window.clearInterval(simTimerRef.current);
        simTimerRef.current = null;
      }
      setIsSimulating(false);
      return;
    }

    const path =
      activeTour.routeSnapshot?.pathPoints && activeTour.routeSnapshot.pathPoints.length >= 2
        ? activeTour.routeSnapshot.pathPoints
        : [
            ...(activeTour.depot ? [activeTour.depot.location] : []),
            ...activeTour.stops.filter((s) => s.location).map((s) => s.location!),
          ];

    if (path.length < 2) {
      showToast('Ajoutez au moins 2 points géolocalisés pour simuler le trajet.');
      return;
    }

    stopGps();
    setIsSimulating(true);
    let idx = 0;
    setUserPosition(path[0]);
    if (path[1]) setUserHeading(calculateBearingDegrees(path[0], path[1]));
    showToast('Simulation GPS démarrée.');

    simTimerRef.current = window.setInterval(() => {
      idx++;
      if (idx >= path.length) {
        if (simTimerRef.current !== null) {
          window.clearInterval(simTimerRef.current);
          simTimerRef.current = null;
        }
        setIsSimulating(false);
        showToast('Simulation terminée.');
        return;
      }
      const prev = path[idx - 1];
      const curr = path[idx];
      setUserHeading(calculateBearingDegrees(prev, curr));
      setUserPosition(curr);
    }, 900);
  }, [isSimulating, activeTour, stopGps, showToast]);

  const handleDepotPlaceSelect = useCallback(
    (selected: SelectedAddress) => {
      updateActiveTour((t) => ({
        ...t,
        depot: {
          label: selected.displayName || 'Dépôt',
          address: selected.formattedAddress,
          placeId: selected.placeId,
          location: selected.location,
          cachedAt: new Date().toISOString(),
        },
      }));
      setDepotInput('');
      setShowDepotSearch(false);
      showToast('Point de départ mis à jour.');
    },
    [updateActiveTour, showToast]
  );

  const handleSaveStop = useCallback(
    (data: {
      id?: string;
      clientName: string;
      address: string;
      placeId?: string;
      location?: LatLngPoint;
      phone?: string;
      parcels: number;
      timeWindow?: string;
      priority: StopPriority;
      notes?: string;
      needsSync?: boolean;
    }) => {
      const nowIso = new Date().toISOString();
      if (data.id) {
        updateActiveTour((t) => ({
          ...t,
          stops: t.stops.map((s) =>
            s.id === data.id
              ? {
                  ...s,
                  ...data,
                  cachedAt: data.location ? nowIso : s.cachedAt,
                }
              : s
          ),
        }));
        enqueueSync('update_stop', `Arrêt modifié : ${data.clientName}`, data.id);
        showToast('Arrêt mis à jour.');
      } else {
        const newStop: DeliveryStop = {
          id: `stop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          clientName: data.clientName,
          address: data.address,
          placeId: data.placeId,
          location: data.location,
          phone: data.phone,
          parcels: data.parcels,
          timeWindow: data.timeWindow,
          priority: data.priority,
          notes: data.notes,
          status: 'pending',
          orderIndex: activeTour.stops.length,
          cachedAt: data.location ? nowIso : undefined,
          needsSync: data.needsSync,
        };
        updateActiveTour((t) => {
          const nextStops = [...t.stops, newStop];
          return {
            ...t,
            stops: nextStops,
            routeSnapshot: effectiveOffline
              ? buildOfflineRouteSnapshot(t.id, t.depot, nextStops, t.settings)
              : t.routeSnapshot,
          };
        });
        enqueueSync('add_stop', `Nouvel arrêt : ${data.clientName}`, newStop.id);
        showToast('Arrêt ajouté à la tournée.');
      }
      setEditingStop(null);
      setPrefilledLocation(null);
    },
    [activeTour.stops.length, effectiveOffline, enqueueSync, showToast, updateActiveTour]
  );

  const handleBatchImport = useCallback(
    (
      items: Array<{
        clientName: string;
        address: string;
        phone?: string;
        parcels: number;
        timeWindow?: string;
        notes?: string;
        location?: LatLngPoint;
      }>
    ) => {
      const nowIso = new Date().toISOString();
      updateActiveTour((t) => {
        const baseIdx = t.stops.length;
        const created: DeliveryStop[] = items.map((item, i) => ({
          id: `stop_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
          clientName: item.clientName,
          address: item.address,
          location: item.location,
          phone: item.phone,
          parcels: item.parcels,
          timeWindow: item.timeWindow,
          priority: 'normal',
          notes: item.notes,
          status: 'pending',
          orderIndex: baseIdx + i,
          cachedAt: item.location ? nowIso : undefined,
          needsSync: !item.location || effectiveOffline,
        }));
        const nextStops = [...t.stops, ...created];
        return {
          ...t,
          stops: nextStops,
          routeSnapshot: effectiveOffline
            ? buildOfflineRouteSnapshot(t.id, t.depot, nextStops, t.settings)
            : t.routeSnapshot,
        };
      });
      enqueueSync('add_stop', `Import de ${items.length} arrêt(s)`);
      showToast(`${items.length} livraison(s) importée(s).`);
    },
    [effectiveOffline, enqueueSync, showToast, updateActiveTour]
  );

  const handleMapPick = useCallback(
    (point: LatLngPoint) => {
      if (pickMode === 'depot') {
        updateActiveTour((t) => ({
          ...t,
          depot: {
            label: 'Point de départ',
            address: `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`,
            location: point,
            cachedAt: new Date().toISOString(),
          },
        }));
        setPickMode('none');
        showToast('Point de départ placé sur la carte.');
      } else if (pickMode === 'stop') {
        setPickMode('none');
        setEditingStop(null);
        setPrefilledLocation(point);
        setAddModalOpen(true);
      }
    },
    [pickMode, updateActiveTour, showToast]
  );

  const handleMoveStop = useCallback(
    (stopId: string, direction: -1 | 1) => {
      updateActiveTour((t) => {
        const idx = t.stops.findIndex((s) => s.id === stopId);
        const target = idx + direction;
        if (idx < 0 || target < 0 || target >= t.stops.length) return t;
        const copy = [...t.stops];
        const [moved] = copy.splice(idx, 1);
        copy.splice(target, 0, moved);
        const reindexed = copy.map((s, i) => ({...s, orderIndex: i}));
        return {
          ...t,
          stops: reindexed,
          routeSnapshot: effectiveOffline
            ? buildOfflineRouteSnapshot(t.id, t.depot, reindexed, t.settings)
            : t.routeSnapshot,
        };
      });
      enqueueSync('reorder', 'Ordre des arrêts modifié', stopId);
    },
    [effectiveOffline, enqueueSync, updateActiveTour]
  );

  const handleDeleteStop = useCallback(
    (stop: DeliveryStop) => {
      updateActiveTour((t) => {
        const remaining = t.stops
          .filter((s) => s.id !== stop.id)
          .map((s, i) => ({...s, orderIndex: i}));
        return {
          ...t,
          stops: remaining,
          routeSnapshot: effectiveOffline
            ? buildOfflineRouteSnapshot(t.id, t.depot, remaining, t.settings)
            : t.routeSnapshot,
        };
      });
      if (selectedStopId === stop.id) setSelectedStopId(null);
      enqueueSync('delete_stop', `Arrêt supprimé : ${stop.clientName}`, stop.id);
      showToast('Arrêt supprimé.');
    },
    [effectiveOffline, enqueueSync, selectedStopId, showToast, updateActiveTour]
  );

  const handleConfirmProof = useCallback(
    (stopId: string, status: 'delivered' | 'failed', proof: DeliveryProof) => {
      const stop = activeTour.stops.find((s) => s.id === stopId);
      updateActiveTour((t) => ({
        ...t,
        stops: t.stops.map((s) =>
          s.id === stopId ? {...s, status, proof} : s
        ),
      }));
      enqueueSync(
        'status_update',
        `${status === 'delivered' ? 'Livré' : 'Absent / Échec'} : ${stop?.clientName ?? 'Client'}`,
        stopId
      );
      showToast(status === 'delivered' ? 'Livraison confirmée.' : 'Échec enregistré.');
    },
    [activeTour.stops, enqueueSync, showToast, updateActiveTour]
  );

  const handleResetStopStatus = useCallback(
    (stop: DeliveryStop) => {
      updateActiveTour((t) => ({
        ...t,
        stops: t.stops.map((s) =>
          s.id === stop.id ? {...s, status: 'pending', proof: undefined} : s
        ),
      }));
      enqueueSync('status_update', `Remis en attente : ${stop.clientName}`, stop.id);
    },
    [enqueueSync, updateActiveTour]
  );

  const handleOptimize = useCallback(() => {
    const locatedCount = activeTour.stops.filter((s) => !!s.location).length;
    if (locatedCount < 2) {
      showToast('Ajoutez au moins 2 arrêts géolocalisés pour optimiser la tournée.');
      return;
    }

    if (effectiveOffline) {
      const optimized = optimizeStopsOffline(
        activeTour.depot,
        activeTour.stops,
        activeTour.settings.returnToDepot
      );
      const snap = buildOfflineRouteSnapshot(
        activeTour.id,
        activeTour.depot,
        optimized,
        activeTour.settings
      );
      updateActiveTour((t) => ({...t, stops: optimized, routeSnapshot: snap}));
      enqueueSync('reorder', 'Tournée optimisée hors-ligne (2-opt)');
      showToast('Tournée optimisée en mode hors-ligne.');
    } else {
      setOptimizeNonce((n) => n + 1);
      showToast('Optimisation Google Routes en cours...');
    }
  }, [activeTour, effectiveOffline, enqueueSync, showToast, updateActiveTour]);

  const handleRouteComputed = useCallback(
    (snapshot: CachedRouteSnapshot, optimizedOrder?: string[]) => {
      updateActiveTour((t) => {
        let nextStops = t.stops;
        if (optimizedOrder && optimizedOrder.length > 0) {
          const byId: Record<string, DeliveryStop> = {};
          for (const s of t.stops) byId[s.id] = s;
          const orderedLocated = optimizedOrder
            .map((id) => byId[id])
            .filter((s): s is DeliveryStop => !!s);
          const unlocated = t.stops.filter((s) => !s.location);
          nextStops = [...orderedLocated, ...unlocated].map((s, idx) => ({
            ...s,
            orderIndex: idx,
          }));
        }
        return {
          ...t,
          stops: nextStops,
          routeSnapshot: snapshot,
        };
      });
      if (optimizedOrder && optimizedOrder.length > 0) {
        showToast('Ordre optimal appliqué avec Google Routes.');
      }
    },
    [updateActiveTour, showToast]
  );

  const handleExportCsv = useCallback(() => {
    if (activeTour.stops.length === 0) {
      showToast('Aucun arrêt à exporter.');
      return;
    }
    const csv = exportTourToCsv(activeTour);
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tournee-${activeTour.date}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Rapport CSV téléchargé.');
  }, [activeTour, showToast]);

  const handleSyncNow = useCallback(() => {
    if (effectiveOffline) return;
    setSyncQueue([]);
    updateActiveTour((t) => ({
      ...t,
      stops: t.stops.map((s) => ({...s, needsSync: false})),
    }));
    if (activeTour.stops.filter((s) => s.location).length >= 1) {
      setOptimizeNonce((n) => n + 1);
    }
    showToast('Modifications synchronisées et tournée actualisée.');
  }, [effectiveOffline, updateActiveTour, activeTour.stops, showToast]);

  const handleSaveOfflineSnapshot = useCallback(() => {
    if (!activeTour.routeSnapshot) {
      refreshOfflineSnapshot(activeTour);
    } else {
      // Ensure localStorage has fresh timestamped snapshot
      saveTours(tours);
    }
    showToast('Tournée enregistrée pour un accès hors-ligne.');
  }, [activeTour, refreshOfflineSnapshot, tours, showToast]);

  const handleClearMapsCache = useCallback(() => {
    setTours((prev) => clearCachedMapsGeometry(prev));
    showToast('Cache cartographique Google Maps effacé.');
  }, [showToast]);

  const handleCreateNewTour = useCallback(() => {
    const t = createNewTour();
    setTours((prev) => [t, ...prev]);
    setActiveTourId(t.id);
    setSelectedStopId(null);
    setActiveTab('route');
    showToast('Nouvelle tournée créée.');
  }, [showToast]);

  const handleDeleteTour = useCallback(
    (tourId: string) => {
      if (tours.length <= 1) {
        const fresh = createNewTour();
        setTours([fresh]);
        setActiveTourId(fresh.id);
        return;
      }
      const next = tours.filter((t) => t.id !== tourId);
      setTours(next);
      if (activeTourId === tourId) setActiveTourId(next[0].id);
      showToast('Tournée supprimée.');
    },
    [tours, activeTourId, showToast]
  );

  const navItems: Array<{id: AppTab; label: string; icon: React.ReactNode}> = [
    {id: 'route', label: 'Tournée', icon: <Route className="w-5 h-5" />},
    {id: 'navigation', label: 'Navigation', icon: <Navigation className="w-5 h-5" />},
    {
      id: 'offline',
      label: 'Hors-ligne',
      icon: effectiveOffline ? <WifiOff className="w-5 h-5" /> : <Wifi className="w-5 h-5" />,
    },
    {id: 'history', label: 'Historique', icon: <History className="w-5 h-5" />},
  ];

  const travelModes: Array<{id: TravelModeType; label: string; icon: React.ReactNode}> = [
    {id: 'DRIVING', label: 'Voiture', icon: <Car className="w-3.5 h-3.5" />},
    {id: 'TWO_WHEELER', label: '2-roues', icon: <Navigation className="w-3.5 h-3.5" />},
    {id: 'BICYCLING', label: 'Vélo', icon: <Bike className="w-3.5 h-3.5" />},
  ];

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Required Google Maps Platform Demo Quota Banner (Case A) */}
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Top Bar — Strict 3-Zone Contract */}
      <header className="shrink-0 h-14 px-4 lg:px-6 flex items-center justify-between gap-8 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 z-30">
        {/* Zone 1: Single wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('route');
          }}
          className="text-lg font-display font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
        >
          TournéeGo
        </a>

        {/* Zone 2: Clean single-line navigation links */}
        <nav className="hidden lg:flex items-center gap-6 text-sm font-medium">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === item.id
                  ? 'border-blue-700 text-slate-900 dark:text-white dark:border-blue-500 font-semibold'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {item.label}
              {item.id === 'offline' && syncQueue.length > 0 && ` (${syncQueue.length})`}
            </button>
          ))}
        </nav>

        {/* Zone 3: Single primary action */}
        <button
          type="button"
          onClick={handleOptimize}
          disabled={routeLoading}
          className="min-h-[38px] px-4 py-1.5 rounded-xl bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 active:scale-[0.98] disabled:opacity-55 transition-all whitespace-nowrap shrink-0 cursor-pointer"
        >
          {routeLoading ? 'Calcul...' : 'Optimiser'}
        </button>
      </header>

      {/* Main Responsive Split Workspace */}
      <main className="flex-1 flex flex-col lg:flex-row min-h-0 relative">
        {/* Left Control Panel / Drawer */}
        <aside
          className={`${
            mobileView === 'panel' ? 'flex' : 'hidden'
          } lg:flex flex-col w-full lg:w-[440px] xl:w-[470px] shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 min-h-0 flex-1 lg:flex-none`}
        >
          {/* Workspace Toolbar (Mode toggles & quick utilities — below header) */}
          <div className="shrink-0 px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setManualOffline((v) => !v)}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                effectiveOffline
                  ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                  : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
              }`}
              title="Basculer entre mode En ligne et Hors-ligne"
            >
              {effectiveOffline ? (
                <>
                  <WifiOff className="w-3.5 h-3.5" />
                  Hors-ligne
                </>
              ) : (
                <>
                  <Wifi className="w-3.5 h-3.5" />
                  En ligne
                </>
              )}
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => (isTrackingGps ? stopGps() : startGps())}
                title={isTrackingGps ? 'Arrêter le suivi GPS' : 'Activer ma position GPS'}
                aria-label="Localisation GPS"
                className={`w-9 h-9 flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  isTrackingGps
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Crosshair className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                title="Exporter la tournée en CSV"
                aria-label="Exporter CSV"
                className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                title={theme === 'dark' ? 'Mode jour' : 'Mode conduite de nuit'}
                aria-label="Changer de thème"
                className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Quiet Unboxed KPI Summary Strip */}
          <div className="shrink-0 px-4 py-3 border-b border-slate-100 dark:border-slate-800 grid grid-cols-4 gap-2 text-left">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Arrêts</div>
              <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {stats.delivered}/{stats.total}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Distance</div>
              <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {activeTour.routeSnapshot
                  ? formatDistance(activeTour.routeSnapshot.totalDistanceMeters)
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Durée</div>
              <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {activeTour.routeSnapshot
                  ? formatDuration(activeTour.routeSnapshot.totalDurationSeconds)
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Colis</div>
              <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {stats.parcels}
              </div>
            </div>
          </div>

          {/* Scrollable Tab Body */}
          <div className="flex-1 overflow-y-auto thin-scroll px-4 py-4">
            {activeTab === 'route' && (
              <div className="space-y-4 pb-24 lg:pb-6">
                {/* Depot / Start Location */}
                <section className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                      Point de départ / Dépôt
                    </span>
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={useCurrentPositionAsDepot}
                        className="font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        Ma position GPS
                      </button>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                      <button
                        type="button"
                        onClick={() => setShowDepotSearch((v) => !v)}
                        className="font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      >
                        {showDepotSearch ? 'Fermer' : activeTour.depot ? 'Changer' : 'Choisir'}
                      </button>
                    </div>
                  </div>

                  {activeTour.depot && !showDepotSearch ? (
                    <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Flag className="w-4 h-4 text-slate-800 dark:text-slate-200 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {activeTour.depot.label}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {activeTour.depot.address}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => updateActiveTour((t) => ({...t, depot: null}))}
                        aria-label="Supprimer le dépôt"
                        className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : null}

                  {(showDepotSearch || !activeTour.depot) && (
                    <div className="space-y-2">
                      <AddressAutocomplete
                        id="depot-search"
                        value={depotInput}
                        onChange={setDepotInput}
                        onSelect={handleDepotPlaceSelect}
                        isOffline={effectiveOffline}
                        placeholder="Rechercher le dépôt ou adresse de départ..."
                      />
                      {!effectiveOffline && (
                        <button
                          type="button"
                          onClick={() => {
                            setPickMode(pickMode === 'depot' ? 'none' : 'depot');
                            setMobileView('map');
                          }}
                          className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 cursor-pointer"
                        >
                          {pickMode === 'depot'
                            ? 'Annuler la sélection sur la carte'
                            : 'Ou cliquer directement sur la carte pour placer le départ'}
                        </button>
                      )}
                    </div>
                  )}
                </section>

                {/* Primary Stop Entry Actions */}
                <section className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingStop(null);
                      setPrefilledLocation(null);
                      setAddModalOpen(true);
                    }}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    Ajouter un arrêt
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportModalOpen(true)}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Importer
                  </button>
                  {!effectiveOffline && (
                    <button
                      type="button"
                      onClick={() => {
                        setPickMode(pickMode === 'stop' ? 'none' : 'stop');
                        setMobileView('map');
                      }}
                      title="Cliquer sur la carte pour ajouter un arrêt"
                      className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        pickMode === 'stop'
                          ? 'border-blue-700 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      Carte
                    </button>
                  )}
                </section>

                {/* Travel Mode & Route Modifiers */}
                <section className="space-y-2.5 pt-1">
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                    {travelModes.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          updateActiveTour((t) => ({
                            ...t,
                            settings: {...t.settings, travelMode: m.id},
                          }))
                        }
                        className={`min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          activeTour.settings.travelMode === m.id
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {m.icon}
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-700 dark:text-slate-300">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={activeTour.settings.returnToDepot}
                        onChange={(e) =>
                          updateActiveTour((t) => ({
                            ...t,
                            settings: {...t.settings, returnToDepot: e.target.checked},
                          }))
                        }
                        className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                      Retour au dépôt
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={activeTour.settings.avoidTolls}
                        onChange={(e) =>
                          updateActiveTour((t) => ({
                            ...t,
                            settings: {...t.settings, avoidTolls: e.target.checked},
                          }))
                        }
                        className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                      Sans péage
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={activeTour.settings.avoidHighways}
                        onChange={(e) =>
                          updateActiveTour((t) => ({
                            ...t,
                            settings: {...t.settings, avoidHighways: e.target.checked},
                          }))
                        }
                        className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                      Sans autoroute
                    </label>
                    {!effectiveOffline && (
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={activeTour.settings.showTraffic}
                          onChange={(e) =>
                            updateActiveTour((t) => ({
                              ...t,
                              settings: {...t.settings, showTraffic: e.target.checked},
                            }))
                          }
                          className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                        />
                        Trafic
                      </label>
                    )}
                  </div>
                </section>

                {/* Route Error Notice */}
                {routeError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2"
                  >
                    <span>{routeError}</span>
                    <button
                      type="button"
                      onClick={() => {
                        refreshOfflineSnapshot(activeTour);
                        setRouteError(null);
                      }}
                      className="font-semibold underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Estimer hors-ligne
                    </button>
                  </div>
                )}

                {/* Filter Segmented Control */}
                {activeTour.stops.length > 0 && (
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                    {(
                      [
                        {id: 'all', label: `Tous (${stats.total})`},
                        {id: 'pending', label: `À livrer (${stats.pending})`},
                        {id: 'delivered', label: `Livrés (${stats.delivered})`},
                        {id: 'failed', label: `Échecs (${stats.failed})`},
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setStopFilter(f.id)}
                        className={`flex-1 min-h-[34px] px-1.5 text-[11px] font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                          stopFilter === f.id
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                )}

                {/* Delivery Stops List */}
                {activeTour.stops.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-7 text-center space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto text-slate-500">
                      <Route className="w-6 h-6" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Préparez votre tournée du jour
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-[290px] mx-auto">
                        Ajoutez vos adresses de livraison par recherche, import CSV ou en cliquant directement sur la carte.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingStop(null);
                        setPrefilledLocation(null);
                        setAddModalOpen(true);
                      }}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 cursor-pointer"
                    >
                      Ajouter ma première livraison
                    </button>
                  </div>
                ) : filteredStops.length === 0 ? (
                  <p className="text-center text-xs text-slate-500 dark:text-slate-400 py-6">
                    Aucun arrêt dans cette catégorie.
                  </p>
                ) : (
                  <ol className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 overflow-hidden">
                    {filteredStops.map((stop) => {
                      const realIdx = activeTour.stops.findIndex((s) => s.id === stop.id);
                      const isSelected = stop.id === selectedStopId;
                      const leg = activeTour.routeSnapshot?.legs.find(
                        (l) => l.toStopId === stop.id
                      );

                      const numberStyle =
                        stop.status === 'delivered'
                          ? 'bg-emerald-700 text-white'
                          : stop.status === 'failed'
                            ? 'bg-red-700 text-white'
                            : activePendingStop?.id === stop.id
                              ? 'bg-blue-700 text-white'
                              : stop.priority === 'urgent'
                                ? 'bg-amber-600 text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100';

                      return (
                        <li
                          key={stop.id}
                          className={`p-3.5 transition-colors ${
                            isSelected ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedStopId(stop.id);
                                if (stop.location) setMobileView('map');
                              }}
                              className={`w-8 h-8 rounded-full font-mono text-xs font-bold tabular-nums flex items-center justify-center shrink-0 mt-0.5 cursor-pointer ${numberStyle}`}
                            >
                              {realIdx + 1}
                            </button>

                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => setSelectedStopId(stop.id)}
                                className="w-full text-left cursor-pointer"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span
                                    className={`text-sm font-semibold truncate ${
                                      stop.status === 'delivered'
                                        ? 'text-slate-500 dark:text-slate-400 line-through'
                                        : 'text-slate-900 dark:text-white'
                                    }`}
                                  >
                                    {stop.clientName || 'Client'}
                                  </span>
                                  {leg && (
                                    <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                                      {formatDistance(leg.distanceMeters)}
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-slate-600 dark:text-slate-400 truncate mt-0.5">
                                  {stop.address}
                                </div>
                              </button>

                              {/* Clean unboxed metadata row */}
                              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                <span>{stop.parcels} colis</span>
                                {stop.timeWindow && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{stop.timeWindow}</span>
                                  </>
                                )}
                                {stop.priority === 'urgent' && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-sans font-semibold text-amber-700 dark:text-amber-400">
                                      Urgent
                                    </span>
                                  </>
                                )}
                                {stop.status === 'delivered' && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-sans font-semibold text-emerald-700 dark:text-emerald-400">
                                      Livré
                                    </span>
                                  </>
                                )}
                                {stop.status === 'failed' && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-sans font-semibold text-red-700 dark:text-red-400">
                                      {stop.proof?.failureReason || 'Échec'}
                                    </span>
                                  </>
                                )}
                                {stop.needsSync && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-sans text-amber-700 dark:text-amber-400">
                                      À synchroniser
                                    </span>
                                  </>
                                )}
                              </div>

                              {stop.notes && (
                                <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                                  {stop.notes}
                                </p>
                              )}

                              {/* Compact row actions */}
                              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                  {stop.status === 'pending' ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => setProofModal({stop, mode: 'delivered'})}
                                        className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 cursor-pointer"
                                      >
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        Livré
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setProofModal({stop, mode: 'failed'})}
                                        className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs font-semibold hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                                      >
                                        <XCircle className="w-3.5 h-3.5" />
                                        Absent
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleResetStopStatus(stop)}
                                      className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                    >
                                      Remettre à livrer
                                    </button>
                                  )}
                                  {stop.phone && (
                                    <a
                                      href={`tel:${stop.phone}`}
                                      aria-label={`Appeler ${stop.clientName}`}
                                      className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                                    >
                                      <Phone className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                  <a
                                    href={buildExternalGoogleMapsUrl(
                                      stop,
                                      userPosition ?? activeTour.depot?.location,
                                      activeTour.settings.travelMode
                                    )}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label="Ouvrir dans Google Maps"
                                    className="w-8 h-8 flex items-center justify-center rounded-lg text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                </div>

                                <div className="flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    disabled={realIdx <= 0}
                                    onClick={() => handleMoveStop(stop.id, -1)}
                                    aria-label="Monter"
                                    className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                                  >
                                    <ArrowUp className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={realIdx >= activeTour.stops.length - 1}
                                    onClick={() => handleMoveStop(stop.id, 1)}
                                    aria-label="Descendre"
                                    className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                                  >
                                    <ArrowDown className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingStop(stop);
                                      setPrefilledLocation(null);
                                      setAddModalOpen(true);
                                    }}
                                    aria-label="Modifier"
                                    className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteStop(stop)}
                                    aria-label="Supprimer"
                                    className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            )}

            {activeTab === 'navigation' && (
              <NavigationPanel
                depot={activeTour.depot}
                stops={activeTour.stops}
                activeStop={activePendingStop}
                routeSnapshot={activeTour.routeSnapshot}
                settings={activeTour.settings}
                userPosition={userPosition}
                isTrackingGps={isTrackingGps}
                isSimulating={isSimulating}
                gpsError={gpsError}
                onStartGps={startGps}
                onStopGps={stopGps}
                onToggleSimulation={toggleSimulation}
                onMarkStatus={(stop, mode) => setProofModal({stop, mode})}
                onSelectStop={(id) => {
                  setSelectedStopId(id);
                  setMobileView('map');
                }}
              />
            )}

            {activeTab === 'offline' && (
              <OfflinePanel
                networkOnline={networkOnline}
                manualOffline={manualOffline}
                effectiveOffline={effectiveOffline}
                routeSnapshot={activeTour.routeSnapshot}
                syncQueue={syncQueue}
                onToggleManualOffline={setManualOffline}
                onSaveOfflineSnapshot={handleSaveOfflineSnapshot}
                onSyncNow={handleSyncNow}
                onClearMapsCache={handleClearMapsCache}
              />
            )}

            {activeTab === 'history' && (
              <div className="space-y-4 pb-24 lg:pb-6">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Mes tournées ({tours.length})
                  </h3>
                  <button
                    type="button"
                    onClick={handleCreateNewTour}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Nouvelle tournée
                  </button>
                </div>

                <ul className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 overflow-hidden">
                  {tours.map((tour) => {
                    const isCurrent = tour.id === activeTourId;
                    const deliv = tour.stops.filter((s) => s.status === 'delivered').length;
                    return (
                      <li
                        key={tour.id}
                        className={`p-4 flex items-center justify-between gap-3 ${
                          isCurrent ? 'bg-blue-50/60 dark:bg-blue-950/30' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTourId(tour.id);
                            setActiveTab('route');
                          }}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {tour.name}
                          </div>
                          <div className="mt-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {deliv}/{tour.stops.length} livrés
                            </span>
                            {tour.routeSnapshot && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{formatDistance(tour.routeSnapshot.totalDistanceMeters)}</span>
                              </>
                            )}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteTour(tour.id)}
                          aria-label="Supprimer cette tournée"
                          className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </aside>

        {/* Right Full-Height Map Viewport (Online Google Maps or Offline Vector GPS) */}
        <section
          className={`${
            mobileView === 'map' ? 'flex' : 'hidden'
          } lg:flex flex-1 relative min-h-0`}
        >
          {effectiveOffline ? (
            <OfflineMapView
              depot={activeTour.depot}
              stops={activeTour.stops}
              routeSnapshot={activeTour.routeSnapshot}
              userPosition={userPosition}
              userHeading={userHeading}
              selectedStopId={selectedStopId}
              activeStopId={activePendingStop?.id ?? null}
              onSelectStop={(id) => setSelectedStopId(id)}
              reason={!apiKeyAvailable || !networkOnline ? 'network' : 'manual'}
              onSwitchOnline={
                apiKeyAvailable && networkOnline ? () => setManualOffline(false) : undefined
              }
            />
          ) : (
            <GoogleMapView
              tourId={activeTour.id}
              depot={activeTour.depot}
              stops={activeTour.stops}
              settings={activeTour.settings}
              userPosition={userPosition}
              userHeading={userHeading}
              selectedStopId={selectedStopId}
              activeStopId={activePendingStop?.id ?? null}
              pickMode={pickMode}
              optimizeNonce={optimizeNonce}
              routeSnapshot={activeTour.routeSnapshot}
              onSelectStop={setSelectedStopId}
              onMapPick={handleMapPick}
              onRouteComputed={handleRouteComputed}
              onRouteError={setRouteError}
              onQuickStatus={(stop, mode) => setProofModal({stop, mode})}
              onRouteLoadingChange={setRouteLoading}
            />
          )}

          {/* Pick mode instruction overlay */}
          {pickMode !== 'none' && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 rounded-xl bg-slate-900 text-white px-4 py-2.5 text-xs font-semibold shadow-xl">
              <span>
                {pickMode === 'depot'
                  ? 'Cliquez sur la carte pour placer le départ'
                  : 'Cliquez sur la carte pour ajouter un arrêt'}
              </span>
              <button
                type="button"
                onClick={() => setPickMode('none')}
                className="underline text-slate-300 hover:text-white cursor-pointer"
              >
                Annuler
              </button>
            </div>
          )}

          {/* Subtle route loading pill */}
          {routeLoading && !effectiveOffline && (
            <div className="absolute top-3 right-3 z-20 inline-flex items-center gap-2 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 shadow-sm">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" />
              Calcul d’itinéraire...
            </div>
          )}
        </section>

        {/* Mobile Floating Switcher: Liste <-> Carte */}
        <button
          type="button"
          onClick={() => setMobileView((v) => (v === 'panel' ? 'map' : 'panel'))}
          className="lg:hidden fixed bottom-[76px] right-4 z-30 min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold shadow-lg active:scale-95 transition-transform cursor-pointer"
        >
          {mobileView === 'panel' ? (
            <>
              <MapIcon className="w-4 h-4" />
              Carte
            </>
          ) : (
            <>
              <List className="w-4 h-4" />
              Liste
            </>
          )}
        </button>

        {/* Toast Feedback */}
        {toastMsg && (
          <div
            role="status"
            className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-4 py-2.5 text-xs font-semibold shadow-xl whitespace-nowrap"
          >
            {toastMsg}
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (Thumb Zone) */}
      <nav
        aria-label="Navigation principale"
        className="lg:hidden shrink-0 h-16 pb-safe grid grid-cols-4 items-center bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 z-40"
      >
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setMobileView('panel');
              }}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                active
                  ? 'text-blue-700 dark:text-blue-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals */}
      <AddStopModal
        open={addModalOpen}
        isOffline={effectiveOffline}
        editingStop={editingStop}
        prefilledLocation={prefilledLocation}
        onClose={() => {
          setAddModalOpen(false);
          setEditingStop(null);
          setPrefilledLocation(null);
        }}
        onSave={handleSaveStop}
      />

      <BatchImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImport={handleBatchImport}
      />

      <StopProofModal
        stop={proofModal?.stop ?? null}
        mode={proofModal?.mode ?? 'delivered'}
        onClose={() => setProofModal(null)}
        onConfirm={handleConfirmProof}
      />
    </div>
  );
};

export default function App() {
  if (!MAPS_API_KEY) {
    return <AppWorkspace apiKeyAvailable={false} />;
  }

  return (
    <APIProvider apiKey={MAPS_API_KEY} language="fr" region="FR">
      <AppWorkspace apiKeyAvailable={true} />
    </APIProvider>
  );
}
