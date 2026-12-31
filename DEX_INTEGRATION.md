# DEX Integration

## Fixed Bug from Original V3
The original `src/App.tsx` defined `QuoterV2.quoteExactInputSingle` with **4 fields**, omitting `uint160 sqrtPriceLimitX96`. Both frontend (`src/utils/networks.ts`) and backend (`server/services/dexEngine.mjs`) now use the official **5-field** struct.

## Verified Official Addresses
| Protocol | Network | Contract | Address |
| --- | --- | --- | --- |
| Uniswap V3 | Mainnet (1) | Factory | `0x1F98431c8aD98523631AE4a59f267346ea31F984` |
| Uniswap V3 | Mainnet (1) | QuoterV2 | `0x61fFE014bA17989E743c5F6cB21bF9697530B21e` |
| Uniswap V3 | Mainnet (1) | SwapRouter02 | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` |
| Uniswap V3 | Sepolia (11155111) | Factory | `0x0227628f3F023bb0B980b67D528571c95c6DaC1c` |
| Uniswap V3 | Sepolia (11155111) | QuoterV2 | `0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3` |
| Uniswap V3 | Sepolia (11155111) | SwapRouter02 | `0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E` |
| Uniswap V2 | Mainnet (1) | Router02 | `0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D` |
| Uniswap V2 | Sepolia (11155111) | Factory | `0xF62c03E08ada871A0bEb309762E260a7a6a880E6` |
| Uniswap V2 | Sepolia (11155111) | Router02 | `0xeE567Fe1712Faf6149d80dA1E6934E354124CfE3` |
| SushiSwap V2 | Sepolia (11155111) | Router02 | `0xeaBcE3E74EF41FB40024a21Cc2ee2F5dDc615791` |

Unverified addresses (e.g., SushiSwap Mainnet Router02) are intentionally left `null` rather than invented. Users may supply custom verified addresses manually.
