import '@fontsource-variable/unbounded';
import '@fontsource-variable/figtree';
import './ui/base.css';
import { render } from 'preact';
import { useEffect } from 'preact/hooks';
import { ABOUT, BRAND, STUDIO, TAGLINE } from './brand';
import { CATEGORIES, categoryOf, findGame, GAMES, loadCatalogue } from './portal/catalogue';
import { CategoryPage, Favourites, GamePage, Home, NotFound, Profile, Search } from './portal/pages';
import { About, Help, Privacy } from './portal/info';
import { InstallButton } from './portal/install';
import { registerOffline } from './portal/offline';
import { useRoute } from './portal/router';
import { syncMotion, useSave } from './portal/state';
import { Lockup } from './ui/Brand';
import { Helmet, Icon, type IconName } from './ui/icons';

const LINKS: { href: string; label: string; icon: IconName }[] = [
  { href: '/', label: 'Home', icon: 'home' },
  { href: '/search', label: 'Search', icon: 'search' },
  { href: '/favourites', label: 'Saved', icon: 'heart' },
  { href: '/profile', label: 'Profile', icon: 'user' },
];

const NOT_FOUND = 'Page not found';
function App() {
  const { path, query } = useRoute();
  const save = useSave();
  const [, section = '', id = ''] = path.split('/');
  const current = (href: string) => (path === href ? 'page' : undefined);

  let page = <NotFound />;
  let title = NOT_FOUND;
  if (path === '/') [page, title] = [<Home />, ''];
  else if (section === 'category') [page, title] = [<CategoryPage id={id} />, categoryOf(id)?.name ?? title];
  else if (section === 'game') [page, title] = [<GamePage key={id} slug={id} />, findGame(id)?.manifest.title ?? title];
  else if (path === '/search') [page, title] = [<Search query={query} />, 'Search'];
  else if (path === '/favourites') [page, title] = [<Favourites />, 'Favourites'];
  else if (path === '/profile') [page, title] = [<Profile />, 'Profile'];
  else if (path === '/about') [page, title] = [<About />, 'About'];
  else if (path === '/help') [page, title] = [<Help />, 'Help'];
  else if (path === '/privacy') [page, title] = [<Privacy />, 'Privacy'];

  const line = (section === 'game' ? findGame(id)?.manifest.tagline : section === 'category' ? categoryOf(id)?.line : undefined) ?? ABOUT;
  useEffect(() => {
    document.title = title ? `${title} | ${BRAND}` : `${BRAND}: ${TAGLINE}`;
    document.querySelector('meta[name=description]')?.setAttribute('content', line);
    // The host answers every address with the site, so a wrong one has to say it is not a page.
    document.querySelector('meta[name=robots]')?.remove();
    if (title === NOT_FOUND) document.head.append(Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex' }));
  }, [title, line]);

  return (
    <>
      <header class="top">
        <a class="brand" href="/" aria-label={`${BRAND} home`}><Lockup /></a>
        <nav aria-label="Main">
          {CATEGORIES.map((c) => <a key={c.id} href={`/category/${c.id}`} aria-current={current(`/category/${c.id}`)}>{c.name}</a>)}
          {LINKS.slice(1, 3).map((l) => <a key={l.href} href={l.href} aria-current={current(l.href)}>{l.label}</a>)}
        </nav>
        <a class="who" href="/profile" aria-label={`Profile: ${save.name}`}><span>{save.name}</span><Helmet id={save.avatar} size={40} /></a>
      </header>
      {page}
      <footer class="foot">
        <div class="foot-brand"><a class="brand" href="/" aria-label={`${BRAND}, home page`}><Lockup size={52} /></a>
          <p>{ABOUT}</p><InstallButton /></div>
        <nav aria-label="Games"><h2>Games</h2>{GAMES.slice(0, 10).map((g) => <a key={g.manifest.slug} href={`/game/${g.manifest.slug}`}>{g.manifest.title}</a>)}</nav>
        <nav aria-label="Explore"><h2>Explore</h2><a href="/search">All games</a>{CATEGORIES.map((c) => <a key={c.id} href={`/category/${c.id}`}>{c.name}</a>)}<a href="/favourites">Saved</a></nav>
        <nav aria-label={BRAND}><h2>{BRAND}</h2><a href="/about">About</a><a href="/help">Help</a><a href="/privacy">Privacy</a></nav>
        <p class="legal">© {new Date().getFullYear()} {STUDIO}. All rights reserved. {BRAND} and its games are made by {STUDIO}.</p>
      </footer>
      <nav class="dock" aria-label="Main">{LINKS.map((l) => <a key={l.href} href={l.href} aria-current={current(l.href)}><Icon name={l.icon} />{l.label}</a>)}</nav>
    </>
  );
}

syncMotion();
// The scores page is gone; old links to it open the home page.
if (/^\/leaderboard\/*$/.test(location.pathname)) history.replaceState(null, '', '/');
await loadCatalogue();
const root = document.getElementById('app')!;
root.replaceChildren();
render(<App />, root);
registerOffline();
