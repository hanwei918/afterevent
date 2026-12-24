// 高德和大模型的 Key 可以写在这里，也可以在网页「依据」页里填（只存在你自己的浏览器）。不填也能用：时刻、人数和对策都在本机推算。
// 写在这里的 Key，能打开网页的人都看得到。
// webKey 只在自己电脑上用：它没有域名白名单，放到公开网页上谁都能拿去用。网页不是从 localhost 或本机文件打开时，不会用它。
// 要公开放到网上，只填 jsKey 和 jsCode，并先在高德控制台把 jsKey 的域名白名单设成你的网址。
window.AFTEREVENT_CONFIG = {
  webKey: '', // 高德「Web 服务」Key，只在自己电脑上用
  jsKey: '', // 高德「Web 端(JS API)」Key
  jsCode: '', // 和 jsKey 配套的安全密钥
  serviceHost: '', // 不想让 jsCode 出现在网页里，就自己搭转发，填它的网址，例如 https://你的域名/_AMapService
  llm: { baseUrl: '', key: '', model: '' }, // 可选：兼容 OpenAI 格式的大模型接口
}
