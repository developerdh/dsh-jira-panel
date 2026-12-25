import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');

function collectFiles(dir) {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...collectFiles(full));
    } else if (['.ts', '.tsx', '.js', '.mjs', '.css'].includes(extname(full))) {
      results.push(full);
    }
  }
  return results;
}

const CLIENT_FORBIDDEN_IMPORTS = [
  /from\s+['"]node:/,
  /from\s+['"]@jira-bridge\/core/,
  /from\s+['"]@deepseek-ai\/dsh-(tools|credentials|host-webserver|session)/,
  /from\s+['"]\.\.\/(host|routes|tools|index)/,
  /from\s+['"]\.\.\/\.\.\/(host|routes|tools|index)/,
];

export function checkShellBoundary(rootDir = repoRoot) {
  const errors = [];
  const srcDir = resolve(rootDir, 'src');
  const clientDir = resolve(rootDir, 'src', 'client');
  const manifestPath = resolve(rootDir, 'dsh.plugin.json');

  if (!existsSync(manifestPath)) {
    errors.push('Missing dsh.plugin.json');
  } else {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (
      manifest.id === 'dsh-external/dsh-jenkins-panel' ||
      manifest.id === 'dsh-external/dsh-jira-tasks'
    ) {
      errors.push(`Plugin id collides with installed plugin: ${manifest.id}`);
    }
  }

  for (const file of collectFiles(srcDir)) {
    const content = readFileSync(file, 'utf8');
    if (/@jira-bridge\/core\/src\//.test(content) || /\.\.\/jira-bridge\//.test(content)) {
      errors.push(`Forbidden direct import into @jira-bridge/core internals in ${file}`);
    }
  }

  for (const file of collectFiles(clientDir)) {
    const content = readFileSync(file, 'utf8');
    for (const re of CLIENT_FORBIDDEN_IMPORTS) {
      if (re.test(content)) {
        errors.push(`Forbidden host/core import in client module ${file}: ${re}`);
      }
    }
    if (/\bjenkins_/.test(content) || /data-dsh-jenkins-panel-/.test(content)) {
      errors.push(`Style/data attribute collision with dsh-jenkins-panel in ${file}`);
    }
  }

  return { ok: errors.length === 0, errors };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = checkShellBoundary();
  if (!res.ok) {
    console.error('[check-boundary] FAILED:');
    for (const err of res.errors) console.error(`  - ${err}`);
    process.exit(1);
  }
  console.log('[check-boundary] OK: shell dependency direction & isolation verified (C-01, C-11).');
}
