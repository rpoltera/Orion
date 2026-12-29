'use strict';
/**
 * Why Orion cannot be reached from outside, in words its owner can act on. The first reason that fits the facts is the one
 * to fix first. Orion only explains; routers, names and tunnels stay the owner's to change.
 */
const { kindOf } = require('./outside-probes');

const BAD_CERTIFICATE = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ALTNAME/;
/** No answer at all, which is also what a visit from inside gets when the router does not turn it around. */
const isSilent = ({ status, code }) => !status && /ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ECONNRESET|SOCKET|TIMEOUT|TimeoutError/.test(code || '');
const PROXY_FAILED = status => [502, 503, 504, 530].includes(status) || (status >= 520 && status <= 527);

const inside = ({ home, port }) => `http://${home || 'the address of this computer'}:${port}`;
const TUNNEL = 'Use a tunnel instead, such as Cloudflare Tunnel or Tailscale. It needs no open port.';
const forward = ({ home, port, outsidePort, target }) => [
  `Open TCP port ${outsidePort} in your router and send it to ${target.startsWith('https:') ? `the computer your proxy runs on, which passes it on to ${inside({ home, port })}` : `${home || 'the address of this computer'}, port ${port}`}.`,
  'The guide below shows every step.',
];

const REASONS = [
  { id: 'offline', fits: ({ internet }) => !internet,
    title: 'This server has no internet connection',
    why: () => 'Orion could not reach the internet, so nobody can reach Orion either.',
    steps: () => ['Check the network cable or Wi-Fi of the computer Orion runs on.', 'Check that it has a gateway and a DNS server.', 'If a firewall limits what this computer may do, allow it to use the internet.'] },
  { id: 'name', fits: ({ own, names }) => own && !names.length,
    title: 'Nobody on the internet knows this address',
    why: ({ host }) => `The name ${host} does not lead anywhere.`,
    steps: ({ host }) => [`Check the spelling of ${host}.`, 'Add the name where your domain or your dynamic DNS is managed. A new name can take up to an hour.'] },
  { id: 'homeOnly', fits: ({ own, names }) => own && names.every(address => kindOf(address) !== 'public'),
    title: 'This address only works inside your home',
    why: ({ host, names }) => `${host} leads to ${names[0]}, which is an address of your own network.`,
    steps: () => ['Enter the address that people use from outside.', 'If your network answers this name differently at home, open the address on a phone with Wi-Fi off to be sure.'] },
  { id: 'certificate', fits: ({ visit }) => BAD_CERTIFICATE.test(visit.code || ''),
    title: 'The security certificate of this address is not valid',
    why: ({ host, visit }) => `${host} answers, but browsers and apps will refuse it (${visit.code}).`,
    steps: () => ['Renew the certificate, or let your proxy or tunnel get one by itself.', 'The certificate has to be made for exactly this name.'] },
  { id: 'proxy', fits: ({ visit }) => PROXY_FAILED(visit.status),
    title: 'Your tunnel or proxy does not reach Orion',
    why: ({ host, visit }) => `${host} answers from outside, but with error ${visit.status}: it has no connection to Orion.`,
    steps: facts => [`Let the tunnel or proxy pass this name on to ${inside(facts)}.`, 'Check that the tunnel or proxy is running and can reach this computer.'] },
  { id: 'other', fits: ({ visit, open }) => Boolean(visit.status) && open !== false,
    title: 'Something else answers at this address',
    why: ({ host }) => `${host} works, but it does not lead to this Orion.`,
    steps: facts => [`Let the address lead to ${inside(facts)}.`, 'If a sign-in page of a proxy or tunnel stands in front, let Orion’s apps through: Orion has its own sign-in.'] },
  { id: 'moved', fits: ({ own, names, internet, open, visit }) => own && !names.includes(internet) && open !== true && isSilent(visit),
    title: 'Nothing answers at this address',
    why: ({ host, names, internet }) => `${host} leads to ${names[0]}, but this server is on the internet as ${internet}.`,
    steps: ({ internet }) => [`If the name should lead to your home, change it to ${internet}. Dynamic DNS keeps it right when your address changes.`, 'If it leads to a tunnel or proxy, check that it is running.'] },
  { id: 'carrier', fits: ({ hops }) => hops.some(address => kindOf(address) === 'carrier'),
    title: 'Your internet provider shares one address between many homes',
    why: () => 'This is called CGNAT. A visitor stops at your provider and never gets to your router, so opening a port does not help.',
    steps: () => [TUNNEL, 'Or ask your provider for a public IP address. Some charge for it.'] },
  { id: 'behind', guide: true, fits: ({ hops }) => hops.slice(1).some(address => kindOf(address) === 'home'),
    title: 'There is another network between this server and the internet',
    why: ({ hops }) => `After ${hops[0]} the way out goes through ${hops.slice(1).find(address => kindOf(address) === 'home')}. That is a VPN, a second router, or your provider’s modem.`,
    steps: facts => ['With a VPN: let this computer go around it, or use a tunnel.', 'With two routers: open the port on both, or set the first one to bridge mode.', ...forward(facts), TUNNEL] },
  { id: 'port', guide: true, fits: ({ open }) => open === false,
    title: 'Your router does not let visitors through to Orion',
    why: ({ outsidePort }) => `From the internet, port ${outsidePort} of your home is closed.`,
    steps: facts => [...forward(facts), 'If it still does not work, your provider may block the port, or share one address between many homes. Then use a tunnel, such as Cloudflare Tunnel or Tailscale.'] },
];
const UNSURE = { id: 'unsure', title: 'Orion could not find out',
  why: () => 'The service that looks at your home from outside did not answer.',
  steps: ({ target }) => ['Try again in a few minutes.', `Or test it yourself: turn off Wi-Fi on a phone and open ${target || 'your address'}.`] };

function reasonFor(facts) {
  const { id, title, why, steps, guide = false } = REASONS.find(reason => reason.fits(facts)) || UNSURE;
  return { id, title, guide, why: why(facts), steps: steps(facts) };
}

module.exports = { reasonFor, isSilent };
