import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const packageJson = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
  },
  // 相对路径，便于 dist 产物放在任意子目录。
  base: './',
  build: {
    // 单入口、单 chunk：构建后的脚本没有 import/export，可以被内联成普通脚本，
    // 从而支持直接双击 dist/index.html（file:// 下模块脚本会被 CORS 拦截）。
    modulePreload: false,
    cssCodeSplit: false,
    // 单文件交付本身就是 1 MB 级别，这个警告没有意义。
    chunkSizeWarningLimit: 1500,
    rolldownOptions: {
      output: {
        codeSplitting: false,
      },
    },
  },
});