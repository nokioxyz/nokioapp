import { spawn } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const API_PORT = process.env.API_PORT || '8787';

/** `npm run dev` also starts the API. It restarts when server or shared code changes. */
function apiServer(): Plugin {
  return {
    name: 'nokio-api',
    apply: 'serve',
    configureServer(vite) {
      const start = () => spawn(process.execPath, ['server/index.ts'], { cwd: vite.config.root, env: { ...process.env, PORT: API_PORT }, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
      let child = start();
      vite.watcher.on('change', f => {
        if (!/[\\/](server|lib|src)[\\/][^\\/]+\.ts$/.test(f) || f.endsWith('.test.ts')) return;
        const next = () => { child = start(); };
        if (child.exitCode !== null) next(); else { child.once('exit', next); child.kill(); }
      });
      vite.httpServer?.once('close', () => { child.removeAllListeners('exit'); child.kill(); });
    },
  };
}

// Keep the browser's Host header: the sign-in message names the site the visitor is on.
const proxy = { '/api': { target: `http://127.0.0.1:${API_PORT}`, changeOrigin: false } };
export default defineConfig({
  plugins: [react(), apiServer()],
  server: { proxy, watch: { ignored: ['**/data/**', '**/.taste-skill/**'] } },
  preview: { proxy },
  build: { chunkSizeWarningLimit: 1200 },
});
