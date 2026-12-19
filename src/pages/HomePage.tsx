import { useEffect, useMemo, useState } from 'react';
import { GameShowcaseHero } from '@/components/GameShowcaseHero';
import { GameCard } from '@/components/GameCard';
import { StarfieldFooter } from '@/components/StarfieldFooter';
import { ZodiacMarquee } from '@/components/ZodiacMarquee';
import { CATEGORY_LABELS, getAllGames, getAvailableCategories } from '@/games/registry';
import type { GameCategory } from '@/games/types';
import { useFreezeMode } from '@/lib/ambientMotion';
import { useHiddenGameIds } from '@/lib/gameVisibility';
import './HomePage.css';

export function HomePage() {
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<GameCategory | 'all'>('all');
  const frozen = useFreezeMode();
  const { hiddenIds } = useHiddenGameIds();

  useEffect(() => {
    document.title = 'ORZ Games — Browser Arcade';
  }, []);

  const games = useMemo(
    () => getAllGames().filter((game) => !hiddenIds.has(game.id)),
    [hiddenIds],
  );
  const categories = useMemo(() => getAvailableCategories(games), [games]);

  useEffect(() => {
    if (selectedCategory !== 'all' && !categories.includes(selectedCategory)) {
      setSelectedCategory('all');
    }
  }, [categories, selectedCategory]);

  const filteredGames = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return games.filter((game) => {
      if (selectedCategory !== 'all' && game.category !== selectedCategory) {
        return false;
      }
      if (!normalized) return true;
      return (
        game.title.toLowerCase().includes(normalized) ||
        game.tagline.toLowerCase().includes(normalized) ||
        (game.engine ?? '').toLowerCase().includes(normalized) ||
        game.tags.some((tag) => tag.toLowerCase().includes(normalized))
      );
    });
  }, [games, query, selectedCategory]);

  const isFiltering = query.trim().length > 0 || selectedCategory !== 'all';

  return (
    <main className="container home-page">
      <section className="hero-stage">
        {!frozen && <ZodiacMarquee />}
        <div className="hero">
          <span className="hero-eyebrow">Browser Arcade</span>
          <h1 className="hero-title">Pick a game. Play instantly.</h1>
          <p className="hero-subtitle">
            A growing collection of fast, lightweight web games built for desktop and mobile — no
            installs, no accounts, just play.
          </p>
        </div>
      </section>

      {!frozen && <GameShowcaseHero />}

      <section className="hub-toolbar" aria-label="Filter games">
        <div className="search-input-wrap">
          <span className="search-icon" aria-hidden="true">
            ⌕
          </span>
          <label htmlFor="game-search" className="sr-only">
            Search games
          </label>
          <input
            id="game-search"
            type="search"
            className="search-input"
            placeholder="Search games or tags..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="category-pills" role="tablist" aria-label="Game categories">
          <button
            type="button"
            role="tab"
            aria-selected={selectedCategory === 'all'}
            className={`pill-btn ${selectedCategory === 'all' ? 'active' : ''}`}
            onClick={() => setSelectedCategory('all')}
          >
            All ({games.length})
          </button>
          {categories.map((category) => (
            <button
              key={category}
              type="button"
              role="tab"
              aria-selected={selectedCategory === category}
              className={`pill-btn ${selectedCategory === category ? 'active' : ''}`}
              onClick={() => setSelectedCategory(category)}
            >
              {CATEGORY_LABELS[category]}
            </button>
          ))}
        </div>
      </section>

      {filteredGames.length > 0 ? (
        <section className="games-grid" aria-label="Available games">
          {filteredGames.map((game) => (
            <GameCard key={game.id} game={game} />
          ))}

          {!isFiltering && (
            <div className="coming-soon-card" aria-label="More games coming soon">
              <span style={{ fontSize: '1.6rem' }} aria-hidden="true">
                ✦
              </span>
              <strong>More Games Coming Soon</strong>
              <p>New modular games can be plugged straight into this arcade hub.</p>
            </div>
          )}
        </section>
      ) : (
        <div className="empty-state">
          <p>No games matched &ldquo;{query.trim()}&rdquo;.</p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setQuery('');
              setSelectedCategory('all');
            }}
          >
            Reset Filters
          </button>
        </div>
      )}

      <StarfieldFooter />
    </main>
  );
}
