import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useMapsLibrary} from '@vis.gl/react-google-maps';
import {Loader2, MapPin, RefreshCw, Search, WifiOff, X} from 'lucide-react';
import {useAutocompleteSuggestions} from '../hooks/useAutocompleteSuggestions';
import type {LatLngPoint} from '../types/delivery';

export interface SelectedAddress {
  displayName: string;
  formattedAddress: string;
  placeId?: string;
  location: LatLngPoint;
}

interface AddressAutocompleteProps {
  value: string;
  onChange: (value: string) => void;
  onSelect: (result: SelectedAddress) => void;
  placeholder?: string;
  isOffline: boolean;
  label?: string;
  autoFocus?: boolean;
  id?: string;
}

const OnlineAddressAutocomplete: React.FC<Omit<AddressAutocompleteProps, 'isOffline'>> = ({
  value,
  onChange,
  onSelect,
  placeholder = 'Rechercher une adresse...',
  label,
  autoFocus = false,
  id,
}) => {
  const placesLib = useMapsLibrary('places');
  const [isOpen, setIsOpen] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const {suggestions, isLoading, error, retry, resetSession} = useAutocompleteSuggestions(
    value,
    isOpen
  );

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      const pred = suggestion.placePrediction;
      if (!placesLib || !pred) return;

      setSelecting(true);
      try {
        const place = pred.toPlace();
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location', 'id'],
        });
        const loc = place.location;
        if (!loc) {
          throw new Error('Coordonnées introuvables pour cette adresse.');
        }
        const formatted = place.formattedAddress || pred.text.text;
        const display = place.displayName || pred.mainText?.text || pred.text.text;
        onChange(formatted);
        onSelect({
          displayName: display,
          formattedAddress: formatted,
          placeId: place.id,
          location: {lat: loc.lat(), lng: loc.lng()},
        });
        resetSession();
        setIsOpen(false);
      } catch (err) {
        console.error('Place detail fetch halted:', err);
        const msg = String(err);
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('429')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      } finally {
        setSelecting(false);
      }
    },
    [placesLib, onChange, onSelect, resetSession]
  );

  return (
    <div ref={containerRef} className="relative w-full">
      {label && (
        <label
          htmlFor={id}
          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
        >
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        <span className="absolute left-3.5 text-slate-400 pointer-events-none">
          {isLoading || selecting ? (
            <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
          ) : (
            <Search className="w-4 h-4" />
          )}
        </span>
        <input
          id={id}
          type="text"
          value={value}
          autoFocus={autoFocus}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          placeholder={placeholder}
          className="w-full min-h-[44px] pl-10 pr-10 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition-shadow"
        />
        {value && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              resetSession();
            }}
            aria-label="Effacer la recherche"
            className="absolute right-2 p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {isOpen && error && (
        <div
          role="alert"
          className="absolute z-40 mt-1.5 w-full rounded-xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 p-3 shadow-lg text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2"
        >
          <span>Recherche d’adresse indisponible.</span>
          <button
            type="button"
            onClick={retry}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 dark:bg-red-950/60 font-semibold hover:bg-red-100 dark:hover:bg-red-900/60 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Réessayer
          </button>
        </div>
      )}

      {isOpen && !error && suggestions.length > 0 && (
        <ul
          role="listbox"
          className="absolute z-40 mt-1.5 w-full max-h-64 overflow-y-auto thin-scroll rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1"
        >
          {suggestions.map((suggestion) => {
            const pred = suggestion.placePrediction;
            if (!pred) return null;
            return (
              <li key={pred.placeId || pred.text.text}>
                <button
                  type="button"
                  onClick={() => void handleSelectSuggestion(suggestion)}
                  className="w-full px-3.5 py-2.5 text-left flex items-start gap-3 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <MapPin className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {pred.mainText?.text || pred.text.text}
                    </div>
                    {pred.secondaryText?.text && (
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {pred.secondaryText.text}
                      </div>
                    )}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

/**
 * Custom address input backed by Places API (New) AutocompleteSuggestion
 * when online; avoids mounting Maps hooks when offline or without APIProvider.
 */
export const AddressAutocomplete: React.FC<AddressAutocompleteProps> = (props) => {
  if (props.isOffline) {
    return (
      <div className="relative w-full">
        {props.label && (
          <label
            htmlFor={props.id}
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
          >
            {props.label}
          </label>
        )}
        <div className="relative flex items-center">
          <span className="absolute left-3.5 text-amber-600 dark:text-amber-400 pointer-events-none">
            <WifiOff className="w-4 h-4" />
          </span>
          <input
            id={props.id}
            type="text"
            value={props.value}
            autoFocus={props.autoFocus}
            onChange={(e) => props.onChange(e.target.value)}
            placeholder="Saisie manuelle (mode hors-ligne)..."
            className="w-full min-h-[44px] pl-10 pr-10 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition-shadow"
          />
          {props.value && (
            <button
              type="button"
              onClick={() => props.onChange('')}
              aria-label="Effacer"
              className="absolute right-2 p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-400">
          Mode hors-ligne actif : l’adresse sera enregistrée et géocodée lors du retour en ligne.
        </p>
      </div>
    );
  }

  return (
    <OnlineAddressAutocomplete
      value={props.value}
      onChange={props.onChange}
      onSelect={props.onSelect}
      placeholder={props.placeholder}
      label={props.label}
      autoFocus={props.autoFocus}
      id={props.id}
    />
  );
};
