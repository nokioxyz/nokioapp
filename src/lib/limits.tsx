// Compute limits and the pay-per-job gate. Limits = the larger of the chosen paid tier and the
// wallet's holder tier. A paid tier asks for a USDG transfer only when payments are enabled.
import { useEffect, useState } from 'react';
import { PRICING, PAYMENTS, HOLDER_TIERS, TOKEN, CHAIN, tierForBalance, type ComputeTier } from '../config';
import { useWallet, readBalances, payUsdg, verifyUsdgPayment } from './wallet';
import { addReceipt } from './store';
import { sha256 } from './hash';

export function useHolderTier() {
  const w = useWallet();
  const [tier, setTier] = useState(HOLDER_TIERS[0]);
  useEffect(() => {
    if (w.address && w.verified && TOKEN.ca) readBalances(w.address, CHAIN.id).then(b => setTier(tierForBalance(b.token ?? 0))).catch(() => {});
    else setTier(HOLDER_TIERS[0]);
  }, [w.address, w.verified, TOKEN.ca]);
  return tier;
}

export function useCompute(defaultTier: ComputeTier['id'] = 'free') {
  const w = useWallet();
  const holder = useHolderTier();
  const [tierId, setTierId] = useState<ComputeTier['id']>(defaultTier);
  const tier = PRICING.find(p => p.id === tierId)!;
  const limits = { maxBars: Math.max(tier.maxBars, holder.maxBars), maxEvals: Math.max(tier.maxEvals, holder.maxEvals), maxPaths: Math.max(tier.maxPaths, holder.maxPaths) };
  const price = +(tier.price * (1 - holder.discount / 100)).toFixed(2);
  const needsPayment = PAYMENTS.enabled && price > 0;
  const [payState, setPayState] = useState('');

  /** Settles the quote (if required), then runs the job. */
  async function gate<T>(workload: unknown, run: () => Promise<T>): Promise<T> {
    if (needsPayment) {
      if (!w.address || !w.verified) throw new Error('Connect and verify your wallet to pay for this tier.');
      const quoteId = (await sha256(JSON.stringify({ workload, tierId, at: Date.now() }))).slice(0, 16);
      setPayState(`Confirm ${price} USDG in your wallet…`);
      const tx = await payUsdg(w.address, price);
      setPayState('Waiting for confirmation on Robinhood Chain…');
      let v = { ok: false, reason: '' } as { ok: boolean; reason?: string };
      for (let i = 0; i < 20 && !v.ok; i++) { await new Promise(r => setTimeout(r, 3000)); v = await verifyUsdgPayment(tx, w.address, price); }
      if (!v.ok) { setPayState(''); throw new Error(`Onchain verification failed: ${v.reason}`); }
      addReceipt({ txHash: tx, amount: price, quoteId, at: Date.now(), chainId: CHAIN.id });
      setPayState('');
    }
    return run();
  }

  const selector = (
    <label className="field">
      <span>Compute tier</span>
      <select className="select" value={tierId} onChange={e => setTierId(e.target.value as ComputeTier['id'])}>
        {PRICING.filter(p => p.available).map(p => <option key={p.id} value={p.id}>{p.name} · {p.price ? `${p.price.toFixed(2)} USDG` : 'free'}</option>)}
      </select>
      <small className="faint mono" style={{ fontSize: 11 }}>
        {holder.discount ? `${holder.name} holder · ${holder.discount}% off · ` : ''}
        {price > 0 && !PAYMENTS.enabled ? 'payments off, runs free · ' : ''}
        bars {limits.maxBars} · evals {limits.maxEvals} · paths {limits.maxPaths.toLocaleString()}
      </small>
    </label>
  );
  return { tier, limits, price, needsPayment, gate, payState, selector };
}
