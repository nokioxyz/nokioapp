import { StrictMode, lazy, Suspense, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import './styles/global.css';
import { WalletProvider } from './lib/wallet';
import { loadSite, useSite } from './lib/site';
import Landing from './pages/Landing';
import Markets, { Asset } from './pages/Markets';
import TokenPage from './pages/Token';
import { Compute, Agents, Pricing, Docs, Status, Changelog, Planned, Legal, NotFound } from './pages/Public';

const AppLayout = lazy(() => import('./pages/app/Layout'));
const Lab = lazy(() => import('./pages/app/Lab'));
const Strategies = lazy(() => import('./pages/app/Lab').then(m => ({ default: m.Strategies })));
const StrategyDetail = lazy(() => import('./pages/app/Lab').then(m => ({ default: m.StrategyDetail })));
const Optimizer = lazy(() => import('./pages/app/Research').then(m => ({ default: m.Optimizer })));
const Simulation = lazy(() => import('./pages/app/Research').then(m => ({ default: m.Simulation })));
const Portfolio = lazy(() => import('./pages/app/Research').then(m => ({ default: m.Portfolio })));
const Overview = lazy(() => import('./pages/app/Account').then(m => ({ default: m.Overview })));
const Jobs = lazy(() => import('./pages/app/Account').then(m => ({ default: m.Jobs })));
const JobDetail = lazy(() => import('./pages/app/Account').then(m => ({ default: m.JobDetail })));
const Wallet = lazy(() => import('./pages/app/Account').then(m => ({ default: m.Wallet })));
const AgentKeys = lazy(() => import('./pages/app/Account').then(m => ({ default: m.AgentKeys })));
const Admin = lazy(() => import('./pages/Admin'));
const Settings = lazy(() => import('./pages/app/Account').then(m => ({ default: m.Settings })));

function ScrollTop() {
  const { pathname } = useLocation();
  useEffect(() => { if (!pathname.startsWith('/app')) scrollTo(0, 0); }, [pathname]);
  return null;
}

const Loading = () => <div className="row muted" style={{ padding: 40 }}><span className="spinner" /> Loading…</div>;

function App() {
  useSite();
  return (
    <WalletProvider>
      <BrowserRouter>
        <ScrollTop />
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/index.html" element={<Landing />} />
            <Route path="/markets" element={<Markets />} />
            <Route path="/markets/:assetId" element={<Asset />} />
            <Route path="/token" element={<TokenPage />} />
            <Route path="/compute" element={<Compute />} />
            <Route path="/agents" element={<Agents />} />
            <Route path="/pricing" element={<Pricing />} />
            <Route path="/docs" element={<Docs />} />
            <Route path="/docs/api" element={<Docs api />} />
            <Route path="/status" element={<Status />} />
            <Route path="/changelog" element={<Changelog />} />
            <Route path="/marketplace" element={<Planned title="Strategy marketplace" body="Publish validated strategy definitions with transparent out-of-sample metrics and automatic creator and compute revenue splits. Arbitrary code execution stays off until isolated sandboxes exist." />} />
            <Route path="/arena" element={<Planned title="Research arena" body="Forward-tested strategy evaluation and reproducible benchmark competitions between human quants and autonomous agents." />} />
            <Route path="/gpu-pool" element={<Planned title="Shared GPU pool" body="A scheduling layer that batches compatible Monte Carlo and optimization workloads across shared CUDA accelerators, with strict tenant isolation." />} />
            <Route path="/training" element={<Planned title="Agent and model training" body="Dedicated GPU workflows for walk-forward feature engineering and policy training on historical data." />} />
            <Route path="/terms" element={<Legal kind="terms" />} />
            <Route path="/privacy" element={<Legal kind="privacy" />} />
            <Route path="/risk" element={<Legal kind="risk" />} />
            <Route path="/app" element={<AppLayout />}>
              <Route index element={<Overview />} />
              <Route path="lab" element={<Lab />} />
              <Route path="strategies" element={<Strategies />} />
              <Route path="strategies/:id" element={<StrategyDetail />} />
              <Route path="optimizer" element={<Optimizer />} />
              <Route path="simulation" element={<Simulation />} />
              <Route path="portfolio" element={<Portfolio />} />
              <Route path="jobs" element={<Jobs />} />
              <Route path="jobs/:id" element={<JobDetail />} />
              <Route path="wallet" element={<Wallet />} />
              <Route path="agents" element={<AgentKeys />} />
              <Route path="settings" element={<Settings />} />
            </Route>
            <Route path="/admin" element={<Admin />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </WalletProvider>
  );
}

loadSite();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
