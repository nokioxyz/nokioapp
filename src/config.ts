// Single source of truth for brand, token, chain and pricing.
// Rename the project or set the token contract here; every page reads from this file.

export const BRAND = {
  name: 'Nokio',
  tagline: 'The compute layer for trading intelligence.',
  x: 'https://x.com/nokioxyz',
  github: 'https://github.com/',
  email: 'hello@nokio.example',
};

export const TOKEN = {
  ticker: '$NOKIO',
  symbol: 'NOKIO',
  decimals: 18,
  // Leave empty until the contract is deployed. The UI shows "launching soon" and hides buy links.
  ca: '' as `0x${string}` | '',
  buyUrl: '',
};

export const CHAIN = {
  id: 4663,
  hexId: '0x1237',
  name: 'Robinhood Chain',
  rpc: 'https://rpc.mainnet.chain.robinhood.com',
  explorer: 'https://robinhoodchain.blockscout.com',
  testnet: {
    id: 46630,
    hexId: '0xb626',
    name: 'Robinhood Chain Testnet',
    rpc: 'https://rpc.testnet.chain.robinhood.com',
    explorer: 'https://explorer.testnet.chain.robinhood.com',
  },
};

export const USDG = {
  address: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168' as `0x${string}`,
  decimals: 6,
};

// Payments stay disabled until a treasury address is set and you flip this on.
export const PAYMENTS = {
  enabled: false,
  treasury: '' as `0x${string}` | '',
  quoteTtlSeconds: 900,
};

export type ComputeTier = {
  id: 'free' | 'standard' | 'advanced' | 'deep' | 'gpu';
  name: string;
  price: number; // USDG
  engine: string;
  maxBars: number;
  maxEvals: number;
  maxPaths: number;
  available: boolean;
  features: string[];
};

export const PRICING: ComputeTier[] = [
  {
    id: 'free', name: 'Free Research', price: 0, engine: 'Quantitative Compute', maxBars: 500, maxEvals: 36, maxPaths: 1000, available: true,
    features: ['Live crypto market directory', 'Backtests up to 500 bars', 'Parameter search up to 36 runs', 'Monte Carlo up to 1,000 paths'],
  },
  {
    id: 'standard', name: 'Standard Compute', price: 0.49, engine: 'Strategy synthesis', maxBars: 1500, maxEvals: 100, maxPaths: 2500, available: true,
    features: ['Plain-language strategy builder', 'Backtests up to 1,500 bars', 'Train, validation and out-of-sample splits', 'Explanations grounded in computed metrics'],
  },
  {
    id: 'advanced', name: 'Advanced Compute', price: 1.99, engine: 'Quantitative Compute', maxBars: 3000, maxEvals: 250, maxPaths: 5000, available: true,
    features: ['Grid search up to 250 combinations', 'Parameter stability heatmaps', 'Monte Carlo VaR and expected shortfall', 'Portfolio correlation and stress tests'],
  },
  {
    id: 'deep', name: 'Deep Compute', price: 4.99, engine: 'Quantitative Compute', maxBars: 5000, maxEvals: 500, maxPaths: 10000, available: true,
    features: ['Grid search up to 500 combinations', 'Monte Carlo up to 10,000 paths', 'Three stress regimes per run', 'Priority queue'],
  },
  {
    id: 'gpu', name: 'GPU Accelerated', price: 0, engine: 'GPU · planned', maxBars: 0, maxEvals: 0, maxPaths: 0, available: false,
    features: ['Large parameter searches', 'High-volume Monte Carlo', 'Model training', 'Parallel strategy evaluation'],
  },
];

export type HolderTier = {
  name: string;
  min: number;
  discount: number;
  maxBars: number;
  maxEvals: number;
  maxPaths: number;
  perks: string;
};

export const HOLDER_TIERS: HolderTier[] = [
  { name: 'Observer', min: 0, discount: 0, maxBars: 500, maxEvals: 36, maxPaths: 1000, perks: 'Free Research plus standard pay-per-job USDG quotes' },
  { name: 'Researcher', min: 250_000, discount: 25, maxBars: 1500, maxEvals: 100, maxPaths: 2500, perks: '25% lower quote rate and longer train, validation and test windows' },
  { name: 'Strategist', min: 1_000_000, discount: 50, maxBars: 3000, maxEvals: 250, maxPaths: 5000, perks: '50% lower quote rate, 2D stability surfaces and priority routing' },
  { name: 'Autonomous Desk', min: 5_000_000, discount: 100, maxBars: 5000, maxEvals: 500, maxPaths: 10000, perks: 'No platform surcharge on CPU runs, multi-agent key quotas, first GPU access' },
];

export function tierForBalance(balance: number): HolderTier {
  let t = HOLDER_TIERS[0];
  for (const h of HOLDER_TIERS) if (balance >= h.min) t = h;
  return t;
}
