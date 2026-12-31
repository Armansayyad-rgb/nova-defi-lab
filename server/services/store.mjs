import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_RISK_CONFIG = {
  minNetProfit: '0.001',
  maxGasCostEth: '0.02',
  maxSlippageBps: 50,
  minLiquidityRaw: '0',
  maxTradeSize: '100',
  flashLoanPremiumBps: 5,
  deadlineSeconds: 180,
  staleQuoteTtlMs: 30000,
  allowedChainIds: [31337, 11155111, 1],
  tokenAllowlist: [],
  emergencyStop: false,
  gasPriceGweiOverride: '',
  estimatedGasUnits: 320000,
  scanIntervalMs: 15000
};

export function createDefaultState(rootDir) {
  const defaultFiles = {};
  const loadSafe = (rel) => {
    try { return fs.readFileSync(path.join(rootDir, rel), 'utf8'); }
    catch { return null; }
  };

  const multiHop = loadSafe('contracts/MultiHopSwap.sol');
  const arbExec = loadSafe('contracts/ArbitrageExecutor.sol');
  const ifaces = loadSafe('contracts/interfaces/IDexInterfaces.sol');
  if (multiHop) defaultFiles['contracts/MultiHopSwap.sol'] = multiHop;
  if (arbExec) defaultFiles['contracts/ArbitrageExecutor.sol'] = arbExec;
  if (ifaces) defaultFiles['contracts/interfaces/IDexInterfaces.sol'] = ifaces;

  return {
    version: '3.1.0',
    updatedAt: new Date().toISOString(),
    workspaceFiles: defaultFiles,
    riskConfig: { ...DEFAULT_RISK_CONFIG },
    monitoredPairs: [],
    opportunities: [],
    executions: [],
    deployments: [],
    logs: []
  };
}

export class JsonStore {
  constructor(dataDir, rootDir, fileName = 'nova-state.json') {
    this.dataDir = dataDir;
    this.rootDir = rootDir;
    this.filePath = path.join(dataDir, fileName);
    this.state = createDefaultState(rootDir);
  }

  load() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    if (!fs.existsSync(this.filePath)) {
      this.save();
      return this.state;
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      const defaults = createDefaultState(this.rootDir);
      this.state = {
        ...defaults,
        ...parsed,
        riskConfig: { ...DEFAULT_RISK_CONFIG, ...(parsed.riskConfig || {}) },
        workspaceFiles: (parsed.workspaceFiles && Object.keys(parsed.workspaceFiles).length > 0)
          ? parsed.workspaceFiles
          : defaults.workspaceFiles,
        monitoredPairs: Array.isArray(parsed.monitoredPairs) ? parsed.monitoredPairs : [],
        opportunities: Array.isArray(parsed.opportunities) ? parsed.opportunities.slice(-500) : [],
        executions: Array.isArray(parsed.executions) ? parsed.executions.slice(-500) : [],
        deployments: Array.isArray(parsed.deployments) ? parsed.deployments.slice(-200) : [],
        logs: Array.isArray(parsed.logs) ? parsed.logs.slice(-500) : []
      };
    } catch {
      this.state = createDefaultState(this.rootDir);
    }
    return this.state;
  }

  save() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.state.updatedAt = new Date().toISOString();
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }

  recordOpportunity(opp) {
    this.state.opportunities.push(opp);
    if (this.state.opportunities.length > 500) {
      this.state.opportunities = this.state.opportunities.slice(-500);
    }
    this.save();
  }

  recordExecution(exec) {
    this.state.executions.push(exec);
    if (this.state.executions.length > 500) {
      this.state.executions = this.state.executions.slice(-500);
    }
    this.save();
  }

  recordDeployment(dep) {
    this.state.deployments.push(dep);
    if (this.state.deployments.length > 200) {
      this.state.deployments = this.state.deployments.slice(-200);
    }
    this.save();
  }
}
