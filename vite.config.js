import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const packageJson = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const occtWasmBase64 = readFileSync(new URL('./node_modules/occt-import-js/dist/occt-import-js.wasm', import.meta.url)).toString('base64');

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
    __OCCT_WASM_BASE64__: JSON.stringify(occtWasmBase64),
  },
  // 相对路径，便于 dist 产物放在任意子目录。
  base: './',
  build: {
    // Vite collects license notices from the dependencies actually bundled.
    license: { fileName: 'THIRD-PARTY-NOTICES.md' },
    // 单入口、单 chunk：构建后的脚本没有 import/export，可以被内联成普通脚本，
    // 从而支持直接双击 dist/index.html（file:// 下模块脚本会被 CORS 拦截）。
    modulePreload: false,
    cssCodeSplit: false,
    // 单文件交付本身就是 1 MB 级别，这个警告没有意义。
    chunkSizeWarningLimit: 12000,
    rolldownOptions: {
      output: {
        codeSplitting: false,
      },
    },
  },
});