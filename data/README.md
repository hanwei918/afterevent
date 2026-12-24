# 数据从哪来

网页和命令行只读这里的文件。坐标一律是 GCJ-02。许可全文和署名见 [NOTICE.md](../NOTICE.md)。

| 文件 | 内容 | 来源 | 许可 |
|---|---|---|---|
| `packs/` | 19:00 以后每一班地铁，425 个站、28 条线，工作日和周末各一份 | [Beijing-Subway-Tools](https://github.com/Mick235711/Beijing-Subway-Tools) 整理的官方公开时刻表 | MIT |
| `geo/stations.json`、`tracks.json`、`basemap.json` | 车站、轨道走向、水面和环路 | OpenStreetMap，经 Overture Maps 2026-12-16.0 版 | ODbL 1.0 |
| `geo/venues.json`、`app/venues.json`、`app/places.json` | 场馆的位置、座位、出口、到各站多远 | 位置取自 OpenStreetMap，座位和出口摘自公开网页，逐项带出处 | ODbL 1.0 |
| `geo/population.json`、`app/people.json` | 各站周边的常住人口，观众回到各站的比例 | [Kontur Population](https://data.humdata.org/dataset/kontur-population-dataset)，按七普分区数校正 | CC BY 4.0 |
| `geo/hotels.json` | 各站周边的住宿，推外地观众回哪 | Overture Maps、OpenStreetMap | ODbL 1.0 |
| `app/blocks/`、`app/cloud/`、`app/backdrop.json` | 场馆周边街区，点云北京，水面和环路 | OpenStreetMap、Overture Maps、东亚建筑矢量数据 | ODbL 1.0 |
| `app/cases.json` | 六场真实的场次，写明出处和哪几个数是假设 | 公开的公告和售票页 | |
| `app/origin.json` | 鸟巢、工体各一场的观众常住在哪个区 | 高德千舆客流画像，按设备统计 | 只在本届大赛作品内使用和展示 |
| `app/ready.json`、`atlas.json`、`ahead.json`、`talk.json` | 预先算好的默认场次和全城散场时刻 | 由本项目的引擎算出 | |
