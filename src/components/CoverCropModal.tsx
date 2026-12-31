import { useState } from 'react';
import { Check, Crop, RotateCcw, X } from 'lucide-react';
import { cropDataUrlByBox, type NormalizedBox } from '../utils/coverCropper';

interface CoverCropModalProps {
  sourceImageUrl: string;
  onApply: (croppedDataUrl: string) => void;
  onClose: () => void;
}

export function CoverCropModal({ sourceImageUrl, onApply, onClose }: CoverCropModalProps) {
  // Edges in percentage 0..100 for intuitive mobile thumb sliders
  const [top, setTop] = useState(8);
  const [bottom, setBottom] = useState(55);
  const [left, setLeft] = useState(5);
  const [right, setRight] = useState(95);
  const [isApplying, setIsApplying] = useState(false);

  const applyPreset = (t: number, b: number, l: number, r: number) => {
    setTop(t);
    setBottom(b);
    setLeft(l);
    setRight(r);
  };

  const handleConfirm = async () => {
    setIsApplying(true);
    try {
      const box: NormalizedBox = {
        x: left * 10,
        y: top * 10,
        w: Math.max(10, right - left) * 10,
        h: Math.max(10, bottom - top) * 10,
      };
      const cropped = await cropDataUrlByBox(sourceImageUrl, box, 1100, 0.85);
      onApply(cropped);
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div className="modal-backdrop" style={{ zIndex: 75 }} onClick={onClose}>
      <div
        className="modal-sheet"
        style={{ maxWidth: 540 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Titelbild aus Scan ausschneiden"
      >
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Crop size={18} color="var(--accent-terracotta)" />
            Foto aus Scan ausschneiden
          </h2>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <p className="settings-desc">
            Wähle genau den Bildbereich mit dem Kuchen oder Gericht – der helle Rahmen wird dein
            neues Titelbild.
          </p>

          {/* Visual Crop Preview Frame */}
          <div
            style={{
              position: 'relative',
              width: '100%',
              maxHeight: 320,
              overflow: 'hidden',
              borderRadius: 'var(--radius-md)',
              background: '#1a1613',
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            <div style={{ position: 'relative', display: 'inline-block', maxHeight: 320 }}>
              <img
                src={sourceImageUrl}
                alt="Original-Scan zum Zuschneiden"
                style={{
                  maxHeight: 320,
                  width: 'auto',
                  maxWidth: '100%',
                  display: 'block',
                  opacity: 0.45,
                }}
              />
              {/* Bright selection window */}
              <div
                style={{
                  position: 'absolute',
                  top: `${top}%`,
                  left: `${left}%`,
                  width: `${Math.max(5, right - left)}%`,
                  height: `${Math.max(5, bottom - top)}%`,
                  border: '2.5px solid #ffffff',
                  boxShadow: '0 0 0 2px var(--accent-terracotta), inset 0 0 0 1px rgba(0,0,0,0.2)',
                  borderRadius: 6,
                  overflow: 'hidden',
                  pointerEvents: 'none',
                }}
              >
                <img
                  src={sourceImageUrl}
                  alt=""
                  style={{
                    position: 'absolute',
                    top: `${(-top / Math.max(5, bottom - top)) * 100}%`,
                    left: `${(-left / Math.max(5, right - left)) * 100}%`,
                    width: `${(100 / Math.max(5, right - left)) * 100}%`,
                    height: `${(100 / Math.max(5, bottom - top)) * 100}%`,
                    maxWidth: 'none',
                    display: 'block',
                  }}
                />
              </div>
            </div>
          </div>

          {/* Quick Presets */}
          <div className="quick-chips-wrap" style={{ marginBottom: 0 }}>
            <button type="button" className="chip" onClick={() => applyPreset(5, 50, 5, 95)}>
              Obere Hälfte
            </button>
            <button type="button" className="chip" onClick={() => applyPreset(22, 72, 5, 95)}>
              Mitte
            </button>
            <button type="button" className="chip" onClick={() => applyPreset(50, 95, 5, 95)}>
              Untere Hälfte
            </button>
            <button type="button" className="chip" onClick={() => applyPreset(0, 100, 0, 100)}>
              <RotateCcw size={12} /> Ganzes Bild
            </button>
          </div>

          {/* Touch-friendly edge sliders */}
          <div className="form-grid-2">
            <label className="field">
              <span className="field-label">Oberkante ({top} %)</span>
              <input
                type="range"
                min={0}
                max={Math.max(0, bottom - 12)}
                value={top}
                onChange={(e) => setTop(Number(e.target.value))}
              />
            </label>
            <label className="field">
              <span className="field-label">Unterkante ({bottom} %)</span>
              <input
                type="range"
                min={Math.min(100, top + 12)}
                max={100}
                value={bottom}
                onChange={(e) => setBottom(Number(e.target.value))}
              />
            </label>
            <label className="field">
              <span className="field-label">Links ({left} %)</span>
              <input
                type="range"
                min={0}
                max={Math.max(0, right - 12)}
                value={left}
                onChange={(e) => setLeft(Number(e.target.value))}
              />
            </label>
            <label className="field">
              <span className="field-label">Rechts ({right} %)</span>
              <input
                type="range"
                min={Math.min(100, left + 12)}
                max={100}
                value={right}
                onChange={(e) => setRight(Number(e.target.value))}
              />
            </label>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Abbrechen
          </button>
          <button
            type="button"
            className="btn btn-primary"
            id="btn-apply-cover-crop"
            disabled={isApplying}
            onClick={handleConfirm}
          >
            <Check size={16} />
            Ausschnitt als Titelbild übernehmen
          </button>
        </div>
      </div>
    </div>
  );
}
