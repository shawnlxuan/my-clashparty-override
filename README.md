# Mihomo / Quantumult X 分流合集

本仓库保存多款客户端使用的配置与复写脚本。分流策略对齐：双订阅（AI + 通用）、国内直连、广告拒绝、屏蔽 Apple OTA。

| 文件 | 适用客户端 | 用途 |
| --- | --- | --- |
| [override.js](./override.js) | Mihomo Party | 原有覆写脚本 |
| [cmfa-config.yaml](./cmfa-config.yaml) | CMFA / Mihomo Android | 双订阅完整配置 |
| [clash-verge-extension.js](./clash-verge-extension.js) | Clash Verge Rev | 在通用订阅上注入 AI 订阅与分流 |
| [rk3588-extend.js](./rk3588-extend.js) | RK3588 / Ubuntu / Mihomo TUN | 复用最新分流脚本，适配 Linux TUN、DNS 和 NTP |
| [rk3588-update.sh](./rk3588-update.sh) | RK3588 更新服务 | 下载双订阅，校验后应用，启动失败回退 |
| [flclash-bettbox-override.js](./flclash-bettbox-override.js) | FlClash / BettBox | Android 客户端共用复写 |
| [quantumult-x.list](./quantumult-x.list) | Quantumult X | 远程分流列表（用链接导入） |
| [quantumult-x.conf](./quantumult-x.conf) | Quantumult X | 策略组 + filter_remote 片段（不含订阅地址） |

规则来源包含 [blackmatrix7/ios_rule_script](https://github.com/blackmatrix7/ios_rule_script)
的远程服务规则集、MetaCubeX 的 GeoSite/GEOIP 数据，以及本仓库的自定义分流例外。
Verge、FlClash/BettBox、CMFA 与 Quantumult X 均引用 blackmatrix7 的 SteamCN
规则集，每 24 小时更新，命中的 Steam 下载/CDN 等域名走直连；未命中的 Steam
流量继续沿用现有策略。Party 版原本已包含 SteamCN，RK3588 复用 Verge 脚本。

更新后需重新应用客户端配置。Quantumult X 还需将 [quantumult-x.conf](./quantumult-x.conf)
中 `[filter_remote]` 的 SteamCN 条目加入当前配置；只刷新 `quantumult-x.list` 不会新增远程规则。

RK3588 部署在 `/etc/mihomo/`：`rk3588-extend.js` 安装为 `extend.js`，与
`clash-verge-extension.js` 同目录；`rk3588-update.sh` 安装为 `update.sh`。
依赖 Node.js、`js-yaml`、curl、flock 和 Mihomo。`host.yaml` 保存本机端口、
控制接口等设置；仅 root 可读的 `subscriptions.env` 保存 `GENERAL_SUB_URL`
和 `AI_SUB_URL`，不要将真实订阅地址提交到仓库。

在板卡执行 `sudo systemctl start mihomo-config-update.service` 可刷新双订阅。
更新器先下载并校验两份订阅与生成配置，成功后重启内核；启动失败恢复更新前配置。
`mihomo-config.path` 监听脚本、主机设置和订阅地址文件的修改。AI provider 每 6 小时
更新，规则集每 24 小时更新；通用订阅通过上述更新服务刷新。

2026-10-05 修复：板卡系统时间滞后导致 TLS 校验失败，已配置可达的 NTP 服务器；
清理订阅继承的 DNS fallback 和 respect-rules，给 DNS/NTP 设置独立直连路径。
保留 Rockchip 5.10 适用的 mixed TUN 与 LAN 路由排除设置。
原部署备份位于板卡 `/etc/mihomo/backup-before-20261005/`。

Verge 与 FlClash/BettBox 的 ChatGPT Chat 连接保护：本地优先规则覆盖
`ws.chatgpt.com`、ChatGPT 主域名、Cloudflare 验证及 WorkOS 依赖，统一走
`🤖 AI代理`；这些域名的 DoH 也经同一策略组查询，代理节点域名仍用独立 DNS。
TLS 嗅探恢复 ChatGPT 域名，原生 App 增加进程兜底，避免更新连接落到通用出口。
依据：[OpenAI 网络要求](https://help.openai.com/en/articles/9247338-network-recommendations-for-chatgpt-errors-on-web-and-apps)、
[Mihomo DNS 指定代理](https://wiki.metacubex.one/config/dns/#dns-%E6%8C%87%E5%AE%9A-%E4%BB%A3%E7%90%86%E6%8E%A5%E5%8F%A3-%E8%BF%9B%E8%A1%8C%E8%BF%9E%E6%8E%A5)。

两份脚本默认启用 `CHATGPT_TCP_COMPAT = true`：仅拒绝 ChatGPT 目标或原生
App 的 UDP/443，让支持回退的客户端使用 HTTPS/TCP；语音 UDP/3478、其它网站的
UDP/443 和代理节点本身的 HY2/TUIC 传输不受该规则影响。需要 HTTP/3 时可将开关
设为 `false`。此兼容选项不能保证所有客户端都有相同的回退行为。

更新脚本后，需要重新应用配置、重启代理内核，再完全退出并重开 ChatGPT。
在 `🤖 AI代理` 中固定选择一个可用节点后测试 Chat 和长回复；仅刷新订阅不会
自动替换已经导入的本地脚本，也不会让旧 WebSocket 自动重新建立。

本地回归检查：`node --test tests/chatgpt-routing.test.cjs`。
该检查验证生成配置和分流顺序，不能代替手机、浏览器和真实节点的实测。
