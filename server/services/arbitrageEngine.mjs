import { formatUnits, parseUnits } from 'ethers';
import { applySlippage, calculateFlashLoanFee, estimateGasCostWei, evaluateOpportunityRisk } from './riskEngine.mjs';

export function buildEvaluatedOpportunity(quoteResult, riskConfig, gasPriceWei, options = {}) {
  const inDec = Number(quoteResult.tokenInDecimals ?? 18);
  const amountInRaw = BigInt(quoteResult.amountInRaw);
  const finalOutRaw = BigInt(quoteResult.finalAmountOutRaw);
  const grossDeltaRaw = finalOutRaw - amountInRaw;

  const useFlashLoan = Boolean(options.useFlashLoan ?? true);
  const flashLoanFeeRaw = useFlashLoan
    ? calculateFlashLoanFee(amountInRaw, Number(riskConfig.flashLoanPremiumBps ?? 5))
    : 0n;

  const gasUnits = Math.max(Number(riskConfig.estimatedGasUnits || 0), Number(quoteResult.estimatedGasUnits || 320000));
  const gasCostWei = estimateGasCostWei(gasUnits, gasPriceWei);

  // Convert gas cost into token-in units only when token-in is ETH/WETH-like (18 dec) or an explicit rate is supplied
  const tokenInIsEthScale = inDec === 18 && options.assumeTokenInIsEth !== false;
  const gasCostInTokenRaw = tokenInIsEthScale ? gasCostWei : 0n;

  const estimatedNetProfitRaw = grossDeltaRaw - flashLoanFeeRaw - gasCostInTokenRaw;
  const netSpreadBps = amountInRaw > 0n ? Number((estimatedNetProfitRaw * 10000n) / amountInRaw) : 0;

  const minOutLegA = applySlippage(BigInt(quoteResult.intermediateAmountOutRaw), Number(riskConfig.maxSlippageBps ?? 50));
  const minOutLegB = applySlippage(finalOutRaw, Number(riskConfig.maxSlippageBps ?? 50));

  const opp = {
    id: `opp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ...quoteResult,
    useFlashLoan,
    flashLoanFeeRaw: flashLoanFeeRaw.toString(),
    flashLoanFee: formatUnits(flashLoanFeeRaw, inDec),
    estimatedGasUnits: gasUnits,
    gasPriceWei: gasPriceWei.toString(),
    estimatedGasCostWei: gasCostWei.toString(),
    estimatedGasCostEth: formatUnits(gasCostWei, 18),
    gasDeductedInTokenIn: tokenInIsEthScale,
    gasWarning: tokenInIsEthScale ? null : 'Token-in is not ETH-scaled (18 dec); gas cost is shown in ETH separately and NOT converted into token-in units.',
    estimatedNetProfitRaw: estimatedNetProfitRaw.toString(),
    estimatedNetProfit: formatUnits(estimatedNetProfitRaw, inDec),
    netSpreadBps,
    minOutLegARaw: minOutLegA.toString(),
    minOutLegBRaw: minOutLegB.toString(),
    deadlineUnix: Math.floor(Date.now() / 1000) + Number(riskConfig.deadlineSeconds ?? 180)
  };

  const risk = evaluateOpportunityRisk(opp, riskConfig, { now: Date.now() });
  return {
    ...opp,
    status: risk.status,
    riskReasons: risk.reasons,
    passedRisk: risk.passed
  };
}

export class ArbitrageEngine {
  constructor(store, dexEngine, logger, broadcast) {
    this.store = store;
    this.dexEngine = dexEngine;
    this.logger = logger;
    this.broadcast = broadcast;
    this.state = 'stopped'; // 'stopped' | 'running' | 'paused'
    this.timer = null;
    this.inFlight = false;
    this.stats = {
      scansCompleted: 0,
      opportunitiesDetected: 0,
      qualifiedCount: 0,
      rejectedCount: 0,
      failedQuotes: 0,
      staleQuotes: 0,
      lastScanAt: null,
      lastError: null
    };
  }

  getStatus() {
    return {
      state: this.state,
      emergencyStop: Boolean(this.store.state.riskConfig.emergencyStop),
      inFlight: this.inFlight,
      intervalMs: Number(this.store.state.riskConfig.scanIntervalMs || 15000),
      monitoredPairsCount: this.store.state.monitoredPairs.length,
      stats: { ...this.stats }
    };
  }

  start() {
    if (this.store.state.riskConfig.emergencyStop) {
      throw new Error('Cannot start scanner while emergency stop is active. Reset emergency stop first.');
    }
    this.stopTimer();
    this.state = 'running';
    const intervalMs = Math.max(3000, Number(this.store.state.riskConfig.scanIntervalMs || 15000));
    this.timer = setInterval(() => {
      if (this.state === 'running') {
        void this.scanOnce();
      }
    }, intervalMs);
    this.logger.success('scanner', `Arbitrage scanner started (interval ${intervalMs}ms).`);
    this.broadcast?.('scanner_status', this.getStatus());
    return this.getStatus();
  }

  pause() {
    if (this.state === 'running') {
      this.state = 'paused';
      this.logger.warn('scanner', 'Arbitrage scanner paused.');
      this.broadcast?.('scanner_status', this.getStatus());
    }
    return this.getStatus();
  }

  stop() {
    this.stopTimer();
    this.state = 'stopped';
    this.logger.info('scanner', 'Arbitrage scanner stopped.');
    this.broadcast?.('scanner_status', this.getStatus());
    return this.getStatus();
  }

  emergencyStop(active = true) {
    this.store.state.riskConfig.emergencyStop = Boolean(active);
    this.store.save();
    if (active) {
      this.stopTimer();
      this.state = 'stopped';
      this.logger.error('risk', 'EMERGENCY STOP activated. Scanner halted and executions blocked.');
    } else {
      this.logger.warn('risk', 'Emergency stop cleared. Manual restart required.');
    }
    this.broadcast?.('scanner_status', this.getStatus());
    return this.getStatus();
  }

  stopTimer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async scanOnce() {
    if (this.inFlight) return { skipped: true, reason: 'Scan already in progress' };
    if (this.store.state.riskConfig.emergencyStop) {
      return { skipped: true, reason: 'Emergency stop active' };
    }
    const pairs = this.store.state.monitoredPairs.filter((p) => p.enabled !== false);
    if (pairs.length === 0) {
      this.stats.lastScanAt = new Date().toISOString();
      this.logger.info('scanner', 'Scan tick completed: no monitored pairs configured.');
      this.broadcast?.('scanner_status', this.getStatus());
      return { scanned: 0, results: [] };
    }

    this.inFlight = true;
    const results = [];
    try {
      for (const pair of pairs) {
        try {
          const quote = await this.dexEngine.quoteRoundTrip(pair);
          const gasPriceWei = await this.dexEngine.getGasPriceWei(
            pair.chainId,
            pair.rpcUrl,
            this.store.state.riskConfig.gasPriceGweiOverride
          );
          const evaluated = buildEvaluatedOpportunity(quote, this.store.state.riskConfig, gasPriceWei, {
            useFlashLoan: pair.useFlashLoan !== false,
            assumeTokenInIsEth: pair.assumeTokenInIsEth !== false
          });
          this.store.recordOpportunity(evaluated);
          this.stats.opportunitiesDetected += 1;
          if (evaluated.passedRisk) {
            this.stats.qualifiedCount += 1;
            this.logger.success('scanner', `Qualified opportunity ${evaluated.id} net ${evaluated.estimatedNetProfit} (gross ${evaluated.grossDelta}).`);
          } else {
            this.stats.rejectedCount += 1;
            if (evaluated.riskReasons.some((r) => r.includes('stale'))) this.stats.staleQuotes += 1;
          }
          this.broadcast?.('opportunity', evaluated);
          results.push(evaluated);
        } catch (err) {
          this.stats.failedQuotes += 1;
          this.stats.lastError = err instanceof Error ? err.message : String(err);
          this.logger.error('scanner', `Quote failed for pair ${pair.label || pair.id}: ${this.stats.lastError}`);
        }
      }
      this.stats.scansCompleted += 1;
      this.stats.lastScanAt = new Date().toISOString();
      this.broadcast?.('scanner_status', this.getStatus());
      return { scanned: pairs.length, results };
    } finally {
      this.inFlight = false;
    }
  }
}
