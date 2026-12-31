import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import { BrowserProvider, Contract, ContractFactory, formatEther, formatUnits, isAddress, parseUnits } from 'ethers';
import {
  Activity,
  BookOpen,
  Code2,
  Copy,
  Edit3,
  FileCode2,
  FilePlus2,
  LayoutDashboard,
  LogOut,
  Play,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Terminal,
  Trash2,
  Wallet,
  X
} from 'lucide-react';
import {
  CompiledArtifact,
  DeploymentRecord,
  ExecutionRecord,
  LogEntry,
  LogKind,
  MonitoredPair,
  NetworkInfo,
  Opportunity,
  RiskConfig,
  ScannerStatus
} from './types';
import { READ_ALLOWED_CHAINS, WRITE_ALLOWED_CHAINS, networkLabel, requestSwitchNetwork, shortAddress } from './utils/networks';
import { ContractInteractor } from './components/ContractInteractor';
import { DexMonitorTab } from './components/DexMonitorTab';
import { DashboardTab } from './components/DashboardTab';

declare global {
  interface Window {
    ethereum?: any;
  }
}

const EXECUTOR_ABI = [
  'function executeArbitrage(uint256 amountIn, ((uint8 dexType,address router,address tokenIn,address tokenOut,uint24 v3Fee,uint256 minAmountOut) firstLeg, (uint8 dexType,address router,address tokenIn,address tokenOut,uint24 v3Fee,uint256 minAmountOut) secondLeg, uint256 minProfit, uint256 deadline) params) returns (uint256 profit)',
  'function executeFlashLoanArbitrage(address asset, uint256 amount, ((uint8 dexType,address router,address tokenIn,address tokenOut,uint24 v3Fee,uint256 minAmountOut) firstLeg, (uint8 dexType,address router,address tokenIn,address tokenOut,uint24 v3Fee,uint256 minAmountOut) secondLeg, uint256 minProfit, uint256 deadline) params)',
  'event ArbitrageExecuted(address indexed token, uint256 amountIn, uint256 amountOut, uint256 profit, address firstRouter, address secondRouter)',
  'event FlashLoanArbitrageExecuted(address indexed asset, uint256 borrowedAmount, uint256 premium, uint256 netProfit, address firstRouter, address secondRouter)'
];

const DEFAULT_FALLBACK_SOURCE = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract SimpleStorage {
    uint256 public value;
    event ValueChanged(uint256 newValue);
    function setValue(uint256 newValue) external {
        value = newValue;
        emit ValueChanged(newValue);
    }
}`;

const timeNow = () => new Date().toLocaleTimeString();

export default function App() {
  const [files, setFiles] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem('nova.workspace.files');
      if (saved) return JSON.parse(saved);
    } catch { /* ignore */ }
    return { 'contracts/MultiHopSwap.sol': DEFAULT_FALLBACK_SOURCE };
  });
  const [activeFile, setActiveFile] = useState<string>('contracts/MultiHopSwap.sol');
  const [newFileName, setNewFileName] = useState('');
  const [constructorArgs, setConstructorArgs] = useState('[]');
  const [wallet, setWallet] = useState('');
  const [chainId, setChainId] = useState<number | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([
    { at: timeNow(), kind: 'success', source: 'system', message: 'NOVA DeFi Lab v3.1 ready. Multi-file IDE, compiler, DEX engine & dashboard loaded.' }
  ]);
  const [artifact, setArtifact] = useState<CompiledArtifact | null>(null);
  const [compiledList, setCompiledList] = useState<Array<{ contractName: string; fileName: string; byteSize: number }>>([]);
  const [solcVersion, setSolcVersion] = useState('0.8.24');
  const [installedCompilers, setInstalledCompilers] = useState<string[]>(['0.8.24']);
  const [optimizerRuns, setOptimizerRuns] = useState('200');
  const [busy, setBusy] = useState(false);
  const [contractAddress, setContractAddress] = useState('');
  const [contractBalance, setContractBalance] = useState('—');
  const [activeAbi, setActiveAbi] = useState<any[]>([]);
  const [tab, setTab] = useState<'editor' | 'monitor' | 'dashboard' | 'docs'>('editor');
  const [showSafety, setShowSafety] = useState(false);

  const [networks, setNetworks] = useState<NetworkInfo[]>([]);
  const [scanner, setScanner] = useState<ScannerStatus | null>(null);
  const [riskConfig, setRiskConfig] = useState<RiskConfig | null>(null);
  const [monitoredPairs, setMonitoredPairs] = useState<MonitoredPair[]>([]);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [executions, setExecutions] = useState<ExecutionRecord[]>([]);
  const [deployments, setDeployments] = useState<DeploymentRecord[]>([]);
  const saveTimer = useRef<number | null>(null);

  const code = files[activeFile] ?? '';
  const safeWrite = chainId !== null && WRITE_ALLOWED_CHAINS.has(chainId);
  const readSupported = chainId !== null && READ_ALLOWED_CHAINS.has(chainId);

  const addLog = useCallback((kind: LogKind, message: string, source = 'ui') => {
    setLogs((old) => [...old, { at: timeNow(), kind, source, message }].slice(-300));
  }, []);

  const loadBackendState = useCallback(async () => {
    try {
      const [filesRes, compRes, netRes, cfgRes, scanRes, oppRes, execRes, depRes] = await Promise.all([
        fetch('/api/workspace/files'),
        fetch('/api/compiler/versions'),
        fetch('/api/networks'),
        fetch('/api/config'),
        fetch('/api/scanner/status'),
        fetch('/api/opportunities?limit=50'),
        fetch('/api/executions?limit=50'),
        fetch('/api/deployments')
      ]);
      if (filesRes.ok) {
        const d = await filesRes.json();
        if (d.files && Object.keys(d.files).length > 0) {
          setFiles(d.files);
          setActiveFile((prev) => (d.files[prev] ? prev : Object.keys(d.files)[0]));
        }
      }
      if (compRes.ok) {
        const c = await compRes.json();
        if (Array.isArray(c.installed) && c.installed.length > 0) {
          setInstalledCompilers(c.installed);
          setSolcVersion(c.active || c.installed[0]);
        }
      }
      if (netRes.ok) setNetworks((await netRes.json()).networks || []);
      if (cfgRes.ok) {
        const cfg = await cfgRes.json();
        setRiskConfig(cfg.riskConfig || null);
        setMonitoredPairs(Array.isArray(cfg.monitoredPairs) ? cfg.monitoredPairs : []);
      }
      if (scanRes.ok) setScanner(await scanRes.json());
      if (oppRes.ok) setOpportunities((await oppRes.json()).opportunities || []);
      if (execRes.ok) setExecutions((await execRes.json()).executions || []);
      if (depRes.ok) setDeployments((await depRes.json()).deployments || []);
    } catch {
      addLog('warning', 'Backend API unreachable. Start with npm run dev for compilation and persistence.', 'api');
    }
  }, [addLog]);

  useEffect(() => {
    void loadBackendState();
  }, [loadBackendState]);

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.event === 'scanner_status') setScanner(msg.data);
        if (msg.event === 'opportunity') setOpportunities((prev) => [msg.data, ...prev].slice(0, 100));
        if (msg.event === 'execution') setExecutions((prev) => [msg.data, ...prev].slice(0, 100));
        if (msg.event === 'deployment') setDeployments((prev) => [msg.data, ...prev].slice(0, 100));
      } catch { /* ignore */ }
    };
    return () => ws.close();
  }, []);

  const syncWallet = useCallback(async () => {
    if (!window.ethereum) return;
    try {
      const accounts: string[] = await window.ethereum.request({ method: 'eth_accounts' });
      const id = Number(BigInt(await window.ethereum.request({ method: 'eth_chainId' })));
      setWallet(accounts[0] || '');
      setChainId(id);
    } catch (e: any) {
      addLog('error', `Wallet sync failed: ${e?.message || e}`, 'wallet');
    }
  }, [addLog]);

  useEffect(() => {
    void syncWallet();
    if (!window.ethereum?.on) return;
    const onAccounts = (accounts: string[]) => {
      setWallet(accounts[0] || '');
      addLog('info', accounts[0] ? `Account switched to ${shortAddress(accounts[0])}` : 'Wallet disconnected.', 'wallet');
    };
    const onChain = (id: string) => {
      const n = Number(BigInt(id));
      setChainId(n);
      setArtifact(null);
      addLog(READ_ALLOWED_CHAINS.has(n) ? 'info' : 'warning', `Network changed to ${networkLabel(n)} (${n}).`, 'wallet');
    };
    window.ethereum.on('accountsChanged', onAccounts);
    window.ethereum.on('chainChanged', onChain);
    return () => {
      window.ethereum.removeListener?.('accountsChanged', onAccounts);
      window.ethereum.removeListener?.('chainChanged', onChain);
    };
  }, [syncWallet, addLog]);

  useEffect(() => {
    try { localStorage.setItem('nova.workspace.files', JSON.stringify(files)); } catch { /* ignore */ }
  }, [files]);

  function updateFileContent(val: string) {
    setFiles((prev) => ({ ...prev, [activeFile]: val }));
    setArtifact(null);
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void fetch('/api/workspace/files', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: activeFile, content: val })
      }).catch(() => undefined);
    }, 800);
  }

  async function createFile() {
    const cleaned = newFileName.trim().replace(/\\/g, '/');
    if (!cleaned) return;
    const name = cleaned.endsWith('.sol') ? cleaned : `${cleaned}.sol`;
    const full = name.includes('/') ? name : `contracts/${name}`;
    if (files[full]) {
      addLog('warning', `File ${full} already exists.`, 'ide');
      return;
    }
    const template = `// SPDX-License-Identifier: MIT\npragma solidity ^0.8.24;\n\ncontract NewContract {\n    // Add logic here\n}\n`;
    setFiles((prev) => ({ ...prev, [full]: template }));
    setActiveFile(full);
    setNewFileName('');
    await fetch('/api/workspace/files', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: full, content: template })
    }).catch(() => undefined);
    addLog('success', `Created ${full}.`, 'ide');
  }

  async function renameFile(oldName: string) {
    const next = window.prompt('Rename Solidity file to:', oldName)?.trim().replace(/\\/g, '/');
    if (!next || next === oldName) return;
    const res = await fetch('/api/workspace/rename', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ oldName, newName: next })
    });
    const data = await res.json();
    if (!res.ok) {
      addLog('error', data.error || 'Rename failed.', 'ide');
      return;
    }
    setFiles(data.files);
    if (activeFile === oldName) setActiveFile(next);
    addLog('success', `Renamed ${oldName} → ${next}.`, 'ide');
  }

  async function deleteFile(name: string) {
    if (Object.keys(files).length <= 1) {
      addLog('warning', 'Cannot delete the last file in the workspace.', 'ide');
      return;
    }
    const next = { ...files };
    delete next[name];
    setFiles(next);
    if (activeFile === name) setActiveFile(Object.keys(next)[0]);
    await fetch(`/api/workspace/files?name=${encodeURIComponent(name)}`, { method: 'DELETE' }).catch(() => undefined);
    addLog('info', `Deleted ${name}.`, 'ide');
  }

  async function connectWallet() {
    try {
      if (!window.ethereum) throw new Error('No EIP-1193 wallet detected. Install MetaMask.');
      const accounts: string[] = await window.ethereum.request({ method: 'eth_requestAccounts' });
      const id = Number(BigInt(await window.ethereum.request({ method: 'eth_chainId' })));
      setWallet(accounts[0] || '');
      setChainId(id);
      addLog(READ_ALLOWED_CHAINS.has(id) ? 'success' : 'warning', `Connected ${shortAddress(accounts[0] || '')} on ${networkLabel(id)}.`, 'wallet');
    } catch (e: any) {
      addLog('error', e?.message || 'Wallet connection rejected.', 'wallet');
    }
  }

  function disconnectWallet() {
    setWallet('');
    addLog('info', 'Wallet session cleared in UI.', 'wallet');
  }

  async function switchNet(target: number) {
    if (!window.ethereum) return;
    try {
      await requestSwitchNetwork(window.ethereum, target);
    } catch (e: any) {
      addLog('error', `Network switch failed: ${e?.message || e}`, 'wallet');
    }
  }

  async function compileWorkspace(selectedContract?: string) {
    setBusy(true);
    try {
      const res = await fetch('/api/compile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files,
          entryFile: activeFile,
          contractName: selectedContract,
          solcVersion,
          optimizerRuns: Number(optimizerRuns) || 200
        })
      });
      const result = await res.json();
      setSolcVersion(result.version || solcVersion);
      (result.diagnostics || []).forEach((d: { severity: string; message: string }) =>
        addLog(d.severity === 'error' ? 'error' : 'warning', d.message, 'solc')
      );
      if (!res.ok || !result.artifact) throw new Error(result.error || 'Compilation failed.');
      setArtifact(result.artifact);
      setActiveAbi(result.artifact.abi);
      setCompiledList(result.artifacts || []);
      addLog('success', `Compiled ${result.artifact.contractName} (${result.artifact.byteSize} bytes) with solc ${result.version}.`, 'solc');
    } catch (e: any) {
      setArtifact(null);
      addLog('error', e?.message || 'Compiler service error.', 'solc');
    } finally {
      setBusy(false);
    }
  }

  async function deployContract() {
    setBusy(true);
    try {
      if (!artifact) throw new Error('Compile the workspace first.');
      if (!window.ethereum) throw new Error('Connect a wallet first.');
      const provider = new BrowserProvider(window.ethereum);
      const n = Number((await provider.getNetwork()).chainId);
      if (!WRITE_ALLOWED_CHAINS.has(n)) throw new Error(`Chain ${n} is read-only. Switch to Hardhat (31337) or Sepolia (11155111).`);
      let args: unknown;
      try { args = JSON.parse(constructorArgs); } catch { throw new Error('Constructor args must be valid JSON array.'); }
      if (!Array.isArray(args)) throw new Error('Constructor args must be a JSON array.');
      const signer = await provider.getSigner();
      const factory = new ContractFactory(artifact.abi, artifact.bytecode, signer);
      const instance = await factory.deploy(...args);
      const txHash = instance.deploymentTransaction()?.hash || '';
      addLog('info', `Deployment tx submitted: ${txHash}`, 'deploy');
      await instance.waitForDeployment();
      const address = await instance.getAddress();
      setContractAddress(address);
      setContractBalance('0.0');
      setActiveAbi(artifact.abi);
      addLog('success', `${artifact.contractName} deployed at ${address} on chain ${n}.`, 'deploy');
      await fetch('/api/deployments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contractName: artifact.contractName, address, chainId: n, txHash, abi: artifact.abi })
      }).catch(() => undefined);
    } catch (e: any) {
      addLog('error', e?.shortMessage || e?.message || 'Deployment failed.', 'deploy');
    } finally {
      setBusy(false);
    }
  }

  async function refreshBalance() {
    try {
      if (!window.ethereum) throw new Error('Connect wallet/provider first.');
      if (!isAddress(contractAddress)) throw new Error('Invalid contract address.');
      const provider = new BrowserProvider(window.ethereum);
      const bal = await provider.getBalance(contractAddress);
      setContractBalance(formatUnits(bal, 18));
      addLog('success', `Balance refreshed: ${formatUnits(bal, 18)} ETH`, 'contract');
    } catch (e: any) {
      addLog('error', e?.message || 'Balance check failed.', 'contract');
    }
  }

  async function handleScannerAction(action: 'start' | 'pause' | 'stop' | 'scan-once' | 'emergency-stop' | 'clear-emergency') {
    const endpoint = action === 'clear-emergency' ? '/api/scanner/emergency-stop' : `/api/scanner/${action}`;
    const body = action === 'emergency-stop' ? { active: true } : action === 'clear-emergency' ? { active: false } : undefined;
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Scanner action failed.');
      setScanner(data.status || data);
      addLog('info', `Scanner action: ${action}`, 'scanner');
    } catch (e: any) {
      addLog('error', e?.message || 'Scanner action failed.', 'scanner');
    }
  }

  async function handleSaveRiskConfig(patch: Partial<RiskConfig>) {
    try {
      const res = await fetch('/api/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ riskConfig: patch })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save risk config.');
      setRiskConfig(data.riskConfig);
      addLog('success', 'Risk management policy saved.', 'risk');
    } catch (e: any) {
      addLog('error', e?.message || 'Failed to save risk config.', 'risk');
    }
  }

  async function handleSaveMonitoredPairs(pairs: MonitoredPair[]) {
    try {
      const res = await fetch('/api/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ monitoredPairs: pairs })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save monitored pairs.');
      setMonitoredPairs(data.monitoredPairs || []);
      addLog('success', `Monitored pairs updated (${pairs.length}).`, 'scanner');
    } catch (e: any) {
      addLog('error', e?.message || 'Failed to save monitored pairs.', 'scanner');
    }
  }

  async function handleSimulate(opp: Opportunity) {
    try {
      const res = await fetch('/api/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ opportunity: opp })
      });
      const rec = await res.json();
      if (!res.ok) throw new Error(rec.error || 'Simulation failed.');
      setExecutions((prev) => [rec, ...prev]);
      addLog('simulation', `Simulated ${opp.id}: ${rec.status}`, 'simulator');
    } catch (e: any) {
      addLog('error', e?.message || 'Simulation failed.', 'simulator');
    }
  }

  async function handleExecuteTestnet(opp: Opportunity, executorAddress: string) {
    try {
      if (!window.ethereum) throw new Error('Connect a wallet first.');
      if (!isAddress(executorAddress)) throw new Error('Enter a valid deployed ArbitrageExecutor address.');
      const provider = new BrowserProvider(window.ethereum);
      const n = Number((await provider.getNetwork()).chainId);
      if (!WRITE_ALLOWED_CHAINS.has(n)) {
        throw new Error(`Chain ${n} is blocked. Execution is restricted to Hardhat (31337) and Sepolia (11155111).`);
      }
      const signer = await provider.getSigner();
      const contract = new Contract(executorAddress, EXECUTOR_ABI, signer);
      const dexCode = (t: string) => (t === 'v3' ? 2 : 1);
      const amountInRaw = BigInt(opp.amountInRaw || '0');
      const deadline = opp.deadlineUnix || Math.floor(Date.now() / 1000) + 180;
      const params = {
        firstLeg: {
          dexType: dexCode(opp.legA.dexType),
          router: opp.legA.address,
          tokenIn: opp.tokenIn,
          tokenOut: opp.tokenOut,
          v3Fee: opp.legA.feeTier || 3000,
          minAmountOut: BigInt(opp.minOutLegARaw || '1')
        },
        secondLeg: {
          dexType: dexCode(opp.legB.dexType),
          router: opp.legB.address,
          tokenIn: opp.tokenOut,
          tokenOut: opp.tokenIn,
          v3Fee: opp.legB.feeTier || 3000,
          minAmountOut: BigInt(opp.minOutLegBRaw || '1')
        },
        minProfit: (() => { try { const v = parseUnits(riskConfig?.minNetProfit || '0.001', opp.tokenInDecimals); return v > 0n ? v : 1n; } catch { return 1n; } })(),
        deadline
      };

      const tx = opp.useFlashLoan
        ? await contract.executeFlashLoanArbitrage(opp.tokenIn, amountInRaw, params)
        : await contract.executeArbitrage(amountInRaw, params);
      addLog('info', `Testnet execution submitted: ${tx.hash}`, 'executor');
      const receipt = await tx.wait();

      const actualGasWei = receipt?.gasUsed && receipt?.gasPrice ? BigInt(receipt.gasUsed) * BigInt(receipt.gasPrice) : 0n;
      let realizedProfit: string | null = null;
      for (const log of receipt?.logs || []) {
        try {
          const parsed = contract.interface.parseLog(log);
          if (parsed?.name === 'FlashLoanArbitrageExecuted') {
            realizedProfit = formatUnits(parsed.args.netProfit, opp.tokenInDecimals);
          } else if (parsed?.name === 'ArbitrageExecuted') {
            realizedProfit = formatUnits(parsed.args.profit, opp.tokenInDecimals);
          }
        } catch { /* unrelated log */ }
      }

      const payload = {
        mode: 'testnet',
        chainId: n,
        opportunityId: opp.id,
        status: receipt?.status === 1 ? 'CONFIRMED' : 'REVERTED',
        txHash: tx.hash,
        estimatedNetProfit: opp.estimatedNetProfit,
        realizedProfit,
        estimatedGasCostEth: opp.estimatedGasCostEth,
        actualGasCostEth: formatEther(actualGasWei),
        flashLoanFee: opp.flashLoanFee
      };
      await fetch('/api/executions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      addLog('success', `Testnet tx confirmed (${tx.hash}). Realized profit: ${realizedProfit ?? 'n/a'} | Actual gas: ${formatEther(actualGasWei)} ETH`, 'executor');
    } catch (e: any) {
      addLog('error', `Testnet execution failed: ${e?.shortMessage || e?.message || e}`, 'executor');
    }
  }

  const compiledLabel = useMemo(() => (artifact ? `Compiled · ${artifact.contractName}` : 'Not compiled'), [artifact]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">N</div>
          <div><b>NOVA</b><span>DEFI LAB V3.1</span></div>
        </div>
        <nav className="top-tabs">
          <button className={tab === 'editor' ? 'active' : ''} onClick={() => setTab('editor')}><Code2 size={15} /> IDE</button>
          <button className={tab === 'monitor' ? 'active' : ''} onClick={() => setTab('monitor')}><Activity size={15} /> DEX Monitor</button>
          <button className={tab === 'dashboard' ? 'active' : ''} onClick={() => setTab('dashboard')}><LayoutDashboard size={15} /> Dashboard</button>
          <button className={tab === 'docs' ? 'active' : ''} onClick={() => setTab('docs')}><BookOpen size={15} /> Guide</button>
        </nav>
        <div className="top-actions">
          <select
            className="net-select"
            value={chainId ?? ''}
            onChange={(e) => { const id = Number(e.target.value); if (id) void switchNet(id); }}
            aria-label="Switch network"
          >
            <option value="">Network</option>
            <option value="31337">Hardhat (31337)</option>
            <option value="11155111">Sepolia (11155111)</option>
            <option value="1">Mainnet Read-Only (1)</option>
          </select>
          <span className={`net-pill ${safeWrite ? 'good' : 'warn'}`}><i />{networkLabel(chainId)}</span>
          {wallet ? (
            <button className="wallet-btn" onClick={disconnectWallet} title="Disconnect UI session">
              <LogOut size={14} /> {shortAddress(wallet)}
            </button>
          ) : (
            <button className="wallet-btn" onClick={connectWallet}>
              <Wallet size={14} /> Connect wallet
            </button>
          )}
        </div>
      </header>

      {tab === 'editor' && (
        <div className="workspace">
          <aside className="sidebar">
            <div className="side-head">EXPLORER <span>{Object.keys(files).length} files</span></div>
            <div className="new-file-row">
              <input placeholder="NewFile.sol" value={newFileName} onChange={(e) => setNewFileName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void createFile()} />
              <button onClick={() => void createFile()} title="Create Solidity file"><FilePlus2 size={14} /></button>
            </div>
            <div className="file-list">
              {Object.keys(files).sort().map((fname) => (
                <div className={`tree-row ${activeFile === fname ? 'active-file' : ''}`} key={fname} onClick={() => setActiveFile(fname)}>
                  <FileCode2 size={13} />
                  <span className="truncate">{fname}</span>
                  <button className="icon-x" onClick={(e) => { e.stopPropagation(); void renameFile(fname); }} title="Rename file"><Edit3 size={11} /></button>
                  <button className="icon-x" onClick={(e) => { e.stopPropagation(); void deleteFile(fname); }} title="Delete file"><Trash2 size={11} /></button>
                </div>
              ))}
            </div>

            <div className="side-section">COMPILER</div>
            <div className="side-note">{compiledLabel}</div>
            <label className="mini-label">Compiler version</label>
            <select className="mini-input" value={solcVersion} onChange={(e) => setSolcVersion(e.target.value)}>
              {installedCompilers.map((v) => <option key={v} value={v}>solc {v}</option>)}
            </select>
            <label className="mini-label">Optimizer runs</label>
            <input className="mini-input" value={optimizerRuns} onChange={(e) => setOptimizerRuns(e.target.value)} />
            <button className="primary full" disabled={busy} onClick={() => void compileWorkspace()}>
              <Play size={14} /> Compile workspace
            </button>
            {compiledList.length > 1 && (
              <select className="mini-input" value={artifact?.contractName || ''} onChange={(e) => void compileWorkspace(e.target.value)}>
                {compiledList.map((c) => <option key={`${c.fileName}:${c.contractName}`} value={c.contractName}>{c.contractName} ({c.byteSize}B)</option>)}
              </select>
            )}

            <div className="side-section">CONSTRUCTOR ARGS (JSON)</div>
            <textarea className="constructor-args" value={constructorArgs} onChange={(e) => setConstructorArgs(e.target.value)} spellCheck={false} />
            <button className="primary full" disabled={busy || !artifact || !safeWrite} onClick={() => void deployContract()}>
              <Rocket size={14} /> Deploy contract
            </button>
            <button className="ghost full" onClick={() => setShowSafety(true)}><ShieldCheck size={14} /> Safety boundaries</button>
          </aside>

          <main className="main">
            <div className="editor-tab">
              <FileCode2 size={14} /> {activeFile}
              <span className="editor-tools">Solidity · UTF-8 · {code.split('\n').length} lines</span>
            </div>
            <div className="editor-wrap">
              <Editor
                height="100%"
                language="sol"
                theme="vs-dark"
                value={code}
                onChange={(v) => updateFileContent(v || '')}
                beforeMount={(monaco) => {
                  monaco.languages.register({ id: 'sol' });
                  monaco.languages.setMonarchTokensProvider('sol', {
                    tokenizer: {
                      root: [
                        [/\b(contract|interface|library|function|modifier|event|error|struct|enum|mapping|address|uint\d*|int\d*|bool|string|bytes\d*|memory|storage|calldata|public|private|internal|external|view|pure|payable|returns|return|if|else|for|while|require|revert|emit|new|immutable|constant|override|virtual|constructor|receive|import|pragma|is|using|abstract)\b/, 'keyword'],
                        [/\/\/.*$/, 'comment'],
                        [/\/\*/, 'comment', '@comment'],
                        [/"[^"]*"/, 'string'],
                        [/\b\d+\b/, 'number'],
                        [/0x[0-9a-fA-F]+/, 'number']
                      ],
                      comment: [[/[^*]+/, 'comment'], [/\*\//, 'comment', '@pop'], [/./, 'comment']]
                    }
                  });
                }}
                options={{ minimap: { enabled: false }, fontSize: 13, automaticLayout: true, scrollBeyondLastLine: false, tabSize: 4, wordWrap: 'on' }}
              />
            </div>
            <section className="terminal">
              <div className="terminal-head">
                <div><Terminal size={14} /><b>TERMINAL / DIAGNOSTICS</b><span>{logs.length} events</span></div>
                <button onClick={() => setLogs([])}>Clear</button>
              </div>
              <div className="terminal-body">
                {logs.map((l, i) => (
                  <div className={`log ${l.kind}`} key={`${l.at}-${i}`}>
                    <span className="log-time">{l.at}</span>
                    <span>{l.source ? `[${l.source}] ` : ''}{l.message}</span>
                  </div>
                ))}
              </div>
            </section>
          </main>

          <aside className="right-panel">
            <div className="right-title">CONTRACT INTERACTION</div>
            <div className="contract-card">
              <div className="contract-name">
                <b>{artifact?.contractName || 'Contract'}</b>
                <span>{contractAddress ? shortAddress(contractAddress) : 'Address not set'}</span>
              </div>
              <div className="field-label">CONTRACT ADDRESS</div>
              <div className="address-line">
                <input value={contractAddress} onChange={(e) => setContractAddress(e.target.value.trim())} placeholder="0x…" />
                <button disabled={!contractAddress} onClick={() => void navigator.clipboard.writeText(contractAddress)}><Copy size={13} /></button>
              </div>
              <div className="balance-label">NATIVE BALANCE</div>
              <div className="balance-value">{contractBalance} <small>ETH</small></div>
              <div className="contract-actions">
                <button disabled={!contractAddress || !readSupported} onClick={() => void refreshBalance()}><RefreshCw size={13} /> Refresh balance</button>
              </div>
            </div>
            <ContractInteractor contractAddress={contractAddress} abi={activeAbi} canWrite={safeWrite} addLog={addLog} />
          </aside>
        </div>
      )}

      {tab === 'monitor' && (
        <DexMonitorTab
          chainId={chainId}
          readNetworkSupported={readSupported}
          networks={networks}
          addLog={addLog}
          onOpportunity={(opp) => setOpportunities((prev) => [opp, ...prev].slice(0, 100))}
        />
      )}

      {tab === 'dashboard' && (
        <DashboardTab
          wallet={wallet}
          chainId={chainId}
          networkName={networkLabel(chainId)}
          scanner={scanner}
          riskConfig={riskConfig}
          monitoredPairs={monitoredPairs}
          opportunities={opportunities}
          executions={executions}
          deployments={deployments}
          networks={networks}
          logs={logs}
          onScannerAction={handleScannerAction}
          onSaveRiskConfig={handleSaveRiskConfig}
          onSaveMonitoredPairs={handleSaveMonitoredPairs}
          onSimulate={handleSimulate}
          onExecuteTestnet={handleExecuteTestnet}
          onClearOpportunities={() => {
            void fetch('/api/opportunities', { method: 'DELETE' }).then(() => setOpportunities([]));
          }}
          onRefresh={() => void loadBackendState()}
        />
      )}

      {tab === 'docs' && (
        <main className="page-panel guide">
          <span className="eyebrow">DOCUMENTATION</span>
          <h1>NOVA DeFi Lab v3.1</h1>
          <p>Multi-file Solidity IDE, real V2/V3/SushiSwap quoting, Aave V3 flash-loan receiver contract, risk engine, and persistent dashboard.</p>
          <div className="guide-grid">
            <article className="panel-card"><h2>1. Start platform</h2><pre>npm install{`\n`}npm run dev</pre><p>Frontend: <code>http://127.0.0.1:5173</code> · API &amp; WS: <code>http://127.0.0.1:3001</code></p></article>
            <article className="panel-card"><h2>2. Smart Contracts</h2><p><code>MultiHopSwap.sol</code> (OpenZeppelin Ownable2Step + Pausable + ReentrancyGuard + SafeERC20) and <code>ArbitrageExecutor.sol</code> (multi-DEX V2/V3 + Aave V3 flashLoanSimple).</p></article>
            <article className="panel-card"><h2>3. Safety Policy</h2><p>Ethereum Mainnet is strictly read-only. Wallet writes and testnet execution are permitted only on Hardhat Localhost (31337) and Sepolia (11155111). Automated mainnet execution is hard-disabled.</p></article>
            <article className="panel-card"><h2>4. Testing</h2><pre>npm run compile{`\n`}npm run test:backend{`\n`}npx tsc -p tsconfig.hardhat.json --noEmit{`\n`}npm test{`\n`}npm run build</pre></article>
          </div>
        </main>
      )}

      {showSafety && (
        <div className="modal-backdrop" onClick={() => setShowSafety(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <button className="modal-x" onClick={() => setShowSafety(false)}><X size={17} /></button>
            <ShieldCheck size={28} />
            <h2>Safety boundaries</h2>
            <ul>
              <li>Ethereum Mainnet is read-only by default; automated trading is disabled.</li>
              <li>Never paste private keys or seed phrases into the UI.</li>
              <li>Gross quotes are not guaranteed profit — always evaluate gas, flash-loan fees, and slippage.</li>
              <li>Contracts are NOT independently audited for real-money Mainnet use.</li>
            </ul>
            <button className="primary" onClick={() => setShowSafety(false)}>Close</button>
          </div>
        </div>
      )}

      <footer className="statusbar">
        <span><i /> {safeWrite ? 'TEST NETWORK / LOCAL' : 'READ-ONLY / RESTRICTED'}</span>
        <span>{compiledLabel}</span>
        <span>solc {solcVersion}</span>
        <span>Mainnet auto-execution: DISABLED</span>
      </footer>
    </div>
  );
}
