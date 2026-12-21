// Local persistence (localStorage). Data is scoped to the verified wallet, or "anon".
import { useSyncExternalStore } from 'react';
import type { StrategyDefinition } from './quant';
import { sha256, randomHex } from './hash';

export type JobKind = 'backtest' | 'optimize' | 'simulate' | 'portfolio';
export type JobStatus = 'QUEUED' | 'RUNNING' | 'AWAITING_PAYMENT' | 'COMPLETED' | 'FAILED';
export type Job = {
  id: string; kind: JobKind; label: string; status: JobStatus; createdAt: number; durationMs?: number;
  inputHash: string; input: Record<string, unknown>; metrics?: Record<string, string | number>; error?: string;
  payment?: { txHash: string; amount: number };
};
export type StrategyVersion = { version: number; hash: string; createdAt: number; definition: StrategyDefinition };
export type SavedStrategy = { id: string; name: string; symbol: string; versions: StrategyVersion[] };
export type Receipt = { txHash: string; amount: number; quoteId: string; at: number; chainId: number };

type DB = { jobs: Job[]; strategies: SavedStrategy[]; watchlist: string[]; receipts: Receipt[]; };
const empty = (): DB => ({ jobs: [], strategies: [], watchlist: ['BTC/USD', 'ETH/USD'], receipts: [] });

const pageStart = Date.now();
let owner = localStorage.getItem('nokio.session.owner') || 'anon';
let db: DB = load();
const listeners = new Set<() => void>();
let version = 0;

function load(): DB {
  try {
    const d: DB = { ...empty(), ...JSON.parse(localStorage.getItem(`nokio.db.${owner}`) || '{}') };
    // Jobs live in this page's worker, so one still RUNNING from an earlier page load can never finish.
    d.jobs = d.jobs.map(j => (j.status === 'RUNNING' && j.createdAt < pageStart ? { ...j, status: 'FAILED', error: 'Interrupted: the page was closed or reloaded before the job finished.' } : j));
    return d;
  } catch { return empty(); }
}
function save() {
  localStorage.setItem(`nokio.db.${owner}`, JSON.stringify(db));
  version++;
  listeners.forEach(l => l());
}
export function setOwner(addr: string | null) {
  owner = addr ? addr.toLowerCase() : 'anon';
  localStorage.setItem('nokio.session.owner', owner);
  db = load(); version++; listeners.forEach(l => l());
}
export function useDB(): DB {
  useSyncExternalStore(cb => { listeners.add(cb); return () => listeners.delete(cb); }, () => version);
  return db;
}
export const getDB = () => db;

const uid = (p: string) => `${p}_${randomHex(6)}`;

export function addJob(j: Pick<Job, 'kind' | 'label' | 'inputHash' | 'input'>): Job {
  const job: Job = { ...j, id: uid('job'), status: 'RUNNING', createdAt: Date.now() };
  db.jobs = [job, ...db.jobs].slice(0, 200); save(); return job;
}
export function updateJob(id: string, patch: Partial<Job>) {
  db.jobs = db.jobs.map(j => (j.id === id ? { ...j, ...patch } : j)); save();
}

export async function saveStrategy(def: StrategyDefinition, existingId?: string): Promise<SavedStrategy> {
  const hash = await sha256(JSON.stringify(def));
  const found = db.strategies.find(s => s.id === existingId) || db.strategies.find(s => s.name === def.name);
  if (found) {
    if (found.versions[0]?.hash !== hash) found.versions.unshift({ version: found.versions.length + 1, hash, createdAt: Date.now(), definition: def });
    found.symbol = def.symbol;
    db.strategies = [...db.strategies]; save(); return found;
  }
  const s: SavedStrategy = { id: uid('str'), name: def.name, symbol: def.symbol, versions: [{ version: 1, hash, createdAt: Date.now(), definition: def }] };
  db.strategies = [s, ...db.strategies]; save(); return s;
}
export function deleteStrategy(id: string) { db.strategies = db.strategies.filter(s => s.id !== id); save(); }

export function toggleWatch(sym: string) {
  db.watchlist = db.watchlist.includes(sym) ? db.watchlist.filter(s => s !== sym) : [...db.watchlist, sym]; save();
}

export function addReceipt(r: Receipt) { db.receipts = [r, ...db.receipts]; save(); }
