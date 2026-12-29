import React, { useState } from 'react';
import ROUTERS, { OTHER } from '../utils/routers';
import './PortGuide.css';

/** Shows an owner how to open the port in their own router, with their own numbers filled in. Orion never does it for them. */

const ALLOW = {
  win32: port => ({ text: 'Open PowerShell as administrator on the computer Orion runs on, and enter:', command: `New-NetFirewallRule -DisplayName "Orion" -Direction Inbound -Protocol TCP -LocalPort ${port} -Action Allow` }),
  linux: port => ({ text: 'If the computer Orion runs on uses the ufw firewall, enter there:', command: `sudo ufw allow ${port}/tcp` }),
  darwin: () => ({ text: 'On the Mac Orion runs on, open System Settings, Network, Firewall. If it is on, allow incoming connections for Orion under Options.' }),
  container: port => ({ text: `Orion runs in a container, so its port ${port} has to be published on the computer or NAS that runs it. If you gave it another number there, use that number as the inside port. A firewall on that computer has to allow it too.` }),
};
/** Reasons for which an open port alone changes nothing. */
const IN_VAIN = {
  carrier: 'Your provider shares one address between many homes, so opening a port will not help. Use a tunnel, such as Cloudflare Tunnel or Tailscale, or ask your provider for a public IP address first.',
  behind: 'There is a VPN or a second router in between. Solve that first: opening the port on one router alone is not enough.',
};

export default function PortGuide({ rule, reason, onCheck }) {
  const [name, setName] = useState('');
  const router = ROUTERS.find(known => known.name === name) || OTHER;
  const { port, outsidePort, throughProxy, system } = rule;
  const allow = (ALLOW[system] || ALLOW.linux)(port);
  return (
    <section className="port-guide" aria-label="How to open a port">
      <h3>How to open the port in your router</h3>
      {IN_VAIN[reason] && <p className="port-guide-vain">{IN_VAIN[reason]}</p>}
      <label htmlFor="port-guide-router">Which router do you have?</label>
      <select id="port-guide-router" value={name} onChange={event => setName(event.target.value)}>
        <option value="">Another router, or I don’t know</option>
        {ROUTERS.map(known => <option key={known.name}>{known.name}</option>)}
      </select>
      <ol>
        <li><strong>Sign in to your router.</strong> <SignIn router={router} address={router.address || rule.router} /></li>
        <li>
          <strong>Find port forwarding.</strong> {router.path.length > 0 && <span className="port-guide-path">{router.path.join(' › ')}</span>} {router.tip}
          {router !== OTHER && ' Names can differ a little between models.'}
        </li>
        <li><strong>Give the computer a fixed address.</strong> Look for Address reservation, DHCP reservation or Static IP, and keep {throughProxy ? 'the address of the computer your proxy runs on' : rule.home || 'the address of the computer Orion runs on'}. Otherwise the rule stops working when the address changes.</li>
        <li><strong>Add this rule and save it.</strong><Form rule={rule} /></li>
        <li><strong>Let it through the computer’s own firewall.</strong> {allow.text}{allow.command && <code>{allow.command}</code>}</li>
        <li>
          <strong>Check again.</strong> Or turn off Wi-Fi on a phone and open your address there. Trying it from inside your home often fails even when it works outside.
          <div><button type="button" className="btn btn-primary btn-sm" onClick={onCheck}>Check again</button></div>
        </li>
      </ol>
      <p className="outside-note">Open only port {outsidePort}{port !== 3001 && ', never 3001, which leads to the pages for administrators'}. To undo it, delete the rule in your router.</p>
    </section>
  );
}

function SignIn({ router, address }) {
  if (router.app) return <>Open the {router.app} app on your phone.</>;
  return address
    ? <>Open <a href={`http://${address}`} target="_blank" rel="noreferrer">http://{address}</a>. The password is often on a sticker on the router.</>
    : <>Its address is often 192.168.1.1 or 192.168.0.1. On Windows, enter ipconfig in a command window and look for Default Gateway. The password is often on a sticker on the router.</>;
}

/** The rule, laid out like the form of a router. */
function Form({ rule: { port, home, outsidePort, throughProxy } }) {
  const fields = [
    ['Name', 'Orion', 'any name will do'],
    ['Protocol', 'TCP', ''],
    ['Outside port', outsidePort, 'also: external, WAN, public or start port'],
    ['Send to', throughProxy ? 'the computer your proxy runs on' : home || 'the computer Orion runs on', 'also: internal IP, LAN IP, device or server'],
    ['Inside port', throughProxy ? outsidePort : port, 'also: internal, LAN, private or base host port'],
  ];
  return <dl>{fields.map(([label, value, also]) => <div key={label}><dt>{label}{also && <small>{also}</small>}</dt><dd>{value}</dd></div>)}</dl>;
}
