import { defineConfig } from 'tsup';

const peerExternal = [
  'react',
  'react-dom',
  '@deepseek-ai/cordis',
  '@deepseek-ai/schemastery',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-credentials',
  '@deepseek-ai/dsh-host-webserver',
  '@deepseek-ai/dsh-llm',
  '@deepseek-ai/dsh-session',
  '@deepseek-ai/dsh-tools',
  '@deepseek-ai/dsh-util-values',
];

export default defineConfig({
  entry: { index: 'src/index.ts' },
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  external: peerExternal,
  noExternal: ['@jira-bridge/core'],
  sourcemap: true,
  clean: true,
  splitting: false,
  treeshake: true,
});
