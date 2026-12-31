import { useState } from 'react';
import { BrowserProvider, Contract, formatUnits, isAddress, parseUnits } from 'ethers';
import { Activity, CircleAlert, ShieldCheck } from 'lucide-react';
import { LogKind, NetworkInfo, Opportunity } from '../types';
import { VERIFIED_QUOTER_V2_ABI, VERIFIED_V2_ROUTER_ABI } from '../utils/networks';

type Props = {
  chainId: number | null;
  readNetworkSupported: boolean;
  networks: NetworkInfo[];
  addLog: (kind: LogKind, message: string, source?: string) => void;
  onOpportunity: (opp: Opportunity) => void;
};

export function DexMonitorTab({ chainId, readNetworkSupported, networks, addLog, onOpportunity }: Props) {
  const [dexAType, setDexAType] = useState<'v3' | 'v2' | 'sushi_v2'>('v3');
  const [dexBType, setDexBType] = useState<'v3' | 'v2' | 'sushi_v2'>('v2');
  const [quoteAddressA, setQuoteAddressA] = useState('');
  const [quoteAddressB, setQuoteAddressB] = useState('');
  const [tokenIn, setTokenIn] = useState('');
  const [tokenOut, setTokenOut] = useState('');
  const [amountIn, setAmountIn] = useState('1');
  const [tokenDecimals, setTokenDecimals] = useState('18');
  const [outputDecimals, setOutputDecimals] = useState('6');
  const [feeA, setFeeA] = useState('3000');
  const [feeB, setFeeB] = useState('3000');
  const [useFlashLoan, setUseFlashLoan] = useState(true);
  const [flashLoanBps, setFlashLoanBps] = useState('5');
  const [busy, setBusy] = useState(false);
  const [quoteDisplay, setQuoteDisplay] = useState('—');
  const [quoteMeta, setQuoteMeta] = useState('Select a supported network or fill in verified router/QuoterV2 and token addresses.');
  const [lastBackendOpp, setLastBackendOpp] = useState<Opportunity | null>(null);

  const activeNet = networks.find((n) => n.chainId === chainId) || networks.find((n) => n.chainId === 1) || null;

  function applyPresets() {
    if (!activeNet) return;
    if (dexAType === 'v3' && activeNet.protocols.uniswapV3.quoterV2) {
      setQuoteAddressA(activeNet.protocols.uniswapV3.quoterV2);
    } else if (dexAType === 'v2' && activeNet.protocols.uniswapV2.router02) {
      setQuoteAddressA(activeNet.protocols.uniswapV2.router02);
    } else if (dexAType === 'sushi_v2' && activeNet.protocols.sushiSwapV2.router02) {
      setQuoteAddressA(activeNet.protocols.sushiSwapV2.router02);
    }
    if (dexBType === 'v3' && activeNet.protocols.uniswapV3.quoterV2) {
      setQuoteAddressB(activeNet.protocols.uniswapV3.quoterV2);
    } else if (dexBType === 'v2' && activeNet.protocols.uniswapV2.router02) {
      setQuoteAddressB(activeNet.protocols.uniswapV2.router02);
    } else if (dexBType === 'sushi_v2' && activeNet.protocols.sushiSwapV2.router02) {
      setQuoteAddressB(activeNet.protocols.sushiSwapV2.router02);
    }
    if (activeNet.tokens.length >= 2) {
      setTokenIn(activeNet.tokens[0].address);
      setTokenDecimals(String(activeNet.tokens[0].decimals));
      setTokenOut(activeNet.tokens[1].address);
      setOutputDecimals(String(activeNet.tokens[1].decimals));
    }
    addLog('info', `Loaded verified ${activeNet.shortName} protocol presets (unverified addresses remain blank).`, 'dex');
  }

  async function runWalletQuote() {
    setBusy(true);
    try {
      if (!window.ethereum) throw new Error('Connect MetaMask / EIP-1193 provider first.');
      const provider = new BrowserProvider(window.ethereum);
      const n = Number((await provider.getNetwork()).chainId);
      if (![1, 31337, 11155111].includes(n)) throw new Error('Supported quote chains: Mainnet (1), Sepolia (11155111), Hardhat (31337).');
      if (![quoteAddressA, quoteAddressB, tokenIn, tokenOut].every(isAddress)) {
        throw new Error('Enter valid DEX A, DEX B, token-in, and token-out addresses.');
      }
      const inDec = Number(tokenDecimals);
      const outDec = Number(outputDecimals);
      const initial = parseUnits(amountIn, inDec);
      if (initial <= 0n) throw new Error('Amount must be greater than zero.');

      const quoteLeg = async (type: string, addr: string, tIn: string, tOut: string, amt: bigint, feeTier: string) => {
        if (type === 'v3') {
          const quoter = new Contract(addr, VERIFIED_QUOTER_V2_ABI, provider);
          const r = await quoter.quoteExactInputSingle.staticCall({
            tokenIn: tIn,
            tokenOut: tOut,
            amountIn: amt,
            fee: Number(feeTier),
            sqrtPriceLimitX96: 0n
          });
          return BigInt(r.amountOut ?? r[0]);
        }
        const router = new Contract(addr, VERIFIED_V2_ROUTER_ABI, provider);
        const amounts = await router.getAmountsOut(amt, [tIn, tOut]);
        return BigInt(amounts[amounts.length - 1]);
      };

      const mid = await quoteLeg(dexAType, quoteAddressA, tokenIn, tokenOut, initial, feeA);
      const finalOut = await quoteLeg(dexBType, quoteAddressB, tokenOut, tokenIn, mid, feeB);
      const grossDelta = finalOut - initial;
      const flFee = useFlashLoan ? (initial * BigInt(Number(flashLoanBps || 5))) / 10000n : 0n;
      const netBeforeGas = grossDelta - flFee;
      const spreadBps = Number((grossDelta * 10000n) / initial);

      setQuoteDisplay(`${grossDelta >= 0n ? '+' : ''}${formatUnits(grossDelta, inDec)} (${(spreadBps / 100).toFixed(3)}%)`);
      setQuoteMeta(
        `Chain ${n} · Leg A (${dexAType.toUpperCase()}) → ${formatUnits(mid, outDec)} token-out · Leg B (${dexBType.toUpperCase()}) → ${formatUnits(finalOut, inDec)} token-in. ` +
          `Flash-loan fee est: ${formatUnits(flFee, inDec)}. Net before gas: ${formatUnits(netBeforeGas, inDec)}. Read-only call; no trade submitted.`
      );
      addLog('success', `Wallet quote on chain ${n}: gross delta ${formatUnits(grossDelta, inDec)} (${spreadBps} bps).`, 'dex');
    } catch (err: any) {
      const msg = err?.shortMessage || err?.message || 'Quote failed.';
      setQuoteDisplay('Unavailable');
      setQuoteMeta(msg);
      addLog('error', `Quote failed: ${msg}`, 'dex');
    } finally {
      setBusy(false);
    }
  }

  async function runBackendQuote() {
    setBusy(true);
    try {
      const res = await fetch('/api/quotes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chainId: chainId || 1,
          tokenIn,
          tokenOut,
          tokenInDecimals: Number(tokenDecimals),
          tokenOutDecimals: Number(outputDecimals),
          amountIn,
          useFlashLoan,
          legA: { dexType: dexAType, address: quoteAddressA, feeTier: Number(feeA) },
          legB: { dexType: dexBType, address: quoteAddressB, feeTier: Number(feeB) }
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Backend quote request failed.');
      setLastBackendOpp(data);
      onOpportunity(data);
      setQuoteDisplay(`${data.grossDelta} gross · ${data.estimatedNetProfit} net`);
      setQuoteMeta(
        `Backend risk check: ${data.status}. Gas est: ${data.estimatedGasCostEth} ETH · Flash-loan fee: ${data.flashLoanFee}. ` +
          (data.riskReasons?.length ? `Reasons: ${data.riskReasons.join(' | ')}` : 'All risk checks passed.')
      );
    } catch (err: any) {
      const msg = err?.message || 'Backend quote failed.';
      setQuoteDisplay('Unavailable');
      setQuoteMeta(msg);
      addLog('error', `Backend quote failed: ${msg}`, 'dex');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page-panel">
      <div className="page-heading">
        <div>
          <span className="eyebrow">REAL ON-CHAIN QUOTING · V2 / V3 / SUSHISWAP</span>
          <h1>DEX Quote &amp; Route Monitor</h1>
          <p>Uses the official 5-field Uniswap V3 <code>QuoterV2</code> ABI (including <code>sqrtPriceLimitX96</code>) and Uniswap V2 / SushiSwap <code>getAmountsOut</code>.</p>
        </div>
        <span className="readonly-pill"><ShieldCheck size={14} /> READ ONLY · NO AUTO-EXECUTION</span>
      </div>

      <div className="monitor-grid">
        <section className="panel-card">
          <div className="row-between">
            <h2>Route configuration</h2>
            <button className="ghost small-btn" onClick={applyPresets}>Load verified presets</button>
          </div>
          <div className="two-fields">
            <div>
              <label>DEX A Protocol</label>
              <select value={dexAType} onChange={(e) => setDexAType(e.target.value as any)}>
                <option value="v3">Uniswap V3 (QuoterV2)</option>
                <option value="v2">Uniswap V2 (Router02)</option>
                <option value="sushi_v2">SushiSwap V2 (Router02)</option>
              </select>
            </div>
            <div>
              <label>DEX B Protocol</label>
              <select value={dexBType} onChange={(e) => setDexBType(e.target.value as any)}>
                <option value="v2">Uniswap V2 (Router02)</option>
                <option value="v3">Uniswap V3 (QuoterV2)</option>
                <option value="sushi_v2">SushiSwap V2 (Router02)</option>
              </select>
            </div>
          </div>

          <label>DEX A address ({dexAType === 'v3' ? 'QuoterV2' : 'Router02'})</label>
          <input value={quoteAddressA} onChange={(e) => setQuoteAddressA(e.target.value.trim())} placeholder="0x…" />
          <label>DEX B address ({dexBType === 'v3' ? 'QuoterV2' : 'Router02'})</label>
          <input value={quoteAddressB} onChange={(e) => setQuoteAddressB(e.target.value.trim())} placeholder="0x…" />

          <div className="two-fields">
            <div><label>Token in</label><input value={tokenIn} onChange={(e) => setTokenIn(e.target.value.trim())} placeholder="0x…" /></div>
            <div><label>Token out</label><input value={tokenOut} onChange={(e) => setTokenOut(e.target.value.trim())} placeholder="0x…" /></div>
          </div>

          <div className="three-fields">
            <div><label>Amount in</label><input value={amountIn} onChange={(e) => setAmountIn(e.target.value)} /></div>
            <div><label>In decimals</label><input value={tokenDecimals} onChange={(e) => setTokenDecimals(e.target.value)} /></div>
            <div><label>Out decimals</label><input value={outputDecimals} onChange={(e) => setOutputDecimals(e.target.value)} /></div>
            <div>
              <label>DEX A V3 fee</label>
              <select value={feeA} onChange={(e) => setFeeA(e.target.value)} disabled={dexAType !== 'v3'}>
                <option value="100">0.01%</option><option value="500">0.05%</option><option value="3000">0.30%</option><option value="10000">1.00%</option>
              </select>
            </div>
            <div>
              <label>DEX B V3 fee</label>
              <select value={feeB} onChange={(e) => setFeeB(e.target.value)} disabled={dexBType !== 'v3'}>
                <option value="100">0.01%</option><option value="500">0.05%</option><option value="3000">0.30%</option><option value="10000">1.00%</option>
              </select>
            </div>
            <div>
              <label>Aave V3 fee (bps)</label>
              <input value={flashLoanBps} onChange={(e) => setFlashLoanBps(e.target.value)} />
            </div>
          </div>

          <label className="check-row">
            <input type="checkbox" checked={useFlashLoan} onChange={(e) => setUseFlashLoan(e.target.checked)} />
            Deduct Aave V3 flash-loan premium ({flashLoanBps} bps)
          </label>

          <div className="btn-row">
            <button className="primary" disabled={busy || !readNetworkSupported} onClick={runWalletQuote}>
              <Activity size={15} /> Quote via Wallet RPC
            </button>
            <button className="ghost" disabled={busy} onClick={runBackendQuote}>
              Quote via Backend Engine
            </button>
          </div>
          <p className="tiny">Backend engine requires <code>HARDHAT_RPC_URL</code>, <code>SEPOLIA_RPC_URL</code>, or <code>MAINNET_RPC_URL</code> in <code>.env</code>. Never fabricates prices.</p>
        </section>

        <section className="panel-card quote-card">
          <span className="eyebrow">LATEST QUOTE RESULT</span>
          <h2>Round-trip evaluation</h2>
          <div className="quote-value">{quoteDisplay}</div>
          <div className="quote-status">{quoteMeta}</div>
          {lastBackendOpp && (
            <div className="opp-mini">
              <div><span>Status</span><b className={lastBackendOpp.passedRisk ? 'green' : 'amber'}>{lastBackendOpp.status}</b></div>
              <div><span>Estimated gas</span><b>{lastBackendOpp.estimatedGasCostEth} ETH</b></div>
              <div><span>Flash-loan fee</span><b>{lastBackendOpp.flashLoanFee}</b></div>
              <div><span>Price impact</span><b>{lastBackendOpp.priceImpactBps} bps</b></div>
            </div>
          )}
          <div className="quote-disclaimer">
            <CircleAlert size={16} />
            Gross price differences are NOT guaranteed profit. Actual execution faces gas volatility, pool movement, MEV, and slippage reverts.
          </div>
        </section>
      </div>
    </main>
  );
}
