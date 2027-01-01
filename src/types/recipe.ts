export type RecipeMode = 'kochen' | 'backen';

export type RecipeSourceType = 'link' | 'foto' | 'screenshot' | 'text' | 'manuell';

export type RecipeDifficulty = 'einfach' | 'mittel' | 'anspruchsvoll';

export type CommentTag = 'tipp' | 'anpassung' | 'fazit' | 'notiz';

export interface Ingredient {
  id: string;
  amount: string;
  unit: string;
  name: string;
  note?: string;
  group?: string;
}

export interface RecipeComment {
  id: string;
  author: string;
  text: string;
  tag: CommentTag;
  createdAt: string;
  updatedAt?: string;
}

export interface Recipe {
  id: string;
  title: string;
  subtitle?: string;
  mode: RecipeMode;
  cluster: string;
  tags: string[];
  servings: number;
  prepMinutes: number;
  cookMinutes: number;
  difficulty: RecipeDifficulty;
  imageUrl?: string;
  originalScanUrl?: string;
  sourceType: RecipeSourceType;
  sourceUrl?: string;
  sourceLabel?: string;
  ingredients: Ingredient[];
  steps: string[];
  comments: RecipeComment[];
  isFavorite: boolean;
  rating?: number;
  createdAt: string;
  updatedAt: string;
}

export type RecipeDraft = Omit<Recipe, 'id' | 'createdAt' | 'updatedAt' | 'comments'> & {
  id?: string;
  comments?: RecipeComment[];
};

export type ByokProvider = 'none' | 'gemini' | 'openai' | 'anthropic';

export interface UserSettings {
  authorName: string;
  pantryStaples: string[];
  assumePantryStaples: boolean;
  customClusters: string[];
  byokProvider: ByokProvider;
  byokApiKey: string;
  byokModel: string;
  byokSessionOnly: boolean;
  googleDriveClientId: string;
  googleDriveAutoSync: boolean;
  googleDriveFileName: string;
  googleDriveSharedFileId: string;
  googleDriveLastSyncAt?: string;
  googleDriveConnectedEmail?: string;
}

export const DEFAULT_CLUSTERS = [
  'Pasta & Reis',
  'Pfanne & Schnell',
  'Suppen & Eintöpfe',
  'Backen & Kuchen',
  'Ofen & Aufläufe',
  'Curry & Weltküche',
  'Salate & Bowls',
  'Frühstück & Brunch',
  'Snacks & Dips',
] as const;

export const DEFAULT_PANTRY_STAPLES = [
  'Salz',
  'Pfeffer',
  'Wasser',
  'Olivenöl',
  'Öl',
  'Zucker',
];

export const COMMON_TAGS = [
  'Vegetarisch',
  'Vegan',
  'Unter 30 Min.',
  'Familienliebling',
  'Meal Prep',
  'Gäste',
  'Herzhaft',
  'Süß',
  'Glutenfrei',
  'One-Pot',
] as const;

export interface ReverseMatchResult {
  recipe: Recipe;
  matchedIngredients: Ingredient[];
  pantryIngredients: Ingredient[];
  missingIngredients: Ingredient[];
  matchPercent: number;
  canMakeNow: boolean;
}
