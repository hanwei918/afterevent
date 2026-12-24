#!/usr/bin/env node
/** 胡不归命令行，不用装依赖
 *
 *    node cli/afterevent.mjs "鸟巢 6 万人 22:00 散场；住回龙观最晚几点走"
 *    node cli/afterevent.mjs recommend '{"venue":"鸟巢","end":"22:30"}'
 *    node cli/afterevent.mjs tools      列出全部工具和参数
 *
 *  源码在 src/node/cli.ts，npm run skill 打包成下面引用的单文件 */
import '../skill/after-event/scripts/afterevent.mjs'
