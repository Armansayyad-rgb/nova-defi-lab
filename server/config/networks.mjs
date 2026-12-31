/**
 * Verified official protocol addresses and network capabilities.
 */
export const NETWORKS = {
  31337: {
    chainId: 31337,
    name: 'Hardhat Localhost',
    shortName: 'Hardhat',
    currency: 'ETH',
    readAllowed: true,
    writeAllowed: true,
    autoTradeAllowed: false,
    defaultRpcUrl: 'http://127.0.0.1:8545',
    explorerUrl: '',
    isLocal: true,
    protocols: {
      uniswapV2: { label: 'Uniswap V2 (Local Mock / Custom)', factory: null, router02: null, available: true, feeBps: 30 },
      uniswapV3: { label: 'Uniswap V3 (Local Mock / Custom)', factory: null, quoterV2: null, swapRouter02: null, available: true },
      sushiSwapV2: { label: 'SushiSwap V2 (Custom)', factory: null, router02: null, available: true, feeBps: 30 },
      aaveV3: { label: 'Aave V3 (Local Mock / Custom)', poolAddressesProvider: null, pool: null, flashLoanPremiumBps: 5, available: true }
    },
    tokens: []
  },
  11155111: {
    chainId: 11155111,
    name: 'Sepolia Testnet',
    shortName: 'Sepolia',
    currency: 'ETH',
    readAllowed: true,
    writeAllowed: true,
    autoTradeAllowed: false,
    defaultRpcUrl: '',
    explorerUrl: 'https://sepolia.etherscan.io',
    isLocal: false,
    protocols: {
      uniswapV2: {
        label: 'Uniswap V2 (Sepolia Official)',
        factory: '0xF62c03E08ada871A0bEb309762E260a7a6a880E6',
        router02: '0xeE567Fe1712Faf6149d80dA1E6934E354124CfE3',
        available: true,
        feeBps: 30
      },
      uniswapV3: {
        label: 'Uniswap V3 (Sepolia Official)',
        factory: '0x0227628f3F023bb0B980b67D528571c95c6DaC1c',
        quoterV2: '0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3',
        swapRouter02: '0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E',
        available: true
      },
      sushiSwapV2: {
        label: 'SushiSwap V2 (Sepolia)',
        factory: null,
        router02: '0xeaBcE3E74EF41FB40024a21Cc2ee2F5dDc615791',
        available: true,
        feeBps: 30
      },
      aaveV3: {
        label: 'Aave V3 (Sepolia Official)',
        poolAddressesProvider: '0x012bAC54348C0E635dCAc9D5FB99f06F24136C9A',
        pool: '0x6Ae43d3271ff6888e7Fc43Fd7321a503ff738951',
        flashLoanPremiumBps: 5,
        available: true
      }
    },
    tokens: [
      { symbol: 'WETH', name: 'Wrapped Ether (Sepolia)', address: '0xfff9976782d46cc05630d1f6ebab18b2324d6b14', decimals: 18 },
      { symbol: 'USDC', name: 'USD Coin (Aave Sepolia)', address: '0x94a9D9AC8a22534E3FaCa9F4e7F2E2cf85d5E4C8', decimals: 6 },
      { symbol: 'LINK', name: 'Chainlink (Aave Sepolia)', address: '0xf8Fb3713D459D7C1018BD0A49D19b4C44290EBE5', decimals: 18 }
    ]
  },
  1: {
    chainId: 1,
    name: 'Ethereum Mainnet (Read-Only)',
    shortName: 'Mainnet',
    currency: 'ETH',
    readAllowed: true,
    writeAllowed: false,
    autoTradeAllowed: false,
    defaultRpcUrl: '',
    explorerUrl: 'https://etherscan.io',
    isLocal: false,
    protocols: {
      uniswapV2: {
        label: 'Uniswap V2 (Mainnet Official)',
        factory: null,
        router02: '0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D',
        available: true,
        feeBps: 30
      },
      uniswapV3: {
        label: 'Uniswap V3 (Mainnet Official)',
        factory: '0x1F98431c8aD98523631AE4a59f267346ea31F984',
        quoterV2: '0x61fFE014bA17989E743c5F6cB21bF9697530B21e',
        swapRouter02: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45',
        available: true
      },
      sushiSwapV2: {
        label: 'SushiSwap V2 (Mainnet Official)',
        factory: '0xC0AEe478e3658e2610c5F7A4A2E1777cE9e4f2Ac',
        router02: '0xd9e1cE17f2641f24aE83637ab66a2cca9C378B9F',
        available: true,
        feeBps: 30
      },
      aaveV3: {
        label: 'Aave V3 (Mainnet Official)',
        poolAddressesProvider: '0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e',
        pool: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
        flashLoanPremiumBps: 5,
        available: true
      }
    },
    tokens: [
      { symbol: 'WETH', name: 'Wrapped Ether', address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', decimals: 18 },
      { symbol: 'USDC', name: 'USD Coin', address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6 }
    ]
  }
};

export const WRITE_ALLOWED_CHAIN_IDS = new Set([31337, 11155111]);
export const READ_ALLOWED_CHAIN_IDS = new Set([1, 31337, 11155111]);
export const SUPPORTED_V3_FEES = [100, 500, 3000, 10000];

export function getNetwork(chainId) {
  return NETWORKS[Number(chainId)] || null;
}
