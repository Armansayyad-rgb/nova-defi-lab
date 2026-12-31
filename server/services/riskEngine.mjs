import { formatUnits, parseUnits } from 'ethers';

export function calculateFlashLoanFee(amountRaw, premiumBps = 5) {
  if (amountRaw <= 0n || premiumBps <= 0) return 0n;
  return (amountRaw * BigInt(Math.round(premiumBps))) / 10000n;
}

export function applySlippage(amountOutRaw, slippageBps = 50) {
  if (amountOutRaw <= 0n) return 0n;
  const clamped = Math.max(0, Math.min(5000, Math.round(slippageBps)));
  return (amountOutRaw * BigInt(10000 - clamped)) / 10000n;
}

export function estimateGasCostWei(gasUnits = 320000, gasPriceWei = 10_000_000_000n) {
  return BigInt(Math.max(21000, Math.round(gasUnits))) * gasPriceWei;
}

export function sanitizeRiskConfig(patch = {}, current = {}) {
  const next = { ...current };

  if (patch.minNetProfit !== undefined) {
    const n = Number(patch.minNetProfit);
    if (!Number.isFinite(n) || n < 0) throw new Error('minNetProfit must be a non-negative number.');
    next.minNetProfit = String(patch.minNetProfit).trim();
  }
  if (patch.maxGasCostEth !== undefined) {
    const n = Number(patch.maxGasCostEth);
    if (!Number.isFinite(n) || n < 0) throw new Error('maxGasCostEth must be a non-negative number.');
    next.maxGasCostEth = String(patch.maxGasCostEth).trim();
  }
  if (patch.maxSlippageBps !== undefined) {
    const n = Number(patch.maxSlippageBps);
    if (!Number.isInteger(n) || n < 0 || n > 5000) throw new Error('maxSlippageBps must be an integer between 0 and 5000.');
    next.maxSlippageBps = n;
  }
  if (patch.maxTradeSize !== undefined) {
    const n = Number(patch.maxTradeSize);
    if (!Number.isFinite(n) || n < 0) throw new Error('maxTradeSize must be a non-negative number.');
    next.maxTradeSize = String(patch.maxTradeSize).trim();
  }
  if (patch.flashLoanPremiumBps !== undefined) {
    const n = Number(patch.flashLoanPremiumBps);
    if (!Number.isInteger(n) || n < 0 || n > 1000) throw new Error('flashLoanPremiumBps must be an integer between 0 and 1000.');
    next.flashLoanPremiumBps = n;
  }
  if (patch.deadlineSeconds !== undefined) {
    const n = Number(patch.deadlineSeconds);
    if (!Number.isInteger(n) || n < 10 || n > 3600) throw new Error('deadlineSeconds must be an integer between 10 and 3600.');
    next.deadlineSeconds = n;
  }
  if (patch.staleQuoteTtlMs !== undefined) {
    const n = Number(patch.staleQuoteTtlMs);
    if (!Number.isInteger(n) || n < 1000 || n > 600000) throw new Error('staleQuoteTtlMs must be between 1000 and 600000 ms.');
    next.staleQuoteTtlMs = n;
  }
  if (patch.estimatedGasUnits !== undefined) {
    const n = Number(patch.estimatedGasUnits);
    if (!Number.isInteger(n) || n < 21000 || n > 10_000_000) throw new Error('estimatedGasUnits must be between 21000 and 10000000.');
    next.estimatedGasUnits = n;
  }
  if (patch.scanIntervalMs !== undefined) {
    const n = Number(patch.scanIntervalMs);
    if (!Number.isInteger(n) || n < 3000 || n > 3600000) throw new Error('scanIntervalMs must be between 3000 and 3600000 ms.');
    next.scanIntervalMs = n;
  }
  if (patch.minLiquidityRaw !== undefined) {
    try {
      const b = BigInt(String(patch.minLiquidityRaw || '0'));
      if (b < 0n) throw new Error();
      next.minLiquidityRaw = b.toString();
    } catch {
      throw new Error('minLiquidityRaw must be a non-negative integer string.');
    }
  }
  if (Array.isArray(patch.allowedChainIds)) {
    next.allowedChainIds = patch.allowedChainIds.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  }
  if (Array.isArray(patch.tokenAllowlist)) {
    next.tokenAllowlist = patch.tokenAllowlist.map((s) => String(s).trim()).filter(Boolean);
  }
  if (patch.gasPriceGweiOverride !== undefined) {
    next.gasPriceGweiOverride = String(patch.gasPriceGweiOverride || '').trim();
  }
  if (patch.emergencyStop !== undefined) {
    next.emergencyStop = Boolean(patch.emergencyStop);
  }
  return next;
}

export function evaluateOpportunityRisk(opportunity, riskConfig, context = {}) {
  const reasons = [];
  const now = context.now ?? Date.now();

  if (riskConfig.emergencyStop) {
    reasons.push('Emergency stop is active.');
  }

  const allowedChains = Array.isArray(riskConfig.allowedChainIds) ? riskConfig.allowedChainIds.map(Number) : [31337, 11155111, 1];
  if (!allowedChains.includes(Number(opportunity.chainId))) {
    reasons.push(`Chain ${opportunity.chainId} is not in risk allowlist.`);
  }

  if (opportunity.quotedAt && now - opportunity.quotedAt > Number(riskConfig.staleQuoteTtlMs || 30000)) {
    reasons.push(`Quote is stale (age ${now - opportunity.quotedAt}ms > TTL ${riskConfig.staleQuoteTtlMs}ms).`);
  }

  const allowlist = Array.isArray(riskConfig.tokenAllowlist)
    ? riskConfig.tokenAllowlist.map((a) => String(a).toLowerCase()).filter(Boolean)
    : [];
  if (allowlist.length > 0) {
    if (!allowlist.includes(String(opportunity.tokenIn).toLowerCase())) {
      reasons.push(`Token-in ${opportunity.tokenIn} is not on the token allowlist.`);
    }
    if (!allowlist.includes(String(opportunity.tokenOut).toLowerCase())) {
      reasons.push(`Token-out ${opportunity.tokenOut} is not on the token allowlist.`);
    }
  }

  const inDecimals = Number(opportunity.tokenInDecimals ?? 18);
  try {
    const amountInRaw = BigInt(opportunity.amountInRaw || '0');
    const maxTradeRaw = parseUnits(String(riskConfig.maxTradeSize || '0'), inDecimals);
    if (maxTradeRaw > 0n && amountInRaw > maxTradeRaw) {
      reasons.push(`Trade size ${formatUnits(amountInRaw, inDecimals)} exceeds max trade size ${riskConfig.maxTradeSize}.`);
    }
  } catch {
    reasons.push('Invalid trade size or maxTradeSize configuration.');
  }

  try {
    const minLiquidityRaw = BigInt(riskConfig.minLiquidityRaw || '0');
    const observedLiquidityRaw = BigInt(opportunity.liquidityRaw ?? '0');
    if (minLiquidityRaw > 0n && observedLiquidityRaw < minLiquidityRaw) {
      reasons.push(`Insufficient liquidity (${observedLiquidityRaw.toString()} < minimum ${minLiquidityRaw.toString()}).`);
    }
  } catch {
    reasons.push('Invalid liquidity threshold.');
  }

  const maxSlippageBps = Number(riskConfig.maxSlippageBps ?? 50);
  if (Number(opportunity.priceImpactBps ?? 0) > maxSlippageBps) {
    reasons.push(`Estimated price impact (${opportunity.priceImpactBps} bps) exceeds max slippage (${maxSlippageBps} bps).`);
  }

  try {
    const maxGasWei = parseUnits(String(riskConfig.maxGasCostEth || '0.02'), 18);
    const estGasWei = BigInt(opportunity.estimatedGasCostWei || '0');
    if (maxGasWei > 0n && estGasWei > maxGasWei) {
      reasons.push(`Estimated gas (${formatUnits(estGasWei, 18)} ETH) exceeds max gas cap (${riskConfig.maxGasCostEth} ETH).`);
    }
  } catch {
    reasons.push('Invalid maxGasCostEth threshold.');
  }

  try {
    const minNetProfitRaw = parseUnits(String(riskConfig.minNetProfit || '0'), inDecimals);
    const netProfitRaw = BigInt(opportunity.estimatedNetProfitRaw || '0');
    if (netProfitRaw < minNetProfitRaw) {
      reasons.push(
        `Estimated net profit (${formatUnits(netProfitRaw, inDecimals)}) is below minimum threshold (${riskConfig.minNetProfit}).`
      );
    }
  } catch {
    reasons.push('Invalid minNetProfit threshold.');
  }

  return {
    passed: reasons.length === 0,
    status: reasons.length === 0 ? 'QUALIFIED' : 'REJECTED',
    reasons
  };
}
