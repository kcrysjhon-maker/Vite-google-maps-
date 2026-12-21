import React, {useEffect, useState} from 'react';
import {MapPin, X} from 'lucide-react';
import type {DeliveryStop, LatLngPoint, StopPriority} from '../types/delivery';
import {AddressAutocomplete, type SelectedAddress} from './AddressAutocomplete';

interface AddStopModalProps {
  open: boolean;
  isOffline: boolean;
  editingStop?: DeliveryStop | null;
  prefilledLocation?: LatLngPoint | null;
  onClose: () => void;
  onSave: (data: {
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
  }) => void;
}

export const AddStopModal: React.FC<AddStopModalProps> = ({
  open,
  isOffline,
  editingStop,
  prefilledLocation,
  onClose,
  onSave,
}) => {
  const [clientName, setClientName] = useState('');
  const [address, setAddress] = useState('');
  const [placeId, setPlaceId] = useState<string | undefined>(undefined);
  const [location, setLocation] = useState<LatLngPoint | undefined>(undefined);
  const [phone, setPhone] = useState('');
  const [parcels, setParcels] = useState(1);
  const [timeWindow, setTimeWindow] = useState('');
  const [priority, setPriority] = useState<StopPriority>('normal');
  const [notes, setNotes] = useState('');
  const [manualLat, setManualLat] = useState('');
  const [manualLng, setManualLng] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editingStop) {
      setClientName(editingStop.clientName);
      setAddress(editingStop.address);
      setPlaceId(editingStop.placeId);
      setLocation(editingStop.location);
      setPhone(editingStop.phone ?? '');
      setParcels(editingStop.parcels);
      setTimeWindow(editingStop.timeWindow ?? '');
      setPriority(editingStop.priority);
      setNotes(editingStop.notes ?? '');
      setManualLat(editingStop.location ? String(editingStop.location.lat.toFixed(6)) : '');
      setManualLng(editingStop.location ? String(editingStop.location.lng.toFixed(6)) : '');
    } else {
      setClientName('');
      setAddress(
        prefilledLocation
          ? `${prefilledLocation.lat.toFixed(5)}, ${prefilledLocation.lng.toFixed(5)}`
          : ''
      );
      setPlaceId(undefined);
      setLocation(prefilledLocation ?? undefined);
      setPhone('');
      setParcels(1);
      setTimeWindow('');
      setPriority('normal');
      setNotes('');
      setManualLat(prefilledLocation ? String(prefilledLocation.lat.toFixed(6)) : '');
      setManualLng(prefilledLocation ? String(prefilledLocation.lng.toFixed(6)) : '');
    }
    setError(null);
  }, [open, editingStop, prefilledLocation]);

  if (!open) return null;

  const handlePlaceSelect = (selected: SelectedAddress) => {
    setAddress(selected.formattedAddress);
    setPlaceId(selected.placeId);
    setLocation(selected.location);
    setManualLat(String(selected.location.lat.toFixed(6)));
    setManualLng(String(selected.location.lng.toFixed(6)));
    if (!clientName.trim()) {
      setClientName(selected.displayName);
    }
    setError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedAddress = address.trim();
    if (!trimmedAddress) {
      setError('Veuillez indiquer une adresse de livraison.');
      return;
    }

    let finalLocation = location;
    const latNum = parseFloat(manualLat.replace(',', '.'));
    const lngNum = parseFloat(manualLng.replace(',', '.'));
    if (Number.isFinite(latNum) && Number.isFinite(lngNum) && Math.abs(latNum) <= 90 && Math.abs(lngNum) <= 180) {
      finalLocation = {lat: latNum, lng: lngNum};
    }

    onSave({
      id: editingStop?.id,
      clientName: clientName.trim() || trimmedAddress.split(',')[0],
      address: trimmedAddress,
      placeId,
      location: finalLocation,
      phone: phone.trim() || undefined,
      parcels: Math.max(1, Number(parcels) || 1),
      timeWindow: timeWindow.trim() || undefined,
      priority,
      notes: notes.trim() || undefined,
      needsSync: isOffline || !finalLocation,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-stop-title"
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto thin-scroll rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl"
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-3" />

        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
          <h2 id="add-stop-title" className="text-base font-bold text-slate-900 dark:text-white">
            {editingStop ? 'Modifier l’arrêt' : 'Ajouter une livraison'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="w-9 h-9 flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <AddressAutocomplete
            id="stop-address-input"
            label="Adresse de livraison"
            value={address}
            onChange={(val) => {
              setAddress(val);
              setPlaceId(undefined);
            }}
            onSelect={handlePlaceSelect}
            isOffline={isOffline}
            autoFocus={!editingStop && !prefilledLocation}
          />

          {location && (
            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
              <MapPin className="w-3.5 h-3.5 shrink-0" />
              <span>
                Position GPS : {location.lat.toFixed(5)}, {location.lng.toFixed(5)}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="stop-client"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Client / Destinataire
              </label>
              <input
                id="stop-client"
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Ex. Marie Dupont"
                className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="stop-phone"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Téléphone
              </label>
              <input
                id="stop-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Ex. 06 12 34 56 78"
                className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="stop-parcels"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Colis
              </label>
              <input
                id="stop-parcels"
                type="number"
                min={1}
                max={999}
                value={parcels}
                onChange={(e) => setParcels(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="col-span-2">
              <label
                htmlFor="stop-window"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Créneau horaire
              </label>
              <input
                id="stop-window"
                type="text"
                value={timeWindow}
                onChange={(e) => setTimeWindow(e.target.value)}
                placeholder="Ex. 09:00 – 12:00"
                className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Priorité
            </span>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setPriority('normal')}
                className={`min-h-[38px] text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  priority === 'normal'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Normale
              </button>
              <button
                type="button"
                onClick={() => setPriority('urgent')}
                className={`min-h-[38px] text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  priority === 'urgent'
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Urgente / Express
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="stop-notes"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Instructions d’accès (digicode, étage, gardien)
            </label>
            <textarea
              id="stop-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex. Digicode 4821B, 3e étage gauche..."
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
            />
          </div>

          {(isOffline || !location) && (
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <label
                  htmlFor="stop-lat"
                  className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                >
                  Latitude (optionnel)
                </label>
                <input
                  id="stop-lat"
                  type="text"
                  inputMode="decimal"
                  value={manualLat}
                  onChange={(e) => setManualLat(e.target.value)}
                  placeholder="48.8566"
                  className="w-full min-h-[40px] px-3 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label
                  htmlFor="stop-lng"
                  className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                >
                  Longitude (optionnel)
                </label>
                <input
                  id="stop-lng"
                  type="text"
                  inputMode="decimal"
                  value={manualLng}
                  onChange={(e) => setManualLng(e.target.value)}
                  placeholder="2.3522"
                  className="w-full min-h-[40px] px-3 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs font-medium text-red-700 dark:text-red-400">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 pb-safe">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 text-sm font-semibold rounded-xl text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-5 py-2 text-sm font-semibold rounded-xl bg-blue-700 text-white hover:bg-blue-800 active:scale-[0.98] transition-all cursor-pointer"
            >
              {editingStop ? 'Enregistrer' : 'Ajouter l’arrêt'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
