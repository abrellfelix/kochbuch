import { jsPDF } from 'jspdf';
import type { Recipe } from '../types/recipe';
import {
  saveOrSharePdfBase64,
  savePdfToDeviceBase64,
  sharePdfBase64,
} from './nativeFiles';
import { groupIngredients, scaleAmount } from './recipeParser';

export interface PdfExportOptions {
  servings?: number;
  includeImage?: boolean;
  includeComments?: boolean;
  fitOnePage?: boolean;
}

const COLORS = {
  terracotta: [200, 85, 61] as [number, number, number],
  terracottaSoft: [252, 240, 236] as [number, number, number],
  sage: [61, 122, 90] as [number, number, number],
  sageSoft: [236, 245, 240] as [number, number, number],
  ink: [31, 26, 22] as [number, number, number],
  muted: [110, 98, 89] as [number, number, number],
  border: [228, 220, 210] as [number, number, number],
  tint: [250, 247, 242] as [number, number, number],
  white: [255, 255, 255] as [number, number, number],
};

async function loadImageAsJpegDataUrl(
  url: string
): Promise<{ dataUrl: string; width: number; height: number } | null> {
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
        resolve({ dataUrl: canvas.toDataURL('image/jpeg', 0.86), width: w, height: h });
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

/**
 * Renders a single recipe in a magazine-style 2-column A4 cookbook card layout:
 * - Top header banner: Title, subtitle, metadata pills on the left + crisp framed photo on the right
 * - Main 2-column body: Soft tinted Ingredients card on the left (36%), numbered Preparation steps on the right (60%)
 * - Adaptive font scaling so almost every recipe fits cleanly and legibly onto ONE single A4 page!
 */
async function renderRecipeToDoc(
  doc: jsPDF,
  recipe: Recipe,
  options: PdfExportOptions,
  isFirstPage: boolean
): Promise<void> {
  if (!isFirstPage) {
    doc.addPage();
  }

  const pageWidth = doc.internal.pageSize.getWidth(); // 210 mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297 mm
  const margin = 14;
  const contentWidth = pageWidth - margin * 2; // 182 mm
  const footerLimitY = pageHeight - 16;

  const activeServings = options.servings || recipe.servings || 4;
  const scaleFactor = recipe.servings > 0 ? activeServings / recipe.servings : 1;
  const totalMin = (recipe.prepMinutes || 0) + (recipe.cookMinutes || 0);
  const fitOnePage = options.fitOnePage !== false;

  const validIngredients = recipe.ingredients.filter((i) => i.name.trim().length > 0);
  const validSteps = recipe.steps.filter((s) => s.trim().length > 0);
  const visibleComments = options.includeComments !== false ? recipe.comments : [];

  // Load cover image if enabled
  const imgData =
    options.includeImage !== false && recipe.imageUrl
      ? await loadImageAsJpegDataUrl(recipe.imageUrl)
      : null;

  // Pick adaptive typography density so standard & detailed recipes fit beautifully on 1 A4 page
  const totalStepChars = validSteps.reduce((acc, s) => acc + s.length, 0);
  const totalCommentChars = visibleComments.reduce((acc, c) => acc + c.text.length, 0);
  const contentWeight =
    validIngredients.length * 42 + totalStepChars + totalCommentChars * 0.85;

  let density: 'normal' | 'compact' | 'tight' = 'normal';
  if (fitOnePage) {
    if (contentWeight > 1950 || validIngredients.length > 16 || validSteps.length > 9) {
      density = 'tight';
    } else if (contentWeight > 1250 || validIngredients.length > 12 || validSteps.length > 6) {
      density = 'compact';
    }
  }

  const bodyFontSize = density === 'tight' ? 8.3 : density === 'compact' ? 9.1 : 9.8;
  const lineH = density === 'tight' ? 3.8 : density === 'compact' ? 4.3 : 4.7;
  const ingGap = density === 'tight' ? 1.4 : density === 'compact' ? 2.0 : 2.5;
  const stepGap = density === 'tight' ? 2.4 : density === 'compact' ? 3.2 : 4.0;
  const photoBoxH = density === 'tight' ? 44 : density === 'compact' ? 48 : 53;

  // --- 1. TOP EDITORIAL HEADER BAND ---
  let y = margin;
  const hasPhoto = !!imgData;
  const photoW = hasPhoto ? 68 : 0;
  const headerGap = hasPhoto ? 7 : 0;
  const headerTextW = contentWidth - photoW - headerGap;

  // Accent bar across top
  doc.setFillColor(...COLORS.terracotta);
  doc.rect(margin, y, contentWidth, 1.8, 'F');
  y += 5.5;

  const headerTopY = y;

  // Category & Mode kicker text (baseline aligned cleanly with top of photo)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...COLORS.terracotta);
  const metaHeader = `${recipe.cluster.toUpperCase()}  ·  ${recipe.mode === 'backen' ? 'BACKEN' : 'KOCHEN'}`;
  const kickerBaselineY = headerTopY + 2.4;
  doc.text(metaHeader, margin, kickerBaselineY);

  // Title (shrinks smoothly if long; baseline offset accounts for cap height so it never touches the kicker)
  const titleFontSize = recipe.title.length > 42 ? 17 : recipe.title.length > 28 ? 19.5 : 22;
  const titleCapHeightMm = titleFontSize * 0.255;
  const titleLineStepMm = titleFontSize * 0.405;
  const titleBaselineY = kickerBaselineY + 3.8 + titleCapHeightMm;

  doc.setFont('times', 'bold');
  doc.setFontSize(titleFontSize);
  doc.setTextColor(...COLORS.ink);
  const titleLines = doc.splitTextToSize(recipe.title, headerTextW) as string[];
  doc.text(titleLines, margin, titleBaselineY);

  const lastTitleBaselineY = titleBaselineY + (titleLines.length - 1) * titleLineStepMm;
  y = lastTitleBaselineY + 6.8;

  // Subtitle
  if (recipe.subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(...COLORS.muted);
    const subLines = (doc.splitTextToSize(recipe.subtitle, headerTextW) as string[]).slice(0, 3);
    doc.text(subLines, margin, y);
    const lastSubBaselineY = y + (subLines.length - 1) * 4.0;
    y = lastSubBaselineY + 7.2;
  } else {
    y = lastTitleBaselineY + 8.2;
  }

  // Metadata strip (Portionen · Zeit · Schwierigkeit)
  const metaBadges = [
    `${activeServings} Portionen`,
    totalMin > 0 ? `${totalMin} Min.` : '',
    recipe.difficulty.charAt(0).toUpperCase() + recipe.difficulty.slice(1),
  ].filter(Boolean);

  let pillX = margin;
  const pillY = y;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  for (const badge of metaBadges) {
    const bw = doc.getTextWidth(badge) + 7;
    if (pillX + bw > margin + headerTextW) break;
    doc.setFillColor(...COLORS.tint);
    doc.setDrawColor(...COLORS.border);
    doc.roundedRect(pillX, pillY - 3.6, bw, 6.2, 1.8, 1.8, 'FD');
    doc.setTextColor(...COLORS.ink);
    doc.text(badge, pillX + 3.5, pillY + 0.6);
    pillX += bw + 2.5;
  }
  y = pillY + 2.6 + 4.8;

  // Tags row
  if (recipe.tags.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...COLORS.sage);
    const tagLine = recipe.tags.slice(0, 5).map((t) => `#${t}`).join('   ');
    doc.text(tagLine, margin, y);
    y += 4.2;
  }

  // Draw crisp framed cover photo on the right side of the header
  let headerBottomY = y;
  if (imgData) {
    const imgRatio = imgData.width / imgData.height;
    let drawW = photoW;
    let drawH = drawW / imgRatio;
    if (drawH > photoBoxH) {
      drawH = photoBoxH;
      drawW = drawH * imgRatio;
    }
    const imgX = margin + contentWidth - drawW;
    const imgY = headerTopY;

    // Subtle warm frame around photo
    doc.setFillColor(...COLORS.white);
    doc.setDrawColor(...COLORS.border);
    doc.roundedRect(imgX - 1.2, imgY - 1.2, drawW + 2.4, drawH + 2.4, 2.2, 2.2, 'FD');
    doc.addImage(imgData.dataUrl, 'JPEG', imgX, imgY, drawW, drawH);
    headerBottomY = Math.max(headerBottomY, imgY + drawH + 2);
  }

  // Divider below header
  const bodyTopY = headerBottomY + 4;
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.3);
  doc.line(margin, bodyTopY - 2, margin + contentWidth, bodyTopY - 2);

  // --- 2. TWO-COLUMN MAIN BODY (Ingredients Left | Steps + Notes Right) ---
  const colGap = 7;
  const leftColW = 63; // ~35% width for Ingredients card
  const rightColX = margin + leftColW + colGap;
  const rightColW = contentWidth - leftColW - colGap; // 112 mm

  // Measure left column height first so we can draw a clean warm background card behind ingredients
  const leftPad = 4;
  const ingQtyW = 19;
  const ingTextW = leftColW - leftPad * 2 - ingQtyW - 2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(bodyFontSize);
  let measuredIngH = 12; // Heading + divider
  type PdfIngRow =
    | { type: 'group'; title: string; h: number }
    | { type: 'item'; qty: string; lines: string[]; h: number };

  const ingSections = groupIngredients(validIngredients);
  const hasIngGroups = ingSections.some((s) => s.group.length > 0);
  const preparedIngRows: PdfIngRow[] = [];

  ingSections.forEach((sec, secIdx) => {
    if (hasIngGroups) {
      const title = sec.group || (secIdx === 0 ? 'Allgemein' : 'Weitere Zutaten');
      const h = (secIdx > 0 ? 2.4 : 0.4) + 4.4;
      measuredIngH += h;
      preparedIngRows.push({ type: 'group', title, h });
    }
    for (const ing of sec.items) {
      const qty = [scaleAmount(ing.amount, scaleFactor), ing.unit].filter(Boolean).join(' ') || '·';
      const label = ing.note ? `${ing.name} (${ing.note})` : ing.name;
      const lines = doc.splitTextToSize(label, ingTextW) as string[];
      const h = Math.max(lineH, lines.length * lineH) + ingGap;
      measuredIngH += h;
      preparedIngRows.push({ type: 'item', qty, lines, h });
    }
  });
  measuredIngH += 4;

  const maxLeftCardH = footerLimitY - bodyTopY;
  const cardH = Math.min(measuredIngH, maxLeftCardH);

  // Draw warm tinted card for Ingredients column
  doc.setFillColor(...COLORS.tint);
  doc.setDrawColor(...COLORS.border);
  doc.roundedRect(margin, bodyTopY, leftColW, cardH, 2.5, 2.5, 'FD');

  let leftY = bodyTopY + 6.5;
  doc.setFont('times', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(...COLORS.ink);
  doc.text('Zutaten', margin + leftPad, leftY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.muted);
  doc.text(`${activeServings} Port.`, margin + leftColW - leftPad, leftY, { align: 'right' });

  leftY += 2.2;
  doc.setDrawColor(...COLORS.border);
  doc.line(margin + leftPad, leftY, margin + leftColW - leftPad, leftY);
  leftY += 5;

  const overflowIngs: PdfIngRow[] = [];
  for (let i = 0; i < preparedIngRows.length; i++) {
    const row = preparedIngRows[i];
    if (leftY + row.h > footerLimitY - 2) {
      overflowIngs.push(...preparedIngRows.slice(i));
      break;
    }
    if (row.type === 'group') {
      if (i > 0) leftY += 2.4;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(Math.max(7.2, bodyFontSize - 0.8));
      doc.setTextColor(...COLORS.terracotta);
      doc.text(row.title.toUpperCase(), margin + leftPad, leftY);
      leftY += 4.4;
      continue;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(bodyFontSize - 0.3);
    doc.setTextColor(...COLORS.terracotta);
    doc.text(row.qty, margin + leftPad, leftY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(bodyFontSize);
    doc.setTextColor(...COLORS.ink);
    doc.text(row.lines, margin + leftPad + ingQtyW + 1, leftY);
    leftY += row.h;
  }

  // Right Column: Preparation Steps
  let rightY = bodyTopY + 6.5;
  doc.setFont('times', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(...COLORS.ink);
  doc.text('Zubereitung', rightColX, rightY);
  rightY += 2.2;
  doc.setDrawColor(...COLORS.border);
  doc.line(rightColX, rightY, rightColX + rightColW, rightY);
  rightY += 5.5;

  const stepNumColW = 7.5;
  const stepTextW = rightColW - stepNumColW;
  const overflowSteps: Array<{ idx: number; lines: string[] }> = [];

  validSteps.forEach((step, idx) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(bodyFontSize);
    const lines = doc.splitTextToSize(step, stepTextW) as string[];
    const blockH = lines.length * lineH + stepGap;

    if (rightY + blockH > footerLimitY - 2) {
      overflowSteps.push({ idx, lines });
      return;
    }

    // Small terracotta step badge circle
    doc.setFillColor(...COLORS.terracottaSoft);
    doc.circle(rightColX + 2.6, rightY - 1.1, 2.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...COLORS.terracotta);
    doc.text(String(idx + 1), rightColX + 2.6, rightY + 0.1, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(bodyFontSize);
    doc.setTextColor(...COLORS.ink);
    doc.text(lines, rightColX + stepNumColW, rightY);
    rightY += blockH;
  });

  // Optional Comments Box — place cleanly below whichever column still has space on Page 1!
  const overflowComments: typeof visibleComments = [];
  if (visibleComments.length > 0 && overflowSteps.length === 0) {
    const canFitRight = rightY + 18 < footerLimitY;
    const canFitLeft = !canFitRight && leftY + 20 < footerLimitY && overflowIngs.length === 0;

    if (canFitRight || canFitLeft) {
      const boxX = canFitRight ? rightColX : margin;
      const boxW = canFitRight ? rightColW : leftColW;
      let cY = (canFitRight ? rightY : Math.max(leftY + 4, bodyTopY + cardH + 5)) + 2;

      doc.setFont('times', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...COLORS.sage);
      doc.text('Tipps & Notizen', boxX, cY);
      cY += 4.5;

      for (const cmt of visibleComments) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(bodyFontSize - 0.5);
        const cLines = doc.splitTextToSize(`${cmt.author}: ${cmt.text}`, boxW - 4) as string[];
        const cH = cLines.length * (lineH - 0.3) + 3.5;
        if (cY + cH > footerLimitY - 1) {
          overflowComments.push(cmt);
          continue;
        }
        doc.setFillColor(...COLORS.sageSoft);
        doc.roundedRect(boxX, cY - 3.2, boxW, cH + 0.5, 1.8, 1.8, 'F');
        doc.setTextColor(...COLORS.ink);
        doc.text(cLines, boxX + 2.5, cY);
        cY += cH + 2;
      }
    } else {
      overflowComments.push(...visibleComments);
    }
  } else if (visibleComments.length > 0) {
    overflowComments.push(...visibleComments);
  }

  // Draw clean footer on Page 1
  drawFooter(doc, recipe, margin, pageWidth, pageHeight);

  // --- 3. GRACEFUL PAGE 2 ONLY IF RECIPE IS GENUINELY VERY LONG ---
  if (overflowIngs.length > 0 || overflowSteps.length > 0 || overflowComments.length > 0) {
    doc.addPage();
    let y2 = margin + 4;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...COLORS.muted);
    doc.text(`${recipe.title} (Fortsetzung)`, margin, y2);
    y2 += 6;
    doc.setDrawColor(...COLORS.border);
    doc.line(margin, y2 - 2, margin + contentWidth, y2 - 2);

    const ensurePage2 = (needed: number) => {
      if (y2 + needed > footerLimitY) {
        drawFooter(doc, recipe, margin, pageWidth, pageHeight);
        doc.addPage();
        y2 = margin + 6;
      }
    };

    if (overflowIngs.length > 0) {
      doc.setFont('times', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(...COLORS.ink);
      doc.text('Weitere Zutaten', margin, y2);
      y2 += 6;
      for (let i = 0; i < overflowIngs.length; i++) {
        const row = overflowIngs[i];
        ensurePage2(row.h + 2);
        if (row.type === 'group') {
          if (i > 0) y2 += 2.2;
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(Math.max(7.6, bodyFontSize - 0.6));
          doc.setTextColor(...COLORS.terracotta);
          doc.text(row.title.toUpperCase(), margin + 2, y2);
          y2 += 4.6;
          continue;
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(bodyFontSize);
        doc.setTextColor(...COLORS.terracotta);
        doc.text(row.qty, margin + 2, y2);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...COLORS.ink);
        doc.text(row.lines, margin + 26, y2);
        y2 += row.h;
      }
      y2 += 4;
    }

    if (overflowSteps.length > 0) {
      ensurePage2(12);
      doc.setFont('times', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(...COLORS.ink);
      doc.text('Zubereitung (Fortsetzung)', margin, y2);
      y2 += 6;
      for (const st of overflowSteps) {
        const lines = doc.splitTextToSize(st.lines.join(' '), contentWidth - 10) as string[];
        const blockH = lines.length * lineH + stepGap;
        ensurePage2(blockH + 2);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(bodyFontSize);
        doc.setTextColor(...COLORS.terracotta);
        doc.text(`${st.idx + 1}.`, margin + 1, y2);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...COLORS.ink);
        doc.text(lines, margin + 9, y2);
        y2 += blockH;
      }
      y2 += 4;
    }

    if (overflowComments.length > 0) {
      ensurePage2(14);
      doc.setFont('times', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(...COLORS.sage);
      doc.text('Tipps & Notizen', margin, y2);
      y2 += 6;
      for (const cmt of overflowComments) {
        const cLines = doc.splitTextToSize(`${cmt.author}: ${cmt.text}`, contentWidth - 6) as string[];
        const cH = cLines.length * lineH + 4;
        ensurePage2(cH + 2);
        doc.setFillColor(...COLORS.sageSoft);
        doc.roundedRect(margin, y2 - 3.5, contentWidth, cH, 1.8, 1.8, 'F');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(bodyFontSize);
        doc.setTextColor(...COLORS.ink);
        doc.text(cLines, margin + 3, y2);
        y2 += cH + 2.5;
      }
    }

    drawFooter(doc, recipe, margin, pageWidth, pageHeight);
  }
}

function drawFooter(
  doc: jsPDF,
  recipe: Recipe,
  margin: number,
  pageWidth: number,
  pageHeight: number
): void {
  const footerY = pageHeight - 8;
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.2);
  doc.line(margin, footerY - 3.5, pageWidth - margin, footerY - 3.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...COLORS.muted);
  const sourceInfo = recipe.sourceUrl
    ? `Quelle: ${recipe.sourceUrl}`
    : `Quelle: ${recipe.sourceLabel || 'Kochbuch'}`;
  doc.text(sourceInfo.slice(0, 92), margin, footerY);
  doc.text(
    `Kochbuch · ${new Date().toLocaleDateString('de-DE')}`,
    pageWidth - margin,
    footerY,
    { align: 'right' }
  );
}

function docToRawBase64(doc: jsPDF): string {
  const dataUri = doc.output('datauristring');
  const idx = dataUri.indexOf(',');
  return idx >= 0 ? dataUri.slice(idx + 1) : dataUri;
}

async function buildSingleRecipePdf(
  recipe: Recipe,
  options: PdfExportOptions = {}
): Promise<{ filename: string; base64: string }> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  await renderRecipeToDoc(doc, recipe, options, true);
  return {
    filename: `${sanitizeFilename(recipe.title)}.pdf`,
    base64: docToRawBase64(doc),
  };
}

/**
 * Saves a single recipe as a clean 1-page A4 PDF directly onto the device (Dokumente/Kochbuch on Android, Downloads on Web).
 */
export async function exportRecipeToPdf(
  recipe: Recipe,
  options: PdfExportOptions = {}
): Promise<{ filename: string; savedPath?: string; usedShareSheet: boolean }> {
  const { filename, base64 } = await buildSingleRecipePdf(recipe, options);
  const result = await savePdfToDeviceBase64(filename, base64, recipe.title);
  return { filename, ...result };
}

/**
 * Shares a single recipe as a clean 1-page A4 PDF via Android Share Sheet (WhatsApp, E-Mail, Drive, Print) or Web Share.
 */
export async function shareRecipeAsPdf(
  recipe: Recipe,
  options: PdfExportOptions = {}
): Promise<{ filename: string; mode: 'shared' | 'downloaded' }> {
  const { filename, base64 } = await buildSingleRecipePdf(recipe, options);
  const mode = await sharePdfBase64(filename, base64, recipe.title);
  return { filename, mode };
}

/**
 * Exports the entire cookbook as a multi-page A4 PDF with cover, table of contents, and 1-page layout per recipe.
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

  for (const recipe of recipes) {
    await renderRecipeToDoc(
      doc,
      recipe,
      {
        servings: recipe.servings,
        includeImage: options.includeImage ?? true,
        includeComments: options.includeComments ?? true,
        fitOnePage: true,
      },
      false
    );
  }

  const filename = `kochbuch-${new Date().toISOString().slice(0, 10)}.pdf`;
  await saveOrSharePdfBase64(filename, docToRawBase64(doc), 'Mein Kochbuch');
  return filename;
}
