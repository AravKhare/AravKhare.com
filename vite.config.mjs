import { dirname, extname, resolve } from 'node:path';
import { photoExtensions, photoFolders, syncPhotos } from './scripts/sync-photos.mjs';

export default {
  appType: 'mpa',
  plugins: [{
    name: 'local-photo-folders',
    async configureServer(server) {
      await syncPhotos();
      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url, 'http://localhost');
        if (url.pathname !== '/photography') return next();
        response.writeHead(308, { Location: '/photography/' + url.search });
        response.end();
      });
      const folders = new Set(Object.values(photoFolders).map(folder => resolve(folder)));
      let scheduled;
      let pending = Promise.resolve();
      const onPhotoChange = (event, path) => {
        if (!['add', 'change', 'unlink'].includes(event) ||
            !folders.has(dirname(resolve(path))) || !photoExtensions.test(extname(path))) return;
        clearTimeout(scheduled);
        scheduled = setTimeout(() => {
          pending = pending.then(syncPhotos).catch(error => server.config.logger.error(error.message));
        }, 300);
      };
      server.watcher.on('all', onPhotoChange);
      server.httpServer?.once('close', () => {
        clearTimeout(scheduled);
        server.watcher.off('all', onPhotoChange);
      });
    }
  }]
};
