import { useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Download,
  ExternalLink,
  Heart,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  MessageSquarePlus,
  Minus,
  Pencil,
  Plus,
  Printer,
  Send,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { CommentTag, Recipe, RecipeComment, UserSettings } from '../types/recipe';
import {
  askRecipeAiAssistant,
  isAiConfigured,
  PROVIDER_LABELS,
} from '../utils/aiAssistant';
import { exportRecipeToPdf, shareRecipeAsPdf } from '../utils/pdfExporter';
import { createId, scaleAmount } from '../utils/recipeParser';
import { sanitizeSafeHttpUrl } from '../utils/security';

interface RecipeDetailProps {
  recipe: Recipe;
  settings: UserSettings;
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
    <div className="detail-view">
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
        <section className="detail-section" aria-label="Zutaten">
          <div className="detail-section-header">
            <h2 className="detail-section-title">Zutaten</h2>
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

          <ul className="ingredient-checklist">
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
    </div>
  );
}
