import { readFileSync } from 'node:fs';
import { Agent } from 'node:https';
import { defineConfig } from 'vite';

const target = process.env.ATLAS_CORE_URL ?? 'https://127.0.0.1:8443';
const caFile = process.env.ATLAS_CORE_CA;
const coreProxy = { target, changeOrigin: true, agent: new Agent(caFile ? { ca: readFileSync(caFile) } : {}) };
export default defineConfig({
  plugins: [{
    name: 'atlas-login-spa-route',
    configureServer(server) {
      // The API and the SPA share /login. Let browser navigation reach Vite's
      // index while POST /login continues through the Core proxy below.
      server.middlewares.use((request, response, next) => {
        if (request.method === 'GET' && request.url?.startsWith('/login')) {
          response.statusCode = 200;
          response.setHeader('content-type', 'text/html; charset=utf-8');
          response.end(readFileSync(new URL('./index.html', import.meta.url)));
          return;
        }
        next();
      });
    }
  }],
  define: {
    'import.meta.env.ATLAS_SIMULATION': JSON.stringify(
      process.env.ATLAS_SIMULATION === '1' || Boolean(process.env.ATLAS_SIMULATOR_URL)
    )
  },
  server: {
    host: '127.0.0.1',
    proxy: {
      '/admin/': coreProxy,
      '/assets': coreProxy,
      '/geo-features': coreProxy,
      '/map/': coreProxy,
      '/observations/history': coreProxy,
      '/objects': coreProxy,
      '/picture': coreProxy,
      '/task-queues': coreProxy,
      '/tasks': coreProxy,
      '/events': { ...coreProxy, ws: true },
      '/login': coreProxy,
      '/logout': coreProxy
    }
  }
});
