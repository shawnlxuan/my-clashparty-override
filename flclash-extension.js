/**
 * FlClash 0.9.6 / Concord · 在通用订阅的「扩展脚本」中使用。
 * 只在客户端的本地副本填写 AI_SUB_URL，不要把订阅地址提交到仓库。
 * 脚本在 QuickJS 中独立运行；端口、TUN、Geo 数据和 provider 缓存交给 FlClash。
 */
var AI_SUB_URL = "https://example.com/replace-with-your-ai-subscription";
var CHATGPT_TCP_COMPAT = true; // 仅让 ChatGPT 的 UDP/443 回退到 TCP

const AI = "🤖 AI代理";
const GENERAL = "🚀 通用代理";
const AUTO = "♻️ 通用自动";
const AI_PROVIDER = "AI专用订阅";
const AI_TEST_URL = "http://www.gstatic.com/generate_204";
const RULE_BASE = "https://testingcf.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/";
const AI_SETS = ["OpenAI", "Anthropic", "Claude", "BardAI", "Gemini", "Copilot", "Civitai"];

const CHATGPT_DOMAINS = [
  "chatgpt.com", "openai.com", "oaistatic.com", "oaiusercontent.com", "oaistatsig.com", "openaimerge.com"
];
const CHATGPT_HOSTS = [
  "ws.chatgpt.com", "challenges.cloudflare.com", "cdn.workos.com", "forwarder.workos.com",
  "setup.workos.com", "frontend-apps-multi-region.workos.com", "images.workoscdn.com", "workos.imgix.net"
];
const CHATGPT_APPS = ["com.openai.chatgpt", "ChatGPT.exe", "ChatGPT"];
const GOOGLE_DOMAINS = [
  "gemini.google.com", "gemini.google", "gemini.gstatic.com", "bard.google.com", "gemma.ai",
  "antigravity.google", "antigravity-unleash.goog", "chromeexperiments.com", "crbug.com", "crrev.com", "plus.codes"
];
const GOOGLE_HOSTS = [
  // Gemini API、网页版和 AI Studio
  "generativelanguage.googleapis.com", "geminiweb-pa.clients.google.com", "geminiweb-pa.clients6.google.com",
  "ai.google.dev", "ai.studio", "aistudio.google.com", "makersuite.google.com",
  "alkalicore-pa.clients6.google.com", "alkalimakersuite-pa.clients6.google.com",
  "webchannel-alkalimakersuite-pa.clients6.google.com",
  // Antigravity、模型请求及授权
  "antigravity-pa.googleapis.com", "antigravity.googleapis.com", "aicode.googleapis.com",
  "cloudcode-pa.googleapis.com", "daily-cloudcode-pa.googleapis.com", "oauth2.googleapis.com",
  "businessaicode.googleapis.com", "businessaicode.us.rep.googleapis.com",
  "businessaicode.eu.rep.googleapis.com", "businessaicode.mtls.googleapis.com"
];
const GOOGLE_APPS = [
  "GoogleDriveFS.exe", "Antigravity.exe", "Antigravity IDE.exe", "Antigravity",
  "Antigravity IDE", "antigravity-ide", "agy.exe", "agy"
];

function objectOrEmpty(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function configureGroups(config) {
  const providers = objectOrEmpty(config["proxy-providers"]);
  const proxies = Array.isArray(config.proxies) ? config.proxies : [];
  const names = [...new Set(proxies.map(p => p?.name).filter(n => typeof n === "string" && n))];
  const sources = Object.keys(providers).filter(n => n !== AI_PROVIDER && n !== "AI订阅信息镜像");
  if (!names.length && !sources.length) throw new Error("通用订阅中没有找到任何节点或 proxy-provider");

  const groups = Array.isArray(config["proxy-groups"]) ? config["proxy-groups"] : [];
  const testURL = groups.find(g => g?.url && g.name !== AI)?.url ||
    sources.map(n => providers[n]?.["health-check"]?.url).find(Boolean) ||
    "http://www.google.com/generate_204";

  // HTTP provider 不写死 path 和 User-Agent；FlClash 按配置隔离缓存并提供全局 UA。
  config["proxy-providers"] = {
    ...providers,
    [AI_PROVIDER]: {
      type: "http", url: AI_SUB_URL, interval: 21600, proxy: "DIRECT",
      override: { "additional-prefix": "[AI] ", "ip-version": "ipv4-prefer" },
      "health-check": {
        enable: true, url: AI_TEST_URL, interval: 1800, timeout: 10000, lazy: true, "expected-status": "204"
      }
    }
  };

  // AI 订阅暂不可用时拒绝连接，不回退到直连或通用节点。
  const generalNodes = names.length ? { proxies: names } : {};
  const generalProviders = sources.length ? { use: sources } : {};
  config["proxy-groups"] = [
    { name: AI, type: "select", url: AI_TEST_URL, use: [AI_PROVIDER], "empty-fallback": "REJECT" },
    { name: GENERAL, type: "select", proxies: [AUTO, ...names], ...generalProviders },
    {
      name: AUTO, type: "url-test", url: testURL, interval: 300, tolerance: 80, timeout: 8000,
      lazy: true, "empty-fallback": "REJECT", ...generalNodes, ...generalProviders
    },
    { name: "📋 节点总览（仅查看）", type: "select", ...generalNodes, use: [AI_PROVIDER, ...sources] }
  ];
}

function configureDNS(config) {
  const dns = objectOrEmpty(config.dns);
  const bootstrap = ["223.5.5.5", "119.29.29.29"];
  const doh = ["https://1.1.1.1/dns-query#" + AI, "https://8.8.8.8/dns-query#" + AI];

  // Concord 按顺序查找策略。明确的 AI 域名和 Google 集合放在继承的规则之前。
  const policy = {};
  const inherited = { ...objectOrEmpty(dns["nameserver-policy"]) };
  for (const domain of [...CHATGPT_DOMAINS, ...GOOGLE_DOMAINS]) {
    delete inherited[domain];
    policy["+." + domain] = doh;
  }
  for (const host of [...CHATGPT_HOSTS, ...GOOGLE_HOSTS]) policy[host] = doh;
  policy["geosite:google"] = doh;
  for (const key of Object.keys(policy)) delete inherited[key];

  // 不能让节点域名解析依赖尚未连通的 AI 组。
  delete dns["proxy-server-nameserver-policy"];
  delete dns.fallback;
  delete dns["fallback-filter"];
  delete dns["fallback-lazy-query"];
  config.dns = {
    ...dns, enable: true, ipv6: config.ipv6 !== false && dns.ipv6 !== false,
    "respect-rules": false, "prefer-h3": false, "use-hosts": true, "use-system-hosts": true,
    "cache-algorithm": "arc", "default-nameserver": bootstrap, nameserver: bootstrap,
    "proxy-server-nameserver": bootstrap, "direct-nameserver": bootstrap,
    "direct-nameserver-follow-policy": false, "nameserver-policy": { ...policy, ...inherited }
  };

  // whitelist 含义相反，rule 模式需要整条规则，都不应追加裸域名。
  if (!dns["fake-ip-filter-mode"] || dns["fake-ip-filter-mode"] === "blacklist") {
    const filter = Array.isArray(dns["fake-ip-filter"]) ? dns["fake-ip-filter"] : [];
    config.dns["fake-ip-filter"] = [...new Set([
      ...filter, "www.gstatic.com", "+.gstatic.com", "cp.cloudflare.com", "captive.apple.com"
    ])];
  }

  // 只以 HTTP Host / TLS SNI 辅助匹配，不改写实际目标，也不嗅探节点的 QUIC 握手。
  config.sniffer = {
    enable: true, "force-dns-mapping": true, "parse-pure-ip": true, "override-destination": false,
    "force-domain": ["+.openai.com", "+.chatgpt.com"],
    "skip-domain": ["Mijia Cloud", "+.push.apple.com"],
    sniff: {
      HTTP: { ports: ["80", "8080-8880"], "override-destination": false },
      TLS: { ports: ["443", "8443"], "override-destination": false }
    }
  };
}

function configureRules(config) {
  const providers = objectOrEmpty(config["rule-providers"]);
  for (const name of [...AI_SETS, "Microsoft", "SteamCN"]) {
    providers["BM7-" + name] = {
      type: "http", behavior: "classical", format: "yaml",
      url: RULE_BASE + name + "/" + name + ".yaml", interval: 86400
    };
  }
  config["rule-providers"] = providers;

  const chatTCP = CHATGPT_TCP_COMPAT ? [
    ...CHATGPT_DOMAINS.map(domain => "DOMAIN-SUFFIX," + domain),
    ...CHATGPT_APPS.map(app => "PROCESS-NAME," + app)
  ].map(match => "AND,((NETWORK,udp),(DST-PORT,443),(" + match + ")),REJECT") : [];

  config.rules = [
    "DOMAIN,www.gstatic.com," + AI,
    "DOMAIN-SUFFIX,gstatic.com," + AI,
    "DOMAIN,cp.cloudflare.com," + AI,
    "DOMAIN,captive.apple.com," + AI,

    // FlClash 0.9.6 的 ipInfoSources 会竞争返回出口 IP，必须在内核直连前覆盖所有来源。
    // 仅匹配 Concord 内部请求，普通应用及其他 Cloudflare 子域仍按原规则分流。
    ...[
      "www.cloudflare.com", "api.ip.sb", "ipinfo.io", "ipwho.is",
      "get.geojs.io", "api.country.is", "api.ipquery.io", "ident.me"
    ].map(host => "AND,((IN-TYPE,INNER),(DOMAIN," + host + "))," + GENERAL),

    // Concord 的内部连接标记为 concord；另覆盖桌面可执行文件和 Android 包名。
    "PROCESS-NAME,concord,DIRECT",
    "PROCESS-NAME,concord.exe,DIRECT",
    "PROCESS-NAME,FlClashCore,DIRECT",
    "PROCESS-NAME,FlClashCore.exe,DIRECT",
    "PROCESS-NAME,com.follow.clash,DIRECT",

    "IP-CIDR,223.5.5.5/32,DIRECT,no-resolve",
    "IP-CIDR,223.6.6.6/32,DIRECT,no-resolve",
    "IP-CIDR,119.29.29.29/32,DIRECT,no-resolve",
    "IP-CIDR,1.1.1.1/32,DIRECT,no-resolve",
    "IP-CIDR,1.0.0.1/32,DIRECT,no-resolve",
    "DOMAIN,dns.alidns.com,DIRECT",
    "DOMAIN,doh.pub,DIRECT",
    "GEOSITE,private,DIRECT",
    "IP-CIDR,127.0.0.0/8,DIRECT,no-resolve",
    "IP-CIDR,10.0.0.0/8,DIRECT,no-resolve",
    "IP-CIDR,100.64.0.0/10,DIRECT,no-resolve",
    "IP-CIDR,169.254.0.0/16,DIRECT,no-resolve",
    "IP-CIDR,172.16.0.0/12,DIRECT,no-resolve",
    "IP-CIDR,192.168.0.0/16,DIRECT,no-resolve",
    "IP-CIDR6,::1/128,DIRECT,no-resolve",
    "IP-CIDR6,fc00::/7,DIRECT,no-resolve",
    "IP-CIDR6,fe80::/10,DIRECT,no-resolve",
    "DOMAIN-KEYWORD,keeson,DIRECT",
    "DOMAIN-SUFFIX,kuaipao.pro,DIRECT",

    // 先匹配本地 AI 规则，避免广告集合或远程规则变更影响登录与会话。
    ...chatTCP,
    ...CHATGPT_HOSTS.map(host => "DOMAIN," + host + "," + AI),
    ...CHATGPT_DOMAINS.map(domain => "DOMAIN-SUFFIX," + domain + "," + AI),
    ...CHATGPT_APPS.map(app => "PROCESS-NAME," + app + "," + AI),
    ...GOOGLE_DOMAINS.map(domain => "DOMAIN-SUFFIX," + domain + "," + AI),
    ...GOOGLE_HOSTS.map(host => "DOMAIN," + host + "," + AI),
    "GEOSITE,google," + AI,
    ...GOOGLE_APPS.map(app => "PROCESS-NAME," + app + "," + AI),

    "GEOSITE,category-ads-all,REJECT",
    "DOMAIN-SUFFIX,mesu.apple.com,REJECT",
    "DOMAIN,mesu.g.aaplimg.com,REJECT",
    "DOMAIN-SUFFIX,gdmf.apple.com,REJECT",
    "DOMAIN,gdmf-ados.apple.com,REJECT",
    "DOMAIN,gdmf.g.aaplimg.com,REJECT",
    "DOMAIN-SUFFIX,appldnld.apple.com,REJECT",
    "DOMAIN,appldnld.g.aaplimg.com,REJECT",
    "DOMAIN,updates.cdn-apple.com,REJECT",
    "DOMAIN,updates-http.cdn-apple.com,REJECT",

    // 国内 Bing 与 Steam 下载直连；海外 Bing、微软 Copilot 优先走通用组。
    "RULE-SET,BM7-SteamCN,DIRECT,no-resolve",
    "DOMAIN,cn.bing.com,DIRECT",
    "DOMAIN-SUFFIX,cn.bing.com,DIRECT",
    "DOMAIN-SUFFIX,bing.com.cn,DIRECT",
    "DOMAIN,www.bing.com," + GENERAL,
    "DOMAIN,bing.com," + GENERAL,
    "DOMAIN,r.bing.com," + GENERAL,
    "DOMAIN,sydney.bing.com," + GENERAL,
    "DOMAIN,services.bingapis.com," + GENERAL,
    "DOMAIN-SUFFIX,edgeservices.bing.com," + GENERAL,
    "DOMAIN-SUFFIX,copilot.microsoft.com," + GENERAL,
    "DOMAIN-SUFFIX,copilot.cloud.microsoft," + GENERAL,
    "DOMAIN-SUFFIX,githubcopilot.com," + GENERAL,
    "DOMAIN,copilot-proxy.githubusercontent.com," + GENERAL,
    "DOMAIN,copilot-workspace.githubnext.com," + GENERAL,
    "DOMAIN,gateway.bingviz.microsoft.net," + GENERAL,
    "DOMAIN,gateway.bingviz.microsoftapp.net," + GENERAL,

    ...AI_SETS.map(name => "RULE-SET,BM7-" + name + "," + AI + ",no-resolve"),
    "GEOSITE,category-ai-!cn," + AI,
    "DOMAIN-SUFFIX,chat.com," + AI,
    "DOMAIN-SUFFIX,sora.com," + AI,
    "DOMAIN-SUFFIX,claudeusercontent.com," + AI,
    "DOMAIN,notebooklm.google.com," + AI,
    ...[
      "perplexity.ai", "pplx.ai", "poe.com", "x.ai", "grok.com", "mistral.ai", "groq.com",
      "huggingface.co", "hf.co", "cohere.com", "together.ai", "replicate.com", "openrouter.ai",
      "deepinfra.com", "fireworks.ai", "fal.ai", "stability.ai", "midjourney.com", "runwayml.com",
      "leonardo.ai", "ideogram.ai", "elevenlabs.io", "suno.ai", "udio.com", "lumalabs.ai",
      "character.ai", "phind.com", "cursor.com", "cursor.sh", "windsurf.com", "codeium.com",
      "v0.dev", "bolt.new", "lovable.dev", "manus.im", "genspark.ai"
    ].map(domain => "DOMAIN-SUFFIX," + domain + "," + AI),

    "RULE-SET,BM7-Microsoft," + GENERAL + ",no-resolve",
    "GEOSITE,cn,DIRECT",
    "AND,((DOMAIN-WILDCARD,jobs.*),(GEOIP,CN)),DIRECT",
    // 只有无域名的连接才按 Google IP 兜底，避免误分流托管在 Google 的网站。
    "AND,((NOT,((DOMAIN-REGEX,.+))),(GEOIP,GOOGLE,no-resolve))," + AI,
    "GEOIP,CN,DIRECT,no-resolve",
    "MATCH," + GENERAL
  ];
}

function main(config) {
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error("当前订阅没有生成有效的 Clash 配置");
  }
  configureGroups(config);
  config.mode = "rule";
  config["find-process-mode"] = "always";
  config["unified-delay"] = true;
  config["tcp-concurrent"] = true;
  delete config["interface-name"];
  configureDNS(config);
  configureRules(config);
  return config;
}
