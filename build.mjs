import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { build } from 'vite';
import { syncPhotos } from './scripts/sync-photos.mjs';

await syncPhotos();

// Build independent entry points for the static pages.
const entries = {
  photography: 'src/photography.jsx',
  home: 'src/home.jsx',
  'camera-experiment': 'src/camera-experiment.js'
};

for (const [name, entry] of Object.entries(entries)) {
  await build({
    configFile: false,
    define: { 'process.env.NODE_ENV': '"production"' },
    oxc: { jsx: { runtime: 'automatic' } },
    build: {
      outDir: 'Assets',
      emptyOutDir: false,
      copyPublicDir: false,
      lib: {
        entry,
        name: 'CameraExperiment',
        formats: [name === 'camera-experiment' ? 'iife' : 'es'],
        cssFileName: name,
        fileName: () => `${name}.js`
      },
      minify: true
    }
  });
}

const notices = [
  ['React', 'node_modules/react/LICENSE'],
  ['React DOM', 'node_modules/react-dom/LICENSE'],
  ['Scheduler', 'node_modules/scheduler/LICENSE'],
  ['Anime.js', 'node_modules/animejs/LICENSE.md'],
  ['Three.js', 'node_modules/three/LICENSE'],
  ['Hugeicons React', 'node_modules/@hugeicons/react/LICENSE.md'],
  ['Hugeicons Free Icons', 'node_modules/@hugeicons/core-free-icons/LICENSE.md'],
  ['Doto', 'node_modules/@fontsource/doto/LICENSE'],
  ['React Bits', 'src/react-bits/REACT-BITS-LICENSE.md']
];
const licenseText = await Promise.all(notices.map(async ([name, path]) =>
  name + '\n\n' + (await readFile(path, 'utf8')).trim()
));
const oglReadme = await readFile('node_modules/ogl/README.md', 'utf8');
licenseText.push('OGL\n\n' + oglReadme.split('## Unlicense')[1].trim());
await writeFile('Assets/site.LICENSE.txt', licenseText.join('\n\n---\n\n') + '\n');
await copyFile('node_modules/@fontsource/doto/files/doto-latin-700-normal.woff2', 'Assets/doto-latin-700.woff2');
