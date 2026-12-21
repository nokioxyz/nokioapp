// npm run build:server: bundles the API into server-dist/*.js, with no node_modules needed.
// For hosts whose Node cannot run TypeScript files directly (Ubuntu's own package, for example).
import { rolldown } from 'rolldown';
import { fileURLToPath } from 'node:url';

const at = p => fileURLToPath(new URL(p, import.meta.url));
const b = await rolldown({
  input: { index: at('./index.ts'), 'engine-worker': at('./engine-worker.ts') }, platform: 'node',
  plugins: [{ name: 'worker-path', transform: (code, id) => (/[\\/]server[\\/]engine\.ts$/.test(id) ? code.replace('./engine-worker.ts', './engine-worker.js') : null) }],
});
await b.write({ dir: at('../server-dist'), format: 'esm', entryFileNames: '[name].js', chunkFileNames: '[name]-[hash].js', cleanDir: true });
