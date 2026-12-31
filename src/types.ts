export type LogKind = 'info' | 'success' | 'warning' | 'error' | 'simulation';

export type LogEntry = {
  id?: string;
  at: string;
  kind: LogKind;
  source?: string;
  message: string;
};

export type CompiledArtifact = {
  contractName: string;
  fileName?: string;
  abi: any[];
  bytecode: string;
  byteSize?: number;
};

export type RiskConfig = {
  minNetProfit: string;
  maxGasCostEth: string;
  maxSlippageBps: number;
  minLiquidityRaw: string;
  maxTradeSize: string;
  flashLoanPremiumBps: number;
  deadlineSeconds: number;
  staleQuoteTtlMs: number;
  allowedChainIds: number[];
  tokenAllowlist: string[];
  emergencyStop: boolean;
  gasPriceGweiOverride: string;
  estimatedGasUnits: number;
  scanIntervalMs: number;
};

export type MonitoredPair = {
  id: string;
  label: string;
  chainId: number;
  enabled: boolean;
  tokenIn: string;
  tokenOut: string;
  tokenInDecimals: number;
  tokenOutDecimals: number;
  amountIn: string;
  useFlashLoan: boolean;
  legA: { dexType: 'v2' | 'v3' | 'sushi_v2'; address: string; feeTier?: number };
  legB: { dexType: 'v2' | 'v3' | 'sushi_v2'; address: string; feeTier?: number };
};

export type Opportunity = {
  id: string;
  source: string;
  chainId: number;
  quotedAt: number;
  tokenIn: string;
  tokenOut: string;
  tokenInDecimals: number;
  tokenOutDecimals: number;
  amountIn: string;
  amountInRaw?: string;
  intermediateAmountOut: string;
  finalAmountOut: string;
  grossDelta: string;
  grossSpreadBps: number;
  flashLoanFee: string;
  estimatedGasCostEth: string;
  estimatedNetProfit: string;
  netSpreadBps: number;
  priceImpactBps: number;
  minOutLegARaw?: string;
  minOutLegBRaw?: string;
  deadlineUnix?: number;
  useFlashLoan: boolean;
  poolA?: string | null;
  poolB?: string | null;
  status: 'QUALIFIED' | 'REJECTED';
  riskReasons: string[];
  passedRisk: boolean;
  legA: { dexType: string; address: string; feeTier?: number };
  legB: { dexType: string; address: string; feeTier?: number };
};

export type ExecutionRecord = {
  id: string;
  timestamp: string;
  mode: 'simulation' | 'testnet' | 'live';
  chainId: number;
  opportunityId?: string | null;
  status: string;
  txHash?: string | null;
  estimatedNetProfit?: string;
  realizedProfit?: string | null;
  estimatedGasCostEth?: string;
  actualGasCostEth?: string | null;
  flashLoanFee?: string;
  riskReasons?: string[];
};

export type DeploymentRecord = {
  id: string;
  timestamp: string;
  contractName: string;
  address: string;
  chainId: number;
  txHash?: string | null;
  abi: any[];
};

export type ScannerStatus = {
  state: 'stopped' | 'running' | 'paused';
  emergencyStop: boolean;
  inFlight: boolean;
  intervalMs: number;
  monitoredPairsCount: number;
  stats: {
    scansCompleted: number;
    opportunitiesDetected: number;
    qualifiedCount: number;
    rejectedCount: number;
    failedQuotes: number;
    staleQuotes: number;
    lastScanAt: string | null;
    lastError: string | null;
  };
};

export type NetworkInfo = {
  chainId: number;
  name: string;
  shortName: string;
  currency: string;
  readAllowed: boolean;
  writeAllowed: boolean;
  rpcConfigured?: boolean;
  explorerUrl?: string;
  protocols: {
    uniswapV2: { label: string; router02: string | null; factory: string | null; available: boolean };
    uniswapV3: { label: string; quoterV2: string | null; swapRouter02: string | null; factory: string | null; available: boolean };
    sushiSwapV2: { label: string; router02: string | null; factory: string | null; available: boolean };
    aaveV3: { label: string; poolAddressesProvider: string | null; pool: string | null; flashLoanPremiumBps: number; available: boolean };
  };
  tokens: Array<{ symbol: string; name: string; address: string; decimals: number }>;
};
