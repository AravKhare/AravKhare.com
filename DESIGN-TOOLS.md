# Design tools

## Local preview

```powershell
npm ci
npm run build
npm run dev
```

Open Vite's URL for the homepage or open `/photography/` directly for Photography. The static host serves the same pages. The build bundles the homepage lanyard and Photography's TechText title, LetterGlitch background, Masonry gallery, and camera controls.

## Add photographs

Use `Assets/GalleryImages` for the gallery and `Assets/CameraImages` for the Nikon LCD. You can copy the same photo into both folders. Vite watches for changes while it runs. Use `npm run photos` to update the WebP files and page markup independently of the JavaScript build.

The importer accepts JPEG, PNG, WebP, AVIF, GIF, BMP, and TIFF. It uses FFmpeg and ffprobe from PATH for new or changed images. GIFs use their first frame. Set titles, descriptions, and camera playback order in `scripts/photo-details.json`.

## Production build

Run `npm run build` after source or photo changes. The deployable pages are `index.html` and `photography/index.html`. Their generated assets are in `Assets`.
