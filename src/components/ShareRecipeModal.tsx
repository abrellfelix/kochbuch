import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileDown,
  FileText,
  Link2,
  Loader2,
  MessageCircle,
  Share2,
  X,
} from 'lucide-react';
import type { Recipe } from '../types/recipe';
import { canUseNativeShare, shareTextNative } from '../utils/nativeFiles';
import { exportRecipeToPdf, shareRecipeAsPdf } from '../utils/pdfExporter';
import {
  createRecipeShareUrl,
  downloadRecipeAsJsonFile,
  formatRecipeAsShareText,
} from '../utils/shareCodec';

interface ShareRecipeModalProps {
  recipe: Recipe;
  servings?: number;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export function ShareRecipeModal({
  recipe,
  servings,
  onClose,
  onNotify,
}: ShareRecipeModalProps) {
  const [includeComments, setIncludeComments] = useState(recipe.comments.length > 0);
  const [copiedTarget, setCopiedTarget] = useState<'link' | 'text' | null>(null);
  const [pdfActionLoading, setPdfActionLoading] = useState<'share' | 'save' | null>(null);

  const activeServings = servings || recipe.servings || 4;
  const shareUrl = createRecipeShareUrl(recipe, { includeComments });
  const shareTextPlain = formatRecipeAsShareText(recipe, {
    servings: activeServings,
    includeComments,
    includeImportLink: false,
  });
  const shareTextWithLink = formatRecipeAsShareText(recipe, {
    servings: activeServings,
    includeComments,
    includeImportLink: true,
  });

  const canNativeShare = canUseNativeShare();

  const copyToClipboard = async (text: string, target: 'link' | 'text', successMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      onNotify(successMsg);
      setTimeout(() => setCopiedTarget((curr) => (curr === target ? null : curr)), 2200);
    } catch {
      onNotify('Kopieren fehlgeschlagen – bitte manuell aus der Vorschau markieren.');
    }
  };

  const handleSharePdf = async () => {
    setPdfActionLoading('share');
    try {
      const res = await shareRecipeAsPdf(recipe, {
        servings: activeServings,
        includeImage: true,
        includeComments,
        fitOnePage: true,
      });
      onNotify(
        res.mode === 'shared'
          ? `1-Seiten-PDF „${res.filename}“ zum Teilen geöffnet!`
          : `1-Seiten-PDF „${res.filename}“ heruntergeladen!`
      );
    } catch {
      onNotify('PDF konnte nicht erstellt werden.');
    } finally {
      setPdfActionLoading(null);
    }
  };

  const handleSavePdf = async () => {
    setPdfActionLoading('save');
    try {
      const res = await exportRecipeToPdf(recipe, {
        servings: activeServings,
        includeImage: true,
        includeComments,
        fitOnePage: true,
      });
      onNotify(
        res.savedPath
          ? `PDF gespeichert unter ${res.savedPath}`
          : `1-Seiten-PDF „${res.filename}“ bereitgestellt!`
      );
    } catch {
      onNotify('PDF konnte nicht gespeichert werden.');
    } finally {
      setPdfActionLoading(null);
    }
  };

  const handleNativeShare = async () => {
    try {
      await shareTextNative({
        title: recipe.title,
        text: shareTextPlain,
        url: shareUrl,
      });
    } catch {
      // User dismissed native share sheet
    }
  };

  const handleWhatsAppShare = () => {
    const waText = encodeURIComponent(shareTextPlain);
    window.open(`https://wa.me/?text=${waText}`, '_blank', 'noopener,noreferrer');
  };

  const handleDownloadJson = async () => {
    try {
      const filename = await downloadRecipeAsJsonFile(recipe, includeComments);
      onNotify(`Rezept-Datei „${filename}“ bereitgestellt (inkl. Foto).`);
    } catch {
      onNotify('Rezept-Datei konnte nicht erstellt werden.');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-sheet"
        style={{ maxWidth: 520 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Rezept teilen"
      >
        <div className="modal-header">
          <h2 className="modal-title">Rezept teilen &amp; als PDF</h2>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div>
            <strong style={{ fontSize: '1.02rem' }}>{recipe.title}</strong>
            <p className="settings-desc" style={{ marginTop: 2 }}>
              Teile dieses Rezept als anschauliches <strong>1-Seiten-PDF</strong> (mit Foto &amp;
              Zutaten), als Direkt-Import-Link für Kochbuch oder als Chat-Text.
            </p>
          </div>

          {recipe.comments.length > 0 && (
            <label className="toggle-label">
              <input
                type="checkbox"
                id="checkbox-share-comments"
                checked={includeComments}
                onChange={(e) => setIncludeComments(e.target.checked)}
              />
              Eigene Kommentare &amp; Notizen einschließen ({recipe.comments.length})
            </label>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            {/* Prominent 1-Page PDF Share & Save */}
            <button
              type="button"
              className="btn btn-primary"
              id="btn-share-as-pdf"
              disabled={pdfActionLoading !== null}
              onClick={handleSharePdf}
            >
              {pdfActionLoading === 'share' ? (
                <>
                  <Loader2 size={16} className="spin" />
                  1-Seiten-PDF wird erstellt…
                </>
              ) : (
                <>
                  <FileDown size={16} />
                  Als 1-Seiten-PDF teilen (WhatsApp, Mail, Drucken…)
                </>
              )}
            </button>

            <button
              type="button"
              className="btn btn-sage"
              id="btn-save-as-pdf"
              disabled={pdfActionLoading !== null}
              onClick={handleSavePdf}
            >
              {pdfActionLoading === 'save' ? (
                <>
                  <Loader2 size={16} className="spin" />
                  PDF wird gespeichert…
                </>
              ) : (
                <>
                  <Download size={16} />
                  Als 1-Seiten-PDF auf dem Handy speichern
                </>
              )}
            </button>

            {canNativeShare && (
              <button
                type="button"
                className="btn btn-secondary"
                id="btn-share-native"
                onClick={handleNativeShare}
              >
                <Share2 size={16} />
                Als Text &amp; Link teilen (WhatsApp, Signal, Mail…)
              </button>
            )}

            <button
              type="button"
              className="btn btn-secondary"
              id="btn-share-copy-link"
              onClick={() =>
                copyToClipboard(
                  shareUrl,
                  'link',
                  'Import-Link kopiert! Empfänger können das Rezept mit 1 Klick übernehmen.'
                )
              }
            >
              {copiedTarget === 'link' ? <Check size={16} /> : <Link2 size={16} />}
              {copiedTarget === 'link'
                ? 'Import-Link kopiert!'
                : 'Direkt-Import-Link für Kochbuch kopieren'}
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              id="btn-share-copy-text"
              onClick={() =>
                copyToClipboard(
                  shareTextWithLink,
                  'text',
                  'Formatiertes Rezept für WhatsApp/Chat kopiert!'
                )
              }
            >
              {copiedTarget === 'text' ? <Check size={16} /> : <FileText size={16} />}
              {copiedTarget === 'text'
                ? 'Rezept-Text kopiert!'
                : 'Als formatierten Chat-Text kopieren'}
            </button>

            <div className="form-grid-2">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                id="btn-share-whatsapp"
                onClick={handleWhatsAppShare}
              >
                <MessageCircle size={15} />
                In WhatsApp öffnen
              </button>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                id="btn-share-json-file"
                onClick={handleDownloadJson}
              >
                <Download size={15} />
                Datei (.json) inkl. Foto
              </button>
            </div>
          </div>

          <details className="details-guide">
            <summary>Vorschau des geteilten Rezept-Texts</summary>
            <pre
              style={{
                margin: '10px 0 0',
                whiteSpace: 'pre-wrap',
                fontFamily: 'inherit',
                fontSize: '0.82rem',
                lineHeight: 1.5,
                maxHeight: 200,
                overflowY: 'auto',
              }}
            >
              {shareTextPlain}
            </pre>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() =>
                  copyToClipboard(shareTextPlain, 'text', 'Rezept-Text (ohne Link) kopiert!')
                }
              >
                <Copy size={13} /> Nur Text kopieren
              </button>
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
