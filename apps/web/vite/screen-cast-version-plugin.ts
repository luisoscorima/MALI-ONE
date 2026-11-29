import { writeFileSync } from 'fs';
import { join } from 'path';
import type { Plugin } from 'vite';

function serveKioskHtml(req: { url?: string }, _res: unknown, next: () => void) {
  const url = req.url ?? '';
  const path = url.split('?')[0];
  if (
    path === '/screen-cast' || path === '/screen-cast/' ||
    path === '/kiosk' || path === '/kiosk/'
  ) {
    req.url = '/screen-cast.html' + url.slice(path.length);
  }
  next();
}

export function screenCastVersionPlugin(): Plugin {
  const buildId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  return {
    name: 'screen-cast-version',
    configureServer(server) {
      server.middlewares.use(serveKioskHtml);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveKioskHtml);
    },
    config(_config, { command }) {
      return {
        define: {
          __SCREEN_CAST_BUILD_ID__: JSON.stringify(
            command === 'build' ? buildId : 'dev',
          ),
        },
      };
    },
    closeBundle() {
      const outDir = join(__dirname, '../dist');
      const payload = {
        buildId,
        builtAt: new Date().toISOString(),
      };
      writeFileSync(
        join(outDir, 'screen-cast-version.json'),
        `${JSON.stringify(payload, null, 2)}\n`,
      );
    },
  };
}
