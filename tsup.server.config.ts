import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    server: 'src/backend/server.ts',
    'bootstrap-admin': 'src/backend/scripts/bootstrap-admin.ts',
    'cli-admin-tools': 'src/backend/scripts/cli-admin-tools.ts',
  },
  format: ['cjs'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist/backend',
  clean: true,
  sourcemap: true,
  splitting: false,
  noExternal: [
    'p-queue',
    /^gologin(?:\/.*)?$/,
    'http-proxy-agent',
    'https-proxy-agent',
    'socks-proxy-agent',
    'agent-base',
  ],
});
