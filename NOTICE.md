# 用到的数据、字体和代码

本项目自己写的代码和文档只供查看和评审，见 [LICENSE](LICENSE)。下面这些是别人的，各按各的许可，不受那份说明限制。

## 数据

| 内容 | 来源 | 许可 | 在哪些文件里 |
|---|---|---|---|
| 北京地铁逐班时刻、换乘时间、线路颜色 | [Beijing-Subway-Tools](https://github.com/Mick235711/Beijing-Subway-Tools)，依据官方公开时刻表整理 | MIT，© 2025 Yihe Li | `data/packs/` |
| 车站位置、线路走向、区界、道路和水系、场馆轮廓 | © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，经 [Overture Maps Foundation](https://docs.overturemaps.org/attribution/) 2026-12-16.0 版取得。车站坐标已从 WGS-84 转成 GCJ-02 | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | `data/geo/`、`data/app/backdrop.json`、`data/app/places.json`、`data/packs/` 里的车站坐标、`data/app/atlas.json` 里各站在几环 |
| 场馆周边的街区：楼、路、水面、绿地、步行的路 | © OpenStreetMap contributors，Overture Maps Foundation；OpenStreetMap 里没有的楼，轮廓取自 Qian Shi 等人的东亚建筑矢量数据（[doi:10.5281/zenodo.8174931](https://doi.org/10.5281/zenodo.8174931)）。都化简、合并过，没有标注的楼高是估计 | 整份按 ODbL 1.0 提供，其中东亚建筑矢量数据原为 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | `data/app/blocks/` |
| 点云北京：全市道路、水面，高楼的位置和高度，其余的楼每格占地多少 | © OpenStreetMap contributors，Overture Maps Foundation。楼来自 Overture 的建筑图层，它的来源见下面 | 整份按 ODbL 1.0 提供 | `data/app/cloud/` |
| 常住人口分布 | [Kontur Population](https://data.humdata.org/dataset/kontur-population-dataset)，2023-11-01 版，© Kontur。车站 3 公里以内的人口归到最近的站，再按第七次人口普查的分区数校正 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | `data/geo/population.json`、`data/app/people.json` |
| 各区常住人口、各区住宿接待人次 | 北京市第七次全国人口普查公报；北京市文化和旅游局 2023 年统计 | 政府公开统计，只用了各区的合计 | 同上，和 `data/geo/hotels.json` |
| 酒店分布，只用来推外地观众住在哪一带 | 见下面 | 合并后按 ODbL 1.0 提供 | `data/geo/hotels.json`、`data/app/people.json` |
| 鸟巢、工体各一场活动的到访设备常住地占比、逐小时到访比例、去重设备数 | 高德千舆客流画像，2026 年 12 月 24 日查得，按设备统计，不等于到场人数 | 只在本届大赛作品内使用和展示，不能另作他用 | `data/app/origin.json`、`data/app/venues.json` 的 `origin`，`src/app/live/amap-used.ts` 和 `src/app/analysis/proof.ts` 里的几句结论 |

### 酒店数据的几个来源

酒店位置经 Overture Maps Foundation 2026-12-16.0 版取得，数据由 Overture 转换过。本项目又做过筛选、去重、换坐标和按车站归并，和原始数据不同。

| 原始来源 | 许可 |
|---|---|
| Meta、Microsoft、OpenTravel | [CDLA-Permissive-2.0](https://cdla.dev/permissive-2-0/) |
| Foursquare | Apache 2.0，全文见 [licenses/Apache-2.0.txt](licenses/Apache-2.0.txt)。Copyright 2024 Foursquare Labs, Inc. All rights reserved. |
| AllThePlaces | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| OpenStreetMap 的酒店建筑和用地 | ODbL 1.0，© OpenStreetMap contributors |

### 建筑数据的几个来源

Overture 的建筑图层整份按 ODbL 1.0 提供。场馆周边的楼逐栋查过来源，只有 OpenStreetMap 和东亚建筑矢量数据两种。点云北京用到全市的楼，只取了位置、占地和高度，没有逐栋查来源，所以把 Overture 写明的几个都列在这里：© OpenStreetMap contributors（ODbL 1.0）、Microsoft Global ML Building Footprints（ODbL 1.0）、Google Open Buildings（CC BY 4.0）、Esri Community Maps（CC BY 4.0）、Qian Shi 等人的东亚建筑矢量数据（CC BY 4.0）。

### 按 ODbL 提供的部分

`data/` 里由 OpenStreetMap 和 Overture 加工出来的文件，就是上表里标 ODbL 的那些，同样按 ODbL 1.0 提供：你可以拿去用、改、再发布，要署名「© OpenStreetMap contributors」，改过的数据库也要用同样的许可放出来。本项目 LICENSE 里的限制不适用于它们。原始来源各按上表的许可。

### 千舆的部分怎么去掉

千舆的数只能用在本届大赛的作品里。赛后要拿去做别的，先把 `data/app/origin.json` 改成 `{}`，去掉 `data/app/venues.json` 里的 `origin`，再删掉 `src/`、`skill/`、`docs/` 里提到千舆的句子，重新打包。

### 高德开放平台

高德地图底图、公交路线、驾车和步行时间、地点搜索、天气都在使用时实时请求，不存进本项目。用高德的数据要遵守[高德开放平台服务协议](https://lbs.amap.com/home/terms)。

## 网页里带着的代码和字体

| 内容 | 许可 |
|---|---|
| [Preact](https://github.com/preactjs/preact) | MIT，© 2015-present Jason Miller |
| [@preact/signals、@preact/signals-core](https://github.com/preactjs/signals) | MIT，© 2022-present Preact Team |
| [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) | MIT，© 2009 Kazuhiko Arase |
| [IBM Plex](https://github.com/IBM/plex) Sans SC，只裁出了用到的字，在网页里改叫 AE Sans | [SIL OFL 1.1](licenses/OFL-1.1.txt)，© 2017 IBM Corp.，保留字体名 "Plex" |
| [Overpass](https://github.com/RedHatOfficial/Overpass)，只裁出了用到的数字和字母，在网页里改叫 AE Num | SIL OFL 1.1，© 2021 The Overpass Project Authors |

## 只在开发和打包时用的

这些包由 npm 安装，不在本仓库里，也不进成品。它们依赖的包和各自的许可写在 `package-lock.json`。

| 包 | 许可 |
|---|---|
| vite、vitest、vite-plugin-singlefile、@preact/preset-vite、tsx、json5、@types/node | MIT |
| typescript | Apache 2.0 |
| subset-font | BSD 3-Clause |
| @fontsource/ibm-plex-sans-sc | SIL OFL 1.1 |

## 只在演示视频里用的

旁白是合成语音，不是真人录音：Qwen3-TTS（Apache 2.0）。声音模型不在本仓库里。

## MIT 许可全文

适用于上面标 MIT 的各项，版权人见表。

> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.
