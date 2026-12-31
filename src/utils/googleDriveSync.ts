import type { Recipe } from '../types/recipe';
import { createExportJson, mergeRecipes, parseImportJson } from './shareCodec';

const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
const DRIVE_SCOPES = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email';

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (resp: GisTokenResponse) => void;
          }) => GisTokenClient;
          revoke: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

let gisLoadPromise: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Nur im Browser verfügbar.'));
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GIS_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('Google Identity Script konnte nicht geladen werden.')));
      return;
    }
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Google-Anmeldung konnte nicht geladen werden (Internetverbindung prüfen).'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export interface DriveSession {
  accessToken: string;
  expiresAt: number;
  email?: string;
}

/**
 * Authenticates the individual user with their OWN Google Account via OAuth 2.0 (drive.file scope).
 * Requires no central backend and never uses any developer account.
 */
export async function connectPersonalGoogleDrive(clientId: string): Promise<DriveSession> {
  const cleanId = clientId.trim();
  if (!cleanId) {
    throw new Error(
      'Bitte gib zuerst deine eigene Google OAuth Client-ID ein (siehe kurze 3-Schritte-Anleitung unten).'
    );
  }

  await loadGoogleIdentityScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google OAuth Client ist im Browser nicht verfügbar.');
  }

  const tokenResp = await new Promise<GisTokenResponse>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: cleanId,
      scope: DRIVE_SCOPES,
      callback: (resp) => {
        if (resp.error) {
          reject(new Error(resp.error_description || `Google-Anmeldung abgebrochen (${resp.error}).`));
        } else {
          resolve(resp);
        }
      },
    });
    client.requestAccessToken({ prompt: 'consent' });
  });

  if (!tokenResp.access_token) {
    throw new Error('Kein Zugriffstoken von Google erhalten.');
  }

  let email: string | undefined;
  try {
    const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenResp.access_token}` },
    });
    if (userRes.ok) {
      const info = (await userRes.json()) as { email?: string };
      email = info.email;
    }
  } catch {
    // Email display is optional
  }

  return {
    accessToken: tokenResp.access_token,
    expiresAt: Date.now() + (tokenResp.expires_in || 3500) * 1000,
    email,
  };
}

export function disconnectPersonalGoogleDrive(accessToken?: string): void {
  if (accessToken && window.google?.accounts?.oauth2) {
    try {
      window.google.accounts.oauth2.revoke(accessToken);
    } catch {
      // ignore
    }
  }
}

async function findDriveFileByName(accessToken: string, fileName: string): Promise<string | null> {
  const safeName = fileName.replace(/'/g, "\\'");
  const q = encodeURIComponent(`name='${safeName}' and trashed=false`);
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('Google-Drive-Sitzung abgelaufen. Bitte kurz neu verbinden.');
    }
    throw new Error(`Google Drive Suche fehlgeschlagen (${res.status}).`);
  }
  const data = (await res.json()) as { files?: Array<{ id: string }> };
  return data.files?.[0]?.id || null;
}

async function downloadDriveJsonFile(accessToken: string, fileId: string): Promise<Recipe[]> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    if (res.status === 404) return [];
    throw new Error(`Konnte Google-Drive-Datei nicht lesen (${res.status}).`);
  }
  const text = await res.text();
  if (!text.trim()) return [];
  return parseImportJson(text);
}

async function uploadDriveJsonFile(
  accessToken: string,
  fileName: string,
  jsonContent: string,
  existingFileId?: string | null
): Promise<string> {
  const boundary = 'kuechenbuch_drive_boundary_v1';
  const metadata = existingFileId
    ? { name: fileName, mimeType: 'application/json' }
    : {
        name: fileName,
        mimeType: 'application/json',
        description: 'Kochbuch Rezeptsammlung (lokale PWA-Synchronisierung)',
      };

  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    jsonContent,
    `--${boundary}--`,
  ].join('\r\n');

  const url = existingFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFileId)}?uploadType=multipart&fields=id`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id';

  const res = await fetch(url, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });

  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('Google-Drive-Sitzung abgelaufen. Bitte erneut verbinden.');
    }
    throw new Error(`Speichern in Google Drive fehlgeschlagen (${res.status}).`);
  }

  const data = (await res.json()) as { id: string };
  return data.id;
}

export interface DriveSyncResult {
  mergedRecipes: Recipe[];
  fileId: string;
  addedFromDrive: number;
  syncedAt: string;
}

/**
 * Bidirectional merge & save with the user's personal Google Drive file.
 */
export async function syncRecipesWithGoogleDrive(params: {
  accessToken: string;
  localRecipes: Recipe[];
  fileName: string;
  sharedFileId?: string;
  overwriteRemoteOnly?: boolean;
}): Promise<DriveSyncResult> {
  const { accessToken, localRecipes, fileName, sharedFileId, overwriteRemoteOnly } = params;
  const cleanFileName = fileName.trim() || 'kochbuch-rezepte.json';

  let fileId: string | null = sharedFileId?.trim() || null;
  if (!fileId) {
    fileId = await findDriveFileByName(accessToken, cleanFileName);
  }

  let finalRecipes = localRecipes;
  let addedFromDrive = 0;

  if (fileId && !overwriteRemoteOnly) {
    try {
      const remoteRecipes = await downloadDriveJsonFile(accessToken, fileId);
      if (remoteRecipes.length > 0) {
        const mergeRes = mergeRecipes(localRecipes, remoteRecipes);
        finalRecipes = mergeRes.merged;
        addedFromDrive = mergeRes.addedCount;
      }
    } catch {
      // If remote file was empty or newly created, proceed to upload local recipes
    }
  }

  const jsonPayload = createExportJson(finalRecipes);
  const savedFileId = await uploadDriveJsonFile(accessToken, cleanFileName, jsonPayload, fileId);

  return {
    mergedRecipes: finalRecipes,
    fileId: savedFileId,
    addedFromDrive,
    syncedAt: new Date().toISOString(),
  };
}
