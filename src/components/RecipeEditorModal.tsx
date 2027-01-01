import { useState } from 'react';
import { Camera, Crop, Plus, Save, Trash2, X } from 'lucide-react';
import {
  COMMON_TAGS,
  DEFAULT_CLUSTERS,
  type Ingredient,
  type RecipeDifficulty,
  type RecipeDraft,
  type RecipeMode,
} from '../types/recipe';
import { compressImageFile, createId, groupIngredients } from '../utils/recipeParser';
import { CoverCropModal } from './CoverCropModal';

interface EditorIngredientSection {
  id: string;
  title: string;
  items: Ingredient[];
}

const SECTION_PRESETS = [
  'Für den Teig',
  'Für die Füllung',
  'Für die Streusel',
  'Für die Soße',
  'Topping',
];

function createEmptyIngredient(): Ingredient {
  return { id: createId('ing'), amount: '', unit: '', name: '' };
}

function initSections(rawIngredients?: Ingredient[]): EditorIngredientSection[] {
  if (!rawIngredients || rawIngredients.length === 0) {
    return [{ id: createId('sec'), title: '', items: [createEmptyIngredient()] }];
  }
  const grouped = groupIngredients(rawIngredients);
  if (grouped.length === 0) {
    return [{ id: createId('sec'), title: '', items: [createEmptyIngredient()] }];
  }
  return grouped.map((sec) => ({
    id: createId('sec'),
    title: sec.group,
    items: sec.items.length > 0 ? sec.items.map((i) => ({ ...i })) : [createEmptyIngredient()],
  }));
}

interface RecipeEditorModalProps {
  initialDraft: RecipeDraft;
  isEditingExisting: boolean;
  availableClusters: string[];
  onSave: (draft: RecipeDraft, customClusterAdded?: string) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}

export function RecipeEditorModal({
  initialDraft,
  isEditingExisting,
  availableClusters,
  onSave,
  onDelete,
  onClose,
}: RecipeEditorModalProps) {
  const [showCropper, setShowCropper] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [title, setTitle] = useState(initialDraft.title || '');
  const [subtitle, setSubtitle] = useState(initialDraft.subtitle || '');
  const [mode, setMode] = useState<RecipeMode>(initialDraft.mode || 'kochen');
  const [cluster, setCluster] = useState(initialDraft.cluster || DEFAULT_CLUSTERS[0]);
  const [newClusterInput, setNewClusterInput] = useState('');
  const [tags, setTags] = useState<string[]>(initialDraft.tags || []);
  const [customTagInput, setCustomTagInput] = useState('');
  const [servings, setServings] = useState(initialDraft.servings || 4);
  const [prepMinutes, setPrepMinutes] = useState(initialDraft.prepMinutes || 15);
  const [cookMinutes, setCookMinutes] = useState(initialDraft.cookMinutes || 20);
  const [difficulty, setDifficulty] = useState<RecipeDifficulty>(initialDraft.difficulty || 'einfach');
  const [imageUrl, setImageUrl] = useState(initialDraft.imageUrl || '');
  const [sourceUrl, setSourceUrl] = useState(initialDraft.sourceUrl || '');
  const [sourceLabel, setSourceLabel] = useState(initialDraft.sourceLabel || '');
  const [sections, setSections] = useState<EditorIngredientSection[]>(() =>
    initSections(initialDraft.ingredients)
  );
  const [steps, setSteps] = useState<string[]>(
    initialDraft.steps?.length ? initialDraft.steps : ['']
  );

  const showSectionMode =
    sections.length > 1 || sections.some((s) => s.title.trim().length > 0);

  const allClusterOptions = Array.from(
    new Set([...availableClusters, cluster].filter(Boolean))
  );

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 1200, 0.82);
      setImageUrl(compressed);
    } catch {
      // ignore invalid file
    }
  };

  const toggleTag = (tag: string) => {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const addCustomTag = () => {
    const clean = customTagInput.trim();
    if (!clean) return;
    if (!tags.includes(clean)) setTags((prev) => [...prev, clean]);
    setCustomTagInput('');
  };

  const updateSectionTitle = (secId: string, newTitle: string) => {
    setSections((prev) =>
      prev.map((sec) => (sec.id === secId ? { ...sec, title: newTitle } : sec))
    );
  };

  const addIngredientSection = () => {
    setSections((prev) => [
      ...prev,
      { id: createId('sec'), title: '', items: [createEmptyIngredient()] },
    ]);
  };

  const removeSection = (secId: string) => {
    setSections((prev) => {
      if (prev.length <= 1) {
        return prev.map((sec) => (sec.id === secId ? { ...sec, title: '' } : sec));
      }
      return prev.filter((sec) => sec.id !== secId);
    });
  };

  const updateIngredient = (
    secId: string,
    idx: number,
    field: keyof Ingredient,
    value: string
  ) => {
    setSections((prev) =>
      prev.map((sec) =>
        sec.id === secId
          ? {
              ...sec,
              items: sec.items.map((item, i) =>
                i === idx ? { ...item, [field]: value } : item
              ),
            }
          : sec
      )
    );
  };

  const addIngredientRow = (secId: string) => {
    setSections((prev) =>
      prev.map((sec) =>
        sec.id === secId ? { ...sec, items: [...sec.items, createEmptyIngredient()] } : sec
      )
    );
  };

  const removeIngredientRow = (secId: string, idx: number) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.id !== secId) return sec;
        return {
          ...sec,
          items: sec.items.length > 1 ? sec.items.filter((_, i) => i !== idx) : sec.items,
        };
      })
    );
  };

  const updateStep = (idx: number, val: string) => {
    setSteps((prev) => prev.map((s, i) => (i === idx ? val : s)));
  };

  const addStepRow = () => {
    setSteps((prev) => [...prev, '']);
  };

  const removeStepRow = (idx: number) => {
    setSteps((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const chosenCluster = newClusterInput.trim() || cluster;
    const cleanIngredients: Ingredient[] = [];
    for (const sec of sections) {
      const groupTitle = sec.title.trim();
      for (const i of sec.items) {
        const name = i.name.trim();
        if (!name) continue;
        cleanIngredients.push({
          ...i,
          amount: i.amount.trim(),
          unit: i.unit.trim(),
          name,
          note: i.note?.trim() || undefined,
          group: groupTitle || undefined,
        });
      }
    }

    const cleanSteps = steps.map((s) => s.trim()).filter(Boolean);

    onSave(
      {
        ...initialDraft,
        title: title.trim(),
        subtitle: subtitle.trim(),
        mode,
        cluster: chosenCluster,
        tags,
        servings: Math.max(1, Number(servings) || 4),
        prepMinutes: Math.max(0, Number(prepMinutes) || 0),
        cookMinutes: Math.max(0, Number(cookMinutes) || 0),
        difficulty,
        imageUrl: imageUrl || undefined,
        sourceUrl: sourceUrl.trim() || undefined,
        sourceLabel: sourceLabel.trim() || initialDraft.sourceLabel,
        ingredients:
          cleanIngredients.length > 0
            ? cleanIngredients
            : [{ id: createId('ing'), amount: '', unit: '', name: 'Zutat ergänzen' }],
        steps: cleanSteps.length > 0 ? cleanSteps : ['Zubereitung ergänzen'],
      },
      newClusterInput.trim() || undefined
    );
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-header">
          <h2 className="modal-title">
            {isEditingExisting ? 'Rezept bearbeiten' : 'Rezept prüfen & speichern'}
          </h2>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>

        <form id="recipe-editor-form" className="modal-body" onSubmit={handleSubmit}>
          {/* Cover Photo */}
          <div className="field">
            <span className="field-label">Titelbild</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              {imageUrl && (
                <img
                  src={imageUrl}
                  alt="Vorschau"
                  style={{
                    width: 88,
                    height: 64,
                    objectFit: 'cover',
                    borderRadius: 10,
                    border: '1px solid var(--border-soft)',
                  }}
                />
              )}
              <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                <Camera size={15} />
                {imageUrl ? 'Anderes Foto' : 'Foto wählen'}
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={handleImageUpload}
                />
              </label>
              {(initialDraft.originalScanUrl || imageUrl) && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  id="btn-open-cover-cropper"
                  onClick={() => setShowCropper(true)}
                >
                  <Crop size={15} />
                  {initialDraft.originalScanUrl ? 'Foto aus Scan ausschneiden' : 'Zuschneiden'}
                </button>
              )}
              {imageUrl && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setImageUrl('')}
                >
                  Ohne Bild
                </button>
              )}
            </div>
            {initialDraft.originalScanUrl && !imageUrl && (
              <span className="settings-desc">
                Im Scan wurde kein eindeutiges Gericht-Foto erkannt. Du kannst oben über{' '}
                <em>„Foto aus Scan ausschneiden“</em> manuell einen Bereich wählen oder ein eigenes
                Foto hinzufügen.
              </span>
            )}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="edit-title">
              Titel *
            </label>
            <input
              id="edit-title"
              className="input"
              required
              placeholder="z. B. Cremige Ofentomaten-Pasta"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="edit-subtitle">
              Kurzbeschreibung
            </label>
            <input
              id="edit-subtitle"
              className="input"
              placeholder="Kurzer Appetitmacher oder Anlass"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
            />
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="edit-mode">
                Art
              </label>
              <select
                id="edit-mode"
                className="select"
                value={mode}
                onChange={(e) => setMode(e.target.value as RecipeMode)}
              >
                <option value="kochen">Kochen</option>
                <option value="backen">Backen</option>
              </select>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="edit-cluster">
                Cluster / Kategorie
              </label>
              <select
                id="edit-cluster"
                className="select"
                value={cluster}
                onChange={(e) => setCluster(e.target.value)}
              >
                {allClusterOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="edit-new-cluster">
              Oder neues eigenes Cluster anlegen (optional)
            </label>
            <input
              id="edit-new-cluster"
              className="input"
              placeholder="z. B. Grillen, Weihnachtsgebäck, Kinder-Favoriten…"
              value={newClusterInput}
              onChange={(e) => setNewClusterInput(e.target.value)}
            />
          </div>

          <div className="form-grid-3">
            <div className="field">
              <label className="field-label" htmlFor="edit-servings">
                Portionen
              </label>
              <input
                id="edit-servings"
                type="number"
                min={1}
                max={40}
                className="input"
                value={servings}
                onChange={(e) => setServings(Number(e.target.value))}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="edit-prep">
                Vorb. (Min.)
              </label>
              <input
                id="edit-prep"
                type="number"
                min={0}
                className="input"
                value={prepMinutes}
                onChange={(e) => setPrepMinutes(Number(e.target.value))}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="edit-cook">
                Koch/Back (Min.)
              </label>
              <input
                id="edit-cook"
                type="number"
                min={0}
                className="input"
                value={cookMinutes}
                onChange={(e) => setCookMinutes(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="edit-difficulty">
                Schwierigkeit
              </label>
              <select
                id="edit-difficulty"
                className="select"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as RecipeDifficulty)}
              >
                <option value="einfach">Einfach</option>
                <option value="mittel">Mittel</option>
                <option value="anspruchsvoll">Anspruchsvoll</option>
              </select>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="edit-source-url">
                Quell-Link (optional)
              </label>
              <input
                id="edit-source-url"
                type="url"
                className="input"
                placeholder="https://…"
                value={sourceUrl}
                onChange={(e) => {
                  setSourceUrl(e.target.value);
                  if (!sourceLabel && e.target.value.startsWith('http')) {
                    try {
                      setSourceLabel(new URL(e.target.value).hostname.replace(/^www\./, ''));
                    } catch {
                      // ignore
                    }
                  }
                }}
              />
            </div>
          </div>

          {/* Tags */}
          <div className="field">
            <span className="field-label">Tags</span>
            <div className="quick-chips-wrap" style={{ marginBottom: 6 }}>
              {Array.from(new Set([...COMMON_TAGS, ...tags])).map((tag) => {
                const active = tags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    className={`chip ${active ? 'active-sage' : ''}`}
                    onClick={() => toggleTag(tag)}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="input"
                placeholder="Eigenes Tag hinzufügen…"
                value={customTagInput}
                onChange={(e) => setCustomTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustomTag();
                  }
                }}
              />
              <button type="button" className="btn btn-secondary btn-sm" onClick={addCustomTag}>
                <Plus size={15} />
              </button>
            </div>
          </div>

          {/* Ingredients (with optional Zwischenkategorien) */}
          <div className="field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <span className="field-label">Zutaten (Menge · Einheit · Zutat)</span>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  id="btn-add-ingredient-section"
                  onClick={addIngredientSection}
                  title="Zutaten z. B. in Teig & Füllung unterteilen"
                >
                  <Plus size={14} /> Zwischenkategorie
                </button>
                {!showSectionMode && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => addIngredientRow(sections[0].id)}
                  >
                    <Plus size={14} /> Zutat
                  </button>
                )}
              </div>
            </div>

            {!showSectionMode ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {sections[0].items.map((ing, idx) => (
                  <div key={ing.id} className="ingredient-editor-row">
                    <input
                      className="input"
                      placeholder="200"
                      aria-label="Menge"
                      value={ing.amount}
                      onChange={(e) => updateIngredient(sections[0].id, idx, 'amount', e.target.value)}
                    />
                    <input
                      className="input"
                      placeholder="g / EL"
                      aria-label="Einheit"
                      value={ing.unit}
                      onChange={(e) => updateIngredient(sections[0].id, idx, 'unit', e.target.value)}
                    />
                    <input
                      className="input"
                      placeholder="Zutat (z. B. Tomaten)"
                      aria-label="Zutatenname"
                      value={ing.name}
                      onChange={(e) => updateIngredient(sections[0].id, idx, 'name', e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn-icon"
                      style={{ width: 34, height: 34 }}
                      aria-label="Zutat entfernen"
                      onClick={() => removeIngredientRow(sections[0].id, idx)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {sections.map((sec, secIdx) => (
                  <div key={sec.id} className="ingredient-section-editor-card">
                    <div className="ingredient-section-editor-header">
                      <input
                        className="input ingredient-section-title-input"
                        aria-label="Zwischenkategorie"
                        placeholder={secIdx === 0 ? 'z. B. Für den Teig' : 'z. B. Für die Füllung'}
                        value={sec.title}
                        onChange={(e) => updateSectionTitle(sec.id, e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => addIngredientRow(sec.id)}
                      >
                        <Plus size={14} /> Zutat
                      </button>
                      <button
                        type="button"
                        className="btn-icon"
                        style={{ width: 34, height: 34, flexShrink: 0 }}
                        aria-label="Zwischenkategorie entfernen"
                        title={sections.length > 1 ? 'Kategorie entfernen' : 'Kategorie aufheben'}
                        onClick={() => removeSection(sec.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>

                    {!sec.title.trim() && (
                      <div className="section-preset-row">
                        {SECTION_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            className="chip section-preset-chip"
                            onClick={() => updateSectionTitle(sec.id, preset)}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    )}

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {sec.items.map((ing, idx) => (
                        <div key={ing.id} className="ingredient-editor-row">
                          <input
                            className="input"
                            placeholder="200"
                            aria-label="Menge"
                            value={ing.amount}
                            onChange={(e) => updateIngredient(sec.id, idx, 'amount', e.target.value)}
                          />
                          <input
                            className="input"
                            placeholder="g / EL"
                            aria-label="Einheit"
                            value={ing.unit}
                            onChange={(e) => updateIngredient(sec.id, idx, 'unit', e.target.value)}
                          />
                          <input
                            className="input"
                            placeholder="Zutat (z. B. Tomaten)"
                            aria-label="Zutatenname"
                            value={ing.name}
                            onChange={(e) => updateIngredient(sec.id, idx, 'name', e.target.value)}
                          />
                          <button
                            type="button"
                            className="btn-icon"
                            style={{ width: 34, height: 34 }}
                            aria-label="Zutat entfernen"
                            onClick={() => removeIngredientRow(sec.id, idx)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Steps */}
          <div className="field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="field-label">Zubereitungsschritte</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={addStepRow}>
                <Plus size={14} /> Schritt
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {steps.map((step, idx) => (
                <div key={idx} className="step-editor-row">
                  <span className="step-num" style={{ marginTop: 8 }}>
                    {idx + 1}
                  </span>
                  <textarea
                    className="textarea"
                    rows={2}
                    placeholder={`Schritt ${idx + 1} beschreiben…`}
                    value={step}
                    onChange={(e) => updateStep(idx, e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn-icon"
                    style={{ width: 34, height: 34, marginTop: 4 }}
                    aria-label="Schritt entfernen"
                    onClick={() => removeStepRow(idx)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </form>

        <div className="modal-footer" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div>
            {isEditingExisting && onDelete && initialDraft.id && (
              !confirmDelete ? (
                <button
                  type="button"
                  className="btn btn-danger-soft btn-sm"
                  id="btn-editor-delete-recipe"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 size={15} />
                  Löschen
                </button>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-danger-soft btn-sm"
                    id="btn-editor-confirm-delete"
                    onClick={() => onDelete(initialDraft.id!)}
                  >
                    Wirklich löschen
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setConfirmDelete(false)}
                  >
                    Nein
                  </button>
                </div>
              )
            )}
          </div>

          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Abbrechen
            </button>
            <button type="submit" form="recipe-editor-form" className="btn btn-primary" id="btn-save-recipe">
              <Save size={16} />
              Speichern
            </button>
          </div>
        </div>
      </div>

      {showCropper && (initialDraft.originalScanUrl || imageUrl) && (
        <CoverCropModal
          sourceImageUrl={initialDraft.originalScanUrl || imageUrl}
          onClose={() => setShowCropper(false)}
          onApply={(cropped) => {
            setImageUrl(cropped);
            setShowCropper(false);
          }}
        />
      )}
    </div>
  );
}
