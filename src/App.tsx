import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Cloud,
  Flame,
  Heart,
  Layers,
  LayoutGrid,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { ImportModal } from './components/ImportModal';
import { RecipeCard } from './components/RecipeCard';
import { RecipeDetail } from './components/RecipeDetail';
import { RecipeEditorModal } from './components/RecipeEditorModal';
import { ReverseIngredientView } from './components/ReverseIngredientView';
import { SettingsShareView } from './components/SettingsShareView';
import { ShareRecipeModal } from './components/ShareRecipeModal';
import {
  deleteRecipeById,
  loadAllRecipes,
  loadUserSettings,
  saveAllRecipes,
  saveRecipe,
  saveUserSettings,
} from './db/recipeDb';
import {
  DEFAULT_CLUSTERS,
  type Recipe,
  type RecipeComment,
  type RecipeDraft,
  type UserSettings,
} from './types/recipe';
import {
  connectPersonalGoogleDrive,
  disconnectPersonalGoogleDrive,
  syncRecipesWithGoogleDrive,
  type DriveSession,
} from './utils/googleDriveSync';
import { setScreenKeepAwake } from './utils/keepAwake';
import { createId } from './utils/recipeParser';
import { decodeSharedRecipeFromHash, mergeRecipes } from './utils/shareCodec';

type ActiveTab = 'recipes' | 'fridge' | 'settings';
type ViewMode = 'clustered' | 'grid';
type SortKey = 'newest' | 'fastest' | 'title' | 'comments';

export default function App() {
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [settings, setSettings] = useState<UserSettings>(() => loadUserSettings());
  const [isLoaded, setIsLoaded] = useState(false);

  // Per-user Google Drive session (strictly in-memory for the individual user)
  const [driveSession, setDriveSession] = useState<DriveSession | null>(null);
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);

  // Navigation & modals
  const [activeTab, setActiveTab] = useState<ActiveTab>('recipes');
  const [selectedRecipeId, setSelectedRecipeId] = useState<string | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [shareTarget, setShareTarget] = useState<{ recipe: Recipe; servings?: number } | null>(null);
  const [editorState, setEditorState] = useState<{
    draft: RecipeDraft;
    isExisting: boolean;
  } | null>(null);

  // Filters & search on Recipes tab
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCluster, setSelectedCluster] = useState<string>('Alle');
  const [modeFilter, setModeFilter] = useState<'alle' | 'kochen' | 'backen' | 'favoriten'>('alle');
  const [viewMode, setViewMode] = useState<ViewMode>('clustered');
  const [sortBy, setSortBy] = useState<SortKey>('newest');

  // Shared incoming recipe via URL hash (#rezept=...)
  const [incomingSharedRecipe, setIncomingSharedRecipe] = useState<Recipe | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [cookingMode, setCookingMode] = useState(false);

  const notify = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 3400);
  }, []);

  const handleToggleCookingMode = useCallback(async () => {
    const next = !cookingMode;
    setCookingMode(next);
    const backend = await setScreenKeepAwake(next);
    if (next) {
      notify(
        backend === 'unsupported'
          ? 'Kochen-Modus aktiv (Hinweis: dieser Browser unterstützt ggf. keine Display-Wachhaltefunktion).'
          : 'Kochen-Modus aktiv – Bildschirm bleibt eingeschaltet.'
      );
    } else {
      notify('Kochen-Modus beendet – automatische Displaysperre wieder aktiv.');
    }
  }, [cookingMode, notify]);

  useEffect(() => {
    return () => {
      setScreenKeepAwake(false).catch(() => {});
    };
  }, []);

  useEffect(() => {
    loadAllRecipes().then((loaded) => {
      setRecipes(loaded);
      setIsLoaded(true);
    });

    const shared = decodeSharedRecipeFromHash(window.location.hash);
    if (shared) {
      setIncomingSharedRecipe(shared);
    }
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [selectedRecipeId, activeTab]);

  const handleUpdateSettings = useCallback((next: UserSettings) => {
    setSettings(next);
    saveUserSettings(next);
  }, []);

  const maybeAutoSyncDrive = useCallback(
    async (updatedRecipes: Recipe[], overwriteRemoteOnly = false) => {
      if (
        !settings.googleDriveAutoSync ||
        !driveSession ||
        driveSession.expiresAt <= Date.now()
      ) {
        return;
      }
      setIsSyncingDrive(true);
      try {
        const res = await syncRecipesWithGoogleDrive({
          accessToken: driveSession.accessToken,
          localRecipes: updatedRecipes,
          fileName: settings.googleDriveFileName,
          sharedFileId: settings.googleDriveSharedFileId,
          overwriteRemoteOnly,
        });
        handleUpdateSettings({
          ...settings,
          googleDriveLastSyncAt: res.syncedAt,
        });
      } catch {
        // Silent background error; user can manually re-sync
      } finally {
        setIsSyncingDrive(false);
      }
    },
    [driveSession, handleUpdateSettings, settings]
  );

  const handleConnectDrive = async () => {
    try {
      const session = await connectPersonalGoogleDrive(settings.googleDriveClientId);
      setDriveSession(session);
      setIsSyncingDrive(true);
      const res = await syncRecipesWithGoogleDrive({
        accessToken: session.accessToken,
        localRecipes: recipes,
        fileName: settings.googleDriveFileName,
        sharedFileId: settings.googleDriveSharedFileId,
      });
      await saveAllRecipes(res.mergedRecipes);
      setRecipes(res.mergedRecipes);
      handleUpdateSettings({
        ...settings,
        googleDriveConnectedEmail: session.email,
        googleDriveLastSyncAt: res.syncedAt,
      });
      notify(
        res.addedFromDrive > 0
          ? `Google Drive verbunden & ${res.addedFromDrive} Rezepte abgeglichen!`
          : 'Google Drive verbunden & Kochbuch gesichert!'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Google Drive Verbindung fehlgeschlagen.');
    } finally {
      setIsSyncingDrive(false);
    }
  };

  const handleSyncDriveNow = async () => {
    if (!driveSession || driveSession.expiresAt <= Date.now()) {
      await handleConnectDrive();
      return;
    }
    setIsSyncingDrive(true);
    try {
      const res = await syncRecipesWithGoogleDrive({
        accessToken: driveSession.accessToken,
        localRecipes: recipes,
        fileName: settings.googleDriveFileName,
        sharedFileId: settings.googleDriveSharedFileId,
      });
      await saveAllRecipes(res.mergedRecipes);
      setRecipes(res.mergedRecipes);
      handleUpdateSettings({
        ...settings,
        googleDriveLastSyncAt: res.syncedAt,
      });
      notify(
        res.addedFromDrive > 0
          ? `Synchronisiert (${res.addedFromDrive} neue Rezepte aus Google Drive)!`
          : 'Alle Rezepte sind aktuell in deinem Google Drive gesichert.'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Synchronisierung fehlgeschlagen.');
    } finally {
      setIsSyncingDrive(false);
    }
  };

  const handleDisconnectDrive = () => {
    disconnectPersonalGoogleDrive(driveSession?.accessToken);
    setDriveSession(null);
    notify('Google Drive getrennt. Deine lokalen Rezepte bleiben auf diesem Gerät.');
  };

  const openAiSettings = () => {
    setSelectedRecipeId(null);
    setActiveTab('settings');
  };

  const selectedRecipe = useMemo(
    () => recipes.find((r) => r.id === selectedRecipeId) || null,
    [recipes, selectedRecipeId]
  );

  const availableClusters = useMemo(() => {
    const set = new Set<string>([...DEFAULT_CLUSTERS, ...settings.customClusters]);
    for (const r of recipes) {
      if (r.cluster) set.add(r.cluster);
    }
    return Array.from(set);
  }, [recipes, settings.customClusters]);

  const clusterCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of recipes) {
      counts.set(r.cluster, (counts.get(r.cluster) || 0) + 1);
    }
    return counts;
  }, [recipes]);

  const filteredRecipes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const list = recipes.filter((r) => {
      if (selectedCluster !== 'Alle' && r.cluster !== selectedCluster) return false;
      if (modeFilter === 'kochen' && r.mode !== 'kochen') return false;
      if (modeFilter === 'backen' && r.mode !== 'backen') return false;
      if (modeFilter === 'favoriten' && !r.isFavorite) return false;

      if (!q) return true;
      const haystack = [
        r.title,
        r.subtitle || '',
        r.cluster,
        r.mode,
        ...r.tags,
        ...r.ingredients.map((i) => `${i.name} ${i.note || ''}`),
        ...r.steps,
        ...r.comments.map((c) => `${c.author} ${c.text}`),
      ]
        .join(' ')
        .toLowerCase();

      return q.split(/\s+/).every((word) => haystack.includes(word));
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'fastest': {
          const ta = (a.prepMinutes || 0) + (a.cookMinutes || 0);
          const tb = (b.prepMinutes || 0) + (b.cookMinutes || 0);
          return ta - tb;
        }
        case 'title':
          return a.title.localeCompare(b.title, 'de');
        case 'comments':
          return b.comments.length - a.comments.length;
        default:
          return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      }
    });
  }, [recipes, searchQuery, selectedCluster, modeFilter, sortBy]);

  const groupedByCluster = useMemo(() => {
    const groups = new Map<string, Recipe[]>();
    for (const r of filteredRecipes) {
      const key = r.cluster || 'Sonstiges';
      const arr = groups.get(key) || [];
      arr.push(r);
      groups.set(key, arr);
    }
    return Array.from(groups.entries()).sort((a, b) => b[1].length - a[1].length);
  }, [filteredRecipes]);

  const handleSaveDraft = async (draft: RecipeDraft, customClusterAdded?: string) => {
    const now = new Date().toISOString();
    const existing = draft.id ? recipes.find((r) => r.id === draft.id) : undefined;

    const saved: Recipe = {
      ...draft,
      id: existing ? existing.id : createId('rec'),
      comments: existing ? existing.comments : draft.comments || [],
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
    };

    await saveRecipe(saved);
    const nextRecipes = [saved, ...recipes.filter((r) => r.id !== saved.id)];
    setRecipes(nextRecipes);

    if (customClusterAdded && !settings.customClusters.includes(customClusterAdded)) {
      handleUpdateSettings({
        ...settings,
        customClusters: [...settings.customClusters, customClusterAdded],
      });
    }

    setEditorState(null);
    setSelectedRecipeId(saved.id);
    setActiveTab('recipes');
    notify(existing ? 'Änderungen gespeichert.' : 'Rezept einheitlich gespeichert!');
    void maybeAutoSyncDrive(nextRecipes);
  };

  const handleDeleteRecipe = async (id: string) => {
    await deleteRecipeById(id);
    const nextRecipes = recipes.filter((r) => r.id !== id);
    setRecipes(nextRecipes);
    setSelectedRecipeId(null);
    notify('Rezept gelöscht.');
    void maybeAutoSyncDrive(nextRecipes, true);
  };

  const handleToggleFavorite = async (id: string) => {
    const target = recipes.find((r) => r.id === id);
    if (!target) return;
    const updated: Recipe = {
      ...target,
      isFavorite: !target.isFavorite,
      updatedAt: new Date().toISOString(),
    };
    await saveRecipe(updated);
    const nextRecipes = recipes.map((r) => (r.id === id ? updated : r));
    setRecipes(nextRecipes);
    void maybeAutoSyncDrive(nextRecipes);
  };

  const handleAddComment = async (recipeId: string, comment: RecipeComment) => {
    const target = recipes.find((r) => r.id === recipeId);
    if (!target) return;
    const updated: Recipe = {
      ...target,
      comments: [comment, ...target.comments],
      updatedAt: new Date().toISOString(),
    };
    await saveRecipe(updated);
    const nextRecipes = recipes.map((r) => (r.id === recipeId ? updated : r));
    setRecipes(nextRecipes);
    if (comment.author && !comment.author.includes('(KI-Tipp)') && comment.author !== settings.authorName) {
      handleUpdateSettings({ ...settings, authorName: comment.author });
    }
    notify('Kommentar ergänzt.');
    void maybeAutoSyncDrive(nextRecipes);
  };

  const handleDeleteComment = async (recipeId: string, commentId: string) => {
    const target = recipes.find((r) => r.id === recipeId);
    if (!target) return;
    const updated: Recipe = {
      ...target,
      comments: target.comments.filter((c) => c.id !== commentId),
      updatedAt: new Date().toISOString(),
    };
    await saveRecipe(updated);
    const nextRecipes = recipes.map((r) => (r.id === recipeId ? updated : r));
    setRecipes(nextRecipes);
    notify('Kommentar entfernt.');
    void maybeAutoSyncDrive(nextRecipes, true);
  };

  const handleShareRecipe = (recipe: Recipe, servings?: number) => {
    setShareTarget({ recipe, servings });
  };

  const handleImportRecipesBatch = async (incoming: Recipe[]) => {
    const { merged, addedCount, updatedCount } = mergeRecipes(recipes, incoming);
    await saveAllRecipes(merged);
    setRecipes(merged);
    notify(
      `${addedCount} neue Rezepte importiert${updatedCount > 0 ? `, ${updatedCount} abgeglichen` : ''}.`
    );
    void maybeAutoSyncDrive(merged);
  };

  const acceptIncomingShared = async () => {
    if (!incomingSharedRecipe) return;
    await handleImportRecipesBatch([incomingSharedRecipe]);
    setSelectedRecipeId(incomingSharedRecipe.id);
    setIncomingSharedRecipe(null);
    window.history.replaceState(null, '', window.location.pathname);
  };

  const driveConnected = !!driveSession && driveSession.expiresAt > Date.now();

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header-inner">
          <button
            type="button"
            className="brand-mark"
            onClick={() => {
              setSelectedRecipeId(null);
              setActiveTab('recipes');
            }}
          >
            <span className="brand-icon" aria-hidden="true">
              <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" className="brand-logo-img" />
            </span>
            <div>
              <p className="brand-title">Kochbuch</p>
              <p className="brand-subtitle">Lokal · Unabhängig · Deine Rezepte</p>
            </div>
          </button>

          <nav className="desktop-nav" aria-label="Hauptnavigation">
            <button
              type="button"
              id="nav-desktop-recipes"
              className={`desktop-nav-btn ${activeTab === 'recipes' && !selectedRecipe ? 'active' : ''}`}
              onClick={() => {
                setSelectedRecipeId(null);
                setActiveTab('recipes');
              }}
            >
              <BookOpen size={16} />
              Rezepte
            </button>
            <button
              type="button"
              id="nav-desktop-fridge"
              className={`desktop-nav-btn ${activeTab === 'fridge' && !selectedRecipe ? 'active' : ''}`}
              onClick={() => {
                setSelectedRecipeId(null);
                setActiveTab('fridge');
              }}
            >
              <Sparkles size={16} />
              Resteküche
            </button>
            <button
              type="button"
              id="nav-desktop-settings"
              className={`desktop-nav-btn ${activeTab === 'settings' && !selectedRecipe ? 'active' : ''}`}
              onClick={() => {
                setSelectedRecipeId(null);
                setActiveTab('settings');
              }}
            >
              <Settings size={16} />
              KI · Drive · PDF
            </button>
          </nav>

          <div className="header-actions">
            {cookingMode && (
              <button
                type="button"
                className="cooking-header-pill"
                id="btn-header-cooking-pill"
                title="Kochen-Modus aktiv (Display bleibt an) – tippen zum Beenden"
                onClick={handleToggleCookingMode}
              >
                <Flame size={14} />
                <span>Display an</span>
              </button>
            )}
            {driveConnected && (
              <button
                type="button"
                className="btn-icon"
                title="Google Drive verbunden – klicken zum Synchronisieren"
                onClick={handleSyncDriveNow}
                style={{ color: 'var(--accent-sage)' }}
              >
                <Cloud size={17} />
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              id="btn-header-add"
              onClick={() => setShowImportModal(true)}
            >
              <Plus size={16} />
              <span className="header-add-text-long">Rezept hinzufügen</span>
              <span className="header-add-text-short">Neu</span>
            </button>
          </div>
        </div>
      </header>

      <main className="app-main">
        {incomingSharedRecipe && (
          <div
            className="alert-box warm"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              marginBottom: 16,
            }}
          >
            <div>
              <strong>Geteiltes Rezept erhalten:</strong> „{incomingSharedRecipe.title}“
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={acceptIncomingShared}>
                In mein Kochbuch übernehmen
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setIncomingSharedRecipe(null);
                  window.history.replaceState(null, '', window.location.pathname);
                }}
              >
                Ignorieren
              </button>
            </div>
          </div>
        )}

        {selectedRecipe ? (
          <RecipeDetail
            recipe={selectedRecipe}
            settings={settings}
            cookingMode={cookingMode}
            onToggleCookingMode={handleToggleCookingMode}
            onBack={() => setSelectedRecipeId(null)}
            onEdit={(r) => setEditorState({ draft: r, isExisting: true })}
            onDelete={handleDeleteRecipe}
            onToggleFavorite={handleToggleFavorite}
            onAddComment={handleAddComment}
            onDeleteComment={handleDeleteComment}
            onShare={handleShareRecipe}
            onOpenAiSettings={openAiSettings}
            onNotify={notify}
          />
        ) : activeTab === 'fridge' ? (
          <ReverseIngredientView
            recipes={recipes}
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onOpenRecipe={(r) => setSelectedRecipeId(r.id)}
            onToggleFavorite={handleToggleFavorite}
            onShareRecipe={(r) => handleShareRecipe(r)}
            onAiDraftGenerated={(draft) => setEditorState({ draft, isExisting: false })}
            onOpenAiSettings={openAiSettings}
          />
        ) : activeTab === 'settings' ? (
          <SettingsShareView
            recipes={recipes}
            settings={settings}
            driveSession={driveSession}
            isSyncingDrive={isSyncingDrive}
            onUpdateSettings={handleUpdateSettings}
            onConnectDrive={handleConnectDrive}
            onSyncDriveNow={handleSyncDriveNow}
            onDisconnectDrive={handleDisconnectDrive}
            onImportRecipes={handleImportRecipesBatch}
            onNotify={notify}
          />
        ) : (
          <section aria-label="Rezeptsammlung">
            <div className="search-hero">
              <h1 className="page-heading">Deine Rezeptsammlung</h1>

              <div className="search-bar-wrap">
                <Search size={18} className="search-bar-icon" aria-hidden="true" />
                <input
                  id="input-global-search"
                  type="search"
                  className="search-input"
                  placeholder="Suche nach Gericht, Zutat, Tag oder eigenem Kommentar…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <button
                    type="button"
                    className="search-clear-btn"
                    aria-label="Suche leeren"
                    onClick={() => setSearchQuery('')}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {/* Cluster Filter Chips */}
              <div className="chip-row" aria-label="Cluster-Filter">
                <button
                  type="button"
                  className={`chip ${selectedCluster === 'Alle' ? 'active' : ''}`}
                  onClick={() => setSelectedCluster('Alle')}
                >
                  Alle Cluster <span className="chip-count">{recipes.length}</span>
                </button>
                {Array.from(clusterCounts.entries())
                  .sort((a, b) => b[1] - a[1])
                  .map(([cluster, count]) => (
                    <button
                      key={cluster}
                      type="button"
                      className={`chip ${selectedCluster === cluster ? 'active-terracotta' : ''}`}
                      onClick={() =>
                        setSelectedCluster((curr) => (curr === cluster ? 'Alle' : cluster))
                      }
                    >
                      {cluster} <span className="chip-count">{count}</span>
                    </button>
                  ))}
              </div>

              {/* Quick Mode Filters + Sort + View Mode */}
              <div className="toolbar-meta">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {(
                    [
                      { key: 'alle', label: 'Alle' },
                      { key: 'kochen', label: 'Kochen' },
                      { key: 'backen', label: 'Backen' },
                      { key: 'favoriten', label: 'Favoriten' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      id={`filter-mode-${item.key}`}
                      className={`chip ${modeFilter === item.key ? 'active-sage' : ''}`}
                      onClick={() => setModeFilter(item.key)}
                    >
                      {item.key === 'favoriten' && (
                        <Heart size={12} fill={modeFilter === 'favoriten' ? 'currentColor' : 'none'} />
                      )}
                      {item.label}
                    </button>
                  ))}
                </div>

                <div className="view-controls">
                  <select
                    aria-label="Sortieren nach"
                    className="select-compact"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortKey)}
                  >
                    <option value="newest">Neueste</option>
                    <option value="fastest">Schnellste</option>
                    <option value="title">A – Z</option>
                    <option value="comments">Kommentare</option>
                  </select>

                  <div className="segmented" aria-label="Darstellungsart">
                    <button
                      type="button"
                      className={viewMode === 'clustered' ? 'active' : ''}
                      onClick={() => setViewMode('clustered')}
                      title="Nach Clustern gruppiert"
                    >
                      <Layers size={14} />
                      Cluster
                    </button>
                    <button
                      type="button"
                      className={viewMode === 'grid' ? 'active' : ''}
                      onClick={() => setViewMode('grid')}
                      title="Alle im Raster"
                    >
                      <LayoutGrid size={14} />
                      Raster
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {!isLoaded ? (
              <div className="empty-state">
                <p>Kochbuch wird geladen…</p>
              </div>
            ) : filteredRecipes.length === 0 ? (
              <div className="empty-state">
                <SlidersHorizontal size={30} color="var(--ink-muted)" />
                <h3>Keine passenden Rezepte gefunden</h3>
                <p>
                  Passe deine Suche oder Filter an – oder füge direkt ein neues Rezept per Link,
                  Screenshot oder Foto hinzu.
                </p>
                <div style={{ marginTop: 14, display: 'flex', justifyContent: 'center', gap: 8 }}>
                  {(searchQuery || selectedCluster !== 'Alle' || modeFilter !== 'alle') && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedCluster('Alle');
                        setModeFilter('alle');
                      }}
                    >
                      Filter zurücksetzen
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => setShowImportModal(true)}
                  >
                    <Plus size={15} /> Neues Rezept
                  </button>
                </div>
              </div>
            ) : viewMode === 'clustered' && selectedCluster === 'Alle' ? (
              <div className="cluster-list">
                {groupedByCluster.map(([clusterName, items]) => (
                  <div key={clusterName}>
                    <div className="cluster-section-header">
                      <h2 className="cluster-title">
                        {clusterName}
                        <span className="cluster-badge">{items.length}</span>
                      </h2>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setSelectedCluster(clusterName)}
                      >
                        Nur dieses Cluster
                      </button>
                    </div>
                    <div className="recipe-grid">
                      {items.map((recipe) => (
                        <RecipeCard
                          key={recipe.id}
                          recipe={recipe}
                          onOpen={(r) => setSelectedRecipeId(r.id)}
                          onToggleFavorite={handleToggleFavorite}
                          onShare={(r) => handleShareRecipe(r)}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="recipe-grid">
                {filteredRecipes.map((recipe) => (
                  <RecipeCard
                    key={recipe.id}
                    recipe={recipe}
                    onOpen={(r) => setSelectedRecipeId(r.id)}
                    onToggleFavorite={handleToggleFavorite}
                    onShare={(r) => handleShareRecipe(r)}
                  />
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="bottom-nav" aria-label="Mobile Navigation">
        <button
          type="button"
          id="nav-mobile-recipes"
          className={`bottom-nav-btn ${activeTab === 'recipes' && !selectedRecipe ? 'active' : ''}`}
          onClick={() => {
            setSelectedRecipeId(null);
            setActiveTab('recipes');
          }}
        >
          <BookOpen size={20} />
          Rezepte
        </button>

        <button
          type="button"
          id="nav-mobile-fridge"
          className={`bottom-nav-btn ${activeTab === 'fridge' && !selectedRecipe ? 'active' : ''}`}
          onClick={() => {
            setSelectedRecipeId(null);
            setActiveTab('fridge');
          }}
        >
          <Sparkles size={20} />
          Resteküche
        </button>

        <button
          type="button"
          id="nav-mobile-add"
          className="bottom-nav-btn cta"
          onClick={() => setShowImportModal(true)}
        >
          <span className="bottom-nav-plus">
            <Plus size={18} strokeWidth={2.6} />
          </span>
          Import
        </button>

        <button
          type="button"
          id="nav-mobile-settings"
          className={`bottom-nav-btn ${activeTab === 'settings' && !selectedRecipe ? 'active' : ''}`}
          onClick={() => {
            setSelectedRecipeId(null);
            setActiveTab('settings');
          }}
        >
          <Settings size={20} />
          Optionen
        </button>
      </nav>

      {/* Modals */}
      {showImportModal && (
        <ImportModal
          settings={settings}
          onClose={() => setShowImportModal(false)}
          onOpenAiSettings={openAiSettings}
          onDraftReady={(draft) => {
            setShowImportModal(false);
            setEditorState({ draft, isExisting: false });
          }}
        />
      )}

      {editorState && (
        <RecipeEditorModal
          initialDraft={editorState.draft}
          isEditingExisting={editorState.isExisting}
          availableClusters={availableClusters}
          onSave={handleSaveDraft}
          onDelete={(id) => {
            setEditorState(null);
            void handleDeleteRecipe(id);
          }}
          onClose={() => setEditorState(null)}
        />
      )}

      {shareTarget && (
        <ShareRecipeModal
          recipe={shareTarget.recipe}
          servings={shareTarget.servings}
          onClose={() => setShareTarget(null)}
          onNotify={notify}
        />
      )}

      {toastMsg && (
        <div className="toast" role="status" aria-live="polite">
          {toastMsg}
        </div>
      )}
    </div>
  );
}
