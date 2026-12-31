import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error ESM helper without d.ts
import { fetchAndExtractRecipeUrl } from './server/recipeExtractor.mjs';

function recipeUrlImportPlugin(): Plugin {
  const attachMiddleware = (middlewares: {
    use: (path: string, handler: (req: any, res: any, next: () => void) => void) => void;
  }) => {
    middlewares.use('/api/import-url', async (req, res, next) => {
      if (req.method !== 'POST') {
        next();
        return;
      }
      let body = '';
      for await (const chunk of req) {
        body += chunk;
      }
      try {
        const parsed = JSON.parse(body || '{}') as { url?: string };
        const payload = await fetchAndExtractRecipeUrl(parsed.url || '');
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify(payload));
      } catch (err) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : 'Link konnte nicht abgerufen werden.',
          })
        );
      }
    });
  };

  return {
    name: 'kuechenbuch-url-import',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react(), recipeUrlImportPlugin()],
  server: {
    host: true,
    port: 5173,
  },
});
