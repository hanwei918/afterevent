/** 打包命令行和 MCP Server：各出一个不用装依赖的 .mjs，node 18 以上直接跑
 *  用法：npx tsx tools/bundle.ts */
import { build } from 'vite'
import { cpSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { LEGAL } from './legal.ts'
const root = fileURLToPath(new URL('..', import.meta.url))
// codeSplitting 关掉：全城的数据是用到才读的，不关就会另外拆出一个文件，单独拷走一个 .mjs 就跑不起来
for (const [entry, name] of [['src/node/mcp.ts', 'afterevent-mcp'], ['src/node/cli.ts', 'afterevent']] as const) {
  await build({
    root, configFile: false, logLevel: 'warn', publicDir: false,
    ssr: { noExternal: true },
    build: { ssr: entry, outDir: 'skill/after-event/scripts', emptyOutDir: false, target: 'node18', minify: true, rollupOptions: { output: { entryFileNames: `${name}.mjs`, banner: '#!/usr/bin/env node', codeSplitting: false } } },
  })
  console.log(name, (statSync(`${root}skill/after-event/scripts/${name}.mjs`).size / 1e6).toFixed(2), 'MB')
}
// Skill 文件夹会被单独拷走，许可和出处跟着走
for (const f of LEGAL) cpSync(root + f, `${root}skill/after-event/${f}`)
