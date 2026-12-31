# Installation Guide

## Prerequisites
- **Node.js 20 LTS or 22 LTS recommended** (Note: `npm run compile`, `npm run test:backend`, and `npm run build` succeed on Node 18.20.4, while `npx hardhat test` requires Node >= 22 due to `@nomicfoundation/edr@0.26.0`).
- `npm` 9+
- MetaMask (or another EIP-1193 browser wallet) for interactive wallet actions.

## Steps
```bash
unzip nova-defi-lab-v3.1-completed.zip
cd defi-ide-simulator
cp .env.example .env
npm install
npm run compile
npm run test:backend
npm run build
```

## Running Locally
- Development (API + WebSocket + Vite UI): `npm run dev` (`http://127.0.0.1:5173`)
- Production-style local server: `npm run build && npm start` (`http://127.0.0.1:3001`)
- Local Hardhat chain (Node 22+): `npm run node` (`http://127.0.0.1:8545`, Chain ID `31337`)
- Deploy contracts locally: `npm run deploy:local`
