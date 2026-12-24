# 部署说明

网页是静态站点，推演在浏览器里完成，没有后端也能使用全部推演功能。三种部署方式用同一份源码。

| 方式 | 适用场景 | 高德 Key |
|---|---|---|
| GitHub Pages | 公开访问 | 使用者在网页「依据」页填写，只存在自己的浏览器里 |
| 单文件 HTML | 现场断网，或通过文件传递 | 同上 |
| 本机服务 | 团队内部使用 | Web 服务 Key 和安全密钥只留在服务端 |

## GitHub Pages

[deploy.yml](../.github/workflows/deploy.yml) 在 `main` 更新后运行测试、构建并部署，地址是 <https://hanwei918.github.io/afterevent/>。仓库的 Pages 来源需选择 GitHub Actions。

## 单文件 HTML

```bash
npm ci
npm run build:single   # 输出 dist-single/index.html
```

字体、数据和程序都在这一个文件里，可直接双击打开。

## 本机服务

```bash
cp .env.example .env   # 填入 Key
npm run build
node --env-file=.env server.mjs 8787
```

服务只转发程序用到的高德接口，设有访客和全站两级次数上限，不缓存、不落盘、不记录请求内容。对外提供时放在 Nginx 或 Caddy 之后，并设置 `PUBLIC_HOST` 和 `TRUST_PROXY=1`，变量说明见 [server.mjs](../server.mjs) 开头。
