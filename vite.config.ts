/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { cpSync, readFileSync } from 'node:fs'
import { LEGAL } from './tools/legal.ts'
import { opening } from './src/app/state/ready.ts'
import { clock } from './src/engine/network.ts'
export default defineConfig(({ mode }) => ({
  base: './',
  publicDir: mode === 'single' ? false : 'public',
  plugins: [
    preact(),
    // 默认场次的结论写进网页，脚本还没下完就看得到
    { name: 'opening', transformIndexHtml: (h: string) => h.replace(/<!--默认场次的结论[^>]*-->/, () => opening('鸟巢', clock)) },
    // 单文件版没有旁边的 config.js，去掉这一行引用
    // 许可全文跟着走：网站版放在旁边，单文件版写进文件末尾的注释
    { name: 'notice', closeBundle: () => { if (mode === 'production') for (const f of LEGAL) cpSync(f, `dist/${f}`) } },
    ...(mode === 'single' ? [viteSingleFile(), { name: 'notice-inline', enforce: 'post' as const, generateBundle: (_: unknown, b: Record<string, any>) => { for (const f of Object.values(b)) if (f.fileName === 'index.html') f.source = String(f.source).replace(/<\/body>(?![\s\S]*<\/body>)/, () => `<!--\n${LEGAL.map((f) => readFileSync(f, 'utf8')).join('\n\n').replace(/--+>?/g, '—')}\n-->\n</body>`) } }, { name: 'no-config', transformIndexHtml: (h: string) => h.replace(/<script src="\.\/config\.js"><\/script>\n?/, '') }] : []),
  ],
  build: {
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    // 停在 iOS 15 的旧 iPhone、国内浏览器的旧内核也要能打开。正则后行断言降不下来，源码里就不能写，见 src/agent/look.ts
    target: ['safari14', 'chrome87'],
    cssTarget: ['safari14', 'chrome87'],
    chunkSizeWarningLimit: 4000,
  },
  // 单文件版双击就能打开：file:// 下不许用模块 worker，要打成普通脚本
  // 每条测试都要整场仿真好几遍，慢机器上 5 秒不够
  test: { testTimeout: 180000 },
  worker: { format: mode === 'single' ? 'iife' as const : 'es' as const },
}))
