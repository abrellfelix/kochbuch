import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

function base64ToBlob(base64Data: string, mimeType: string): Blob {
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function triggerWebBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Shares a generated PDF file via Android's native Share sheet (WhatsApp, E-Mail, Drive, Print)
 * or Web Share API (with automatic download fallback on browsers that don't support file sharing).
 */
export async function sharePdfBase64(
  filename: string,
  base64Data: string,
  title: string
): Promise<'shared' | 'downloaded'> {
  if (Capacitor.isNativePlatform()) {
    const written = await Filesystem.writeFile({
      path: filename,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({
      title,
      text: `${title} – Rezept als PDF aus Kochbuch`,
      files: [written.uri],
      dialogTitle: 'Rezept-PDF teilen oder drucken',
    });
    return 'shared';
  }

  const blob = base64ToBlob(base64Data, 'application/pdf');
  const file = new File([blob], filename, { type: 'application/pdf' });
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.canShare === 'function' &&
    typeof navigator.share === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        title,
        text: `${title} – Rezept als PDF`,
        files: [file],
      });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'shared';
      }
    }
  }

  triggerWebBlobDownload(blob, filename);
  return 'downloaded';
}

/**
 * Saves a PDF directly onto the user's device:
 * - On native Android APK: writes into Dokumente/Kochbuch/<filename> (falls back to Share/Save sheet if blocked).
 * - On Web: downloads the PDF directly into Downloads.
 */
export async function savePdfToDeviceBase64(
  filename: string,
  base64Data: string,
  title: string
): Promise<{ savedPath?: string; usedShareSheet: boolean }> {
  if (Capacitor.isNativePlatform()) {
    try {
      const targetPath = `Kochbuch/${filename}`;
      await Filesystem.writeFile({
        path: targetPath,
        data: base64Data,
        directory: Directory.Documents,
        recursive: true,
      });
      return { savedPath: `Dokumente/Kochbuch/${filename}`, usedShareSheet: false };
    } catch {
      // Fallback to native Android Share/Save sheet if scoped storage blocks Documents
      await sharePdfBase64(filename, base64Data, title);
      return { usedShareSheet: true };
    }
  }

  const blob = base64ToBlob(base64Data, 'application/pdf');
  triggerWebBlobDownload(blob, filename);
  return { savedPath: filename, usedShareSheet: false };
}

/**
 * Backwards-compatible alias used by full cookbook PDF export.
 */
export async function saveOrSharePdfBase64(
  filename: string,
  base64Data: string,
  title: string
): Promise<void> {
  await sharePdfBase64(filename, base64Data, title);
}

/**
 * Saves or shares a UTF-8 JSON file cleanly on both Android APK and Web browsers.
 */
export async function saveOrShareJsonFile(
  filename: string,
  jsonContent: string,
  title: string
): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const written = await Filesystem.writeFile({
      path: filename,
      data: jsonContent,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    await Share.share({
      title,
      text: `${title} (Kochbuch-Datei)`,
      files: [written.uri],
      dialogTitle: 'Kochbuch-Datei speichern oder teilen',
    });
    return;
  }

  const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
  triggerWebBlobDownload(blob, filename);
}

export function canUseNativeShare(): boolean {
  if (Capacitor.isNativePlatform()) return true;
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

export async function shareTextNative(params: {
  title: string;
  text: string;
  url?: string;
}): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await Share.share({
      title: params.title,
      text: params.text,
      url: params.url,
      dialogTitle: 'Rezept teilen',
    });
    return;
  }
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    await navigator.share({
      title: params.title,
      text: params.text,
      url: params.url,
    });
  }
}
