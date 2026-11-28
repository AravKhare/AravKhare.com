import turn from '../Assets/camera-turn/manifest.json';
import { createLCDMorph } from './react-bits/lcd-morph.js';

const scene = document.querySelector('.camera-scene');
const photography = scene.hasAttribute('data-camera-photography');
const frameAssets = new URL('camera-turn/', document.currentScript.src);
const photoList = scene.querySelector('#camera-photos').content;

const photos = Array.from(photoList.querySelectorAll('img'), image => ({
  src: new URL(image.getAttribute('src'), document.baseURI).href,
  title: image.dataset.title,
  alt: image.dataset.description,
  width: Number(image.getAttribute('width')),
  height: Number(image.getAttribute('height'))
}));
const stage = scene.querySelector('.camera-stage');
const playbackAnchor = scene.querySelector('#camera-playback');
const gallerySection = photography ? document.querySelector('.sheet-section') : null;
const galleryPanel = gallerySection?.querySelector('.photo-gallery-content');
const poster = stage.querySelector('.photo-camera-poster');
const photoCameraMotion = stage.querySelector('.photo-camera-motion');
const photoBorder = stage.querySelector('.photo-border');
const shade = stage.querySelector('.camera-shade');
const surface = scene.querySelector('#camera-render');
const model = surface.querySelector('.camera-frame');
const sprite = model.querySelector('.camera-sprite');
const lcd = model.querySelector('.camera-lcd');
const front = scene.querySelector('.camera-copy--front');
const playback = scene.querySelector('#playback-copy');
const next = scene.querySelector('#camera-next');
const prev = scene.querySelector('#camera-prev');
const dial = scene.querySelector('.camera-dial');
const replay = scene.querySelector('.camera-replay');
const fallback = scene.querySelector('.camera-fallback');
const fallbackNext = scene.querySelector('#fallback-next');
const fallbackPrev = scene.querySelector('#fallback-prev');
const photoTitle = scene.querySelector('#photo-title');
const photoCount = scene.querySelector('#photo-count');
const photoDescription = scene.querySelector('#photo-description');
const narrow = matchMedia('(max-width: 48rem)');
const lastFrame = turn.frameCount - 1;
const cellsPerAtlas = turn.columns * turn.rows;
const atlases = Array(turn.atlases.length);
const requestedAtlases = new Set();
const stills = [];
const photoLoads = Array(photos.length);
const { lensBounds, rearBounds } = turn;
const frontOffsetX = (turn.width - lensBounds.width) / 2 - lensBounds.left;
const frontOffsetY = (turn.height - lensBounds.height) / 2 - lensBounds.top;
const rearOffsetX = (turn.width - rearBounds.width) / 2 - rearBounds.left;
const rearOffsetY = (turn.height - rearBounds.height) / 2 - rearBounds.top;
const rearBottom = rearBounds.top + rearBounds.height;

const clamp = value => Math.min(1, Math.max(0, value));
const smooth = (start, end, value) => {
  const t = clamp((value - start) / (end - start));
  return t * t * (3 - 2 * t);
};

let running = false;
let tick = 0;
let lastTime = 0;
let progress = 0;
let renderedProgress = -1;
let renderedFrame = -1;
let visibleSprite;
let previewSprite;
let resizePending = true;
let sceneTop, travel, viewWidth, viewHeight, scale, frontSize, frontCenter, guideBelow;
let galleryPeek = 0;
let galleryHold = 0;
let galleryOffset;
let galleryTravel = 0;
let galleryPreview;
let focusPlayback = false;
let currentIndex = 0;
let requestedIndex = 0;
let photoRequest = 0;
let photoAnimation;
let photoLayer;
let displayedPhoto;
let morph;

function loadImage(src) {
  const image = new Image();
  image.decoding = 'async';
  image.src = src;
  return image.decode().then(() => image, () => null);
}

function loadPhoto(index) {
  return photoLoads[index] ??= loadImage(photos[index].src);
}

async function loadSprite(file, index, kind = 'atlas') {
  const image = await loadImage(new URL(`${file}?v=${turn.revision}`, frameAssets).href);
  if (!image) return null;
  image.alt = '';
  image.className = kind === 'still' ? 'camera-still' : 'camera-atlas';
  if (kind === 'preview') previewSprite = image;
  else (kind === 'still' ? stills : atlases)[index] = image;
  sprite.append(image);
  requestRender();
  return image;
}

function requestAtlas(index) {
  if (requestedAtlases.has(index)) return;
  requestedAtlases.add(index);
  void loadSprite(turn.atlases[index], index);
}

function showPhoto(image, direction) {
  morph?.stop();
  photoAnimation?.cancel();
  const previous = photoLayer;
  const outgoing = displayedPhoto;
  displayedPhoto = image;
  photoLayer = image.cloneNode(false);
  photoLayer.alt = '';
  if (!previous || lcd.hidden || !running) {
    lcd.replaceChildren(photoLayer);
    return;
  }
  if (photography) {
    if (morph === undefined) {
      try { morph = createLCDMorph(lcd); } catch { morph = null; }
    }
    lcd.replaceChildren(photoLayer);
    if (morph?.play(outgoing, image, direction)) return;
    lcd.prepend(previous);
    photoAnimation = photoLayer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
    photoAnimation.onfinish = () => previous.remove();
    return;
  }
  lcd.replaceChildren(previous, photoLayer);

  previous.animate([
    { transform: 'translateX(0)' },
    { transform: 'translateX(' + (-100 * direction) + '%)' }
  ], { duration: 280, easing: 'cubic-bezier(.25,.8,.3,1)', fill: 'forwards' });
  photoAnimation = photoLayer.animate([
    { transform: 'translateX(' + (100 * direction) + '%)' },
    { transform: 'translateX(0)' }
  ], { duration: 280, easing: 'cubic-bezier(.25,.8,.3,1)' });
  photoAnimation.onfinish = () => previous.remove();
}

function updateCaption(index) {
  const photo = photos[index];
  photoTitle.textContent = photo.title;
  photoCount.textContent = (index + 1) + ' of ' + photos.length;
  photoDescription.textContent = photo.alt;
  if (scene.dataset.render !== 'image') return;
  const image = fallback.querySelector('img');
  image.src = photo.src;
  image.alt = photo.alt;
  image.width = photo.width;
  image.height = photo.height;
  fallback.querySelector('a').href = photo.src;
  fallback.querySelector('figcaption').textContent = photo.title;
}

async function stepPhoto(direction) {
  const request = ++photoRequest;
  const from = requestedIndex;
  for (let offset = 1; offset <= photos.length; offset++) {
    const index = (from + direction * offset + photos.length) % photos.length;
    requestedIndex = index;
    const image = await loadPhoto(index);
    if (request !== photoRequest) return;
    if (!image) continue;
    if (index !== currentIndex) {
      currentIndex = index;
      updateCaption(index);
      if (running) showPhoto(image, direction);
    }
    void loadPhoto((index + direction + photos.length) % photos.length);
    return;
  }
}

// Map the rectangular photo to the four corners of the settled 3D monitor.
function alignLCD() {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = turn.screen;
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  const determinant = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / determinant;
  const h = (dx1 * sy - sx * dy1) / determinant;
  const width = 640;
  const height = width / turn.screenAspect;
  lcd.style.width = width + 'px';
  lcd.style.height = height + 'px';
  lcd.style.transform = 'matrix3d(' + [
    (x1 - x0 + g * x1) / width, (y1 - y0 + g * y1) / width, 0, g / width,
    (x3 - x0 + h * x3) / height, (y3 - y0 + h * y3) / height, 0, h / height,
    0, 0, 1, 0, x0, y0, 0, 1
  ].join(',') + ')';
}

function measure() {
  const sceneBounds = scene.getBoundingClientRect();
  sceneTop = window.scrollY + sceneBounds.top;
  travel = Math.max(1, scene.offsetHeight - stage.offsetHeight);
  viewWidth = surface.clientWidth;
  viewHeight = surface.clientHeight;
  if (gallerySection) {
    guideBelow = viewWidth < 920 || viewWidth < viewHeight * 1.16;
    stage.dataset.guidePlacement = guideBelow ? 'below' : 'side';
    travel = Math.max(1, playbackAnchor.offsetTop);
    galleryHold = Math.max(0, sceneBounds.height - stage.getBoundingClientRect().height - travel);
    galleryPeek = Math.max(0, -parseFloat(getComputedStyle(gallerySection).marginTop));
    const galleryTop = parseFloat(getComputedStyle(gallerySection.querySelector('h2')).scrollMarginTop);
    galleryTravel = Math.max(1, viewHeight - galleryPeek - galleryTop);
    frontSize = poster.offsetWidth;
    frontCenter = (poster.offsetTop - frontOffsetY * frontSize / turn.height) / viewHeight;
  }
  const size = narrow.matches
    ? Math.min(viewWidth * 1.02, viewHeight * 1.48, 850)
    : Math.min(viewWidth * .66, viewHeight * 1.36, 950);
  scale = size / turn.width;
}

function displayFrame(index) {
  const still = stills[index];
  const atlas = atlases[Math.floor(index / cellsPerAtlas)];
  const image = still || atlas || previewSprite;
  if (!image || (renderedFrame === index && visibleSprite === image)) return false;
  if (!still) {
    const columns = atlas ? turn.columns : turn.preview.columns;
    const cell = atlas ? index % cellsPerAtlas : index;
    const x = (cell % columns) * turn.width;
    const y = Math.floor(cell / columns) * turn.height;
    const sheetScale = turn.width * columns / image.naturalWidth;
    image.style.transform = 'translate3d(' + -x + 'px,' + -y + 'px,0) scale(' + sheetScale + ')';
  }
  if (visibleSprite !== image) {
    if (visibleSprite) visibleSprite.style.opacity = 0;
    image.style.opacity = 1;
    visibleSprite = image;
  }
  renderedFrame = index;
  return true;
}

function closestFrame(target) {
  const loaded = frame => stills[frame] || atlases[Math.floor(frame / cellsPerAtlas)];
  if (previewSprite || loaded(target)) return target;
  const end = photography ? lastFrame : turn.frameCount;
  for (let distance = 1; distance <= lastFrame; distance++) {
    if (target - distance >= 0 && loaded(target - distance)) return target - distance;
    if (target + distance < end && loaded(target + distance)) return target + distance;
  }
  return -1;
}

function updateView() {
  const flight = smooth(.14, .53, progress) * (1 - smooth(.53, .91, progress));
  const mobile = narrow.matches;
  const center = mobile ? .50 : .701 - .023 * smooth(.42, .94, progress);
  let imageScale = scale;
  let centerX = center - (mobile ? .028 : .103) * flight;
  let centerY = .51 - (mobile ? .16 : .101) * flight;
  if (photography) {
    const playbackHeight = viewHeight - galleryPeek;
    const guideRoom = guideBelow ? Math.min(72, Math.max(58, playbackHeight * .13)) : 0;
    const widthRatio = guideBelow ? Math.min(1.24, Math.max(.9, 1.42 - .3 * viewWidth / viewHeight)) : .79;
    const finalSize = Math.min(viewWidth * widthRatio, viewHeight * 1.4,
      Math.max(1, playbackHeight - (guideBelow ? guideRoom + 20 : 42)) * turn.height / rearBounds.height);
    const finalScale = finalSize / turn.height;
    const rearHeight = rearBounds.height * finalScale;
    const rearCenter = Math.min(playbackHeight * .515, playbackHeight - guideRoom - rearHeight / 2);
    const settled = smooth(.13, .89, progress);
    const zoom = smooth(.33, .98, progress);
    imageScale = (frontSize + (finalSize - frontSize) * zoom) / turn.width;
    centerX = .5 + (frontOffsetX + (rearOffsetX - frontOffsetX) * settled) * imageScale / viewWidth;
    const firstCenter = frontCenter + frontOffsetY * imageScale / viewHeight;
    const finalCenter = (rearCenter + rearOffsetY * imageScale) / viewHeight;
    centerY = firstCenter + (finalCenter - firstCenter) * settled - .04 * flight;

    const borderOpacity = 1 - smooth(0, .8, progress);
    photoBorder.style.opacity = borderOpacity;
    photoBorder.toggleAttribute('data-sway-paused', borderOpacity === 0);
    // Ease the idle sway out as the scroll-driven turn takes over from the first still.
    const swayStrength = 1 - smooth(.025, .18, progress);
    photoCameraMotion.style.setProperty('--camera-sway-strength', swayStrength);
    photoCameraMotion.toggleAttribute('data-sway-paused', swayStrength === 0);
    const frontStill = progress === 0 && poster.naturalWidth ? 1 : 0;
    poster.style.opacity = frontStill;
    sprite.style.opacity = 1 - frontStill;
  }
  const x = centerX * viewWidth - turn.width * imageScale / 2;
  const y = centerY * viewHeight - turn.height * imageScale / 2;
  model.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + imageScale + ')';

  const darkness = smooth(.38, .63, progress);
  const frontOpacity = photography ? 1 : 1 - smooth(.12, .36, progress);
  const rearOpacity = smooth(.76, .94, progress);
  if (shade) {
    const dark = darkness > .57;
    const palette = dark ? 'dark' : 'light';
    if (scene.dataset.palette !== palette) scene.dataset.palette = palette;
    shade.style.opacity = dark ? 1 - darkness : darkness;
  }
  front.style.opacity = frontOpacity;
  playback.style.opacity = rearOpacity;
  if (front.hidden !== (frontOpacity === 0)) front.hidden = frontOpacity === 0;
  if (playback.hidden !== (rearOpacity === 0)) playback.hidden = rearOpacity === 0;

  const ready = progress >= (photography ? 1 : .972) && renderedFrame === lastFrame && visibleSprite === stills[lastFrame];
  if (next.hidden === ready) {
    playback.inert = !ready;
    next.hidden = !ready;
    if (prev) prev.hidden = !ready;
    if (dial) dial.hidden = !ready;
    lcd.hidden = !ready;
    if (!ready) morph?.stop();
  }
  if (ready) {
    const positionControl = (button, [controlX, controlY]) => {
      button.style.transform = 'translate3d(' + (x + controlX * imageScale) + 'px,' +
        (y + controlY * imageScale) + 'px,0) translate(-50%,-50%)';
    };
    const control = turn.control;
    if (dial) {
      dial.style.setProperty('--dial-size', Math.max(48, 100 * imageScale) + 'px');
      dial.style.setProperty('--camera-guide-offset', (rearBottom - control[1]) * imageScale + 'px');
      dial.style.setProperty('--camera-guide-center', (viewWidth / 2 - x - control[0] * imageScale) + 'px');
    }
    positionControl(dial || next, control);
    if (focusPlayback) {
      next.focus({ preventScroll: true });
      focusPlayback = false;
    }
  }
}

function updateGallery() {
  if (!galleryPanel) return;
  const afterTurn = window.scrollY - sceneTop - travel;
  // Keep the preview in place for the same scroll distance as the pinned rear camera.
  const offset = Math.min(0, Math.max(-galleryHold, afterTurn - galleryHold));
  if (offset !== galleryOffset) {
    galleryOffset = offset;
    gallerySection.style.setProperty('--gallery-hold-offset', offset + 'px');
  }
  const preview = 1 - smooth(galleryHold, galleryHold + galleryTravel, afterTurn);
  if (preview === galleryPreview) return;
  galleryPreview = preview;
  galleryPanel.style.setProperty('--gallery-preview', preview);
}

function render(now) {
  tick = 0;
  if (!running) return;
  const resized = resizePending;
  if (resized) {
    const previousTravel = travel;
    const previousHold = galleryHold;
    const offset = window.scrollY - sceneTop;
    measure();
    resizePending = false;
    if (photography && offset > 0 && offset <= previousTravel + previousHold &&
        (travel !== previousTravel || galleryHold !== previousHold)) {
      // Keep the current camera pose or playback position when the pinned scene changes size.
      const turnPosition = clamp(offset / previousTravel);
      const playbackPosition = previousHold ? clamp((offset - previousTravel) / previousHold) : 0;
      const top = sceneTop + Math.round(travel * turnPosition + galleryHold * playbackPosition);
      window.scrollTo({ top, behavior: 'instant' });
    }
  }
  updateGallery();

  const motion = scene.dataset.motion === 'scroll';
  const target = motion ? clamp((window.scrollY - sceneTop) / travel) : 1;
  // Photography uses eased poses on the scroll itself so its final frame and gallery meet at the same position.
  const easeScroll = motion && !photography;
  const interval = lastTime ? now - lastTime : 16.7;
  const difference = target - progress;
  progress = !easeScroll || Math.abs(difference) < .003
    ? target
    : progress + difference * (1 - Math.exp(-interval / 40));
  if (Math.abs(progress - target) <= .003) progress = target;

  const targetFrame = Math.round(progress * lastFrame);
  if (photography && targetFrame > 0 && targetFrame < lastFrame) {
    // The preview covers quick turns. Request the full-size sheet in use and look ahead in the turn's direction.
    const direction = progress < renderedProgress ? -1 : 1;
    const nextFrame = Math.max(0, Math.min(lastFrame - 1, targetFrame + direction * 5));
    requestAtlas(Math.floor(targetFrame / cellsPerAtlas));
    requestAtlas(Math.floor(nextFrame / cellsPerAtlas));
  }
  // The first three frames share the same pose. Keep the full-size still through that hold.
  const index = closestFrame(photography && targetFrame < 3 ? 0 : targetFrame);
  const changed = index >= 0 && displayFrame(index);
  if (resized || changed || progress !== renderedProgress || focusPlayback) {
    updateView();
    renderedProgress = progress;
  }

  const settling = Math.abs(progress - target) > .003;
  lastTime = settling ? now : 0;
  if (settling) requestRender();
}

function requestRender() {
  if (running && !tick) tick = requestAnimationFrame(render);
}

function onScroll() {
  if (!running) return;
  if (photography) {
    if (galleryPreview !== 0 || window.scrollY < sceneTop + travel + galleryHold + galleryTravel) requestRender();
    return;
  }
  if (progress === 1 && window.scrollY >= sceneTop + travel) return;
  if (tick) cancelAnimationFrame(tick);
  render(performance.now());
}

function configureMotion(restart = false) {
  if (!running) return;
  scene.dataset.motion = 'scroll';
  if (replay) replay.textContent = 'Replay camera turn';
  if (!photography) turn.atlases.forEach((_, index) => requestAtlas(index));
  if (restart) {
    window.scrollTo({ top: window.scrollY + scene.getBoundingClientRect().top, behavior: 'instant' });
    progress = 0;
    focusPlayback = false;
  } else {
    measure();
    progress = clamp((window.scrollY - sceneTop) / travel);
  }
  resizePending = true;
  requestRender();
}

function receiveFallback() {
  running = false;
  if (tick) cancelAnimationFrame(tick);
  morph?.stop();
  surface.hidden = true;
  next.hidden = true;
  if (prev) prev.hidden = true;
  if (dial) dial.hidden = true;
  if (replay) replay.hidden = true;
  scene.dataset.render = 'image';
  scene.dataset.motion = 'rest';
  scene.dataset.palette = 'dark';
  if (shade) shade.style.opacity = 0;
  playback.style.opacity = 1;
  front.hidden = !photography;
  if (photography) front.style.opacity = 1;
  photoBorder?.style.removeProperty('opacity');
  photoBorder?.removeAttribute('data-sway-paused');
  photoCameraMotion?.setAttribute('data-sway-paused', '');
  gallerySection?.style.removeProperty('--gallery-hold-offset');
  galleryPanel?.style.removeProperty('--gallery-preview');
  playback.hidden = false;
  playback.inert = false;
  fallbackNext.hidden = false;
  if (fallbackPrev) fallbackPrev.hidden = false;
  fallback.hidden = false;
  updateCaption(currentIndex);
  const instruction = scene.querySelector('#playback-instruction');
  if (instruction) instruction.textContent = 'Use Next photo to browse the gallery.';
  if (focusPlayback) fallbackNext.focus({ preventScroll: true });
}

if (photography) {
  let stageVisible = true;
  const updateSwayVisibility = () => {
    stage.toggleAttribute('data-sway-paused', document.hidden || !stageVisible);
  };
  new IntersectionObserver(([entry]) => {
    stageVisible = entry.isIntersecting;
    updateSwayVisibility();
  }).observe(stage);
  document.addEventListener('visibilitychange', updateSwayVisibility);
  updateSwayVisibility();
}

for (const [button, direction] of [[prev, -1], [next, 1], [fallbackPrev, -1], [fallbackNext, 1]]) {
  if (!button) continue;
  button.addEventListener('click', () => stepPhoto(direction));
  button.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    stepPhoto(event.key === 'ArrowLeft' ? -1 : 1);
  });
}

replay?.addEventListener('click', () => {
  if (location.hash === '#camera-playback') {
    const url = new URL(location.href);
    url.hash = '';
    try { history.replaceState(null, '', url); } catch {}
  }
  configureMotion(true);
  front.hidden = false;
  scene.querySelector('#skip-turn, #page-title')?.focus({ preventScroll: true });
});

for (const link of document.querySelectorAll('a[href="#camera-playback"]')) {
  link.addEventListener('click', event => {
    if (scene.dataset.motion === 'rest') {
      event.preventDefault();
      (running ? next : fallbackNext).focus({ preventScroll: true });
      return;
    }
    focusPlayback = true;
    requestRender();
  });
}

async function start() {
  model.style.width = turn.width + 'px';
  model.style.height = turn.height + 'px';
  alignLCD();
  if (poster) {
    poster.style.setProperty('--photo-poster-scale', turn.width / lensBounds.width);
    poster.style.setProperty('--photo-poster-offset-x', frontOffsetX / lensBounds.width);
    poster.style.setProperty('--photo-poster-offset-y', frontOffsetY / lensBounds.width);
  }
  poster?.addEventListener('load', () => {
    renderedProgress = -1;
    requestRender();
  });

  const first = loadSprite(turn.lens, 0, 'still');
  const last = loadSprite(turn.rear, lastFrame, 'still');
  if (photography) void loadSprite(turn.preview.file, 0, 'preview');
  if (!(await first)) return receiveFallback();

  running = true;
  scene.dataset.render = 'frames';
  surface.hidden = false;
  if (replay) replay.hidden = false;
  configureMotion();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', () => {
    resizePending = true;
    requestRender();
  }, { passive: true });
  if (location.hash === '#camera-playback' && scene.dataset.motion === 'scroll') {
    focusPlayback = photography;
    playbackAnchor?.scrollIntoView();
  }

  if (!(await first) || !(await last)) receiveFallback();
  if (photography && location.hash && location.hash !== '#main') {
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }
}

if (photos.length) {
  void start();
  loadPhoto(0).then(image => {
    if (image && currentIndex === 0 && !photoLayer) showPhoto(image, 1);
    if (photos.length > 1) void loadPhoto(1);
  });
}
