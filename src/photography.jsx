import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import LetterGlitch from '../components/LetterGlitch.jsx';
import Masonry from '../components/Masonry.jsx';
import TechText from '../components/TechText.jsx';

function getGalleryItems() {
  return Array.from(document.querySelectorAll('#photo-sheet .frame'), (frame, index) => {
    const link = frame.querySelector('a');
    const image = link.querySelector('img');
    return {
      id: link.id,
      img: image.src,
      fullImage: link.href,
      width: Number(image.getAttribute('width')),
      height: Number(image.getAttribute('height')),
      // Prepare the first gallery screen while the visitor is still turning the camera.
      loading: index < 16 ? 'eager' : 'lazy',
      alt: image.alt,
      title: frame.querySelector('figcaption').textContent,
      url: link.dataset.source || link.href
    };
  });
}

function GalleryEntry({ items, gallery }) {
  const compact = useMediaQuery(compactGallery);
  const wide = useMediaQuery(wideGallery);
  useEffect(() => {
    const scrollToFrame = () => {
      const id = location.hash.slice(1);
      if (!items.some(item => item.id === id)) return true;
      const card = gallery.querySelector(`[data-id="${CSS.escape(id)}"] [data-card]`);
      if (!card || !card.closest('[data-id]').style.transform) return false;
      card.scrollIntoView({ block: 'center' });
      card.focus({ preventScroll: true });
      return true;
    };

    const observer = new MutationObserver(() => {
      if (scrollToFrame()) observer.disconnect();
    });
    if (!scrollToFrame()) observer.observe(gallery, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
    return () => observer.disconnect();
  }, [items, gallery]);

  return <Masonry items={items} columns={wide ? 5 : compact ? 2 : 3} gap={8} radius={10} animateFrom="none"
    revealOnScroll={false} blurToFocus={false} hoverEffect="tilt" captions="hover" lightbox draggable={false} focusOnHover />;
}

function keepLightboxFocus(event) {
  if (event.key !== 'Tab') return;
  const box = document.querySelector('.masonry-lightbox[role="dialog"]');
  if (!box) return;
  const controls = [...box.querySelectorAll('button, a[href]')];
  const active = controls.indexOf(document.activeElement);
  const end = event.shiftKey ? 0 : controls.length - 1;
  if (active !== -1 && active !== end) return;
  event.preventDefault();
  controls[event.shiftKey ? controls.length - 1 : 0]?.focus();
}

const backgroundMotion = matchMedia('(prefers-reduced-motion: reduce)');
const compactGallery = matchMedia('(max-width: 34rem)');
const wideGallery = matchMedia('(min-width: 68rem)');
const desktopPhotography = matchMedia('(width > 48rem)');

function useMediaQuery(query) {
  const [matches, setMatches] = useState(query.matches);
  useEffect(() => {
    const update = () => setMatches(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [query]);
  return matches;
}

function PhotographyBackground() {
  const reduced = useMediaQuery(backgroundMotion);
  const desktop = useMediaQuery(desktopPhotography);
  return (
    <LetterGlitch key={String(reduced)} characters="⠁⠃⠉⠙⠑⠋⠛⠓⠊⠚⠅⠇⠍⠝⠕⠏⠟⠗⠎⠞⠥⠭⠽⠵"
      glitchColors={['#6a6463', '#777474', '#514b4b']} baseColor="#858181"
      fontSize={16} spacing={0.76} density={0.72} baseOpacity={0.15}
      glitchAmount={reduced ? 0 : 0.24} speed={reduced ? 0 : 0.55} flow={reduced ? 0 : 0.15}
      intro={false} interactive={!reduced} cursorEffect={desktop ? 'glint' : 'glitch'} cursorRadius={desktop ? 132 : 110}
      clickEffect="none" centerFade={0.16}
      dpr={0.8} maxFps={24} pauseOnScroll />
  );
}

function setupPhotography() {
  createRoot(document.querySelector('#photo-lettering')).render(
    <TechText text="PHOTOGRAPHY" fontFamily={'"Doto Round", Doto, monospace'} fontWeight={700} fontSize={124} align="center"
      color="#fff" accentColor="#f20b07" letterSpacing={0.034} reveal="letter" dashLength={4} dashGap={2} specks={15}
      labels={false} sweep={false} />
  );
  createRoot(document.querySelector('#photo-background')).render(<PhotographyBackground />);
  const gallery = document.querySelector('#photo-gallery');
  createRoot(gallery).render(<GalleryEntry items={getGalleryItems()} gallery={gallery} />);
  document.addEventListener('keydown', keepLightboxFocus);
}

setupPhotography();
