'use strict';
/** The small questions behind "can Orion be reached from outside": each one looks at a single thing and changes nothing. */
const { execFile } = require('child_process');
const dns = require('dns').promises;
const fs = require('fs');
const https = require('https');
const net = require('net');
const os = require('os');

const SOMEWHERE = '1.1.1.1';
const HOPS = [1, 2, 3];
const VIRTUAL = /^(docker|br-|veth|virbr|vmnet|vEthernet|utun|tun|tap|wg|zt|tailscale)/i;

const lists = Object.fromEntries(Object.entries({
  carrier: [['100.64.0.0', 10]],                 // addresses providers share between their customers
  home: [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['127.0.0.0', 8], ['169.254.0.0', 16]],
}).map(([name, nets]) => { const list = new net.BlockList(); for (const [address, bits] of nets) list.addSubnet(address, bits); return [name, list]; }));
/** carrier, home or public. */
const kindOf = address => (net.isIPv4(address) ? Object.keys(lists).find(name => lists[name].check(address)) || 'public' : /^(::1$|f[cd]|fe80)/i.test(address) ? 'home' : 'public');

/** Over IPv4, because that is what a router passes on to a port. */
function askService(url) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, { family: 4, timeout: 12000, headers: { 'User-Agent': 'Orion', Accept: 'application/json' } }, answer => {
      let text = '';
      answer.setEncoding('utf8').on('data', part => { text += part; }).on('end', () => { try { resolve(JSON.parse(text)); } catch { reject(new Error(`${url} answered ${answer.statusCode}`)); } });
    });
    request.on('timeout', () => request.destroy(new Error('no answer'))).on('error', reject);
  });
}

/** The address this server has on the internet, or ''. */
async function publicAddress() {
  for (const url of ['https://api.ipify.org?format=json', 'https://ifconfig.co/json']) {
    const { ip } = await askService(url).catch(() => ({}));
    if (net.isIPv4(ip)) return ip;
  }
  return '';
}

/** Whether something on the internet can open this port here: true, false, or null when nobody could say. */
const portOpen = async port => { const { reachable } = await askService(`https://ifconfig.co/port/${Number(port)}`).catch(() => ({})); return typeof reachable === 'boolean' ? reachable : null; };

/** Where a name points to; [] when nobody knows it. */
const addressesOf = async host => (net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map(({ address }) => address));

const PING = { win32: hop => ['-n', '1', '-w', '1000', '-i', hop], darwin: hop => ['-c', '1', '-t', '2', '-m', hop] };
const pingArgs = hop => (PING[process.platform] || (ttl => ['-c', '2', '-i', '0.3', '-W', '1', '-t', ttl]))(String(hop));
/** The machines on the way out, nearest first, without the ones that keep quiet. */
async function wayOut() {
  const hops = await Promise.all(HOPS.map(hop => new Promise(resolve => {
    execFile('ping', [...pingArgs(hop), SOMEWHERE], { timeout: 4000 }, (_, output) => resolve((String(output || '').match(/\d+\.\d+\.\d+\.\d+/g) || []).find(address => address !== SOMEWHERE) || ''));
  })));
  return hops.slice(isContained() ? 1 : 0).filter(Boolean);
}

const isContained = () => fs.existsSync('/.dockerenv');
/** This computer's address in the house; '' inside a container, which only knows its own. */
function homeAddress() {
  if (isContained()) return '';
  const found = Object.entries(os.networkInterfaces()).filter(([name]) => !VIRTUAL.test(name)).flatMap(([, addresses]) => addresses);
  return found.find(({ family, internal, address }) => family === 'IPv4' && !internal && kindOf(address) === 'home')?.address || '';
}

/** Opens an address the way a visitor would. Answers { status } or { code } of what went wrong. */
async function visit(url) {
  try {
    const answer = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'Orion' } });
    answer.body?.cancel().catch(() => {});
    return { status: answer.status };
  } catch (error) { return { code: error.cause?.code || error.name || 'failed' }; }
}

module.exports = { kindOf, publicAddress, portOpen, addressesOf, wayOut, homeAddress, visit, system: () => (isContained() ? 'container' : process.platform) };
