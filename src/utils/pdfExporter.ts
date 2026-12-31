import { jsPDF } from 'jspdf';
import type { Recipe } from '../types/recipe';
import { saveOrSharePdfBase64 } from './nativeFiles';
import { scaleAmount } from './recipeParser';

export interface PdfExportOptions {
  servings?: number;
  includeImage?: boolean;
  includeComments?: boolean;
}

const COLORS = {
  terracotta: [200, 85, 61] as [number, number, number],
  sage: [61, 122, 90] as [number, number, number],
  ink: [31, 26, 22] as [number, number, number],
  muted: [110, 98, 89] as [number, number, number],
  border: [228, 220, 210] as [number, number, number],
  tint: [250, 247, 242] as [number, number, number],
};

async function loadImageAsJpegDataUrl(url: string): Promise<{ dataUrl: string; width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const maxW = 1000;
        const ratio = img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
        const w = Math.round(img.naturalWidth * ratio);
        const h = Math.round(img.naturalHeight * ratio);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve({ dataUrl: canvas.toDataURL('image/jpeg', 0.85), width: w, height: h });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function sanitizeFilename(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'rezept'
  );
}

async function renderRecipeToDoc(
  doc: jsPDF,
  recipe: Recipe,
  options: PdfExportOptions,
  isFirstPage: boolean
): Promise<void> {
  if (!isFirstPage) {
    doc.addPage();
  }

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 18;
  const contentWidth = pageWidth - margin * 2;
  let y = 18;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 18) {
      doc.addPage();
      y = 18;
    }
  };

  // Top terracotta accent bar
  doc.setFillColor(...COLORS.terracotta);
  doc.rect(margin, y, contentWidth, 1.5, 'F');
  y += 7;

  // Category & Mode line
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...COLORS.terracotta);
  const metaHeader = `${recipe.cluster.toUpperCase()}  ·  ${recipe.mode === 'backen' ? 'BACKEN' : 'KOCHEN'}`;
  doc.text(metaHeader, margin, y);
  y += 7;

  // Recipe Title
  doc.setFont('times', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(...COLORS.ink);
  const titleLines = doc.splitTextToSize(recipe.title, contentWidth) as string[];
  doc.text(titleLines, margin, y);
  y += titleLines.length * 8.5 + 1;

  // Subtitle
  if (recipe.subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.setTextColor(...COLORS.muted);
    const subLines = doc.splitTextToSize(recipe.subtitle, contentWidth) as string[];
    doc.text(subLines, margin, y);
    y += subLines.length * 5 + 4;
  }

  // Metadata Box
  const activeServings = options.servings || recipe.servings || 4;
  const totalMin = (recipe.prepMinutes || 0) + (recipe.cookMinutes || 0);
  const metaItems = [
    `Portionen: ${activeServings}`,
    `Gesamtzeit: ${totalMin > 0 ? `${totalMin} Min.` : '—'}`,
    `Schwierigkeit: ${recipe.difficulty}`,
    recipe.tags.length > 0 ? `Tags: ${recipe.tags.slice(0, 4).join(', ')}` : '',
  ].filter(Boolean);

  doc.setFillColor(...COLORS.tint);
  doc.setDrawColor(...COLORS.border);
  doc.roundedRect(margin, y, contentWidth, 11, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(...COLORS.ink);
  doc.text(metaItems.join('   |   '), margin + 4, y + 7);
  y += 16;

  // Optional Hero Photo
  if (options.includeImage !== false && recipe.imageUrl) {
    const imgData = await loadImageAsJpegDataUrl(recipe.imageUrl);
    if (imgData) {
      const targetW = Math.min(contentWidth, 120);
      const targetH = Math.min(68, (imgData.height / imgData.width) * targetW);
      ensureSpace(targetH + 8);
      doc.addImage(imgData.dataUrl, 'JPEG', margin, y, targetW, targetH);
      y += targetH + 8;
    }
  }

  // Ingredients Heading
  ensureSpace(16);
  doc.setFont('times', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...COLORS.ink);
  doc.text(`Zutaten (${activeServings} Portionen)`, margin, y);
  y += 2.5;
  doc.setDrawColor(...COLORS.border);
  doc.line(margin, y, margin + contentWidth, y);
  y += 6;

  const scaleFactor = recipe.servings > 0 ? activeServings / recipe.servings : 1;
  doc.setFontSize(10);

  for (const ing of recipe.ingredients) {
    if (!ing.name.trim()) continue;
    const qty = [scaleAmount(ing.amount, scaleFactor), ing.unit].filter(Boolean).join(' ') || '—';
    const fullName = ing.note ? `${ing.name} (${ing.note})` : ing.name;
    const nameLines = doc.splitTextToSize(fullName, contentWidth - 34) as string[];
    const rowHeight = Math.max(6, nameLines.length * 4.8 + 1.5);
    ensureSpace(rowHeight + 2);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...COLORS.ink);
    doc.text(qty, margin + 2, y);

    doc.setFont('helvetica', 'normal');
    doc.text(nameLines, margin + 32, y);
    y += rowHeight;
  }

  y += 5;

  // Preparation Steps
  ensureSpace(16);
  doc.setFont('times', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...COLORS.ink);
  doc.text('Zubereitung', margin, y);
  y += 2.5;
  doc.setDrawColor(...COLORS.border);
  doc.line(margin, y, margin + contentWidth, y);
  y += 6.5;

  doc.setFontSize(10);
  recipe.steps.forEach((step, idx) => {
    if (!step.trim()) return;
    const lines = doc.splitTextToSize(step, contentWidth - 11) as string[];
    const blockH = lines.length * 5 + 4;
    ensureSpace(blockH + 2);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...COLORS.terracotta);
    doc.text(`${idx + 1}.`, margin + 1, y);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...COLORS.ink);
    doc.text(lines, margin + 10, y);
    y += blockH;
  });

  // Optional Comments
  if (options.includeComments !== false && recipe.comments.length > 0) {
    y += 4;
    ensureSpace(18);
    doc.setFont('times', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(...COLORS.sage);
    doc.text('Eigene Kommentare & Notizen', margin, y);
    y += 2.5;
    doc.setDrawColor(...COLORS.border);
    doc.line(margin, y, margin + contentWidth, y);
    y += 6;

    for (const cmt of recipe.comments) {
      const cmtLines = doc.splitTextToSize(cmt.text, contentWidth - 6) as string[];
      const blockH = cmtLines.length * 4.8 + 8;
      ensureSpace(blockH + 2);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...COLORS.muted);
      const dateStr = new Date(cmt.createdAt).toLocaleDateString('de-DE');
      doc.text(`${cmt.author} · ${cmt.tag.toUpperCase()} · ${dateStr}`, margin + 2, y);
      y += 4.5;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.8);
      doc.setTextColor(...COLORS.ink);
      doc.text(cmtLines, margin + 2, y);
      y += cmtLines.length * 4.8 + 4;
    }
  }

  // Footer with source
  const footerY = pageHeight - 10;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.muted);
  const sourceInfo = recipe.sourceUrl
    ? `Quelle: ${recipe.sourceUrl}`
    : `Quelle: ${recipe.sourceLabel || 'Kochbuch'}`;
  doc.text(sourceInfo.slice(0, 95), margin, footerY);
  doc.text('Kochbuch', pageWidth - margin, footerY, { align: 'right' });
}

function docToRawBase64(doc: jsPDF): string {
  const dataUri = doc.output('datauristring');
  const idx = dataUri.indexOf(',');
  return idx >= 0 ? dataUri.slice(idx + 1) : dataUri;
}

/**
 * Downloads (Web) or opens native Android Print/Save/Share sheet (APK) for a single recipe PDF.
 */
export async function exportRecipeToPdf(
  recipe: Recipe,
  options: PdfExportOptions = {}
): Promise<string> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  await renderRecipeToDoc(doc, recipe, options, true);
  const filename = `${sanitizeFilename(recipe.title)}.pdf`;
  await saveOrSharePdfBase64(filename, docToRawBase64(doc), recipe.title);
  return filename;
}

/**
 * Downloads (Web) or opens native Android Share/Print sheet (APK) for the entire cookbook PDF.
 */
export async function exportCookbookToPdf(
  recipes: Recipe[],
  options: Omit<PdfExportOptions, 'servings'> = {}
): Promise<string> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 20;

  // Cover & Table of Contents
  doc.setFillColor(...COLORS.tint);
  doc.rect(0, 0, pageWidth, 297, 'F');

  doc.setFillColor(...COLORS.terracotta);
  doc.rect(margin, 26, pageWidth - margin * 2, 2, 'F');

  doc.setFont('times', 'bold');
  doc.setFontSize(30);
  doc.setTextColor(...COLORS.ink);
  doc.text('Mein Kochbuch', margin, 44);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(...COLORS.muted);
  doc.text(
    `${recipes.length} Rezepte  ·  Stand ${new Date().toLocaleDateString('de-DE')}`,
    margin,
    53
  );

  let y = 70;
  doc.setFont('times', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...COLORS.ink);
  doc.text('Inhaltsverzeichnis', margin, y);
  y += 8;

  const grouped = new Map<string, Recipe[]>();
  for (const r of recipes) {
    const arr = grouped.get(r.cluster) || [];
    arr.push(r);
    grouped.set(r.cluster, arr);
  }

  for (const [cluster, items] of grouped.entries()) {
    if (y > 270) {
      doc.addPage();
      y = 24;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...COLORS.terracotta);
    doc.text(cluster.toUpperCase(), margin, y);
    y += 5.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...COLORS.ink);
    for (const item of items) {
      if (y > 278) {
        doc.addPage();
        y = 24;
      }
      doc.text(`•  ${item.title}`, margin + 4, y);
      y += 5.5;
    }
    y += 3;
  }

  // Render each recipe on its own page(s)
  for (const recipe of recipes) {
    await renderRecipeToDoc(
      doc,
      recipe,
      {
        servings: recipe.servings,
        includeImage: options.includeImage ?? true,
        includeComments: options.includeComments ?? true,
      },
      false
    );
  }

  const filename = `kochbuch-${new Date().toISOString().slice(0, 10)}.pdf`;
  await saveOrSharePdfBase64(filename, docToRawBase64(doc), 'Mein Kochbuch');
  return filename;
}
