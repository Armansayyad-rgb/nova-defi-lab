import { useEffect, useState } from 'react';
import { Activity, AlertOctagon, Pause, Play, Plus, RefreshCw, ShieldCheck, Square, Trash2, Zap } from 'lucide-react';
import {
  DeploymentRecord,
  ExecutionRecord,
  LogEntry,
  MonitoredPair,
  NetworkInfo,
  Opportunity,
  RiskConfig,
  ScannerStatus
} from '../types';
import { WRITE_ALLOWED_CHAINS, shortAddress } from '../utils/networks';

type Props = {
  wallet: string;
  chainId: number | null;
  networkName: string;
  scanner: ScannerStatus | null;
  riskConfig: RiskConfig | null;
  monitoredPairs: MonitoredPair[];
  opportunities: Opportunity[];
  executions: ExecutionRecord[];
  deployments: DeploymentRecord[];
  networks: NetworkInfo[];
  logs: LogEntry[];
  onScannerAction: (action: 'start' | 'pause' | 'stop' | 'scan-once' | 'emergency-stop' | 'clear-emergency') => void;
  onSaveRiskConfig: (patch: Partial<RiskConfig>) => void;
  onSaveMonitoredPairs: (pairs: MonitoredPair[]) => void;
  onSimulate: (opp: Opportunity) => void;
  onExecuteTestnet: (opp: Opportunity, executorAddress: string) => void;
  onClearOpportunities: () => void;
  onRefresh: () => void;
};

export function DashboardTab({
  wallet,
  chainId,
  networkName,
  scanner,
  riskConfig,
  monitoredPairs,
  opportunities,
  executions,
  deployments,
  networks,
  logs,
  onScannerAction,
  onSaveRiskConfig,
  onSaveMonitoredPairs,
  onSimulate,
  onExecuteTestnet,
  onClearOpportunities,
  onRefresh
}: Props) {
  const [minNetProfit, setMinNetProfit] = useState(riskConfig?.minNetProfit || '0.001');
  const [maxGasCostEth, setMaxGasCostEth] = useState(riskConfig?.maxGasCostEth || '0.02');
  const [maxSlippageBps, setMaxSlippageBps] = useState(String(riskConfig?.maxSlippageBps ?? 50));
  const [maxTradeSize, setMaxTradeSize] = useState(riskConfig?.maxTradeSize || '100');

  useEffect(() => {
    if (riskConfig) {
      setMinNetProfit(riskConfig.minNetProfit);
      setMaxGasCostEth(riskConfig.maxGasCostEth);
      setMaxSlippageBps(String(riskConfig.maxSlippageBps));
      setMaxTradeSize(riskConfig.maxTradeSize);
    }
  }, [riskConfig]);

  const [executorAddress, setExecutorAddress] = useState(
    () => deployments.find((d) => d.contractName === 'ArbitrageExecutor')?.address || ''
  );

  // Add monitored pair form state
  const [pairLabel, setPairLabel] = useState('WETH/USDC');
  const [pairChain, setPairChain] = useState('11155111');
  const [pairTokenIn, setPairTokenIn] = useState('');
  const [pairTokenOut, setPairTokenOut] = useState('');
  const [pairAmountIn, setPairAmountIn] = useState('1');
  const [pairInDec, setPairInDec] = useState('18');
  const [pairOutDec, setPairOutDec] = useState('6');
  const [pairDexA, setPairDexA] = useState<'v3' | 'v2' | 'sushi_v2'>('v3');
  const [pairAddrA, setPairAddrA] = useState('');
  const [pairDexB, setPairDexB] = useState<'v3' | 'v2' | 'sushi_v2'>('v2');
  const [pairAddrB, setPairAddrB] = useState('');

  useEffect(() => {
    if (!executorAddress) {
      const found = deployments.find((d) => d.contractName === 'ArbitrageExecutor')?.address;
      if (found) setExecutorAddress(found);
    }
  }, [deployments, executorAddress]);

  function addPair() {
    if (!pairTokenIn || !pairTokenOut || !pairAddrA || !pairAddrB) return;
    const next: MonitoredPair[] = [
      ...monitoredPairs,
      {
        id: `pair-${Date.now()}`,
        label: pairLabel.trim() || 'Pair',
        chainId: Number(pairChain),
        enabled: true,
        tokenIn: pairTokenIn.trim(),
        tokenOut: pairTokenOut.trim(),
        tokenInDecimals: Number(pairInDec) || 18,
        tokenOutDecimals: Number(pairOutDec) || 6,
        amountIn: pairAmountIn || '1',
        useFlashLoan: true,
        legA: { dexType: pairDexA, address: pairAddrA.trim(), feeTier: 3000 },
        legB: { dexType: pairDexB, address: pairAddrB.trim(), feeTier: 3000 }
      }
    ];
    onSaveMonitoredPairs(next);
    setPairTokenIn('');
    setPairTokenOut('');
  }

  function togglePair(id: string) {
    onSaveMonitoredPairs(monitoredPairs.map((p) => (p.id === id ? { ...p, enabled: !p.enabled } : p)));
  }

  function removePair(id: string) {
    onSaveMonitoredPairs(monitoredPairs.filter((p) => p.id !== id));
  }

  const canExecuteTestnet = chainId !== null && WRITE_ALLOWED_CHAINS.has(chainId) && Boolean(executorAddress);

  return (
    <main className="page-panel">
      <div className="page-heading">
        <div>
          <span className="eyebrow">OPERATIONS &amp; PERSISTENT MONITORING</span>
          <h1>Arbitrage Dashboard</h1>
          <p>Scanner controls, monitored pairs, risk policy, simulation &amp; testnet execution with receipt-based realized profit reconciliation.</p>
        </div>
        <button className="ghost small-btn" onClick={onRefresh}><RefreshCw size={13} /> Refresh</button>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card"><span>WALLET</span><b>{shortAddress(wallet)}</b><small>{networkName}</small></div>
        <div className="kpi-card"><span>SCANNER</span><b className={scanner?.state === 'running' ? 'green' : scanner?.emergencyStop ? 'red' : 'amber'}>{scanner?.emergencyStop ? 'EMERGENCY STOP' : (scanner?.state || 'stopped').toUpperCase()}</b><small>{scanner?.stats.scansCompleted ?? 0} scans · {monitoredPairs.length} pairs</small></div>
        <div className="kpi-card"><span>OPPORTUNITIES</span><b>{opportunities.length}</b><small>{scanner?.stats.qualifiedCount ?? 0} qualified · {scanner?.stats.failedQuotes ?? 0} failed</small></div>
        <div className="kpi-card"><span>DEPLOYMENTS</span><b>{deployments.length}</b><small>{executions.length} exec/sim records</small></div>
      </div>

      <div className="monitor-grid">
        <section className="panel-card">
          <h2>Scanner Controls</h2>
          <div className="btn-row">
            <button className="primary" onClick={() => onScannerAction('start')} disabled={scanner?.emergencyStop}><Play size={14} /> Start</button>
            <button className="ghost" onClick={() => onScannerAction('pause')}><Pause size={14} /> Pause</button>
            <button className="ghost" onClick={() => onScannerAction('stop')}><Square size={14} /> Stop</button>
            <button className="ghost" onClick={() => onScannerAction('scan-once')} disabled={scanner?.emergencyStop}><Activity size={14} /> Scan once</button>
          </div>
          <div className="btn-row" style={{ marginTop: 10 }}>
            {scanner?.emergencyStop ? (
              <button className="ghost" onClick={() => onScannerAction('clear-emergency')}><ShieldCheck size={14} /> Clear emergency stop</button>
            ) : (
              <button className="danger-btn" onClick={() => onScannerAction('emergency-stop')}><AlertOctagon size={14} /> Emergency shutdown</button>
            )}
          </div>

          <h2 style={{ marginTop: 22 }}>Network &amp; Protocol Status</h2>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Network</th><th>Mode</th><th>RPC</th><th>Uni V2</th><th>Uni V3</th><th>Sushi</th><th>Aave V3</th></tr></thead>
              <tbody>
                {networks.map((n) => (
                  <tr key={n.chainId}>
                    <td>{n.shortName} ({n.chainId})</td>
                    <td>{n.writeAllowed ? 'Test/Local' : 'Read-Only'}</td>
                    <td className={n.rpcConfigured ? 'green' : 'amber'}>{n.rpcConfigured ? 'Ready' : 'Unset'}</td>
                    <td>{n.protocols.uniswapV2.available ? 'Yes' : 'No'}</td>
                    <td>{n.protocols.uniswapV3.available ? 'Yes' : 'No'}</td>
                    <td>{n.protocols.sushiSwapV2.available ? 'Yes' : 'No'}</td>
                    <td>{n.protocols.aaveV3.available ? 'Yes' : 'No'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel-card">
          <h2>Risk Policy &amp; Testnet Executor</h2>
          <div className="two-fields">
            <div><label>Min net profit (token-in)</label><input value={minNetProfit} onChange={(e) => setMinNetProfit(e.target.value)} /></div>
            <div><label>Max gas cost (ETH)</label><input value={maxGasCostEth} onChange={(e) => setMaxGasCostEth(e.target.value)} /></div>
            <div><label>Max slippage (bps)</label><input value={maxSlippageBps} onChange={(e) => setMaxSlippageBps(e.target.value)} /></div>
            <div><label>Max trade size</label><input value={maxTradeSize} onChange={(e) => setMaxTradeSize(e.target.value)} /></div>
          </div>
          <label>Deployed ArbitrageExecutor address (Hardhat / Sepolia only)</label>
          <input value={executorAddress} onChange={(e) => setExecutorAddress(e.target.value.trim())} placeholder="0x… deployed ArbitrageExecutor" />
          <button
            className="primary"
            onClick={() =>
              onSaveRiskConfig({
                minNetProfit,
                maxGasCostEth,
                maxSlippageBps: Number(maxSlippageBps) || 50,
                maxTradeSize
              })
            }
          >
            Save risk policy
          </button>
          <p className="tiny">Persisted to <code>data/nova-state.json</code>. Mainnet execution is hard-disabled in both UI and backend.</p>
        </section>
      </div>

      <section className="panel-card" style={{ marginTop: 16 }}>
        <h2>Monitored Pairs ({monitoredPairs.length})</h2>
        <div className="three-fields">
          <div><label>Label</label><input value={pairLabel} onChange={(e) => setPairLabel(e.target.value)} /></div>
          <div>
            <label>Chain ID</label>
            <select value={pairChain} onChange={(e) => setPairChain(e.target.value)}>
              <option value="31337">Hardhat (31337)</option>
              <option value="11155111">Sepolia (11155111)</option>
              <option value="1">Mainnet Read-Only (1)</option>
            </select>
          </div>
          <div><label>Amount in</label><input value={pairAmountIn} onChange={(e) => setPairAmountIn(e.target.value)} /></div>
          <div><label>In decimals</label><input value={pairInDec} onChange={(e) => setPairInDec(e.target.value)} /></div>
          <div><label>Out decimals</label><input value={pairOutDec} onChange={(e) => setPairOutDec(e.target.value)} /></div>
          <div><label>Token in</label><input value={pairTokenIn} onChange={(e) => setPairTokenIn(e.target.value)} placeholder="0x…" /></div>
          <div><label>Token out</label><input value={pairTokenOut} onChange={(e) => setPairTokenOut(e.target.value)} placeholder="0x…" /></div>
          <div>
            <label>DEX A Type</label>
            <select value={pairDexA} onChange={(e) => setPairDexA(e.target.value as any)}>
              <option value="v3">Uniswap V3</option><option value="v2">Uniswap V2</option><option value="sushi_v2">SushiSwap V2</option>
            </select>
          </div>
          <div><label>DEX A Router/Quoter</label><input value={pairAddrA} onChange={(e) => setPairAddrA(e.target.value)} placeholder="0x…" /></div>
          <div>
            <label>DEX B Type</label>
            <select value={pairDexB} onChange={(e) => setPairDexB(e.target.value as any)}>
              <option value="v2">Uniswap V2</option><option value="v3">Uniswap V3</option><option value="sushi_v2">SushiSwap V2</option>
            </select>
          </div>
          <div><label>DEX B Router/Quoter</label><input value={pairAddrB} onChange={(e) => setPairAddrB(e.target.value)} placeholder="0x…" /></div>
        </div>
        <button className="primary" style={{ marginTop: 12 }} onClick={addPair}><Plus size={13} /> Add monitored pair</button>
        {monitoredPairs.length > 0 && (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Label</th><th>Chain</th><th>Amount</th><th>Route</th><th>Enabled</th><th>Action</th></tr></thead>
              <tbody>
                {monitoredPairs.map((p) => (
                  <tr key={p.id}>
                    <td>{p.label}</td>
                    <td>{p.chainId}</td>
                    <td>{p.amountIn}</td>
                    <td>{p.legA.dexType.toUpperCase()} → {p.legB.dexType.toUpperCase()}</td>
                    <td>
                      <button className="ghost small-btn" onClick={() => togglePair(p.id)}>{p.enabled ? 'On' : 'Off'}</button>
                    </td>
                    <td>
                      <button className="ghost small-btn" onClick={() => removePair(p.id)}><Trash2 size={11} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel-card" style={{ marginTop: 16 }}>
        <div className="row-between">
          <h2>Detected Opportunities ({opportunities.length})</h2>
          <button className="ghost small-btn" onClick={onClearOpportunities} disabled={opportunities.length === 0}><Trash2 size={12} /> Clear</button>
        </div>
        {opportunities.length === 0 ? (
          <p className="muted-copy">No opportunities recorded yet. Run a real quote in DEX Monitor or add monitored pairs above.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Source</th><th>Chain</th><th>Gross</th><th>FL Fee</th><th>Gas Est.</th><th>Est. Net</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {opportunities.slice(0, 20).map((opp) => (
                  <tr key={opp.id}>
                    <td>{opp.source}</td>
                    <td>{opp.chainId}</td>
                    <td>{opp.grossDelta}</td>
                    <td>{opp.flashLoanFee}</td>
                    <td>{opp.estimatedGasCostEth} ETH</td>
                    <td className={opp.passedRisk ? 'green' : 'amber'}>{opp.estimatedNetProfit}</td>
                    <td>{opp.status}</td>
                    <td style={{ display: 'flex', gap: 5 }}>
                      <button className="ghost small-btn" onClick={() => onSimulate(opp)}>Simulate</button>
                      <button
                        className="ghost small-btn"
                        disabled={!canExecuteTestnet || opp.chainId !== chainId}
                        title={canExecuteTestnet ? 'Submit to ArbitrageExecutor via wallet on testnet/local' : 'Connect Hardhat/Sepolia & set executor address'}
                        onClick={() => onExecuteTestnet(opp, executorAddress)}
                      >
                        <Zap size={11} /> Execute
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel-card" style={{ marginTop: 16 }}>
        <h2>Execution &amp; Simulation History ({executions.length})</h2>
        {executions.length === 0 ? (
          <p className="muted-copy">No simulation or testnet execution records yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Time</th><th>Mode</th><th>Chain</th><th>Status</th><th>Est. Net</th><th>Realized</th><th>Actual Gas</th><th>Tx Hash</th></tr></thead>
              <tbody>
                {executions.slice(0, 20).map((ex) => (
                  <tr key={ex.id}>
                    <td>{new Date(ex.timestamp).toLocaleTimeString()}</td>
                    <td>{ex.mode}</td>
                    <td>{ex.chainId}</td>
                    <td>{ex.status}</td>
                    <td>{ex.estimatedNetProfit ?? '—'}</td>
                    <td className={ex.realizedProfit ? 'green' : ''}>{ex.realizedProfit ?? '—'}</td>
                    <td>{ex.actualGasCostEth ? `${ex.actualGasCostEth} ETH` : '—'}</td>
                    <td>{ex.txHash ? shortAddress(ex.txHash) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel-card monitor-terminal">
        <h2>Recent Service &amp; Error Logs ({logs.length})</h2>
        {logs.slice(-10).map((l, i) => (
          <div className={`log ${l.kind}`} key={l.id || `${l.at}-${i}`}>
            <span className="log-time">{l.at}</span>
            <span>{l.source ? `[${l.source}] ` : ''}{l.message}</span>
          </div>
        ))}
      </section>
    </main>
  );
}
