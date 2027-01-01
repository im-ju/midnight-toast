import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * 루트의 assets/가 자산의 원본이다. 개발 서버는 루트를 그대로 제공하므로 따로 할 일이 없고,
 * 빌드할 때는 콘셉트 이미지와 원본 시트를 뺀 나머지를 같은 경로로 옮긴다.
 */
function caseAssets(): Plugin {
  const root = import.meta.dirname;
  return {
    name: 'case-assets',
    apply: 'build',
    generateBundle() {
      for (const entry of readdirSync(join(root, 'assets'), { recursive: true, withFileTypes: true })) {
        if (!entry.isFile() || entry.name.startsWith('.') || entry.name === 'sheet.webp') continue;
        const file = join(entry.parentPath, entry.name);
        const fileName = file.slice(root.length + 1).replaceAll('\\', '/');
        if (fileName.startsWith('assets/concepts/')) continue;
        this.emitFile({ type: 'asset', fileName, source: readFileSync(file) });
      }
    },
  };
}

export default defineConfig({
  base: './',
  // 없는 자산에 index.html 대신 404를 돌려준다.
  appType: 'mpa',
  publicDir: false,
  build: { assetsDir: 'app' },
  plugins: [react(), caseAssets()],
  test: { include: ['src/**/*.test.{ts,tsx}'] },
});
