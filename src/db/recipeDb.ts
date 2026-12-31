import { SEED_RECIPES } from '../data/seedRecipes';
import {
  DEFAULT_PANTRY_STAPLES,
  type Recipe,
  type UserSettings,
} from '../types/recipe';

const DB_NAME = 'kuechenbuch_local_db';
const DB_VERSION = 1;
const STORE_RECIPES = 'recipes';
const STORAGE_FALLBACK_KEY = 'kuechenbuch_recipes_v1';
const SETTINGS_KEY = 'kuechenbuch_settings_v1';
const INITIALIZED_KEY = 'kuechenbuch_initialized_v1';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_RECIPES)) {
        db.createObjectStore(STORE_RECIPES, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadAllRecipes(): Promise<Recipe[]> {
  try {
    const db = await openDatabase();
    const recipes = await new Promise<Recipe[]>((resolve, reject) => {
      const tx = db.transaction(STORE_RECIPES, 'readonly');
      const store = tx.objectStore(STORE_RECIPES);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as Recipe[]) || []);
      req.onerror = () => reject(req.error);
    });

    if (recipes.length === 0 && !localStorage.getItem(INITIALIZED_KEY)) {
      await saveAllRecipes(SEED_RECIPES);
      localStorage.setItem(INITIALIZED_KEY, '1');
      return SEED_RECIPES;
    }
    localStorage.setItem(INITIALIZED_KEY, '1');
    return recipes.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  } catch {
    // Graceful fallback to localStorage
    const raw = localStorage.getItem(STORAGE_FALLBACK_KEY);
    if (!raw) {
      if (!localStorage.getItem(INITIALIZED_KEY)) {
        localStorage.setItem(STORAGE_FALLBACK_KEY, JSON.stringify(SEED_RECIPES));
        localStorage.setItem(INITIALIZED_KEY, '1');
        return SEED_RECIPES;
      }
      return [];
    }
    try {
      return JSON.parse(raw) as Recipe[];
    } catch {
      return [];
    }
  }
}

export async function saveRecipe(recipe: Recipe): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_RECIPES, 'readwrite');
      tx.objectStore(STORE_RECIPES).put(recipe);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const current = await loadAllRecipes();
    const next = [recipe, ...current.filter((r) => r.id !== recipe.id)];
    localStorage.setItem(STORAGE_FALLBACK_KEY, JSON.stringify(next));
  }
}

export async function saveAllRecipes(recipes: Recipe[]): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_RECIPES, 'readwrite');
      const store = tx.objectStore(STORE_RECIPES);
      store.clear();
      for (const r of recipes) {
        store.put(r);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    localStorage.setItem(STORAGE_FALLBACK_KEY, JSON.stringify(recipes));
  }
}

export async function deleteRecipeById(id: string): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_RECIPES, 'readwrite');
      tx.objectStore(STORE_RECIPES).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const current = await loadAllRecipes();
    const next = current.filter((r) => r.id !== id);
    localStorage.setItem(STORAGE_FALLBACK_KEY, JSON.stringify(next));
  }
}

const SESSION_API_KEY = 'kuechenbuch_session_byok_key_v1';

export function loadUserSettings(): UserSettings {
  const envClientId =
    (import.meta.env?.VITE_GOOGLE_CLIENT_ID as string | undefined) || '';
  const defaults: UserSettings = {
    authorName: 'Ich',
    pantryStaples: [...DEFAULT_PANTRY_STAPLES],
    assumePantryStaples: true,
    customClusters: [],
    byokProvider: 'none',
    byokApiKey: '',
    byokModel: '',
    byokSessionOnly: false,
    googleDriveClientId: envClientId,
    googleDriveAutoSync: false,
    googleDriveFileName: 'kochbuch-rezepte.json',
    googleDriveSharedFileId: '',
  };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    const sessionKey =
      typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(SESSION_API_KEY) || '' : '';
    if (!raw) return { ...defaults, byokApiKey: sessionKey };
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    const sessionOnly = Boolean(parsed.byokSessionOnly);
    return {
      ...defaults,
      ...parsed,
      byokSessionOnly: sessionOnly,
      byokApiKey: sessionOnly ? sessionKey : parsed.byokApiKey || '',
      googleDriveClientId: parsed.googleDriveClientId || envClientId,
    };
  } catch {
    return defaults;
  }
}

export function saveUserSettings(settings: UserSettings): void {
  try {
    if (settings.byokSessionOnly) {
      if (typeof sessionStorage !== 'undefined') {
        if (settings.byokApiKey) {
          sessionStorage.setItem(SESSION_API_KEY, settings.byokApiKey);
        } else {
          sessionStorage.removeItem(SESSION_API_KEY);
        }
      }
      // Never write the API key to localStorage when session-only mode is active
      const persisted: UserSettings = { ...settings, byokApiKey: '' };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(persisted));
    } else {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem(SESSION_API_KEY);
      }
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    }
  } catch {
    // ignore quota errors
  }
}
