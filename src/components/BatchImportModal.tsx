import React, {useRef, useState} from 'react';
import {Upload, X} from 'lucide-react';
import type {LatLngPoint} from '../types/delivery';

interface ImportedStop {
  clientName: string;
  address: string;
  phone?: string;
  parcels: number;
  timeWindow?: string;
  notes?: string;
  location?: LatLngPoint;
}

interface BatchImportModalProps {
  open: boolean;
  onClose: () => void;
  onImport: (stops: ImportedStop[]) => void;
}

function parseLines(raw: string): ImportedStop[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const results: ImportedStop[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Skip obvious CSV header row
    if (i === 0 && /adresse|client|latitude/i.test(line) && /[;,\t]/.test(line)) {
      continue;
    }

    const sep = line.includes(';') ? ';' : line.includes('\t') ? '\t' : null;
    if (sep) {
      const parts = line.split(sep).map((p) => p.replace(/^"|"$/g, '').trim());
      if (parts.length >= 2) {
        const lat = parseFloat(parts[6]?.replace(',', '.') ?? '');
        const lng = parseFloat(parts[7]?.replace(',', '.') ?? '');
        const hasCoords =
          Number.isFinite(lat) &&
          Number.isFinite(lng) &&
          Math.abs(lat) <= 90 &&
          Math.abs(lng) <= 180;
        results.push({
          clientName: parts[0] || parts[1],
          address: parts[1],
          phone: parts[2] || undefined,
          parcels: Math.max(1, parseInt(parts[3] ?? '1', 10) || 1),
          timeWindow: parts[4] || undefined,
          notes: parts[5] || undefined,
          location: hasCoords ? {lat, lng} : undefined,
        });
        continue;
      }
    }

    // Simple single-line address
    results.push({
      clientName: line.split(',')[0].trim() || line,
      address: line,
      parcels: 1,
    });
  }

  return results;
}

export const BatchImportModal: React.FC<BatchImportModalProps> = ({
  open,
  onClose,
  onImport,
}) => {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setText(content);
      setError(null);
    } catch {
      setError('Impossible de lire ce fichier.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseLines(text);
    if (parsed.length === 0) {
      setError('Ajoutez au moins une ligne ou importez un fichier CSV.');
      return;
    }
    onImport(parsed);
    setText('');
    setError(null);
    onClose();
  };

  const previewCount = parseLines(text).length;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl"
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-3" />

        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Importer une liste de livraisons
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
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Une adresse par ligne, ou CSV séparé par <code className="font-mono">;</code> (Client;Adresse;Téléphone;Colis;Créneau;Notes;Lat;Lng).
            </p>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt"
              onChange={(e) => void handleFile(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Fichier CSV
            </button>
          </div>

          <textarea
            rows={7}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            placeholder={'Client A;12 Rue Exemple, 75001 Paris;0600000001;2;09:00-11:00;Digicode 1234\nClient B;45 Avenue Exemple, 75002 Paris;0600000002;1;11:00-13:00;'}
            className="w-full px-3.5 py-3 text-xs font-mono leading-relaxed rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />

          {error && (
            <p role="alert" className="text-xs font-medium text-red-700 dark:text-red-400">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-1 pb-safe">
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {previewCount} arrêt{previewCount > 1 ? 's' : ''} détecté{previewCount > 1 ? 's' : ''}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 py-2 text-sm font-semibold rounded-xl text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={previewCount === 0}
                className="min-h-[44px] px-5 py-2 text-sm font-semibold rounded-xl bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-45 transition-colors cursor-pointer"
              >
                Importer
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
