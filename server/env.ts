// Loads .env from the project root. Import this first: other modules read process.env when they load.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const file = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(file)) process.loadEnvFile(file); // variables already set on the host win
