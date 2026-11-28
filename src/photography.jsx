import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import LetterGlitch from '../components/LetterGlitch.jsx';
import Masonry from '../components/Masonry.jsx';
import TechText from '../components/TechText.jsx';

function getGalleryItems() {
  return Array.from(document.querySelectorAll('#photo-sheet .frame'), (frame, index) => {
    const link = frame.querySelector('a');
    const image = link.querySelector('img');
    const date = link.querySelector('time');
    return {
      id: link.id,
      img: image.src,
      fullImage: link.href,
      width: Number(image.getAttribute('width')),
      height: Number(image.getAttribute('height')),
      // Prepare the first gallery screen while the visitor is still turning the camera.
      loading: index < 8 ? 'eager' : 'lazy',
      alt: image.alt,
      title: frame.dataset.title,
      caption: {
        title: frame.querySelector('.photo-caption-device')?.textContent,
        description: frame.querySelector('.photo-caption-settings')?.textContent,
        date: date && { value: date.dateTime, label: date.textContent }
      },
      url: link.dataset.source || link.href
    };
  });
}

function GalleryEntry({ items, gallery }) {
  const canHover = useMediaQuery(hoverPhotography);
  const [columns, setColumns] = useState(() => readGalleryColumns(gallery));
  useEffect(() => {
    const observer = new ResizeObserver(() => setColumns(readGalleryColumns(gallery)));
    observer.observe(gallery.parentElement);
    return () => observer.disconnect();
  }, [gallery]);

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

  return <Masonry items={items} columns={columns} gap={8} radius={10} animateFrom="none"
    revealOnScroll={false} blurToFocus={false} hoverEffect={canHover ? 'tilt' : 'none'} captions="hover"
    lightbox draggable={false} focusOnHover={canHover} />;
}

function readGalleryColumns(gallery) {
  return Number(getComputedStyle(gallery).getPropertyValue('--photo-gallery-columns')) || 1;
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

const hoverPhotography = matchMedia('(hover: hover) and (pointer: fine)');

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
  const canHover = useMediaQuery(hoverPhotography);
  return (
    <LetterGlitch characters="⠁⠃⠉⠙⠑⠋⠛⠓⠊⠚⠅⠇⠍⠝⠕⠏⠟⠗⠎⠞⠥⠭⠽⠵"
      glitchColors={['#6a6463', '#777474', '#514b4b']} baseColor="#858181"
      fontSize={16} spacing={0.76} density={0.72} baseOpacity={0.15}
      glitchAmount={0.24} speed={0.55} flow={0.15}
      intro={false} cursorEffect={canHover ? 'glint' : 'glitch'} cursorRadius={canHover ? 132 : 110}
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
  const mountGallery = () => {
    createRoot(document.querySelector('#photo-background')).render(<PhotographyBackground />);
    const gallery = document.querySelector('#photo-gallery');
    createRoot(gallery).render(<GalleryEntry items={getGalleryItems()} gallery={gallery} />);
    document.addEventListener('keydown', keepLightboxFocus);
  };
  if (document.documentElement.classList.contains('photo-loading')) {
    document.addEventListener('photography:intro-end', mountGallery, { once: true });
  } else {
    mountGallery();
  }
}

setupPhotography();
