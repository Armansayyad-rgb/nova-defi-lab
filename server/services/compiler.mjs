import fs from 'node:fs';
import path from 'node:path';
import solc from 'solc';

const MAX_SOURCE_BYTES = 750_000;

export function getInstalledSolcVersion() {
  return solc.version();
}

export function compileSolidity({
  source,
  files,
  entryFile = 'NOVA.sol',
  contractName,
  optimizerRuns = 200,
  nodeModulesDir
}) {
  const sources = {};
  let totalBytes = 0;

  if (files && typeof files === 'object' && Object.keys(files).length > 0) {
    for (const [name, content] of Object.entries(files)) {
      if (typeof content !== 'string') continue;
      if (name.includes('..') || path.isAbsolute(name)) {
        return { ok: false, status: 400, version: solc.version(), diagnostics: [], error: `Invalid source filename: ${name}` };
      }
      totalBytes += Buffer.byteLength(content, 'utf8');
      sources[name] = { content };
    }
  } else if (typeof source === 'string' && source.length > 0) {
    totalBytes = Buffer.byteLength(source, 'utf8');
    sources[entryFile] = { content: source };
  } else {
    return { ok: false, status: 400, version: solc.version(), diagnostics: [], error: 'Solidity source or files map is required.' };
  }

  if (totalBytes === 0) {
    return { ok: false, status: 400, version: solc.version(), diagnostics: [], error: 'Solidity source is empty.' };
  }
  if (totalBytes > MAX_SOURCE_BYTES) {
    return { ok: false, status: 413, version: solc.version(), diagnostics: [], error: 'Combined source exceeds the 750 KB compiler limit.' };
  }

  const resolveImport = (importPath) => {
    if (sources[importPath]) return { contents: sources[importPath].content };
    if (importPath.startsWith('./') || importPath.startsWith('../')) {
      const normalized = path.posix.normalize(path.posix.join(path.posix.dirname(entryFile), importPath));
      if (sources[normalized]) return { contents: sources[normalized].content };
    }
    const candidate = path.resolve(nodeModulesDir, importPath);
    if (!candidate.startsWith(nodeModulesDir + path.sep)) {
      return { error: 'Import path is outside node_modules.' };
    }
    try {
      return { contents: fs.readFileSync(candidate, 'utf8') };
    } catch {
      return { error: `Import not found in workspace or installed packages: ${importPath}` };
    }
  };

  const runs = Number.isInteger(optimizerRuns) && optimizerRuns >= 0 && optimizerRuns <= 100000 ? optimizerRuns : 200;
  const input = {
    language: 'Solidity',
    sources,
    settings: {
      optimizer: { enabled: true, runs },
      evmVersion: 'paris',
      outputSelection: {
        '*': {
          '*': ['abi', 'evm.bytecode.object', 'evm.bytecode.linkReferences', 'evm.deployedBytecode.object']
        }
      }
    }
  };

  const output = JSON.parse(solc.compile(JSON.stringify(input), { import: resolveImport }));
  const diagnostics = (output.errors || []).map((item) => ({
    severity: item.severity,
    message: item.formattedMessage || item.message,
    errorCode: item.errorCode || null
  }));

  if ((output.errors || []).some((item) => item.severity === 'error')) {
    return {
      ok: false,
      status: 422,
      version: solc.version(),
      diagnostics,
      error: 'Solidity compilation failed.'
    };
  }

  const deployableArtifacts = [];
  for (const [fileName, fileContracts] of Object.entries(output.contracts || {})) {
    if (!sources[fileName]) continue;
    for (const [name, c] of Object.entries(fileContracts || {})) {
      const bytecode = c?.evm?.bytecode?.object || '';
      if (!bytecode) continue;
      deployableArtifacts.push({
        fileName,
        contractName: name,
        abi: c.abi || [],
        bytecode: `0x${bytecode}`,
        byteSize: bytecode.length / 2,
        hasLinkReferences: Object.keys(c.evm?.bytecode?.linkReferences || {}).length > 0
      });
    }
  }

  if (deployableArtifacts.length === 0) {
    return {
      ok: false,
      status: 422,
      version: solc.version(),
      diagnostics,
      error: 'No deployable contract bytecode found. Select a concrete contract, not an interface or abstract contract.'
    };
  }

  const selected = (contractName && deployableArtifacts.find((a) => a.contractName === contractName))
    || deployableArtifacts.find((a) => a.fileName === entryFile && a.contractName === 'ArbitrageExecutor')
    || deployableArtifacts.find((a) => a.fileName === entryFile && a.contractName === 'MultiHopSwap')
    || deployableArtifacts.find((a) => a.fileName === entryFile)
    || deployableArtifacts[0];

  if (selected.hasLinkReferences) {
    return {
      ok: false,
      status: 422,
      version: solc.version(),
      diagnostics,
      error: 'This contract requires linked external libraries. Library linking is not implemented in this release.'
    };
  }

  return {
    ok: true,
    status: 200,
    version: solc.version(),
    diagnostics,
    artifact: {
      contractName: selected.contractName,
      fileName: selected.fileName,
      abi: selected.abi,
      bytecode: selected.bytecode,
      byteSize: selected.byteSize
    },
    artifacts: deployableArtifacts.map(({ fileName, contractName: n, byteSize, hasLinkReferences }) => ({
      fileName,
      contractName: n,
      byteSize,
      hasLinkReferences
    }))
  };
}
