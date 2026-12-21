// Non-custodial wallet: EIP-1193 injected provider (MetaMask, Rabby, ...), sign-in by signature,
// Robinhood Chain switching, balances and USDG payment verification. Built on viem.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { verifyMessage, encodeFunctionData, type Hex } from 'viem';
import { CHAIN, USDG, PAYMENTS } from '../config';
import { erc20 } from './chain';
import { api, setToken, ApiOffline, ApiFailure } from './api';
export { publicClient, readBalances, verifyUsdgPayment, short } from './chain';
import { setOwner } from './store';
import { randomHex } from './hash';

declare global { interface Window { ethereum?: any } }

type WalletState = {
  address: `0x${string}` | null; chainId: number | null; verified: boolean; busy: boolean; error: string | null;
  connect: () => Promise<void>; verify: () => Promise<void>; disconnect: () => void; switchChain: (testnet?: boolean) => Promise<void>;
  hasProvider: boolean;
};
const Ctx = createContext<WalletState | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [address, setAddress] = useState<`0x${string}` | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const eth = typeof window !== 'undefined' ? window.ethereum : undefined;

  const restore = useCallback((addr: string | null) => {
    const sess = addr ? localStorage.getItem(`nokio.session.${addr.toLowerCase()}`) : null;
    const ok = !!sess && JSON.parse(sess).expires > Date.now();
    setVerified(ok);
    setOwner(ok ? addr : null);
  }, []);

  useEffect(() => {
    if (!eth) { setOwner(null); return; }
    eth.request({ method: 'eth_accounts' }).then((a: string[]) => { const x = (a[0] as `0x${string}`) || null; setAddress(x); restore(x); }).catch(() => {});
    eth.request({ method: 'eth_chainId' }).then((c: string) => setChainId(parseInt(c, 16))).catch(() => {});
    const onAcc = (a: string[]) => { const x = (a[0] as `0x${string}`) || null; setAddress(x); restore(x); };
    const onChain = (c: string) => setChainId(parseInt(c, 16));
    eth.on?.('accountsChanged', onAcc); eth.on?.('chainChanged', onChain);
    return () => { eth.removeListener?.('accountsChanged', onAcc); eth.removeListener?.('chainChanged', onChain); };
  }, [eth, restore]);

  const connect = useCallback(async () => {
    setError(null);
    if (!eth) { setError('No EVM browser wallet detected. Install MetaMask or Rabby.'); return; }
    setBusy(true);
    try {
      const a: string[] = await eth.request({ method: 'eth_requestAccounts' });
      setAddress(a[0] as `0x${string}`); restore(a[0]);
    } catch { setError('Wallet connection cancelled.'); } finally { setBusy(false); }
  }, [eth, restore]);

  const verify = useCallback(async () => {
    if (!eth || !address) return;
    setBusy(true); setError(null);
    try {
      const sign = (message: string): Promise<Hex> => eth.request({ method: 'personal_sign', params: [message, address] });
      const challenge = await api<{ nonce: string; message: string }>(`/auth/nonce?address=${address}`).catch(e => { if (e instanceof ApiOffline) return null; throw e; });
      let expires = Date.now() + 7 * 864e5;
      if (challenge) {
        const signature = await sign(challenge.message);
        const s = await api<{ token: string; expires: number }>('/auth/verify', { method: 'POST', body: { nonce: challenge.nonce, signature } });
        setToken(address, s.token); expires = s.expires;
      } else {
        // No API server: verify here. This only scopes data kept in this browser.
        const message = `${location.host} wants you to sign in with your Ethereum account:\n${address}\n\nSign in to the research workspace. This request costs no gas and grants no token approval.\n\nURI: ${location.origin}\nVersion: 1\nChain ID: ${chainId ?? CHAIN.id}\nNonce: ${randomHex(8)}\nIssued At: ${new Date().toISOString()}`;
        if (!await verifyMessage({ address, message, signature: await sign(message) })) throw new Error('bad');
      }
      localStorage.setItem(`nokio.session.${address.toLowerCase()}`, JSON.stringify({ expires }));
      setVerified(true); setOwner(address);
    } catch (e) { setError(e instanceof ApiFailure ? e.message : 'Signature verification failed.'); } finally { setBusy(false); }
  }, [eth, address, chainId]);

  const disconnect = useCallback(() => {
    if (address) {
      localStorage.removeItem(`nokio.session.${address.toLowerCase()}`);
      api('/auth/logout', { method: 'POST', address }).catch(() => {});
      setToken(address, null); // the request above already read it
    }
    setVerified(false); setAddress(null); setOwner(null);
    eth?.request?.({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] }).catch(() => {});
  }, [address, eth]);

  const switchChain = useCallback(async (toTestnet = false) => {
    if (!eth) return;
    const c = toTestnet ? CHAIN.testnet : CHAIN;
    try { await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: c.hexId }] }); }
    catch (e: any) {
      if (e?.code === 4902 || /unrecognized|not added/i.test(e?.message || '')) {
        await eth.request({ method: 'wallet_addEthereumChain', params: [{ chainId: c.hexId, chainName: c.name, nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: [c.rpc], blockExplorerUrls: [c.explorer] }] });
      } else setError('Network switch was rejected.');
    }
  }, [eth]);

  const value = useMemo(() => ({ address, chainId, verified, busy, error, connect, verify, disconnect, switchChain, hasProvider: !!eth }), [address, chainId, verified, busy, error, connect, verify, disconnect, switchChain, eth]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet() { const c = useContext(Ctx); if (!c) throw new Error('WalletProvider missing'); return c; }

export async function payUsdg(from: `0x${string}`, amount: number): Promise<Hex> {
  if (!PAYMENTS.enabled || !PAYMENTS.treasury) throw new Error('Payments are disabled until a treasury address is configured.');
  const units = BigInt(Math.round(amount * 10 ** USDG.decimals));
  const data = encodeFunctionData({ abi: erc20, functionName: 'transfer', args: [PAYMENTS.treasury as `0x${string}`, units] });
  return window.ethereum.request({ method: 'eth_sendTransaction', params: [{ from, to: USDG.address, data }] });
}
