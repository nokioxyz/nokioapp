# Nokio: particle AI research site

A futuristic landing page (a particle human driven by scroll and the pointer) plus a full quant research workspace.

```bash
npm install
npm run dev       # site on http://localhost:5173, API on 127.0.0.1:8787 (proxied at /api)
npm run build     # static output in dist/
npm start         # serves dist/ and the API from one process
npm run test:api  # API tests
```

## Where things live
- `src/config.ts`: brand name, token ($ticker, contract address, buy link), chain, USDG, payments, pricing and holder tiers. **Rename the project here.** The CA, X and GitHub values are defaults: once saved in `/admin`, the saved values win.
- `src/components/particles/`: SDF head model (`headField.ts`) and the WebGL stage with scroll scenes (`ParticleHuman.tsx`, `SCENES`).
- `src/lib/quant.ts`: deterministic engine (indicators, backtest with splits, optimizer, Cholesky Monte Carlo, portfolio risk). It runs in a Web Worker (`worker.ts`).
- `src/lib/market.ts`: crypto from Binance public API. Equities and ETFs are a seeded **synthetic** series, labelled as such, until you plug in a licensed feed.
- `src/lib/wallet.tsx`: EIP-1193 wallet, sign-in by signature, Robinhood Chain switch, balances, USDG transfer and receipt verification (viem).
- `src/lib/store.ts`: local persistence (strategies, jobs, keys, receipts) scoped per verified wallet.

- `server/`: REST v1, MCP, wallet sign-in and API keys. Runs on Node 24+ with no build step and stores data in `data/nokio.db` (SQLite).

## Server settings (environment variables)
- `NOKIO_HOSTS`: comma-separated public hosts, for example `example.com`. **Required in production**: wallet sign-in is refused on any other host.
- `HOST` (default `127.0.0.1`; use `0.0.0.0` in a container) and `PORT` (default `8787`).
- `NOKIO_DB`: database file. The host needs a persistent disk, so serverless platforms such as Vercel can only serve the static site.
- `NOKIO_ADMINS`: comma-separated wallet addresses allowed to read `GET /api/v1/admin/overview` (feedback and GPU requests).
- `NOKIO_ADMIN_PASSWORD`: password for the admin panel at `/admin`, where the contract address, X and GitHub links are changed. Locally it is read from `.env`, which git ignores. Without it the panel is off. It needs the API server, so it does not work on a static host.
- `TRUST_PROXY=1`: read the client address from `X-Forwarded-For`. Set it only behind your own reverse proxy.

## Not included yet
An LLM for strategy synthesis (a local rule parser is used now) and a licensed equities feed.
