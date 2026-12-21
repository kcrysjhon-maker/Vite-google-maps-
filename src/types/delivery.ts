export type StopStatus = 'pending' | 'delivered' | 'failed';
export type StopPriority = 'normal' | 'urgent';
export type TravelModeType = 'DRIVING' | 'TWO_WHEELER' | 'BICYCLING';
export type AppTab = 'route' | 'navigation' | 'offline' | 'history';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface DeliveryProof {
  deliveredAt: string;
  recipientName?: string;
  note?: string;
  failureReason?: string;
  signatureDataUrl?: string;
}

export interface DeliveryStop {
  id: string;
  clientName: string;
  address: string;
  placeId?: string;
  location?: LatLngPoint;
  phone?: string;
  parcels: number;
  timeWindow?: string;
  priority: StopPriority;
  notes?: string;
  status: StopStatus;
  proof?: DeliveryProof;
  orderIndex: number;
  /** Timestamp when Google Maps coordinates/address metadata were cached (30-day TTL). */
  cachedAt?: string;
  /** Indicates if the stop was added while offline and needs geocoding or sync. */
  needsSync?: boolean;
}

export interface DepotLocation {
  label: string;
  address: string;
  placeId?: string;
  location: LatLngPoint;
  cachedAt?: string;
}

export interface RouteStepInfo {
  instruction: string;
  maneuver?: string;
  distanceMeters: number;
  durationSeconds: number;
  startLocation?: LatLngPoint;
  endLocation?: LatLngPoint;
}

export interface RouteLegInfo {
  fromLabel: string;
  toStopId?: string;
  toLabel: string;
  distanceMeters: number;
  durationSeconds: number;
  steps: RouteStepInfo[];
}

export interface CachedRouteSnapshot {
  tourId: string;
  source: 'google_routes' | 'offline_estimate';
  travelMode: TravelModeType;
  returnToDepot: boolean;
  avoidTolls: boolean;
  avoidHighways: boolean;
  totalDistanceMeters: number;
  totalDurationSeconds: number;
  /** Ordered stop IDs matching the computed route. */
  orderedStopIds: string[];
  /** Sampled path polyline points for offline schematic map rendering. */
  pathPoints: LatLngPoint[];
  legs: RouteLegInfo[];
  savedAt: string;
  expiresAt: string;
}

export interface SyncAction {
  id: string;
  tourId: string;
  type: 'status_update' | 'add_stop' | 'delete_stop' | 'update_stop' | 'reorder';
  stopId?: string;
  summary: string;
  createdAt: string;
}

export interface RouteSettings {
  travelMode: TravelModeType;
  returnToDepot: boolean;
  avoidTolls: boolean;
  avoidHighways: boolean;
  showTraffic: boolean;
}

export interface DailyTour {
  id: string;
  name: string;
  date: string; // YYYY-MM-DD
  depot: DepotLocation | null;
  stops: DeliveryStop[];
  settings: RouteSettings;
  routeSnapshot: CachedRouteSnapshot | null;
  createdAt: string;
  updatedAt: string;
  isArchived?: boolean;
}
