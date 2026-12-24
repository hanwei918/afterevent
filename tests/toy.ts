import type { NetworkPack, PackTrip } from '../src/engine/network.ts'
/**
 * 手工小路网：A—B—C（一号线，双向），B—D（二号线，双向），E 在 C 旁边 600 米。
 * 一号线 A→C：22:00、22:10、22:20，每段 5 分钟；二号线 B→D：22:08、22:18、22:26，10 分钟；换乘 3 分钟。
 */
export const A = 0,
  B = 1,
  C = 2,
  D = 3,
  E = 4
export const H = (h: number, m = 0) => h * 60 + m
export function toyPack(over: Partial<NetworkPack> = {}): NetworkPack {
  const t = (l: number, d: number, cap: number, stops: number[], start: number, runs: number[]): PackTrip => [
    l,
    d,
    cap,
    '全程',
    stops,
    start,
    runs,
    stops.map(() => 0),
  ]
  return {
    meta: { city: '测试', service: 'weekend', date: '2026-12-26', keepFrom: 1140, source: '', sourceUrl: '' },
    stations: [
      { n: 'A', x: 116.4, y: 39.9 },
      { n: 'B', x: 116.45, y: 39.9 },
      { n: 'C', x: 116.5, y: 39.9 },
      { n: 'D', x: 116.45, y: 39.95 },
      { n: 'E', x: 116.507, y: 39.9 },
    ],
    lines: [
      { n: '一号线', c: '#f00', dirs: ['东', '西'], loop: false, group: '', asOf: null, edition: null, seq: [A, B, C] },
      { n: '二号线', c: '#00f', dirs: ['北', '南'], loop: false, group: '', asOf: null, edition: null, seq: [B, D] },
    ],
    platforms: [
      [A, 0, 0],
      [B, 0, 0],
      [C, 0, 0],
      [A, 0, 1],
      [B, 0, 1],
      [C, 0, 1],
      [B, 1, 0],
      [D, 1, 0],
      [B, 1, 1],
      [D, 1, 1],
    ],
    xfer: [
      [1, 6, 3],
      [1, 8, 3],
      [4, 6, 3],
      [4, 8, 3],
      [7, 0, 3],
      [9, 1, 3],
      [9, 4, 3],
    ],
    trips: [
      t(0, 0, 100, [A, B, C], H(22), [5, 5]),
      t(0, 0, 100, [A, B, C], H(22, 10), [5, 5]),
      t(0, 0, 100, [A, B, C], H(22, 20), [5, 5]),
      t(0, 1, 100, [C, B, A], H(22, 2), [5, 5]),
      t(1, 0, 100, [B, D], H(22, 8), [10]),
      t(1, 0, 100, [B, D], H(22, 18), [10]),
      t(1, 0, 100, [B, D], H(22, 26), [10]),
    ],
    ...over,
  }
}
