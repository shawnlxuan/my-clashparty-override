const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = process.env.CHATGPT_SCRIPT_DIR || path.resolve(__dirname, '..');
const verge = 'clash-verge-extension.js';
const concord = 'flclash-extension.js';
const files = [verge, concord, 'flclash-bettbox-override.js'];
const ai = '🤖 AI代理';
const general = '🚀 通用代理';

function generate(file, compat = true, input) {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context);
  context.CHATGPT_TCP_COMPAT = compat;
  return JSON.parse(JSON.stringify(context.main(input ?? {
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
  'category-ads-all': ['ws.chatgpt.com', 'ab.chatgpt.com', 'oaistatsig.com', 'gemini.google.com', 'youtube.com'],
  google: ['youtube.com', 'google.co.jp'],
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
    case 'DOMAIN-WILDCARD': return value === 'jobs.*' && host.startsWith('jobs.');
    case 'DOMAIN-REGEX': return new RegExp(value).test(host);
    case 'PROCESS-NAME': return packet.process === value;
    case 'IN-TYPE': return packet.inbound === value;
    case 'NETWORK': return packet.network === value;
    case 'DST-PORT': return packet.port === Number(value);
    case 'AND': return splitTop(value.slice(1, -1)).every(item => matches(item.slice(1, -1), packet));
    case 'NOT': return !matches(value.slice(2, -2), packet);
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
    assert.equal(route(config, { host: 'third-party.fixture-lab.org', network: 'udp' }), general);
    const kernel = file === verge ? 'verge-mihomo.exe' : 'com.follow.clash';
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
    assert.equal(config.sniffer['override-destination'], file === verge);
    assert.equal(route(config, { host: 'cdn.steamchina.example' }), 'DIRECT');
    assert.equal(route(config, { host: 'cn.bing.com' }), 'DIRECT');
    assert.equal(route(config, { host: 'copilot.microsoft.com' }), general);
    assert.equal(route(config, { host: 'mesu.apple.com' }), 'REJECT');
    assert.equal(route(config, { host: 'router.lan' }), 'DIRECT');
    assert.equal(route(config, { ip: '192.168.1.10' }), 'DIRECT');
  });
}

for (const file of [verge, concord]) {
  test(file + ': Google, Gemini, Antigravity and DNS use AI before ads', () => {
    const config = generate(file);
    for (const host of [
      'gemini.google.com', 'generativelanguage.googleapis.com', 'aistudio.google.com',
      'antigravity-pa.googleapis.com', 'oauth2.googleapis.com', 'antigravity.google',
      'www.youtube.com', 'www.google.co.jp'
    ]) assert.equal(route(config, { host }), ai, host);
    for (const process of ['Antigravity', 'Antigravity IDE.exe', 'agy', 'GoogleDriveFS.exe']) {
      assert.equal(route(config, { process }), ai);
      assert.equal(route(config, { process, ip: '192.168.1.1' }), 'DIRECT');
    }
    const policy = config.dns['nameserver-policy'];
    for (const key of ['geosite:google', '+.gemini.google.com', 'antigravity-pa.googleapis.com', 'oauth2.googleapis.com']) {
      assert.deepEqual(policy[key], policy['+.chatgpt.com'], key);
    }
  });

  test(file + ': Google IP fallback only applies without a domain', () => {
    const config = generate(file);
    const packet = { ip: '203.0.113.42', country: 'GOOGLE' };
    assert.equal(route(config, packet), ai);
    assert.equal(route(config, { ...packet, host: 'third-party.fixture-lab.org' }), general);
    assert.equal(route(config, { host: 'jobs.fixture-lab.org', country: 'CN' }), 'DIRECT');
    assert.equal(route(config, { host: 'jobs.fixture-lab.org', country: 'US' }), general);
  });
}

test('FlClash dashboard IP probes follow the selected general group, not core DIRECT', () => {
  const config = generate(concord);
  const inner = { inbound: 'INNER', process: 'concord' };
  for (const host of [
    'www.cloudflare.com', 'api.ip.sb', 'ipinfo.io', 'ipwho.is',
    'get.geojs.io', 'api.country.is', 'api.ipquery.io', 'ident.me'
  ]) {
    assert.equal(route(config, { ...inner, host }), general, host);
    assert.equal(route(config, { ...inner, host, inbound: 'TUN' }), 'DIRECT', host);
  }
  for (const host of ['other.cloudflare.com', 'sub.ipinfo.io', 'dns.alidns.com', 'gemini.google.com']) {
    assert.equal(route(config, { ...inner, host }), 'DIRECT', host);
  }
  assert.equal(route(config, { ...inner, host: 'www.gstatic.com' }), ai);
  assert.equal(route(config, { host: 'ipinfo.io', process: 'ChatGPT' }), ai);
});

test('Concord and Verge keep the same ordered rules apart from client-specific rules', () => {
  const shared = rules => rules.filter(rule =>
    !rule.startsWith('AND,((IN-TYPE,INNER),(DOMAIN,') &&
    !/^PROCESS-NAME,[^,]+,DIRECT$/.test(rule) && !rule.includes('PROCESS-NAME,ChatGPT,') &&
    !rule.includes('PROCESS-NAME,ChatGPT)')
  );
  const config = generate(concord);
  const reference = generate(verge);
  assert.deepEqual(shared(config.rules), shared(reference.rules));
  assert.deepEqual(config.dns['nameserver-policy'], reference.dns['nameserver-policy']);
  for (const [name, { path: ignored, ...provider }] of Object.entries(reference['rule-providers'])) {
    assert.deepEqual(config['rule-providers'][name], provider);
  }
  for (const process of ['concord', 'FlClashCore', 'FlClashCore.exe', 'com.follow.clash']) {
    assert.equal(route(config, { process, host: 'gemini.google.com' }), 'DIRECT');
  }
  assert.equal(route(config, { process: 'ChatGPT' }), ai);
  assert.equal(route(config, { process: 'ChatGPT', network: 'udp' }), 'REJECT');
  assert.equal(route(config, { process: 'ChatGPT', network: 'udp', port: 3478 }), ai);
});

test('Concord separates provider-only and mixed subscriptions and preserves probes', () => {
  const url = 'https://probe.example/204';
  const provider = { type: 'http', url: 'https://example.org/general', 'health-check': { url } };
  const input = { 'proxy-providers': { base: provider }, 'rule-providers': { keep: { type: 'inline' } } };
  const config = generate(concord, true, input);
  const [manualAI, manual, auto, all] = config['proxy-groups'];
  assert.deepEqual(manualAI.use, ['AI专用订阅']);
  assert.equal(manualAI['empty-fallback'], 'REJECT');
  assert.deepEqual(manual.proxies, [auto.name]);
  assert.deepEqual(manual.use, ['base']);
  assert.deepEqual(auto.use, ['base']);
  assert.equal(auto.proxies, undefined);
  assert.equal(auto.url, url);
  assert.deepEqual(all.use, ['AI专用订阅', 'base']);
  assert.deepEqual(config['proxy-providers'].base, provider);
  assert.equal(config['rule-providers'].keep.type, 'inline');
  assert.equal(config['proxy-providers']['AI专用订阅'].path, undefined);
  assert.equal(config['proxy-providers']['AI专用订阅'].header, undefined);
  const mixed = generate(concord, true, { ...config, proxies: [{ name: 'node' }] });
  assert.deepEqual(mixed['proxy-groups'][1].proxies, [auto.name, 'node']);
  assert.deepEqual(mixed['proxy-groups'][2].use, ['base']);
  assert.equal(mixed['proxy-groups'][2].url, url);
  assert.throws(() => generate(concord, true, { 'proxy-providers': { 'AI专用订阅': provider } }), /通用订阅/);
});

test('Concord preserves app settings, non-blacklist filters and unrelated DNS entries', () => {
  for (const mode of ['whitelist', 'rule']) {
    const filter = mode === 'rule' ? ['MATCH,fake-ip'] : ['+.example.org'];
    const config = generate(concord, true, {
      proxies: [{ name: 'n' }], ipv6: false, tun: { enable: false }, 'mixed-port': 12345,
      dns: {
        'fake-ip-filter-mode': mode, 'fake-ip-filter': filter, fallback: ['127.0.0.1'],
        'proxy-server-nameserver-policy': { '+.example': '1.1.1.1#old' },
        'nameserver-policy': { 'geosite:cn': '223.5.5.5', 'geosite:google': '1.1.1.1', 'chatgpt.com': '1.1.1.1' }
      }
    });
    assert.deepEqual(config.tun, { enable: false });
    assert.equal(config['mixed-port'], 12345);
    assert.equal(config.dns.ipv6, false);
    assert.deepEqual(config.dns['fake-ip-filter'], filter);
    assert.equal(config.dns.fallback, undefined);
    assert.equal(config.dns['proxy-server-nameserver-policy'], undefined);
    const policy = config.dns['nameserver-policy'];
    assert.equal(policy['chatgpt.com'], undefined);
    assert.equal(policy['geosite:cn'], '223.5.5.5');
    assert(Object.keys(policy).indexOf('geosite:google') < Object.keys(policy).indexOf('geosite:cn'));
  }
});

// Optional: validate the actual generated configuration with the installed Concord binary.
const core = process.env.FLCLASH_CORE;
test('FlClashCore accepts the profile on desktop and Android', { skip: !core }, t => {
  const { execFileSync } = require('node:child_process');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'concord-check-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'profile.json');
  fs.writeFileSync(file, JSON.stringify(generate(concord)));
  for (const flags of [[], ['--android']]) {
    const result = execFileSync(core, ['-t', '-c', file, ...flags], { encoding: 'utf8' });
    assert.deepEqual(JSON.parse(result).warnings, []);
  }
});
