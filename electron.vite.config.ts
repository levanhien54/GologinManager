import fs from 'fs';
import path, { resolve } from 'path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import dotenv from 'dotenv';

dotenv.config({ path: resolve(__dirname, '.env.client') });
const gatewayUrl = process.env.VITE_API_GATEWAY_URL || 'http://localhost:4000/api/v1';

function copyApifyAssetsPlugin(): Plugin {
  return {
    name: 'copy-apify-assets',
    closeBundle() {
      const outMain = resolve(__dirname, 'out/main');
      const outDataFiles = resolve(outMain, 'data_files');

      fs.mkdirSync(outDataFiles, { recursive: true });

      const utilsSrc = resolve(__dirname, 'node_modules/fingerprint-injector/utils.js');
      const utilsDest = resolve(outMain, 'utils.js');
      if (fs.existsSync(utilsSrc)) {
        fs.copyFileSync(utilsSrc, utilsDest);
      }

      const headerDataSrc = resolve(__dirname, 'node_modules/header-generator/data_files');
      if (fs.existsSync(headerDataSrc)) {
        for (const file of fs.readdirSync(headerDataSrc)) {
          fs.copyFileSync(path.join(headerDataSrc, file), path.join(outDataFiles, file));
        }
      }

      const fpDataSrc = resolve(__dirname, 'node_modules/fingerprint-generator/data_files');
      if (fs.existsSync(fpDataSrc)) {
        for (const file of fs.readdirSync(fpDataSrc)) {
          fs.copyFileSync(path.join(fpDataSrc, file), path.join(outDataFiles, file));
        }
      }
    },
  };
}

export default defineConfig({
  main: {
    plugins: [copyApifyAssetsPlugin()],
    define: {
      'process.env.VITE_API_GATEWAY_URL': JSON.stringify(gatewayUrl),
    },
    resolve: {
      alias: {
        '@main': resolve('src/desktop/main'),
        '@shared': resolve('src/shared'),
      },
    },
    build: {
      rollupOptions: {
        external: ['electron'],
        input: {
          index: resolve(__dirname, 'src/desktop/main/index.ts'),
        },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@preload': resolve('src/desktop/preload'),
        '@shared': resolve('src/shared'),
      },
    },
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/desktop/preload/index.ts'),
        },
      },
    },
  },
  renderer: {
    root: 'src/desktop/renderer',
    define: {
      'import.meta.env.VITE_API_GATEWAY_URL': JSON.stringify(gatewayUrl),
    },
    resolve: {
      alias: {
        '@renderer': resolve('src/desktop/renderer/src'),
        '@shared': resolve('src/shared'),
      },
    },
    plugins: [react()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/desktop/renderer/index.html'),
        },
      },
    },
  },
});
