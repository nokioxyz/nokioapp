// Robinhood Chain reads and USDG payment verification. No React or DOM: shared by the app and the API server.
import { createPublicClient, http, formatUnits, parseAbi, decodeEventLog, type Hex, defineChain } from 'viem';
import { CHAIN, USDG, TOKEN, PAYMENTS } from '../config.ts';

export const erc20 = parseAbi(['function balanceOf(address) view returns (uint256)', 'function transfer(address,uint256) returns (bool)', 'event Transfer(address indexed from, address indexed to, uint256 value)']);

const mkChain = (c: { id: number; name: string; rpc: string; explorer: string }) => defineChain({
  id: c.id, name: c.name, nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [c.rpc] } }, blockExplorers: { default: { name: 'Blockscout', url: c.explorer } },
});
export const mainnet = mkChain(CHAIN);
export const testnet = mkChain(CHAIN.testnet);
const clients = { [CHAIN.id]: createPublicClient({ chain: mainnet, transport: http() }), [CHAIN.testnet.id]: createPublicClient({ chain: testnet, transport: http() }) };
export const publicClient = (id: number) => clients[id] ?? clients[CHAIN.id];

export async function readBalances(address: `0x${string}`, chainId: number) {
  const c = publicClient(chainId);
  const [eth, usdg, token] = await Promise.all([
    c.getBalance({ address }).then(v => +formatUnits(v, 18)).catch(() => null),
    chainId === CHAIN.id ? c.readContract({ address: USDG.address, abi: erc20, functionName: 'balanceOf', args: [address] }).then(v => +formatUnits(v, USDG.decimals)).catch(() => null) : Promise.resolve(null),
    TOKEN.ca && chainId === CHAIN.id ? c.readContract({ address: TOKEN.ca as `0x${string}`, abi: erc20, functionName: 'balanceOf', args: [address] }).then(v => +formatUnits(v, TOKEN.decimals)).catch(() => null) : Promise.resolve(null),
  ]);
  return { eth, usdg, token };
}

/** Checks chain, token contract, payer, recipient and exact amount from the transaction receipt. */
export async function verifyUsdgPayment(txHash: Hex, payer: string, amount: number): Promise<{ ok: boolean; reason?: string }> {
  if (!PAYMENTS.treasury) return { ok: false, reason: 'No treasury address configured.' };
  const c = publicClient(CHAIN.id);
  const r = await c.getTransactionReceipt({ hash: txHash }).catch(() => null);
  if (!r) return { ok: false, reason: 'Transaction not found on Robinhood Chain.' };
  if (r.status !== 'success') return { ok: false, reason: 'Transaction reverted.' };
  const want = BigInt(Math.round(amount * 10 ** USDG.decimals));
  for (const log of r.logs) {
    if (log.address.toLowerCase() !== USDG.address.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi: erc20, data: log.data, topics: log.topics });
      if (ev.eventName !== 'Transfer') continue;
      const { from, to, value } = ev.args as { from: string; to: string; value: bigint };
      if (from.toLowerCase() === payer.toLowerCase() && to.toLowerCase() === PAYMENTS.treasury.toLowerCase() && value === want) return { ok: true };
    } catch { /* not a transfer */ }
  }
  return { ok: false, reason: 'No USDG transfer with the exact amount to the treasury was found.' };
}

export const short = (a?: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '');
