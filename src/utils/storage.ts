import type {DailyTour, RouteSettings, SyncAction} from '../types/delivery';

const STORAGE_TOURS_KEY = 'tourneego_tours_v1';
const STORAGE_ACTIVE_ID_KEY = 'tourneego_active_tour_id_v1';
const STORAGE_SYNC_QUEUE_KEY = 'tourneego_sync_queue_v1';
const STORAGE_OFFLINE_OVERRIDE_KEY = 'tourneego_manual_offline_v1';
const STORAGE_THEME_KEY = 'tourneego_theme_v1';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export const DEFAULT_ROUTE_SETTINGS: RouteSettings = {
  travelMode: 'DRIVING',
  returnToDepot: false,
  avoidTolls: false,
  avoidHighways: false,
  showTraffic: true,
};

export function createTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createNewTour(name?: string): DailyTour {
  const now = new Date();
  const dateStr = createTodayDateString();
  const formattedDate = now.toLocaleDateString('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return {
    id: `tour_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: name ?? `Tournée du ${formattedDate}`,
    date: dateStr,
    depot: null,
    stops: [],
    settings: {...DEFAULT_ROUTE_SETTINGS},
    routeSnapshot: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

/**
 * Purges cached Google Maps Platform coordinates / route geometry older than 30 days
 * to stay compliant with Google Maps Service Specific Terms.
 * User-authored records (client names, statuses, notes, proofs) are always preserved.
 */
function purgeExpiredMapsCache(tours: DailyTour[]): DailyTour[] {
  const now = Date.now();
  return tours.map((tour) => {
    let snapshot = tour.routeSnapshot;
    if (snapshot) {
      const expiresMs = new Date(snapshot.expiresAt).getTime();
      if (!Number.isFinite(expiresMs) || expiresMs < now) {
        snapshot = null;
      }
    }

    let depot = tour.depot;
    if (depot?.cachedAt && now - new Date(depot.cachedAt).getTime() > THIRTY_DAYS_MS) {
      depot = null;
    }

    const stops = tour.stops.map((stop) => {
      if (stop.cachedAt && now - new Date(stop.cachedAt).getTime() > THIRTY_DAYS_MS) {
        return {
          ...stop,
          location: undefined,
          cachedAt: undefined,
        };
      }
      return stop;
    });

    return {
      ...tour,
      depot,
      stops,
      routeSnapshot: snapshot,
    };
  });
}

export function loadTours(): DailyTour[] {
  try {
    const raw = localStorage.getItem(STORAGE_TOURS_KEY);
    if (!raw) return [createNewTour()];
    const parsed = JSON.parse(raw) as DailyTour[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [createNewTour()];
    }
    return purgeExpiredMapsCache(parsed);
  } catch {
    return [createNewTour()];
  }
}

export function saveTours(tours: DailyTour[]): void {
  try {
    localStorage.setItem(STORAGE_TOURS_KEY, JSON.stringify(tours));
  } catch (err) {
    console.warn('Impossible de sauvegarder les tournées en local:', err);
  }
}

export function loadActiveTourId(): string | null {
  try {
    return localStorage.getItem(STORAGE_ACTIVE_ID_KEY);
  } catch {
    return null;
  }
}

export function saveActiveTourId(id: string): void {
  try {
    localStorage.setItem(STORAGE_ACTIVE_ID_KEY, id);
  } catch {
    // ignore storage quota errors
  }
}

export function loadSyncQueue(): SyncAction[] {
  try {
    const raw = localStorage.getItem(STORAGE_SYNC_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SyncAction[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSyncQueue(queue: SyncAction[]): void {
  try {
    localStorage.setItem(STORAGE_SYNC_QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // ignore
  }
}

export function loadManualOffline(): boolean {
  try {
    return localStorage.getItem(STORAGE_OFFLINE_OVERRIDE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveManualOffline(offline: boolean): void {
  try {
    localStorage.setItem(STORAGE_OFFLINE_OVERRIDE_KEY, offline ? 'true' : 'false');
  } catch {
    // ignore
  }
}

export function loadTheme(): 'light' | 'dark' {
  try {
    const val = localStorage.getItem(STORAGE_THEME_KEY);
    if (val === 'dark' || val === 'light') return val;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function saveTheme(theme: 'light' | 'dark'): void {
  try {
    localStorage.setItem(STORAGE_THEME_KEY, theme);
  } catch {
    // ignore
  }
}

export function estimateStorageUsageKb(): number {
  try {
    let total = 0;
    for (const key of [STORAGE_TOURS_KEY, STORAGE_SYNC_QUEUE_KEY, STORAGE_ACTIVE_ID_KEY]) {
      const val = localStorage.getItem(key);
      if (val) total += val.length * 2;
    }
    return Math.round(total / 1024);
  } catch {
    return 0;
  }
}

export function clearCachedMapsGeometry(tours: DailyTour[]): DailyTour[] {
  return tours.map((tour) => ({
    ...tour,
    routeSnapshot: tour.routeSnapshot?.source === 'google_routes' ? null : tour.routeSnapshot,
  }));
}
