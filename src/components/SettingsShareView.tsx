import { useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  Eye,
  EyeOff,
  FileDown,
  FolderSync,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
  User,
  X,
} from 'lucide-react';
import type { ByokProvider, Recipe, UserSettings } from '../types/recipe';
import {
  DEFAULT_BYOK_MODELS,
  isAiConfigured,
  PROVIDER_LABELS,
  RECOMMENDED_MODELS,
  testAiConnection,
} from '../utils/aiAssistant';
import type { DriveSession } from '../utils/googleDriveSync';
import { saveOrShareJsonFile } from '../utils/nativeFiles';
import { exportCookbookToPdf } from '../utils/pdfExporter';
import { createExportJson, parseImportJson } from '../utils/shareCodec';

interface SettingsShareViewProps {
  recipes: Recipe[];
  settings: UserSettings;
  driveSession: DriveSession | null;
  isSyncingDrive: boolean;
  onUpdateSettings: (next: UserSettings) => void;
  onConnectDrive: () => Promise<void>;
  onSyncDriveNow: () => Promise<void>;
  onDisconnectDrive: () => void;
  onImportRecipes: (incoming: Recipe[]) => void;
  onNotify: (msg: string) => void;
}

export function SettingsShareView({
  recipes,
  settings,
  driveSession,
  isSyncingDrive,
  onUpdateSettings,
  onConnectDrive,
  onSyncDriveNow,
  onDisconnectDrive,
  onImportRecipes,
  onNotify,
}: SettingsShareViewProps) {
  const [newStaple, setNewStaple] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [isTestingAi, setIsTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{
    ok: boolean;
    message: string;
    suggestedModel?: string;
  } | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isConnectingDrive, setIsConnectingDrive] = useState(false);

  const aiReady = isAiConfigured(settings);
  const driveConnected = !!driveSession && driveSession.expiresAt > Date.now();

  const handleTestAi = async () => {
    setIsTestingAi(true);
    setAiTestResult(null);
    try {
      const res = await testAiConnection(settings);
      setAiTestResult(res);
    } catch (err) {
      setAiTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Verbindungstest fehlgeschlagen.',
      });
    } finally {
      setIsTestingAi(false);
    }
  };

  const handleConnectDriveClick = async () => {
    setIsConnectingDrive(true);
    try {
      await onConnectDrive();
    } finally {
      setIsConnectingDrive(false);
    }
  };

  const handleExportPdfCookbook = async () => {
    if (recipes.length === 0) return;
    setIsExportingPdf(true);
    try {
      const file = await exportCookbookToPdf(recipes, {
        includeImage: true,
        includeComments: true,
      });
      onNotify(`Komplettes Kochbuch als „${file}“ bereitgestellt!`);
    } catch {
      onNotify('PDF-Export fehlgeschlagen.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleSaveToDriveOrFile = async (filenameOverride?: string) => {
    try {
      const json = createExportJson(recipes);
      const filename =
        filenameOverride ||
        settings.googleDriveFileName.trim() ||
        `kochbuch-backup-${new Date().toISOString().slice(0, 10)}.json`;
      await saveOrShareJsonFile(filename, json, 'Kochbuch Sicherung');
      onNotify(`Kochbuch (${recipes.length} Rezepte) zum Speichern in Google Drive / Dateien bereitgestellt.`);
    } catch {
      onNotify('Backup konnte nicht exportiert werden.');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const incoming = parseImportJson(text);
      onImportRecipes(incoming);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Import fehlgeschlagen.');
    } finally {
      e.target.value = '';
    }
  };

  const addStaple = () => {
    const clean = newStaple.trim();
    if (!clean) return;
    if (!settings.pantryStaples.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      onUpdateSettings({
        ...settings,
        pantryStaples: [...settings.pantryStaples, clean],
      });
    }
    setNewStaple('');
  };

  const removeStaple = (item: string) => {
    onUpdateSettings({
      ...settings,
      pantryStaples: settings.pantryStaples.filter((s) => s !== item),
    });
  };

  const formatSyncTime = (iso?: string) => {
    if (!iso) return '';
    try {
      return new Intl.DateTimeFormat('de-DE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso));
    } catch {
      return '';
    }
  };

  const activeProviderModels =
    settings.byokProvider !== 'none' ? RECOMMENDED_MODELS[settings.byokProvider] : [];
  const effectiveModelValue =
    settings.byokModel.trim() ||
    (settings.byokProvider !== 'none' ? DEFAULT_BYOK_MODELS[settings.byokProvider] : '');

  return (
    <section aria-label="Einstellungen, KI, Google Drive und PDF-Export">
      <div className="search-hero">
        <h1 className="page-heading">KI, Google Drive &amp; Teilen</h1>
        <p className="page-lead">
          100 % unabhängig &amp; kostenlos je Nutzer – verbinde bei Bedarf deinen eigenen
          KI-API-Schlüssel und sichere dein Kochbuch direkt in deinem Google Drive.
        </p>
      </div>

      <div className="settings-grid">
        {/* 1. PERSONAL AI API KEY (BYOK) */}
        <div className="settings-card" id="card-settings-ai">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <h2>
              <Sparkles size={20} color="var(--accent-terracotta)" />
              Persönlicher KI-API-Schlüssel (BYOK)
            </h2>
            <span className={`status-pill ${aiReady ? 'connected' : 'idle'}`}>
              {aiReady ? (
                <>
                  <CheckCircle2 size={13} /> Aktiv
                </>
              ) : (
                'Nicht verbunden'
              )}
            </span>
          </div>

          <p className="settings-desc">
            Verbinde deinen eigenen API-Schlüssel für <strong>Foto-/Handschrift-Import</strong>, den{' '}
            <strong>KI-Küchenassistenten in jedem Rezept</strong> und{' '}
            <strong>KI-Rezeptideen in der Resteküche</strong>. Für{' '}
            <strong>Google Gemini</strong> ist automatisch das kostenlose Modell{' '}
            <code>gemini-3.5-flash-lite</code> vorausgewählt.
          </p>

          <div className="form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="select-byok-provider">
                KI-Anbieter
              </label>
              <select
                id="select-byok-provider"
                className="select"
                value={settings.byokProvider}
                onChange={(e) => {
                  const nextProvider = e.target.value as ByokProvider;
                  setAiTestResult(null);
                  onUpdateSettings({
                    ...settings,
                    byokProvider: nextProvider,
                    byokModel: '',
                  });
                }}
              >
                {(Object.keys(PROVIDER_LABELS) as ByokProvider[]).map((prov) => (
                  <option key={prov} value={prov}>
                    {PROVIDER_LABELS[prov]}
                  </option>
                ))}
              </select>
            </div>

            {settings.byokProvider !== 'none' && (
              <div className="field">
                <label className="field-label" htmlFor="input-byok-model">
                  Modell (Vorauswahl: {DEFAULT_BYOK_MODELS[settings.byokProvider]})
                </label>
                <input
                  id="input-byok-model"
                  type="text"
                  className="input"
                  placeholder={DEFAULT_BYOK_MODELS[settings.byokProvider]}
                  value={settings.byokModel}
                  onChange={(e) => {
                    setAiTestResult(null);
                    onUpdateSettings({ ...settings, byokModel: e.target.value });
                  }}
                />
              </div>
            )}
          </div>

          {settings.byokProvider !== 'none' && (
            <>
              <div className="quick-chips-wrap" style={{ marginBottom: 2 }}>
                {activeProviderModels.map((m) => {
                  const isActive = effectiveModelValue === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className={`chip ${isActive ? 'active-sage' : ''}`}
                      onClick={() => {
                        setAiTestResult(null);
                        onUpdateSettings({ ...settings, byokModel: m.id });
                      }}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>

              <div className="field">
                <label className="field-label" htmlFor="input-byok-key">
                  Dein persönlicher API-Schlüssel (nur lokal gespeichert)
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    id="input-byok-key"
                    type={showApiKey ? 'text' : 'password'}
                    className="input"
                    placeholder={
                      settings.byokProvider === 'gemini'
                        ? 'AIza…'
                        : settings.byokProvider === 'openai'
                          ? 'sk-…'
                          : 'sk-ant-…'
                    }
                    value={settings.byokApiKey}
                    onChange={(e) => {
                      setAiTestResult(null);
                      onUpdateSettings({ ...settings, byokApiKey: e.target.value });
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowApiKey((v) => !v)}
                    aria-label={showApiKey ? 'Schlüssel verbergen' : 'Schlüssel anzeigen'}
                  >
                    {showApiKey ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <label className="toggle-label">
                <input
                  type="checkbox"
                  id="checkbox-byok-session-only"
                  checked={settings.byokSessionOnly}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, byokSessionOnly: e.target.checked })
                  }
                />
                Schlüssel nur für diese Sitzung merken (empfohlen auf fremden Geräten)
              </label>

              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  id="btn-test-ai-key"
                  disabled={isTestingAi || !settings.byokApiKey.trim()}
                  onClick={handleTestAi}
                >
                  {isTestingAi ? (
                    <>
                      <Loader2 size={15} className="spin" />
                      Verbindung wird geprüft…
                    </>
                  ) : (
                    <>
                      <KeyRound size={15} />
                      Verbindung testen
                    </>
                  )}
                </button>

                {settings.byokApiKey && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setAiTestResult(null);
                      onUpdateSettings({ ...settings, byokApiKey: '', byokProvider: 'none' });
                    }}
                  >
                    Schlüssel entfernen
                  </button>
                )}
              </div>

              {aiTestResult && (
                <div className={`alert-box ${aiTestResult.ok ? 'info' : 'error'}`}>
                  <div>{aiTestResult.message}</div>
                  {aiTestResult.suggestedModel && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ marginTop: 8 }}
                      onClick={() => {
                        onUpdateSettings({
                          ...settings,
                          byokModel: aiTestResult.suggestedModel || '',
                        });
                        setAiTestResult(null);
                      }}
                    >
                      Modell „{aiTestResult.suggestedModel}“ übernehmen
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* 2. 100% FREE GOOGLE DRIVE STORAGE (NO KEY NEEDED ON ANDROID!) */}
        <div className="settings-card" id="card-settings-gdrive">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <h2>
              <Cloud size={20} color="var(--accent-sage)" />
              Google Drive Speicherung
            </h2>
            <span className="status-pill connected">
              <CheckCircle2 size={13} /> 100 % kostenlos · ohne Schlüssel
            </span>
          </div>

          <p className="settings-desc">
            Sichere dein gesamtes Kochbuch als <code>kochbuch-rezepte.json</code> direkt in deinem
            eigenen <strong>Google Drive</strong> (oder einem gemeinsamen Familien-Ordner) –{' '}
            <strong>komplett kostenlos, ohne Cloud-Konto-Einrichtung und ohne extra Schlüssel</strong>!
          </p>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-sage btn-sm"
              id="btn-save-direct-gdrive"
              onClick={() => handleSaveToDriveOrFile('kochbuch-rezepte.json')}
            >
              <FolderSync size={15} />
              In Google Drive sichern ({recipes.length})
            </button>

            <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
              <Upload size={15} />
              Aus Google Drive laden &amp; abgleichen
              <input
                type="file"
                accept="application/json,.json"
                style={{ display: 'none' }}
                onChange={handleImportFile}
              />
            </label>
          </div>

          <div className="alert-box info">
            <strong>So geht&apos;s auf dem Handy:</strong> Tippe auf <em>„In Google Drive sichern“</em>{' '}
            und wähle im Android-Menü einfach deine <strong>Google-Drive-App</strong>. Zum Abgleichen
            auf einem zweiten Handy (z. B. deiner Frau) tippe auf{' '}
            <em>„Aus Google Drive laden &amp; abgleichen“</em> und wähle die Datei dort aus – neue
            Rezepte und Kommentare werden automatisch zusammengeführt.
          </div>

          {/* Optional advanced Web OAuth Drive Auto-Sync (collapsed by default so Android users aren't confused!) */}
          <details className="details-guide">
            <summary>
              Optional (nur für Browser-Version): Automatischer Live-Sync per Google-OAuth (100 % kostenlos)
            </summary>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
              <p className="settings-desc">
                <strong>Hinweis zu Kosten-Bannern:</strong> Die Google Drive API ist für private
                Nutzung <strong>100 % kostenlos</strong>. Werbebanner für „300 € Testguthaben“ oder
                Abrechnungskonten in der Google Cloud Console einfach <strong>ignorieren</strong> –
                es ist <strong>keine Kreditkarte</strong> erforderlich!
              </p>

              {driveConnected && (
                <div className="alert-box info">
                  Verbunden als{' '}
                  <strong>
                    {driveSession?.email || settings.googleDriveConnectedEmail || 'Google-Konto'}
                  </strong>
                  {settings.googleDriveLastSyncAt && (
                    <> · Zuletzt synchronisiert: {formatSyncTime(settings.googleDriveLastSyncAt)}</>
                  )}
                </div>
              )}

              <div className="form-grid-2">
                <div className="field">
                  <label className="field-label" htmlFor="input-gdrive-client-id">
                    Google OAuth Client-ID (Web-App)
                  </label>
                  <input
                    id="input-gdrive-client-id"
                    type="text"
                    className="input"
                    placeholder="1234567890-xxxx.apps.googleusercontent.com"
                    value={settings.googleDriveClientId}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, googleDriveClientId: e.target.value })
                    }
                  />
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="input-gdrive-filename">
                    Dateiname in Google Drive
                  </label>
                  <input
                    id="input-gdrive-filename"
                    type="text"
                    className="input"
                    placeholder="kochbuch-rezepte.json"
                    value={settings.googleDriveFileName}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, googleDriveFileName: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="input-gdrive-shared-id">
                  Optional: Geteilte Google-Drive-Datei-ID
                </label>
                <input
                  id="input-gdrive-shared-id"
                  type="text"
                  className="input"
                  placeholder="Leer lassen für eigenes Drive"
                  value={settings.googleDriveSharedFileId}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, googleDriveSharedFileId: e.target.value })
                  }
                />
              </div>

              <label className="toggle-label">
                <input
                  type="checkbox"
                  id="checkbox-gdrive-autosync"
                  checked={settings.googleDriveAutoSync}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, googleDriveAutoSync: e.target.checked })
                  }
                />
                Änderungen automatisch synchronisieren (nur Browser-Version)
              </label>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {!driveConnected ? (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    id="btn-connect-gdrive"
                    disabled={isConnectingDrive}
                    onClick={handleConnectDriveClick}
                  >
                    {isConnectingDrive ? (
                      <>
                        <Loader2 size={15} className="spin" />
                        Verbinde mit Google…
                      </>
                    ) : (
                      <>
                        <Cloud size={15} />
                        Per OAuth verbinden
                      </>
                    )}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-sage btn-sm"
                      id="btn-sync-gdrive-now"
                      disabled={isSyncingDrive}
                      onClick={onSyncDriveNow}
                    >
                      {isSyncingDrive ? (
                        <>
                          <Loader2 size={15} className="spin" />
                          Synchronisiere…
                        </>
                      ) : (
                        <>
                          <RefreshCw size={15} />
                          Jetzt synchronisieren
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      id="btn-disconnect-gdrive"
                      onClick={onDisconnectDrive}
                    >
                      <CloudOff size={15} />
                      Trennen
                    </button>
                  </>
                )}
              </div>
            </div>
          </details>
        </div>

        {/* 3. PDF COOKBOOK & JSON BACKUP */}
        <div className="settings-card" id="card-settings-pdf-backup">
          <h2>
            <FileDown size={20} color="var(--accent-terracotta)" />
            PDF-Druck &amp; Lokales Backup
          </h2>
          <p className="settings-desc">
            Drucke einzelne Rezepte direkt in der Rezeptansicht als PDF aus – oder erstelle hier
            dein gesamtes Kochbuch inklusive Deckblatt und Inhaltsverzeichnis als druckfertiges
            A4-PDF.
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              id="btn-export-cookbook-pdf"
              disabled={isExportingPdf || recipes.length === 0}
              onClick={handleExportPdfCookbook}
            >
              {isExportingPdf ? (
                <>
                  <Loader2 size={15} className="spin" />
                  PDF-Kochbuch wird erstellt…
                </>
              ) : (
                <>
                  <FileDown size={15} />
                  Gesamtes Kochbuch als PDF ({recipes.length})
                </>
              )}
            </button>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              id="btn-export-cookbook"
              onClick={() =>
                handleSaveToDriveOrFile(`kochbuch-backup-${new Date().toISOString().slice(0, 10)}.json`)
              }
            >
              <Download size={15} />
              JSON-Backup exportieren
            </button>
          </div>
        </div>

        {/* 4. AUTHOR NAME & PANTRY */}
        <div className="settings-card">
          <h2>
            <User size={20} color="var(--accent-terracotta)" />
            Dein Name &amp; Basis-Vorrat
          </h2>
          <div className="field">
            <label className="field-label" htmlFor="input-settings-author">
              Standard-Name für Kommentare
            </label>
            <input
              type="text"
              className="input"
              id="input-settings-author"
              style={{ maxWidth: 300 }}
              value={settings.authorName}
              placeholder="z. B. Lisa"
              onChange={(e) => onUpdateSettings({ ...settings, authorName: e.target.value })}
            />
          </div>

          <div className="field" style={{ marginTop: 6 }}>
            <span className="field-label">Basis-Vorrat für die Zutaten-Suche</span>
            <div className="quick-chips-wrap" style={{ marginBottom: 4 }}>
              {settings.pantryStaples.map((item) => (
                <span key={item} className="chip active-sage">
                  {item}
                  <button
                    type="button"
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#fff',
                      display: 'inline-grid',
                      placeItems: 'center',
                      padding: 0,
                    }}
                    aria-label={`${item} entfernen`}
                    onClick={() => removeStaple(item)}
                  >
                    <X size={13} />
                  </button>
                </span>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, maxWidth: 360 }}>
              <input
                type="text"
                className="input"
                placeholder="z. B. Knoblauch, Butter, Essig…"
                value={newStaple}
                onChange={(e) => setNewStaple(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addStaple();
                  }
                }}
              />
              <button type="button" className="btn btn-secondary btn-sm" onClick={addStaple}>
                <Plus size={15} />
              </button>
            </div>
          </div>
        </div>

        {/* 5. PRIVACY & PWA INSTALL */}
        <div className="settings-card">
          <h2>
            <ShieldCheck size={20} color="var(--accent-sage)" />
            100 % unabhängig &amp; kostenlos
          </h2>
          <p className="settings-desc">
            Jede Person nutzt diese App komplett eigenständig ohne laufende Gebühren. Alle Rezepte
            bleiben lokal auf dem Gerät oder in deinem persönlichen Google Drive.
          </p>
          <p className="settings-desc" style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
            <Smartphone size={18} color="var(--accent-terracotta)" style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              <strong>iPhone-Version (Safari):</strong> Auf <code>abrellfelix.github.io/kochbuch</code>{' '}
              über Teilen → <em>„Zum Home-Bildschirm“</em> installieren.
            </span>
          </p>
        </div>
      </div>
    </section>
  );
}
