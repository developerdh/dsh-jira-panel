import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');

/**
 * C-15: Contract & bundled spec verification is WARNING-ONLY (always exits 0).
 */
export async function checkCoreContractSync(rootDir = repoRoot) {
  const warnings = [];
  const pkgPath = resolve(rootDir, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const declaredCore = pkg.dependencies?.['@jira-bridge/core'];

  const corePkgDir = resolve(rootDir, 'node_modules', '@jira-bridge', 'core');
  const corePkgJsonPath = resolve(corePkgDir, 'package.json');

  if (!existsSync(corePkgJsonPath)) {
    warnings.push('@jira-bridge/core is not installed in node_modules');
    return { warnings };
  }

  const installedPkg = JSON.parse(readFileSync(corePkgJsonPath, 'utf8'));
  if (declaredCore && !declaredCore.startsWith('file:') && declaredCore !== installedPkg.version) {
    warnings.push(
      `Declared @jira-bridge/core version (${declaredCore}) differs from installed (${installedPkg.version})`,
    );
  }

  for (const specFile of ['core-contract.md', '07-config-and-constraints.md']) {
    const full = resolve(corePkgDir, specFile);
    if (!existsSync(full)) {
      warnings.push(`Bundled spec file missing from @jira-bridge/core: ${specFile}`);
    }
  }

  try {
    const coreMod = await import('@jira-bridge/core');
    const schemaCount = Object.keys(coreMod.TOOL_INPUT_SCHEMAS ?? {}).length;
    if (schemaCount !== 17) {
      warnings.push(`Expected 17 tools in @jira-bridge/core TOOL_INPUT_SCHEMAS, found ${schemaCount}`);
    }
  } catch (err) {
    warnings.push(`Failed to load @jira-bridge/core module: ${err instanceof Error ? err.message : String(err)}`);
  }

  return { warnings, installedVersion: installedPkg.version };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = await checkCoreContractSync();
  if (res.warnings.length > 0) {
    for (const w of res.warnings) {
      console.warn(`[check-contract] WARNING (non-blocking, C-15): ${w}`);
    }
  } else {
    console.log(
      `[check-contract] OK: @jira-bridge/core@${res.installedVersion} bundled specs and 17 tool schemas verified.`,
    );
  }
  process.exit(0);
}
