import { useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Columns2,
  Download,
  ExternalLink,
  Flame,
  Heart,
  Image as ImageIcon,
  KeyRound,
  LayoutGrid,
  Loader2,
  MessageSquarePlus,
  Minus,
  Pencil,
  Plus,
  Printer,
  Rows3,
  Send,
  Share2,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { CommentTag, Recipe, RecipeComment, UserSettings } from '../types/recipe';
import {
  askRecipeAiAssistant,
  isAiConfigured,
  PROVIDER_LABELS,
} from '../utils/aiAssistant';
import { exportRecipeToPdf, shareRecipeAsPdf } from '../utils/pdfExporter';
import { createId, groupIngredients, scaleAmount } from '../utils/recipeParser';
import { sanitizeSafeHttpUrl } from '../utils/security';

const ZOOM_LEVELS = [60, 72, 85, 100, 115] as const;

interface RecipeDetailProps {
  recipe: Recipe;
  settings: UserSettings;
  cookingMode: boolean;
  onToggleCookingMode: () => void;
  onBack: () => void;
  onEdit: (recipe: Recipe) => void;
  onDelete: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onAddComment: (recipeId: string, comment: RecipeComment) => void;
  onDeleteComment: (recipeId: string, commentId: string) => void;
  onShare: (recipe: Recipe, servings?: number) => void;
  onOpenAiSettings: () => void;
  onNotify: (msg: string) => void;
}

const COMMENT_TAGS: { value: CommentTag; label: string }[] = [
  { value: 'tipp', label: '💡 Tipp' },
  { value: 'anpassung', label: '✏️ Anpassung' },
  { value: 'fazit', label: '⭐ Fazit' },
  { value: 'notiz', label: '📝 Notiz' },
];

const QUICK_AI_PROMPTS = [
  {
    label: 'Vegetarisch / Vegan anpassen',
    prompt: 'Wie kann ich dieses Rezept unkompliziert vegetarisch oder vegan abwandeln?',
  },
  {
    label: 'Zutat ersetzen',
    prompt: 'Welche guten Alternativen gibt es für die wichtigsten Spezial-Zutaten in diesem Rezept?',
  },
  {
    label: 'Schneller / Heißluftfritteuse',
    prompt: 'Wie kann ich dieses Rezept schneller zubereiten oder im Airfryer / Ofen optimieren?',
  },
  {
    label: 'Zeitplan & Vorbereitung',
    prompt: 'Erstelle einen kurzen, praktischen Zeitplan zum Vorkochen (Meal Prep) oder für Gäste.',
  },
];

export function RecipeDetail({
  recipe,
  settings,
  cookingMode,
  onToggleCookingMode,
  onBack,
  onEdit,
  onDelete,
  onToggleFavorite,
  onAddComment,
  onDeleteComment,
  onShare,
  onOpenAiSettings,
  onNotify,
}: RecipeDetailProps) {
  const [activeServings, setActiveServings] = useState(recipe.servings || 4);
  const [checkedIngs, setCheckedIngs] = useState<Record<string, boolean>>({});
  const [checkedSteps, setCheckedSteps] = useState<Record<number, boolean>>({});
  const [showOriginalScan, setShowOriginalScan] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Zoom & "Alle Zutaten auf einen Blick" state
  const [zoomIdx, setZoomIdx] = useState<number>(3); // default 100%
  const [showIngredientsOverview, setShowIngredientsOverview] = useState(false);
  const [overviewColumns, setOverviewColumns] = useState<1 | 2>(() =>
    recipe.ingredients.length >= 9 ? 2 : 1
  );
  const [overviewCompact, setOverviewCompact] = useState<boolean>(
    () => recipe.ingredients.length >= 13
  );
  const pinchStartDistRef = useRef<number | null>(null);

  // PDF / Print modal state
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [pdfIncludeImage, setPdfIncludeImage] = useState(true);
  const [pdfIncludeComments, setPdfIncludeComments] = useState(true);
  const [pdfFitOnePage, setPdfFitOnePage] = useState(true);
  const [pdfBusyAction, setPdfBusyAction] = useState<'save' | 'share' | null>(null);

  // Personal AI Kitchen Assistant state
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiResponse, setAiResponse] = useState('');
  const [aiError, setAiError] = useState('');
  const [isAskingAi, setIsAskingAi] = useState(false);

  // Comment state
  const [commentAuthor, setCommentAuthor] = useState(settings.authorName || 'Ich');
  const [commentTag, setCommentTag] = useState<CommentTag>('tipp');
  const [commentText, setCommentText] = useState('');

  const aiReady = isAiConfigured(settings);
  const scaleFactor = recipe.servings > 0 ? activeServings / recipe.servings : 1;
  const totalMinutes = (recipe.prepMinutes || 0) + (recipe.cookMinutes || 0);
  const recipeZoom = ZOOM_LEVELS[zoomIdx];
  const checkedIngCount = recipe.ingredients.filter((i) => checkedIngs[i.id]).length;
  const ingredientSections = groupIngredients(recipe.ingredients);
  const hasIngredientGroups = ingredientSections.some((s) => s.group.length > 0);

  const zoomOut = () => setZoomIdx((i) => Math.max(0, i - 1));
  const zoomIn = () => setZoomIdx((i) => Math.min(ZOOM_LEVELS.length - 1, i + 1));
  const resetZoom = () => setZoomIdx(3);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDistRef.current = Math.hypot(dx, dy);
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartDistRef.current !== null) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const currentDist = Math.hypot(dx, dy);
      const delta = currentDist - pinchStartDistRef.current;
      if (delta <= -38) {
        zoomOut();
        pinchStartDistRef.current = currentDist;
      } else if (delta >= 38) {
        zoomIn();
        pinchStartDistRef.current = currentDist;
      }
    }
  };

  const handleTouchEnd = () => {
    pinchStartDistRef.current = null;
  };

  const toggleIng = (id: string) => {
    setCheckedIngs((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleStep = (idx: number) => {
    setCheckedSteps((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const handleCommentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    const newComment: RecipeComment = {
      id: createId('cmt'),
      author: commentAuthor.trim() || 'Ich',
      tag: commentTag,
      text: commentText.trim(),
      createdAt: new Date().toISOString(),
    };
    onAddComment(recipe.id, newComment);
    setCommentText('');
  };

  const handleAskAi = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean) return;
    setIsAskingAi(true);
    setAiError('');
    try {
      const answer = await askRecipeAiAssistant(recipe, clean, settings);
      setAiResponse(answer);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'KI-Anfrage fehlgeschlagen.');
    } finally {
      setIsAskingAi(false);
    }
  };

  const handleSaveAiAsComment = () => {
    if (!aiResponse.trim()) return;
    onAddComment(recipe.id, {
      id: createId('cmt'),
      author: `${settings.authorName || 'Ich'} (KI-Tipp)`,
      tag: 'tipp',
      text: aiResponse.trim(),
      createdAt: new Date().toISOString(),
    });
    setAiResponse('');
  };

  const handleSavePdf = async () => {
    setPdfBusyAction('save');
    try {
      const res = await exportRecipeToPdf(recipe, {
        servings: activeServings,
        includeImage: pdfIncludeImage,
        includeComments: pdfIncludeComments,
        fitOnePage: pdfFitOnePage,
      });
      setShowPdfModal(false);
      onNotify(
        res.savedPath
          ? `PDF gespeichert unter ${res.savedPath}`
          : `PDF „${res.filename}“ bereitgestellt!`
      );
    } catch {
      onNotify('PDF-Erstellung fehlgeschlagen. Nutze alternativ „Druckdialog öffnen“.');
    } finally {
      setPdfBusyAction(null);
    }
  };

  const handleSharePdf = async () => {
    setPdfBusyAction('share');
    try {
      const res = await shareRecipeAsPdf(recipe, {
        servings: activeServings,
        includeImage: pdfIncludeImage,
        includeComments: pdfIncludeComments,
        fitOnePage: pdfFitOnePage,
      });
      setShowPdfModal(false);
      onNotify(
        res.mode === 'shared'
          ? `PDF „${res.filename}“ zum Teilen geöffnet!`
          : `PDF „${res.filename}“ heruntergeladen!`
      );
    } catch {
      onNotify('PDF konnte nicht geteilt werden.');
    } finally {
      setPdfBusyAction(null);
    }
  };

  const handleSystemPrint = () => {
    setShowPdfModal(false);
    setTimeout(() => {
      window.print();
    }, 120);
  };

  const formatDate = (iso: string) => {
    try {
      return new Intl.DateTimeFormat('de-DE', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(new Date(iso));
    } catch {
      return '';
    }
  };

  return (
    <div
      className={`detail-view zoom-${recipeZoom} ${recipeZoom < 100 ? 'is-zoomed-out' : ''} ${
        cookingMode ? 'is-cooking-mode' : ''
      }`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <div className="detail-topbar">
        <button type="button" className="btn btn-secondary btn-sm" id="btn-detail-back" onClick={onBack}>
          <ArrowLeft size={16} />
          Zurück
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-icon"
            id="btn-detail-favorite"
            onClick={() => onToggleFavorite(recipe.id)}
            aria-label="Favorit umschalten"
            style={{ color: recipe.isFavorite ? 'var(--accent-terracotta)' : undefined }}
          >
            <Heart size={18} fill={recipe.isFavorite ? 'currentColor' : 'none'} />
          </button>

          <button
            type="button"
            className="btn-icon"
            id="btn-detail-print"
            onClick={() => setShowPdfModal(true)}
            aria-label="Als PDF drucken oder speichern"
            title="Als PDF drucken / speichern"
          >
            <Printer size={17} />
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            id="btn-detail-share"
            onClick={() => onShare(recipe, activeServings)}
            aria-label="Rezept teilen"
          >
            <Share2 size={15} />
            Teilen
          </button>

          <button
            type="button"
            className="btn btn-primary btn-sm"
            id="btn-detail-edit"
            onClick={() => onEdit(recipe)}
          >
            <Pencil size={15} />
            Bearbeiten
          </button>

          <button
            type="button"
            className="btn-icon"
            id="btn-detail-delete-top"
            onClick={() => setConfirmDelete(true)}
            aria-label="Rezept löschen"
            title="Rezept löschen"
            style={{ color: 'var(--danger)' }}
          >
            <Trash2 size={17} />
          </button>
        </div>
      </div>

      {/* Kitchen Mode (Keep Screen On) + Zoom-Out / All Ingredients Bar */}
      <div className={`kitchen-control-bar no-print ${cookingMode ? 'active' : ''}`}>
        <button
          type="button"
          role="switch"
          aria-checked={cookingMode}
          id="btn-cooking-mode-toggle"
          className={`cooking-switch-btn ${cookingMode ? 'active' : ''}`}
          onClick={onToggleCookingMode}
        >
          <span className="cooking-switch-icon">
            <Flame size={16} />
          </span>
          <span className="cooking-switch-copy">
            <strong>Kochen-Modus</strong>
            <span>{cookingMode ? 'Display bleibt an' : 'Display wach halten'}</span>
          </span>
          <span className={`switch-track ${cookingMode ? 'on' : ''}`} aria-hidden="true">
            <span className="switch-thumb" />
          </span>
        </button>

        <div className="kitchen-zoom-group" id="recipe-zoom-controls" aria-label="Ansicht zoomen">
          <div className="zoom-stepper">
            <button
              type="button"
              id="btn-zoom-out"
              onClick={zoomOut}
              disabled={zoomIdx <= 0}
              aria-label="Rauszoomen (kompakter)"
              title="Rauszoomen"
            >
              <ZoomOut size={15} />
            </button>
            <button
              type="button"
              id="btn-zoom-reset"
              className="zoom-percent-btn"
              onClick={resetZoom}
              title="Auf 100 % zurücksetzen"
            >
              {recipeZoom}%
            </button>
            <button
              type="button"
              id="btn-zoom-in"
              onClick={zoomIn}
              disabled={zoomIdx >= ZOOM_LEVELS.length - 1}
              aria-label="Reinzoomen (größer)"
              title="Reinzoomen"
            >
              <ZoomIn size={15} />
            </button>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm overview-trigger-btn"
            id="btn-ingredients-overview"
            onClick={() => setShowIngredientsOverview(true)}
            title="Alle Zutaten ohne Scrollen auf einen Blick anzeigen"
          >
            <LayoutGrid size={14} />
            <span>Alle Zutaten</span>
          </button>
        </div>
      </div>

      {recipe.imageUrl && (
        <div className={`detail-hero ${!pdfIncludeImage ? 'print-hide-image' : ''}`}>
          <img src={recipe.imageUrl} alt={recipe.title} />
        </div>
      )}

      <div className="detail-header-card">
        <div className="tag-list">
          <span className="tag-pill terracotta">{recipe.cluster}</span>
          <span className="tag-pill ochre">
            {recipe.mode === 'backen' ? 'Backen' : 'Kochen'}
          </span>
          {recipe.tags.map((tag) => (
            <span
              key={tag}
              className={`tag-pill ${tag === 'Vegetarisch' || tag === 'Vegan' ? 'sage' : ''}`}
            >
              {tag}
            </span>
          ))}
        </div>

        <h1 className="detail-title">{recipe.title}</h1>
        {recipe.subtitle && <p className="detail-subtitle">{recipe.subtitle}</p>}

        <div className="detail-stats">
          <div className="stat-box">
            <span className="stat-label">Gesamtzeit</span>
            <span className="stat-value">
              <Clock size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} />
              {totalMinutes > 0 ? `${totalMinutes} Min.` : '—'}
            </span>
          </div>
          <div className="stat-box">
            <span className="stat-label">Vorbereitung</span>
            <span className="stat-value">{recipe.prepMinutes || 0} Min.</span>
          </div>
          <div className="stat-box">
            <span className="stat-label">Schwierigkeit</span>
            <span className="stat-value" style={{ textTransform: 'capitalize' }}>
              {recipe.difficulty}
            </span>
          </div>
        </div>

        <div className="detail-source-bar">
          <span>
            Quelle: <strong>{recipe.sourceLabel || recipe.sourceType}</strong>
          </span>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }} className="no-print">
            {sanitizeSafeHttpUrl(recipe.sourceUrl) && (
              <a
                href={sanitizeSafeHttpUrl(recipe.sourceUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className="detail-source-link"
              >
                Original-Link öffnen
                <ExternalLink size={14} />
              </a>
            )}
            {recipe.originalScanUrl && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowOriginalScan((v) => !v)}
              >
                <ImageIcon size={14} />
                {showOriginalScan ? 'Scan ausblenden' : 'Original-Foto/Scan'}
              </button>
            )}
          </div>
        </div>

        {showOriginalScan && recipe.originalScanUrl && (
          <div style={{ marginTop: 14 }} className="no-print">
            <img
              src={recipe.originalScanUrl}
              alt="Originaler Rezept-Scan"
              style={{
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-soft)',
                maxHeight: 460,
                margin: '0 auto',
              }}
            />
          </div>
        )}
      </div>

      <div className="detail-layout-split">
        {/* Ingredients */}
        <section className="detail-section detail-ingredients-section" aria-label="Zutaten">
          <div className="detail-section-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2 className="detail-section-title">Zutaten</h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm no-print ingredients-glance-chip"
                onClick={() => setShowIngredientsOverview(true)}
                title="Alle Zutaten auf einen Blick anzeigen"
              >
                <LayoutGrid size={13} />
                Auf einen Blick
              </button>
            </div>
            <div className="servings-stepper" aria-label="Portionen anpassen">
              <button
                type="button"
                id="btn-servings-minus"
                onClick={() => setActiveServings((s) => Math.max(1, s - 1))}
                aria-label="Eine Portion weniger"
              >
                <Minus size={14} />
              </button>
              <span>{activeServings} Port.</span>
              <button
                type="button"
                id="btn-servings-plus"
                onClick={() => setActiveServings((s) => Math.min(40, s + 1))}
                aria-label="Eine Portion mehr"
              >
                <Plus size={14} />
              </button>
            </div>
          </div>

          {!hasIngredientGroups ? (
            <ul
              className={`ingredient-checklist ${
                recipeZoom <= 72 && recipe.ingredients.length >= 7 ? 'compact-two-col' : ''
              }`}
            >
              {recipe.ingredients.map((ing) => {
                const isChecked = !!checkedIngs[ing.id];
                const scaledQty = scaleAmount(ing.amount, scaleFactor);
                return (
                  <li
                    key={ing.id}
                    className={`ingredient-row ${isChecked ? 'checked' : ''}`}
                    onClick={() => toggleIng(ing.id)}
                  >
                    <span className="check-circle" aria-hidden="true">
                      {isChecked && <Check size={12} strokeWidth={3} />}
                    </span>
                    <span className="ing-qty">
                      {[scaledQty, ing.unit].filter(Boolean).join(' ') || '—'}
                    </span>
                    <span className="ing-name">
                      {ing.name}
                      {ing.note && <span className="ing-note"> ({ing.note})</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="ingredient-groups-wrap">
              {ingredientSections.map((sec, secIdx) => (
                <div key={`${sec.group}-${secIdx}`} className="ingredient-group-block">
                  <h3 className="ingredient-group-heading">
                    {sec.group || (secIdx === 0 ? 'Allgemein' : 'Weitere Zutaten')}
                  </h3>
                  <ul
                    className={`ingredient-checklist ${
                      recipeZoom <= 72 && sec.items.length >= 5 ? 'compact-two-col' : ''
                    }`}
                  >
                    {sec.items.map((ing) => {
                      const isChecked = !!checkedIngs[ing.id];
                      const scaledQty = scaleAmount(ing.amount, scaleFactor);
                      return (
                        <li
                          key={ing.id}
                          className={`ingredient-row ${isChecked ? 'checked' : ''}`}
                          onClick={() => toggleIng(ing.id)}
                        >
                          <span className="check-circle" aria-hidden="true">
                            {isChecked && <Check size={12} strokeWidth={3} />}
                          </span>
                          <span className="ing-qty">
                            {[scaledQty, ing.unit].filter(Boolean).join(' ') || '—'}
                          </span>
                          <span className="ing-name">
                            {ing.name}
                            {ing.note && <span className="ing-note"> ({ing.note})</span>}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Steps */}
        <section className="detail-section" aria-label="Zubereitung">
          <div className="detail-section-header">
            <h2 className="detail-section-title">Zubereitung</h2>
            <span className="result-count no-print">Antippen zum Abhaken</span>
          </div>

          <ol className="step-list">
            {recipe.steps.map((step, idx) => {
              const isChecked = !!checkedSteps[idx];
              return (
                <li
                  key={idx}
                  className={`step-item ${isChecked ? 'checked' : ''}`}
                  onClick={() => toggleStep(idx)}
                >
                  <span className="step-num">
                    {isChecked ? <Check size={14} strokeWidth={3} /> : idx + 1}
                  </span>
                  <p className="step-text">{step}</p>
                </li>
              );
            })}
          </ol>
        </section>
      </div>

      {/* Personal AI Kitchen Assistant */}
      <section className="ai-panel no-print" id="section-ai-assistant" aria-label="KI-Küchenassistent">
        <div className="detail-section-header" style={{ marginBottom: 10 }}>
          <h2 className="detail-section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={19} color="var(--accent-terracotta)" />
            KI-Küchenassistent
          </h2>
          {aiReady ? (
            <span className="status-pill connected">
              {PROVIDER_LABELS[settings.byokProvider]}
            </span>
          ) : (
            <span className="status-pill idle">Eigener API-Schlüssel</span>
          )}
        </div>

        {!aiReady ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <p className="settings-desc" style={{ flex: '1 1 260px' }}>
              Verbinde deinen persönlichen API-Schlüssel (Gemini, OpenAI oder Claude), um direkt im
              Rezept Zutaten zu ersetzen, Varianten zu berechnen oder Tipps abzufragen.
            </p>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              id="btn-connect-ai-from-detail"
              onClick={onOpenAiSettings}
            >
              <KeyRound size={15} />
              API-Schlüssel verbinden
            </button>
          </div>
        ) : (
          <div>
            <div className="quick-chips-wrap" style={{ marginBottom: 10 }}>
              {QUICK_AI_PROMPTS.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  className="chip"
                  disabled={isAskingAi}
                  onClick={() => {
                    setAiQuestion(q.prompt);
                    handleAskAi(q.prompt);
                  }}
                >
                  <Sparkles size={12} color="var(--accent-terracotta)" />
                  {q.label}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAskAi(aiQuestion);
              }}
              style={{ display: 'flex', gap: 8 }}
            >
              <input
                type="text"
                className="input"
                id="input-ai-recipe-question"
                placeholder="Frage zum Rezept (z. B. Kann ich Sahne durch Hafercuisine ersetzen?)"
                value={aiQuestion}
                onChange={(e) => setAiQuestion(e.target.value)}
                disabled={isAskingAi}
              />
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                id="btn-ask-ai-recipe"
                disabled={isAskingAi || !aiQuestion.trim()}
              >
                {isAskingAi ? <Loader2 size={15} className="spin" /> : <Send size={15} />}
                Fragen
              </button>
            </form>

            {aiError && (
              <div className="alert-box error" style={{ marginTop: 10 }}>
                {aiError}
              </div>
            )}

            {aiResponse && (
              <div className="ai-response-box">
                <div>{aiResponse}</div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setAiResponse('')}
                  >
                    Verwerfen
                  </button>
                  <button
                    type="button"
                    className="btn btn-sage btn-sm"
                    onClick={handleSaveAiAsComment}
                  >
                    <MessageSquarePlus size={14} />
                    Als Kommentar speichern
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Comments & Notes */}
      <section
        className={`detail-section ${!pdfIncludeComments ? 'print-hide-comments' : ''}`}
        aria-label="Kommentare und Notizen"
      >
        <div className="detail-section-header">
          <h2 className="detail-section-title">
            Kommentare &amp; Notizen ({recipe.comments.length})
          </h2>
        </div>

        <form className="comment-form" onSubmit={handleCommentSubmit}>
          <div className="comment-form-top">
            <input
              type="text"
              className="input"
              id="input-comment-author"
              style={{ flex: '1 1 130px', maxWidth: 200 }}
              placeholder="Dein Name"
              value={commentAuthor}
              onChange={(e) => setCommentAuthor(e.target.value)}
            />
            <select
              className="select"
              id="select-comment-tag"
              style={{ flex: '1 1 140px', maxWidth: 190 }}
              value={commentTag}
              onChange={(e) => setCommentTag(e.target.value as CommentTag)}
            >
              {COMMENT_TAGS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <textarea
            className="textarea"
            id="input-comment-text"
            rows={2}
            placeholder="z. B. Weniger Zucker nehmen, 5 Min. länger backen, kam bei Gästen super an…"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              id="btn-add-comment"
              disabled={!commentText.trim()}
            >
              <MessageSquarePlus size={15} />
              Kommentar speichern
            </button>
          </div>
        </form>

        {recipe.comments.length === 0 ? (
          <p className="settings-desc">
            Noch keine Kommentare. Halte hier deine eigenen Anpassungen, Backzeiten oder Tipps fest.
          </p>
        ) : (
          <div className="comment-list">
            {recipe.comments.map((cmt) => {
              const tagInfo = COMMENT_TAGS.find((t) => t.value === cmt.tag);
              return (
                <div key={cmt.id} className="comment-card">
                  <div className="comment-header">
                    <div className="comment-author-meta">
                      <span className="comment-author">{cmt.author}</span>
                      <span className="tag-pill">{tagInfo?.label || cmt.tag}</span>
                      <span className="comment-date">{formatDate(cmt.createdAt)}</span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm no-print"
                      aria-label="Kommentar löschen"
                      onClick={() => onDeleteComment(recipe.id, cmt.id)}
                      style={{ padding: 4 }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <p className="comment-body">{cmt.text}</p>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Danger / Delete Recipe */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }} className="no-print">
        <button
          type="button"
          className="btn btn-danger-soft btn-sm"
          id="btn-delete-recipe"
          onClick={() => setConfirmDelete(true)}
        >
          <Trash2 size={15} />
          Rezept löschen
        </button>
      </div>

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div className="modal-backdrop" onClick={() => setConfirmDelete(false)}>
          <div
            className="modal-sheet"
            style={{ maxWidth: 420 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Rezept löschen bestätigen"
          >
            <div className="modal-header">
              <h2 className="modal-title">Rezept wirklich löschen?</h2>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setConfirmDelete(false)}
                aria-label="Schließen"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <p className="settings-desc">
                Möchtest du <strong>„{recipe.title}“</strong> (inkl. aller Kommentare) endgültig
                aus deinem Kochbuch entfernen?
              </p>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirmDelete(false)}
              >
                Abbrechen
              </button>
              <button
                type="button"
                className="btn btn-danger-soft"
                id="btn-confirm-delete-recipe"
                onClick={() => onDelete(recipe.id)}
              >
                <Trash2 size={15} />
                Endgültig löschen
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PDF & Print Options Modal */}
      {showPdfModal && (
        <div className="modal-backdrop" onClick={() => setShowPdfModal(false)}>
          <div
            className="modal-sheet"
            style={{ maxWidth: 460 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="modal-header">
              <h2 className="modal-title">Rezept als PDF speichern &amp; teilen</h2>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setShowPdfModal(false)}
                aria-label="Schließen"
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              <p className="settings-desc">
                Erstellt <strong>{recipe.title}</strong> ({activeServings} Portionen) im
                2-spaltigen A4-Kochbuch-Layout mit Foto, Zutaten &amp; Schritten.
              </p>

              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={pdfFitOnePage}
                  onChange={(e) => setPdfFitOnePage(e.target.checked)}
                />
                Kompakt auf 1 A4-Seite einpassen (empfohlen)
              </label>

              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={pdfIncludeImage}
                  onChange={(e) => setPdfIncludeImage(e.target.checked)}
                />
                Titelbild mit einbinden
              </label>

              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={pdfIncludeComments}
                  onChange={(e) => setPdfIncludeComments(e.target.checked)}
                />
                Eigene Kommentare &amp; Notizen einschließen ({recipe.comments.length})
              </label>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 6 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  id="btn-download-recipe-pdf"
                  disabled={pdfBusyAction !== null}
                  onClick={handleSavePdf}
                >
                  {pdfBusyAction === 'save' ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      PDF wird gespeichert…
                    </>
                  ) : (
                    <>
                      <Download size={16} />
                      Als 1-Seiten-PDF speichern
                    </>
                  )}
                </button>

                <button
                  type="button"
                  className="btn btn-sage"
                  id="btn-share-recipe-pdf"
                  disabled={pdfBusyAction !== null}
                  onClick={handleSharePdf}
                >
                  {pdfBusyAction === 'share' ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      PDF wird vorbereitet…
                    </>
                  ) : (
                    <>
                      <Share2 size={16} />
                      Als PDF teilen (WhatsApp, Mail, Drucken…)
                    </>
                  )}
                </button>

                <button
                  type="button"
                  className="btn btn-secondary"
                  id="btn-system-print-recipe"
                  onClick={handleSystemPrint}
                >
                  <Printer size={16} />
                  Druckdialog öffnen
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen "Alle Zutaten auf einen Blick" Overlay (No Scrolling Needed) */}
      {showIngredientsOverview && (
        <div
          className="ingredients-overview-backdrop no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Alle Zutaten auf einen Blick"
        >
          <div className="ingredients-overview-sheet">
            <div className="ingredients-overview-header">
              <div className="ingredients-overview-title-wrap">
                <span className="ingredients-overview-kicker">
                  Alle Zutaten · {checkedIngCount}/{recipe.ingredients.length} abgehakt
                </span>
                <h2 className="ingredients-overview-title">{recipe.title}</h2>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className={`btn-icon overview-cook-btn ${cookingMode ? 'active' : ''}`}
                  onClick={onToggleCookingMode}
                  aria-label="Kochen-Modus umschalten"
                  title={cookingMode ? 'Kochen-Modus aktiv (Display an)' : 'Kochen-Modus aktivieren'}
                >
                  <Flame size={17} />
                </button>
                <button
                  type="button"
                  className="btn-icon"
                  id="btn-close-ingredients-overview"
                  onClick={() => setShowIngredientsOverview(false)}
                  aria-label="Übersicht schließen"
                >
                  <X size={19} />
                </button>
              </div>
            </div>

            <div className="ingredients-overview-toolbar">
              <div className="servings-stepper" aria-label="Portionen anpassen">
                <button
                  type="button"
                  onClick={() => setActiveServings((s) => Math.max(1, s - 1))}
                  aria-label="Eine Portion weniger"
                >
                  <Minus size={13} />
                </button>
                <span>{activeServings} Port.</span>
                <button
                  type="button"
                  onClick={() => setActiveServings((s) => Math.min(40, s + 1))}
                  aria-label="Eine Portion mehr"
                >
                  <Plus size={13} />
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className={`chip overview-tool-chip ${overviewColumns === 1 ? 'active' : ''}`}
                  onClick={() => setOverviewColumns(1)}
                  title="1 Spalte"
                >
                  <Rows3 size={13} />
                  1 Sp.
                </button>
                <button
                  type="button"
                  className={`chip overview-tool-chip ${overviewColumns === 2 ? 'active' : ''}`}
                  onClick={() => setOverviewColumns(2)}
                  title="2 Spalten"
                >
                  <Columns2 size={13} />
                  2 Sp.
                </button>
                <button
                  type="button"
                  className={`chip overview-tool-chip ${overviewCompact ? 'active-terracotta' : ''}`}
                  onClick={() => setOverviewCompact((c) => !c)}
                  title="Text noch kompakter darstellen"
                >
                  <ZoomOut size={13} />
                  {overviewCompact ? 'Sehr kompakt' : 'Kompakt'}
                </button>
              </div>
            </div>

            <ul
              className={`overview-ingredient-grid cols-${overviewColumns} ${
                overviewCompact ? 'is-ultra-compact' : ''
              }`}
            >
              {ingredientSections.flatMap((sec, secIdx) => {
                const headerEl = hasIngredientGroups
                  ? [
                      <li key={`grp-${secIdx}-${sec.group}`} className="overview-group-header">
                        {sec.group || (secIdx === 0 ? 'Allgemein' : 'Weitere Zutaten')}
                      </li>,
                    ]
                  : [];
                const itemEls = sec.items.map((ing) => {
                  const isChecked = !!checkedIngs[ing.id];
                  const scaledQty = scaleAmount(ing.amount, scaleFactor);
                  return (
                    <li
                      key={ing.id}
                      className={`overview-ing-item ${isChecked ? 'checked' : ''}`}
                      onClick={() => toggleIng(ing.id)}
                    >
                      <span className="overview-check" aria-hidden="true">
                        {isChecked && <Check size={10} strokeWidth={3} />}
                      </span>
                      <span className="overview-qty">
                        {[scaledQty, ing.unit].filter(Boolean).join(' ') || '·'}
                      </span>
                      <span className="overview-name">
                        {ing.name}
                        {ing.note && <span className="overview-note"> ({ing.note})</span>}
                      </span>
                    </li>
                  );
                });
                return [...headerEl, ...itemEls];
              })}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
