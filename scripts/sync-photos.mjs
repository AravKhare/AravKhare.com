import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';

const run = promisify(execFile);
export const photoFolders = { gallery: 'Assets/GalleryImages', camera: 'Assets/CameraImages' };
export const photoExtensions = /\.(?:jpe?g|png|webp|avif|gif|bmp|tiff?)$/i;
const output = 'Assets/photos';
const cacheFile = join(output, '.import-cache.json');
const isoTags = ['ISOSpeedRatings', 'PhotographicSensitivity', 'ISOSpeed', '0x8833'];
const captureTags = ['Make', 'Model', ...[...isoTags, 'ExposureTime', 'FNumber', 'DateTimeOriginal']
  .flatMap(tag => [`ExifIFD/${tag}`, tag])];
const captureDateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
});
const compare = new Intl.Collator('en', { numeric: true }).compare;
const escape = value => String(value).replace(/[&<>"]/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]);
const slug = name => basename(name, extname(name)).normalize('NFKD').toLowerCase()
  .replace(/\p{Mark}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function readCache() {
  try { return JSON.parse(await readFile(cacheFile, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

async function replaceFile(temp, path) {
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(temp, path);
      return;
    } catch (error) {
      if (attempt === 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
      await delay(25 * (attempt + 1));
    }
  }
}

async function saveText(path, contents) {
  if (await readFile(path, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
  }) === contents) return;
  const temp = path + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, contents);
    await replaceFile(temp, path);
  } finally {
    await unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}

// Reading a JPEG as one image also handles phone photos with invalid MPF offsets.
const photoInputFormat = path => /\.jpe?g$/i.test(path) ? ['-f', 'image2'] : [];

function positiveNumber(value = '') {
  const [numerator, denominator = '1'] = value.split(/[:/]/);
  const number = Number(numerator) / Number(denominator);
  return Number.isFinite(number) && number > 0 ? number : undefined;
}

function captureDate(value) {
  const match = value?.trim().match(/^(\d{4})[:\-](\d{2})[:\-](\d{2})(?:\s|T|$)/);
  if (!match || match[1] === '0000') return null;
  const date = match.slice(1).join('-');
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(date) ? date : null;
}

async function readCapture(input) {
  let stdout;
  try {
    ({ stdout } = await run('ffprobe', ['-v', 'error', ...photoInputFormat(input), '-select_streams', 'v:0',
      '-read_intervals', '%+#1', '-show_entries', `frame_tags=${captureTags.join(',')}`, '-of', 'json', input]));
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Install ffprobe on PATH to import gallery capture details.', { cause: error });
    return { date: null };
  }
  const tags = JSON.parse(stdout).frames?.[0]?.tags ?? {};
  const tag = name => tags[`ExifIFD/${name}`] ?? tags[name];
  const make = tags.Make?.trim().replace(/\s+(?:corporation|corp\.?|inc\.?)$/i, '');
  const model = tags.Model?.trim();
  const device = make && model && !model.toLowerCase().startsWith(make.toLowerCase())
    ? `${make} ${model}` : model || make || undefined;
  return {
    device,
    iso: isoTags.map(name => positiveNumber(tag(name))).find(Boolean),
    shutter: positiveNumber(tag('ExposureTime')),
    aperture: positiveNumber(tag('FNumber')),
    date: captureDate(tag('DateTimeOriginal'))
  };
}

function shutterLabel(seconds) {
  const reciprocal = 1 / seconds;
  const rounded = Math.round(reciprocal);
  return seconds < 1 && Math.abs(reciprocal - rounded) <= reciprocal * .01
    ? `1/${rounded} s` : `${Number(seconds.toPrecision(3))} s`;
}

async function renderImage(photo, filename, limit, quality, previous) {
  const src = output + '/' + filename;
  const signature = [photo.hash, limit, quality].join(':');
  if (previous?.signature === signature && await stat(src).then(file => file.isFile(), () => false)) return previous;
  const temp = src + '.' + randomUUID() + '.tmp.webp';
  try {
    await run('ffmpeg', ['-y', '-v', 'error', '-filter_threads', '1', '-threads', '1',
      ...photoInputFormat(photo.input), '-i', photo.input, '-map', '0:v:0', '-map_metadata', '-1',
      '-vf', `scale='min(iw,${limit})':'min(ih,${limit})':force_original_aspect_ratio=decrease`,
      '-frames:v', '1', '-c:v', 'libwebp', '-quality', String(quality), temp]);
    const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', temp]);
    const [width, height] = stdout.trim().split(',').map(Number);
    if (!(width && height)) throw new Error('Image dimensions could not be read');
    await replaceFile(temp, src);
    return { signature, src, width, height };
  } catch (error) {
    await unlink(temp).catch(() => {});
    const reason = error.code === 'ENOENT' ? 'Install FFmpeg and ffprobe on PATH.' : error.stderr?.trim() || error.message;
    throw new Error(`Could not import ${photo.input}. ${reason}`, { cause: error });
  }
}

function imageUrl(image) {
  const version = createHash('sha256').update(image.signature).digest('hex').slice(0, 12);
  return `../${image.src}?v=${version}`;
}

function imageAttributes(image) {
  return `src="${imageUrl(image)}" width="${image.width}" height="${image.height}"`;
}

function galleryCard(photo) {
  const { device, iso, shutter, aperture, date } = photo.thumb.capture;
  const settings = [iso && `ISO ${iso}`, shutter && shutterLabel(shutter), aperture && `f/${Number(aperture.toFixed(2))}`]
    .filter(Boolean).join(' · ');
  const label = device || (settings ? '' : 'Camera settings unavailable');
  const dateMarkup = date ? `\n                <time class="photo-capture-date" datetime="${date}">${captureDateFormat.format(new Date(`${date}T00:00:00Z`))}</time>` : '';
  return `<figure class="frame" data-title="${escape(photo.title)}">
              <a class="frame-image" href="${imageUrl(photo.full)}" id="${photo.id}" aria-label="Enlarge ${escape(photo.title)}">
                <img ${imageAttributes(photo.thumb)} alt="${escape(photo.alt)}" loading="lazy" decoding="async">${dateMarkup}
              </a>
              <figcaption>${label ? `<span class="photo-caption-device">${escape(label)}</span>` : ''}${settings ? `<span class="photo-caption-settings">${escape(settings)}</span>` : ''}</figcaption>
            </figure>`;
}

async function writeBlocks(path, blocks) {
  let html = await readFile(path, 'utf8');
  const lineEnd = html.includes('\r\n') ? '\r\n' : '\n';
  for (const [name, content] of Object.entries(blocks)) {
    const start = '<!-- photos:' + name + ' -->';
    const end = '<!-- /photos:' + name + ' -->';
    const pattern = new RegExp('(' + start + ')[\\s\\S]*?(' + end + ')');
    if (!pattern.test(html)) throw new Error(`Missing photo block ${name} in ${path}`);
    html = html.replace(pattern, (_, opening, closing) =>
      [opening, content.replaceAll('\n', lineEnd), closing].join(lineEnd));
  }
  await saveText(path, html);
}

export async function syncPhotos() {
  const settings = JSON.parse(await readFile('scripts/photo-details.json', 'utf8'));
  const previous = await readCache();
  const photos = [];
  const byContent = new Map();
  const ids = new Set(['lanyard']);
  for (const [collection, folder] of Object.entries(photoFolders)) {
    const files = await readdir(folder, { withFileTypes: true }).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    for (const { name } of files.filter(file => file.isFile() && photoExtensions.test(file.name)).sort((a, b) => compare(a.name, b.name))) {
      const input = join(folder, name);
      const hash = createHash('sha256').update(await readFile(input)).digest('hex');
      let photo = byContent.get(hash);
      if (!photo) {
        photo = { name, input, hash };
        byContent.set(hash, photo);
        photos.push(photo);
      }
      photo[collection] = true;
    }
  }

  for (const [filename, entry] of Object.entries(previous)) {
    if (!/^[a-z0-9-]+\.webp$/.test(filename) || filename.endsWith('-large.webp')) continue;
    const photo = byContent.get(entry.signature.split(':')[0]);
    const id = basename(filename, '.webp');
    if (photo && !photo.id && !ids.has(id)) {
      photo.id = id;
      ids.add(id);
    }
  }
  for (const photo of photos) {
    if (!photo.id) {
      let id = slug(photo.name) || 'photo';
      if (ids.has(id) || id.endsWith('-large')) id += '-' + photo.hash.slice(0, 12);
      while (ids.has(id)) id += '-photo';
      photo.id = id;
      ids.add(id);
    }
    const label = basename(photo.name, extname(photo.name)).replace(/[_-]+/g, ' ').trim() || 'Photo';
    [photo.title, photo.alt] = settings.captions[photo.id] ?? [label, label];
  }

  await mkdir(output, { recursive: true });
  const cache = {};
  const queue = photos.values();
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (const photo of queue) {
      const thumbnail = photo.id + '.webp';
      photo.thumb = cache[thumbnail] = await renderImage(photo, thumbnail, photo.camera ? 768 : 640, 74, previous[thumbnail]);
      if (photo.gallery) {
        if (!Object.hasOwn(photo.thumb.capture ?? {}, 'date')) photo.thumb.capture = await readCapture(photo.input);
        const large = photo.id + '-large.webp';
        photo.full = cache[large] = await renderImage(photo, large, 1680, 82, previous[large]);
      }
    }
  }));

  const ordered = (items, preference) => [
    ...preference.map(id => items.find(photo => photo.id === id)).filter(Boolean),
    ...items.filter(photo => !preference.includes(photo.id))
  ];
  const gallery = photos.filter(photo => photo.gallery);
  const camera = ordered(photos.filter(photo => photo.camera), [...new Set([settings.cameraOpeningPhoto, ...settings.cameraOrder])]);
  const first = camera[0];
  await writeBlocks('photography/index.html', {
    camera: camera.map(photo =>
      `            <img ${imageAttributes(photo.thumb)} alt="" data-title="${escape(photo.title)}" data-description="${escape(photo.alt)}">`
    ).join('\n'),
    status: `            <span id="photo-title">${escape(first?.title ?? '')}</span>
            <span id="photo-count">${first ? '1 of ' + camera.length : ''}</span>
            <span id="photo-description">${escape(first?.alt ?? '')}</span>`,
    fallback: first ? `            <a href="${imageUrl(first.thumb)}"><img ${imageAttributes(first.thumb)} loading="lazy" alt="${escape(first.alt)}"></a>
            <figcaption>${escape(first.title)}</figcaption>` : '',
    gallery: gallery.length ? gallery.map(photo => '            ' + galleryCard(photo)).join('\n') : '            <p>No gallery photos yet.</p>'
  });
  await saveText(cacheFile, JSON.stringify(Object.fromEntries(Object.entries(cache).sort(([a], [b]) => compare(a, b))), null, 2) + '\n');
  for (const name of Object.keys(previous)) {
    if (!cache[name] && /^[a-z0-9-]+\.webp$/.test(name)) {
      await unlink(join(output, name)).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
  }
  return { gallery: gallery.length, camera: camera.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { gallery, camera } = await syncPhotos();
  console.log(`Photos ready: ${gallery} gallery, ${camera} camera.`);
}
