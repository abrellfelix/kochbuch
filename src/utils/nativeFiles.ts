import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/**
 * Saves a base64 binary file (e.g. PDF) on native Android via Cache + Android Share/Print sheet,
 * or triggers a standard browser download on Web.
 */
export async function saveOrSharePdfBase64(
  filename: string,
  base64Data: string,
  title: string
): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const written = await Filesystem.writeFile({
      path: filename,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({
      title,
      text: `${title} (PDF aus Kochbuch)`,
      files: [written.uri],
      dialogTitle: 'PDF drucken, speichern oder teilen',
    });
    return;
  }

  // Standard Web download fallback
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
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
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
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
