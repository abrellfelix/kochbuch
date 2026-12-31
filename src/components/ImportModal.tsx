import { useState } from 'react';
import {
  Camera,
  FileText,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Loader2,
  PenLine,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { RecipeDraft, UserSettings } from '../types/recipe';
import {
  extractRecipeWithPersonalAi,
  isAiConfigured,
  PROVIDER_LABELS,
} from '../utils/aiAssistant';
import {
  importRecipeFromImage,
  type CoverImageMode,
  type OcrProgress,
} from '../utils/ocrImporter';
import { createId, parseRawRecipeText } from '../utils/recipeParser';
import { importRecipeFromUrl } from '../utils/urlImporter';

interface ImportModalProps {
  settings: UserSettings;
  onDraftReady: (draft: RecipeDraft) => void;
  onOpenAiSettings: () => void;
  onClose: () => void;
}

type ImportTab = 'link' | 'image' | 'text';

const SAMPLE_TEXT_PLACEHOLDER = `Beispiel einfügen:
Schnelle Zitronen-Knoblauch-Pasta (2 Portionen, 20 Min.)

Zutaten:
250 g Spaghetti
2 Zehen Knoblauch
1 Bio-Zitrone (Abrieb & Saft)
4 EL Olivenöl
50 g Parmesan, gerieben

Zubereitung:
1. Spaghetti in Salzwasser al dente kochen.
2. Knoblauch in Olivenöl sanft anschwitzen, Zitronensaft und -abrieb dazugeben.
3. Pasta mit etwas Nudelwasser und Parmesan cremig schwenken.`;

export function ImportModal({
  settings,
  onDraftReady,
  onOpenAiSettings,
  onClose,
}: ImportModalProps) {
  const [activeTab, setActiveTab] = useState<ImportTab>('link');
  const [urlInput, setUrlInput] = useState('');
  const [rawTextInput, setRawTextInput] = useState('');
  const [coverMode, setCoverMode] = useState<CoverImageMode>('auto');
  const [imageSourceKind, setImageSourceKind] = useState<'screenshot' | 'foto'>('screenshot');

  const [isLoading, setIsLoading] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<OcrProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const aiReady = isAiConfigured(settings);

  const handleLinkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setIsLoading(true);
    setErrorMsg('');
    try {
      const draft = await importRecipeFromUrl(urlInput.trim(), settings);
      onDraftReady(draft);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Der Link konnte leider nicht ausgelesen werden.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleImageFile = async (file: File | undefined, kind: 'foto' | 'screenshot') => {
    if (!file) return;
    setIsLoading(true);
    setErrorMsg('');
    setOcrProgress({ status: 'Starte Analyse…', progress: 5 });
    try {
      const { draft } = await importRecipeFromImage(
        file,
        kind,
        settings,
        coverMode,
        (p) => setOcrProgress(p)
      );
      onDraftReady(draft);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Das Bild konnte nicht ausgelesen werden. Versuche ein schärferes Foto oder den Text-Tab.'
      );
    } finally {
      setIsLoading(false);
      setOcrProgress(null);
    }
  };

  const handleTextParse = async (useAi: boolean) => {
    if (!rawTextInput.trim()) return;
    if (useAi && aiReady) {
      setIsLoading(true);
      setErrorMsg('');
      try {
        const draft = await extractRecipeWithPersonalAi({
          settings,
          text: rawTextInput,
          sourceType: 'text',
        });
        onDraftReady(draft);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'KI-Strukturierung fehlgeschlagen.');
      } finally {
        setIsLoading(false);
      }
      return;
    }
    const draft = parseRawRecipeText(rawTextInput, 'text', { sourceLabel: 'Text-Import' });
    onDraftReady(draft);
  };

  const handleStartManual = () => {
    onDraftReady({
      title: '',
      subtitle: '',
      mode: 'kochen',
      cluster: 'Pfanne & Schnell',
      tags: [],
      servings: 4,
      prepMinutes: 15,
      cookMinutes: 20,
      difficulty: 'einfach',
      sourceType: 'manuell',
      sourceLabel: 'Eigenes Rezept',
      ingredients: [{ id: createId('ing'), amount: '', unit: '', name: '' }],
      steps: [''],
      isFavorite: false,
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-header">
          <h2 className="modal-title">Neues Rezept hinzufügen</h2>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* AI status indicator */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            {aiReady ? (
              <span className="status-pill connected">
                <Sparkles size={13} />
                Persönliche KI aktiv ({PROVIDER_LABELS[settings.byokProvider]})
              </span>
            ) : (
              <span className="status-pill idle">Lokale Erkennung aktiv (ohne API-Key)</span>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                onClose();
                onOpenAiSettings();
              }}
            >
              <KeyRound size={14} />
              {aiReady ? 'KI-Einstellungen' : 'Eigenen KI-Key verbinden'}
            </button>
          </div>

          <div className="import-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              id="tab-import-link"
              aria-selected={activeTab === 'link'}
              className={`import-tab ${activeTab === 'link' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('link');
                setErrorMsg('');
              }}
            >
              <Link2 size={18} />
              Aus Link
            </button>
            <button
              type="button"
              role="tab"
              id="tab-import-image"
              aria-selected={activeTab === 'image'}
              className={`import-tab ${activeTab === 'image' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('image');
                setErrorMsg('');
              }}
            >
              <Camera size={18} />
              Foto / Scan
            </button>
            <button
              type="button"
              role="tab"
              id="tab-import-text"
              aria-selected={activeTab === 'text'}
              className={`import-tab ${activeTab === 'text' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('text');
                setErrorMsg('');
              }}
            >
              <FileText size={18} />
              Text / Frei
            </button>
          </div>

          {errorMsg && <div className="alert-box error">{errorMsg}</div>}

          {/* TAB 1: LINK IMPORT */}
          {activeTab === 'link' && (
            <form onSubmit={handleLinkImport} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="field">
                <label className="field-label" htmlFor="input-recipe-url">
                  Rezept-Link einfügen
                </label>
                <input
                  id="input-recipe-url"
                  type="url"
                  className="input"
                  required
                  placeholder="https://www.chefkoch.de/rezepte/… oder Food-Blog-Link"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                />
              </div>

              <div className="alert-box info">
                Erkennt automatisch Zutaten, Mengen, Schritte, Bild und Zubereitungszeit aus
                Rezeptseiten (Schema.org){aiReady ? ' und nutzt bei Bedarf deine persönliche KI.' : '.'}
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                id="btn-import-url-submit"
                disabled={isLoading || !urlInput.trim()}
              >
                {isLoading ? (
                  <>
                    <Loader2 size={17} className="spin" />
                    Rezept wird aus Link geladen…
                  </>
                ) : (
                  <>
                    <Sparkles size={17} />
                    Link auslesen &amp; strukturieren
                  </>
                )}
              </button>
            </form>
          )}

          {/* TAB 2: PHOTO / SCREENSHOT OCR */}
          {activeTab === 'image' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="segmented" style={{ alignSelf: 'flex-start' }}>
                <button
                  type="button"
                  className={imageSourceKind === 'screenshot' ? 'active' : ''}
                  onClick={() => setImageSourceKind('screenshot')}
                >
                  <ImageIcon size={14} /> Screenshot / Galerie
                </button>
                <button
                  type="button"
                  className={imageSourceKind === 'foto' ? 'active' : ''}
                  onClick={() => setImageSourceKind('foto')}
                >
                  <Camera size={14} /> Kochbuch-Foto
                </button>
              </div>

              <label className="upload-dropzone" htmlFor="input-ocr-file">
                <Upload size={28} color="var(--accent-terracotta)" />
                <div>
                  <strong style={{ display: 'block', marginBottom: 4 }}>
                    {imageSourceKind === 'foto'
                      ? 'Rezept abfotografieren oder Foto wählen'
                      : 'Screenshot oder Bild hochladen'}
                  </strong>
                  <span className="settings-desc">
                    PNG, JPG oder WEBP ·{' '}
                    {aiReady
                      ? `Direkte Vision-KI aktiv (${PROVIDER_LABELS[settings.byokProvider]})`
                      : 'Lokale Texterkennung (OCR) direkt auf deinem Gerät'}
                  </span>
                </div>
                <input
                  id="input-ocr-file"
                  type="file"
                  accept="image/*"
                  capture={imageSourceKind === 'foto' ? 'environment' : undefined}
                  style={{ display: 'none' }}
                  disabled={isLoading}
                  onChange={(e) => handleImageFile(e.target.files?.[0], imageSourceKind)}
                />
              </label>

              <div className="field">
                <span className="field-label">Titelbild automatisch erstellen</span>
                <div className="segmented" style={{ width: '100%', display: 'grid', gridTemplateColumns: '1.3fr 1fr 0.85fr' }}>
                  <button
                    type="button"
                    className={coverMode === 'auto' ? 'active' : ''}
                    onClick={() => setCoverMode('auto')}
                  >
                    Smart (nur Foto)
                  </button>
                  <button
                    type="button"
                    className={coverMode === 'full' ? 'active' : ''}
                    onClick={() => setCoverMode('full')}
                  >
                    Ganzes Bild
                  </button>
                  <button
                    type="button"
                    className={coverMode === 'none' ? 'active' : ''}
                    onClick={() => setCoverMode('none')}
                  >
                    Keins
                  </button>
                </div>
                <span className="settings-desc">
                  {coverMode === 'auto'
                    ? 'Prüft automatisch, ob im Screenshot ein echtes Gericht-/Kuchenfoto ist und schneidet nur dieses aus. Reine Text-Screenshots bleiben sauber ohne Titelbild (Original-Scan bleibt immer abrufbar).'
                    : coverMode === 'full'
                      ? 'Verwendet das komplette hochgeladene Foto als Titelbild (z. B. wenn du direkt ein Foto vom Gericht machst).'
                      : 'Kein Titelbild setzen – der Original-Scan bleibt trotzdem am Rezept abrufbar.'}
                </span>
              </div>

              {ocrProgress && (
                <div className="progress-box">
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', fontWeight: 600 }}>
                    <span>{ocrProgress.status}</span>
                    <span>{ocrProgress.progress} %</span>
                  </div>
                  <div className="match-progress-track">
                    <div
                      className="match-progress-fill ready"
                      style={{ width: `${ocrProgress.progress}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: TEXT PASTE OR MANUAL */}
          {activeTab === 'text' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="field">
                <label className="field-label" htmlFor="textarea-recipe-paste">
                  Kopierten Rezepttext einfügen (z. B. aus Instagram, WhatsApp oder Webseite)
                </label>
                <textarea
                  id="textarea-recipe-paste"
                  className="textarea"
                  rows={8}
                  placeholder={SAMPLE_TEXT_PLACEHOLDER}
                  value={rawTextInput}
                  onChange={(e) => setRawTextInput(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  id="btn-parse-raw-text"
                  disabled={isLoading || !rawTextInput.trim()}
                  onClick={() => handleTextParse(false)}
                  style={{ flex: '1 1 170px' }}
                >
                  <Sparkles size={16} />
                  Lokal strukturieren
                </button>
                {aiReady && (
                  <button
                    type="button"
                    className="btn btn-sage"
                    id="btn-parse-raw-text-ai"
                    disabled={isLoading || !rawTextInput.trim()}
                    onClick={() => handleTextParse(true)}
                  >
                    {isLoading ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}
                    Mit KI strukturieren
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary"
                  id="btn-start-manual"
                  onClick={handleStartManual}
                >
                  <PenLine size={16} />
                  Leer starten
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
