import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { isReduced, useSave } from '@/portal/state';
import { Film } from './tiles';
import tall from './film/hero-tall.mp4?url';
import wide from './film/hero.mp4?url';
import poster from './film/hero.webp';

/** Real gameplay from every finished game behind the headline. Reduced motion keeps the first frame. */
export function Hero({ children }: { children: ComponentChildren }) {
  const { motion } = useSave().settings;
  const [src, setSrc] = useState('');
  useEffect(() => {
    const saver = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    // The film waits for the page itself. Upright phones get a narrower, lighter cut.
    const t = isReduced() || saver ? 0 : window.setTimeout(() => setSrc(matchMedia('(max-aspect-ratio: 3/4)').matches ? tall : wide), 150);
    if (!t) setSrc('');
    return () => clearTimeout(t);
  }, [motion]);
  return (
    <section class="hero">
      <div class="hero-film" aria-hidden="true">
        <img src={poster} alt="" fetchpriority="high" />
        {src && <Film src={src} />}
      </div>
      <div class="hero-copy">{children}</div>
    </section>
  );
}
