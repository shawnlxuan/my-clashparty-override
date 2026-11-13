const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = process.env.CHATGPT_SCRIPT_DIR || path.resolve(__dirname, '..');
const files = ['clash-verge-extension.js', 'flclash-bettbox-override.js'];
const ai = '🤖 AI代理';
const general = '🚀 通用代理';

function generate(file, compat = true) {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context);
  context.CHATGPT_TCP_COMPAT = compat;
  return JSON.parse(JSON.stringify(context.main({
    proxies: [{ name: 'general-node', type: 'socks5', server: '127.0.0.1', port: 19090 }],
    ipv6: true,
    tun: { enable: false, stack: 'mixed' },
    dns: {
      'enhanced-mode': 'fake-ip',
      'nameserver-policy': {
        'intranet.example': '192.168.1.1',
        'ws.chatgpt.com': 'https://dns.example/dns-query'
      }
    }
  })));
}

function splitTop(text) {
  const fields = [];
  let depth = 0, start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++;
    if (text[i] === ')') depth--;
    if (text[i] === ',' && depth === 0) {
      fields.push(text.slice(start, i));
      start = i + 1;
    }
  }
  fields.push(text.slice(start));
  return fields;
}

const remote = {
  'BM7-OpenAI': ['DOMAIN-SUFFIX,chatgpt.com', 'DOMAIN-SUFFIX,openai.com'],
  'BM7-SteamCN': ['DOMAIN,cdn.steamchina.example']
};

// Deliberate conflicts verify that local connection protection wins over a
// changing ads dataset, even when the remote OpenAI dataset is unavailable.
const geosite = {
  'category-ads-all': ['ws.chatgpt.com', 'ab.chatgpt.com', 'oaistatsig.com'],
  private: ['router.lan'],
  cn: ['www.example.cn']
};

function matches(rule, packet) {
  const [kind, value] = splitTop(rule);
  const host = packet.host || '';
  switch (kind) {
    case 'DOMAIN': return host === value;
    case 'DOMAIN-SUFFIX': return host === value || host.endsWith('.' + value);
    case 'DOMAIN-KEYWORD': return host.includes(value);
    case 'DOMAIN-WILDCARD': return false;
    case 'PROCESS-NAME': return packet.process === value;
    case 'NETWORK': return packet.network === value;
    case 'DST-PORT': return packet.port === Number(value);
    case 'AND': return splitTop(value.slice(1, -1)).every(item => matches(item.slice(1, -1), packet));
    case 'RULE-SET': return (remote[value] || []).some(item => matches(item, packet));
    case 'GEOSITE': return (geosite[value] || []).some(domain => matches('DOMAIN-SUFFIX,' + domain, packet));
    case 'IP-CIDR': {
      if (!packet.ip) return false;
      const [address, bits] = value.split('/');
      const number = ip => ip.split('.').reduce((result, part) => (result << 8) | Number(part), 0) >>> 0;
      const mask = Number(bits) === 0 ? 0 : (0xffffffff << (32 - Number(bits))) >>> 0;
      return (number(packet.ip) & mask) === (number(address) & mask);
    }
    case 'IP-CIDR6': return false;
    case 'GEOIP': return packet.country === value;
    case 'MATCH': return true;
    default: throw new Error('Unhandled fixture rule: ' + kind);
  }
}

function route(config, packet) {
  const complete = { network: 'tcp', port: 443, ...packet };
  const rule = config.rules.find(item => matches(item, complete));
  const fields = splitTop(rule);
  return fields[2] || fields[1];
}

for (const file of files) {
  test(file + ': Chat updates and dependencies beat ads and legacy remote rules', () => {
    const config = generate(file);
    for (const host of [
      'ws.chatgpt.com', 'ab.chatgpt.com', 'chatgpt.com', 'android.chat.openai.com',
      'files.oaiusercontent.com', 'cdn.oaistatic.com', 'oaistatsig.com',
      'cdn.openaimerge.com', 'challenges.cloudflare.com',
      'frontend-apps-multi-region.workos.com'
    ]) assert.equal(route(config, { host }), ai, host);
    const legacy = remote['BM7-OpenAI'];
    remote['BM7-OpenAI'] = [];
    try {
      assert.equal(route(config, { host: 'ws.chatgpt.com' }), ai);
    } finally { remote['BM7-OpenAI'] = legacy; }
  });

  test(file + ': original ChatGPT apps retain the AI exit without a hostname', () => {
    const config = generate(file);
    for (const process of ['com.openai.chatgpt', 'ChatGPT.exe']) {
      assert.equal(route(config, { ip: '203.0.113.10', process }), ai);
    }
    assert.equal(route(config, { ip: '203.0.113.10', process: 'chrome.exe' }), general);
  });

  test(file + ': TCP compatibility is scoped and can be disabled', () => {
    const config = generate(file);
    assert.equal(route(config, { host: 'ws.chatgpt.com', network: 'udp' }), 'REJECT');
    assert.equal(route(config, { process: 'com.openai.chatgpt', ip: '203.0.113.10', network: 'udp' }), 'REJECT');
    assert.equal(route(config, { host: 'ws.chatgpt.com', network: 'udp', port: 3478 }), ai);
    assert.equal(route(config, { host: 'unrelated.example', network: 'udp' }), general);
    const kernel = file.startsWith('clash-verge') ? 'verge-mihomo.exe' : 'com.follow.clash';
    assert.equal(route(config, { host: 'ws.chatgpt.com', process: kernel, network: 'udp' }), 'DIRECT');
    assert.equal(route(generate(file, false), { host: 'ws.chatgpt.com', network: 'udp' }), ai);
  });

  test(file + ': Chat DNS uses the selected AI exit without a node bootstrap loop', () => {
    const config = generate(file);
    const policy = config.dns['nameserver-policy'];
    for (const key of ['ws.chatgpt.com', '+.chatgpt.com', '+.openai.com', 'frontend-apps-multi-region.workos.com']) {
      for (const value of policy[key]) {
        const url = new URL(value);
        assert.equal(url.protocol, 'https:');
        assert.equal(decodeURIComponent(url.hash.slice(1)), ai);
      }
    }
    assert.equal(policy['intranet.example'], '192.168.1.1');
    assert.deepEqual(config.dns['proxy-server-nameserver'], ['223.5.5.5', '119.29.29.29']);
    assert.equal(config['proxy-groups'].find(group => group.name === ai).type, 'select');
    assert.equal(config['proxy-providers']['AI专用订阅'].proxy, 'DIRECT');
  });

  test(file + ': TLS recognition and existing routing remain usable', () => {
    const config = generate(file);
    assert(!config.sniffer['skip-domain'].includes('+.chatgpt.com'));
    assert(config.sniffer['force-domain'].includes('+.chatgpt.com'));
    assert.equal(config.sniffer['override-destination'], file.startsWith('clash-verge'));
    assert.equal(route(config, { host: 'cdn.steamchina.example' }), 'DIRECT');
    assert.equal(route(config, { host: 'cn.bing.com' }), 'DIRECT');
    assert.equal(route(config, { host: 'copilot.microsoft.com' }), general);
    assert.equal(route(config, { host: 'mesu.apple.com' }), 'REJECT');
    assert.equal(route(config, { host: 'router.lan' }), 'DIRECT');
    assert.equal(route(config, { ip: '192.168.1.10' }), 'DIRECT');
  });
}
