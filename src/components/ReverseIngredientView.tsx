import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Flame,
  KeyRound,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { Recipe, RecipeDraft, UserSettings } from '../types/recipe';
import { generateRecipeFromIngredients, isAiConfigured } from '../utils/aiAssistant';
import {
  getSuggestedIngredients,
  matchRecipesByIngredients,
} from '../utils/ingredientMatcher';
import { RecipeCard } from './RecipeCard';

interface ReverseIngredientViewProps {
  recipes: Recipe[];
  settings: UserSettings;
  onUpdateSettings: (next: UserSettings) => void;
  onOpenRecipe: (recipe: Recipe) => void;
  onToggleFavorite: (id: string) => void;
  onShareRecipe: (recipe: Recipe) => void;
  onAiDraftGenerated: (draft: RecipeDraft) => void;
  onOpenAiSettings: () => void;
}

export function ReverseIngredientView({
  recipes,
  settings,
  onUpdateSettings,
  onOpenRecipe,
  onToggleFavorite,
  onShareRecipe,
  onAiDraftGenerated,
  onOpenAiSettings,
}: ReverseIngredientViewProps) {
  const [selectedIngredients, setSelectedIngredients] = useState<string[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [modeFilter, setModeFilter] = useState<'alle' | 'kochen' | 'backen'>('alle');
  const [showSuggestions, setShowSuggestions] = useState(false);

  // Personal AI recipe invention state
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiError, setAiError] = useState('');

  const aiReady = isAiConfigured(settings);

  const allSuggestions = useMemo(
    () => getSuggestedIngredients(recipes, settings.pantryStaples),
    [recipes, settings.pantryStaples]
  );

  const filteredAutocomplete = useMemo(() => {
    const q = inputValue.trim().toLowerCase();
    if (!q) return [];
    return allSuggestions
      .filter(
        (item) =>
          item.toLowerCase().includes(q) &&
          !selectedIngredients.some((sel) => sel.toLowerCase() === item.toLowerCase())
      )
      .slice(0, 7);
  }, [allSuggestions, inputValue, selectedIngredients]);

  const addIngredient = (raw: string) => {
    const parts = raw
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;

    setSelectedIngredients((prev) => {
      const next = [...prev];
      for (const p of parts) {
        if (!next.some((existing) => existing.toLowerCase() === p.toLowerCase())) {
          next.push(p);
        }
      }
      return next;
    });
    setInputValue('');
    setShowSuggestions(false);
    setAiError('');
  };

  const removeIngredient = (item: string) => {
    setSelectedIngredients((prev) => prev.filter((i) => i !== item));
  };

  const toggleQuickIngredient = (item: string) => {
    if (selectedIngredients.some((s) => s.toLowerCase() === item.toLowerCase())) {
      removeIngredient(item);
    } else {
      addIngredient(item);
    }
  };

  const handleInventWithAi = async () => {
    if (selectedIngredients.length === 0) return;
    setIsGeneratingAi(true);
    setAiError('');
    try {
      const draft = await generateRecipeFromIngredients(
        selectedIngredients,
        modeFilter,
        settings
      );
      onAiDraftGenerated(draft);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'KI-Rezept konnte nicht erstellt werden.');
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const matches = useMemo(
    () =>
      matchRecipesByIngredients(recipes, selectedIngredients, {
        assumePantryStaples: settings.assumePantryStaples,
        pantryStaples: settings.pantryStaples,
        modeFilter,
      }),
    [recipes, selectedIngredients, settings.assumePantryStaples, settings.pantryStaples, modeFilter]
  );

  const readyNow = matches.filter((m) => m.canMakeNow);
  const almostReady = matches.filter((m) => !m.canMakeNow);

  return (
    <section aria-label="Zutaten-Rückwärtssuche">
      <div className="search-hero">
        <h1 className="page-heading">Was kann ich heute kochen oder backen?</h1>
        <p className="page-lead">
          Gib einfach die Zutaten ein, die du noch im Kühlschrank oder Vorrat hast – die App findet
          sofort passende Rezepte aus deiner Sammlung.
        </p>
      </div>

      <div className="fridge-panel">
        <div className="fridge-input-row">
          <div className="fridge-input-wrap">
            <input
              id="input-fridge-ingredient"
              type="text"
              className="fridge-input"
              placeholder="Zutat eintippen (z. B. Eier, Tomaten, Mehl, Äpfel)…"
              value={inputValue}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 160)}
              onChange={(e) => {
                setInputValue(e.target.value);
                setShowSuggestions(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addIngredient(inputValue);
                }
              }}
            />

            {showSuggestions && filteredAutocomplete.length > 0 && (
              <div className="autocomplete-dropdown">
                {filteredAutocomplete.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className="autocomplete-item"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      addIngredient(item);
                    }}
                  >
                    <span>{item}</span>
                    <Plus size={15} color="var(--accent-sage)" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            className="btn btn-sage"
            id="btn-add-fridge-ingredient"
            onClick={() => addIngredient(inputValue)}
            disabled={!inputValue.trim()}
          >
            <Plus size={16} />
            Dazu
          </button>
        </div>

        {selectedIngredients.length > 0 && (
          <div className="selected-ingredients-bar">
            {selectedIngredients.map((item) => (
              <span key={item} className="selected-ing-chip">
                {item}
                <button
                  type="button"
                  aria-label={`${item} entfernen`}
                  onClick={() => removeIngredient(item)}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              id="btn-clear-fridge"
              onClick={() => setSelectedIngredients([])}
            >
              <RotateCcw size={13} /> Alle leeren
            </button>
          </div>
        )}

        <p className="quick-add-label">Schnell antippen (aus deinen Rezepten)</p>
        <div className="quick-chips-wrap">
          {allSuggestions.slice(0, 14).map((ing) => {
            const active = selectedIngredients.some(
              (s) => s.toLowerCase() === ing.toLowerCase()
            );
            return (
              <button
                key={ing}
                type="button"
                className={`chip ${active ? 'active-sage' : ''}`}
                onClick={() => toggleQuickIngredient(ing)}
              >
                {active ? <CheckCircle2 size={13} /> : <Plus size={13} />}
                {ing}
              </button>
            );
          })}
        </div>

        <div className="fridge-options-row">
          <label className="toggle-label">
            <input
              type="checkbox"
              id="checkbox-pantry-staples"
              checked={settings.assumePantryStaples}
              onChange={(e) =>
                onUpdateSettings({ ...settings, assumePantryStaples: e.target.checked })
              }
            />
            Basis-Vorrat immer vorhanden ({settings.pantryStaples.slice(0, 4).join(', ')}…)
          </label>

          <div className="segmented" aria-label="Kochen oder Backen filtern">
            <button
              type="button"
              className={modeFilter === 'alle' ? 'active' : ''}
              onClick={() => setModeFilter('alle')}
            >
              Alle
            </button>
            <button
              type="button"
              className={modeFilter === 'kochen' ? 'active' : ''}
              onClick={() => setModeFilter('kochen')}
            >
              Kochen
            </button>
            <button
              type="button"
              className={modeFilter === 'backen' ? 'active' : ''}
              onClick={() => setModeFilter('backen')}
            >
              Backen
            </button>
          </div>
        </div>

        {/* Optional Personal AI Recipe Invention Bar */}
        {selectedIngredients.length > 0 && (
          <div
            style={{
              marginTop: 14,
              paddingTop: 12,
              borderTop: '1px solid var(--border-soft)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <span className="settings-desc">
              Nichts Passendes dabei? Lass deine persönliche KI ein neues Rezept aus diesen Zutaten
              erstellen.
            </span>
            {aiReady ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                id="btn-invent-recipe-ai"
                disabled={isGeneratingAi}
                onClick={handleInventWithAi}
              >
                {isGeneratingAi ? (
                  <>
                    <Loader2 size={15} className="spin" />
                    KI erstellt Rezept…
                  </>
                ) : (
                  <>
                    <Sparkles size={15} />
                    Neues Rezept mit KI erfinden
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onOpenAiSettings}
              >
                <KeyRound size={14} />
                KI-API-Schlüssel verbinden
              </button>
            )}
          </div>
        )}

        {aiError && (
          <div className="alert-box error" style={{ marginTop: 10 }}>
            {aiError}
          </div>
        )}
      </div>

      {/* Results */}
      {selectedIngredients.length === 0 ? (
        <div className="empty-state">
          <Sparkles size={32} color="var(--accent-sage)" />
          <h3>Wähle deine vorhandenen Zutaten</h3>
          <p style={{ maxWidth: 420, margin: '0 auto' }}>
            Tippe oben ein paar Zutaten an oder gib sie ein – z. B. <strong>Eier, Tomaten, Feta</strong>{' '}
            oder <strong>Mehl, Butter, Äpfel</strong>.
          </p>
        </div>
      ) : matches.length === 0 ? (
        <div className="empty-state">
          <Search size={30} color="var(--ink-muted)" />
          <h3>Keine passenden Rezepte in deiner Sammlung</h3>
          <p>
            Probiere andere Zutaten, stelle den Filter auf „Alle“ – oder nutze oben die KI-Idee mit
            deinem eigenen API-Schlüssel.
          </p>
        </div>
      ) : (
        <div className="cluster-list">
          {readyNow.length > 0 && (
            <div>
              <div className="cluster-section-header">
                <h2 className="cluster-title" style={{ color: 'var(--accent-sage)' }}>
                  <CheckCircle2 size={20} />
                  Sofort machbar
                  <span className="cluster-badge">{readyNow.length}</span>
                </h2>
              </div>
              <div className="recipe-grid">
                {readyNow.map((m) => (
                  <RecipeCard
                    key={m.recipe.id}
                    recipe={m.recipe}
                    match={m}
                    onOpen={onOpenRecipe}
                    onToggleFavorite={onToggleFavorite}
                    onShare={onShareRecipe}
                  />
                ))}
              </div>
            </div>
          )}

          {almostReady.length > 0 && (
            <div>
              <div className="cluster-section-header">
                <h2 className="cluster-title">
                  <Flame size={20} color="var(--accent-ochre)" />
                  Passende Ideen ({almostReady.length})
                </h2>
              </div>
              <div className="recipe-grid">
                {almostReady.map((m) => (
                  <RecipeCard
                    key={m.recipe.id}
                    recipe={m.recipe}
                    match={m}
                    onOpen={onOpenRecipe}
                    onToggleFavorite={onToggleFavorite}
                    onShare={onShareRecipe}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
