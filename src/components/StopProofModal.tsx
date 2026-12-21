import React, {useEffect, useRef, useState} from 'react';
import {CheckCircle2, Eraser, X, XCircle} from 'lucide-react';
import type {DeliveryProof, DeliveryStop} from '../types/delivery';

interface StopProofModalProps {
  stop: DeliveryStop | null;
  mode: 'delivered' | 'failed';
  onClose: () => void;
  onConfirm: (stopId: string, status: 'delivered' | 'failed', proof: DeliveryProof) => void;
}

const FAILURE_REASONS = [
  'Client absent',
  'Accès impossible / Digicode invalide',
  'Adresse introuvable',
  'Colis refusé par le destinataire',
  'Reporté à demain',
];

const DELIVERY_NOTES = [
  'Remis en main propre',
  'Déposé en boîte aux lettres',
  'Remis au gardien / accueil',
  'Déposé chez un voisin',
];

export const StopProofModal: React.FC<StopProofModalProps> = ({
  stop,
  mode,
  onClose,
  onConfirm,
}) => {
  const [recipientName, setRecipientName] = useState('');
  const [note, setNote] = useState('');
  const [failureReason, setFailureReason] = useState(FAILURE_REASONS[0]);
  const [hasSignature, setHasSignature] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    if (!stop) return;
    setRecipientName(stop.clientName || '');
    setNote(mode === 'delivered' ? DELIVERY_NOTES[0] : '');
    setFailureReason(FAILURE_REASONS[0]);
    setHasSignature(false);
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
  }, [stop, mode]);

  if (!stop) return null;

  const getPointerPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawingRef.current = true;
    canvas.setPointerCapture(e.pointerId);
    const pos = getPointerPos(e);
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    ctx.strokeStyle = document.documentElement.classList.contains('dark') ? '#F8FAFC' : '#0F172A';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pos = getPointerPos(e);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
    setHasSignature(true);
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
  };

  const clearSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasSignature(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    let signatureDataUrl: string | undefined;
    if (mode === 'delivered' && hasSignature && canvasRef.current) {
      signatureDataUrl = canvasRef.current.toDataURL('image/png');
    }
    onConfirm(stop.id, mode, {
      deliveredAt: new Date().toISOString(),
      recipientName: mode === 'delivered' ? recipientName.trim() || undefined : undefined,
      note: note.trim() || undefined,
      failureReason: mode === 'failed' ? failureReason : undefined,
      signatureDataUrl,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto thin-scroll rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl"
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-3" />

        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            {mode === 'delivered' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
            ) : (
              <XCircle className="w-5 h-5 text-red-700 dark:text-red-400" />
            )}
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {mode === 'delivered' ? 'Confirmer la livraison' : 'Signaler un échec / absent'}
            </h2>
          </div>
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
          <div className="rounded-xl bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 border border-slate-200/80 dark:border-slate-800">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">
              {stop.orderIndex + 1}. {stop.clientName || 'Client'}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {stop.address}
            </div>
          </div>

          {mode === 'delivered' ? (
            <>
              <div>
                <label
                  htmlFor="proof-recipient"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Nom du réceptionnaire
                </label>
                <input
                  id="proof-recipient"
                  type="text"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Modalité de remise
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {DELIVERY_NOTES.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setNote(item)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                        note === item
                          ? 'border-emerald-700 bg-emerald-700 text-white'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Signature du client (optionnel)
                  </span>
                  {hasSignature && (
                    <button
                      type="button"
                      onClick={clearSignature}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      <Eraser className="w-3.5 h-3.5" />
                      Effacer
                    </button>
                  )}
                </div>
                <canvas
                  ref={canvasRef}
                  width={360}
                  height={130}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="w-full h-[130px] touch-none rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 cursor-crosshair"
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Motif
                </span>
                <div className="space-y-1.5">
                  {FAILURE_REASONS.map((reason) => (
                    <button
                      key={reason}
                      type="button"
                      onClick={() => setFailureReason(reason)}
                      className={`w-full min-h-[42px] px-3.5 py-2 text-left text-sm rounded-xl border transition-colors cursor-pointer ${
                        failureReason === reason
                          ? 'border-red-700 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200 font-semibold'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {reason}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="proof-fail-note"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Précision (optionnel)
                </label>
                <textarea
                  id="proof-fail-note"
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ex. Avis de passage déposé à 14h20..."
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 resize-none focus:outline-none focus:ring-2 focus:ring-red-600"
                />
              </div>
            </>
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
              className={`min-h-[44px] px-5 py-2 text-sm font-semibold rounded-xl text-white active:scale-[0.98] transition-all cursor-pointer ${
                mode === 'delivered'
                  ? 'bg-emerald-700 hover:bg-emerald-800'
                  : 'bg-red-700 hover:bg-red-800'
              }`}
            >
              {mode === 'delivered' ? 'Valider la livraison' : 'Enregistrer l’échec'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
