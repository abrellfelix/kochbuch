import {
  Camera,
  CheckCircle2,
  Clock,
  Flame,
  Heart,
  Link2,
  MessageSquare,
  PenLine,
  ScanText,
  Share2,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import type { Recipe, ReverseMatchResult } from '../types/recipe';

interface RecipeCardProps {
  recipe: Recipe;
  match?: ReverseMatchResult;
  onOpen: (recipe: Recipe) => void;
  onToggleFavorite: (id: string) => void;
  onShare?: (recipe: Recipe) => void;
}

export function RecipeCard({ recipe, match, onOpen, onToggleFavorite, onShare }: RecipeCardProps) {
  const totalMinutes = (recipe.prepMinutes || 0) + (recipe.cookMinutes || 0);

  const sourceIcon = () => {
    switch (recipe.sourceType) {
      case 'link':
        return <Link2 size={13} aria-hidden="true" />;
      case 'foto':
        return <Camera size={13} aria-hidden="true" />;
      case 'screenshot':
        return <ScanText size={13} aria-hidden="true" />;
      default:
        return <PenLine size={13} aria-hidden="true" />;
    }
  };

  const matchLevel = match
    ? match.canMakeNow
      ? 'ready'
      : match.missingIngredients.length <= 2
        ? 'almost'
        : 'partial'
    : null;

  return (
    <article
      className="recipe-card"
      id={`recipe-card-${recipe.id}`}
      onClick={() => onOpen(recipe)}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(recipe);
        }
      }}
    >
      <div className="recipe-card-media">
        {recipe.imageUrl ? (
          <img src={recipe.imageUrl} alt={recipe.title} />
        ) : (
          <div className="recipe-card-fallback">
            <UtensilsCrossed size={26} />
            <span>{recipe.cluster}</span>
          </div>
        )}

        <div className="card-badges-top">
          <span className={`pill-mode ${recipe.mode}`}>
            <Flame size={12} aria-hidden="true" />
            {recipe.mode === 'backen' ? 'Backen' : 'Kochen'}
          </span>

          <button
            type="button"
            className={`fav-fab ${recipe.isFavorite ? 'active' : ''}`}
            aria-label={recipe.isFavorite ? 'Aus Favoriten entfernen' : 'Als Favorit markieren'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(recipe.id);
            }}
          >
            <Heart
              size={17}
              fill={recipe.isFavorite ? 'currentColor' : 'none'}
              strokeWidth={2.1}
            />
          </button>
        </div>
      </div>

      <div className="recipe-card-body">
        <h3 className="recipe-card-title">{recipe.title}</h3>
        {recipe.subtitle && <p className="recipe-card-subtitle">{recipe.subtitle}</p>}

        {recipe.tags.length > 0 && (
          <div className="tag-list">
            {recipe.tags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className={`tag-pill ${
                  tag === 'Vegetarisch' || tag === 'Vegan'
                    ? 'sage'
                    : tag === 'Unter 30 Min.'
                      ? 'ochre'
                      : ''
                }`}
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        <div className="recipe-meta-row">
          {totalMinutes > 0 && (
            <span className="meta-item" title="Gesamtzeit">
              <Clock size={14} aria-hidden="true" />
              {totalMinutes} Min.
            </span>
          )}
          <span className="meta-item" title="Portionen">
            <Users size={14} aria-hidden="true" />
            {recipe.servings} Port.
          </span>
          <span className="meta-item" title={recipe.sourceLabel || recipe.sourceType}>
            {sourceIcon()}
            {recipe.sourceType === 'link'
              ? 'Link'
              : recipe.sourceType === 'foto'
                ? 'Foto'
                : recipe.sourceType === 'screenshot'
                  ? 'Scan'
                  : 'Eigen'}
          </span>
          {recipe.comments.length > 0 && (
            <span className="meta-item" title="Kommentare">
              <MessageSquare size={14} aria-hidden="true" />
              {recipe.comments.length}
            </span>
          )}
          {onShare && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ marginLeft: 'auto', padding: '4px 8px', fontSize: '0.78rem' }}
              aria-label={`${recipe.title} teilen`}
              title="Rezept teilen"
              onClick={(e) => {
                e.stopPropagation();
                onShare(recipe);
              }}
            >
              <Share2 size={14} />
              Teilen
            </button>
          )}
        </div>
      </div>

      {match && matchLevel && (
        <div className="match-strip">
          <div className={`match-strip-header ${matchLevel}`}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              {match.canMakeNow && <CheckCircle2 size={15} />}
              {match.canMakeNow
                ? 'Alle Zutaten vorhanden!'
                : match.missingIngredients.length === 1
                  ? 'Nur 1 Zutat fehlt'
                  : `Noch ${match.missingIngredients.length} Zutaten fehlen`}
            </span>
            <span>{match.matchPercent} %</span>
          </div>

          <div className="match-progress-track">
            <div
              className={`match-progress-fill ${matchLevel}`}
              style={{ width: `${Math.max(8, match.matchPercent)}%` }}
            />
          </div>

          {match.missingIngredients.length > 0 && (
            <p className="match-missing-text">
              <strong>Fehlt:</strong>{' '}
              {match.missingIngredients
                .slice(0, 4)
                .map((i) => i.name)
                .join(', ')}
              {match.missingIngredients.length > 4
                ? ` (+${match.missingIngredients.length - 4})`
                : ''}
            </p>
          )}
        </div>
      )}
    </article>
  );
}
