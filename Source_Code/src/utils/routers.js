/** Where port forwarding hides in the routers most people have. app: set up in this phone app instead of on a web page. */
const ROUTERS = [
  { name: 'ASUS', path: ['WAN', 'Virtual Server / Port Forwarding'], tip: 'Turn on Enable Port Forwarding, then press Add profile.' },
  { name: 'AT&T gateway', address: '192.168.1.254', path: ['Firewall', 'NAT/Gaming', 'Custom Services'], tip: 'After you save the service, go back to NAT/Gaming, choose it, pick this computer under Needed by Device and press Add.' },
  { name: 'eero', app: 'eero', path: ['Settings', 'Advanced networking', 'Reservations & port forwarding'], tip: 'Older versions of the app call the second step Network settings. The reservation also gives the computer its fixed address.' },
  { name: 'Google Nest Wifi', app: 'Google Home', path: ['Wi-Fi', 'Settings', 'Advanced networking', 'Port management', 'Add'], tip: 'Choose IPv4, then this computer.' },
  { name: 'Linksys', path: ['Security', 'Apps and Gaming', 'Single Port Forwarding'], tip: 'Tick Enabled before you save.' },
  { name: 'NETGEAR', path: ['Advanced', 'Advanced Setup', 'Port Forwarding / Port Triggering', 'Add Custom Service'], tip: 'Enter the same number as starting port and ending port.' },
  { name: 'Spectrum', app: 'My Spectrum', path: ['Services', 'Router', 'Advanced Settings', 'Port Forwarding & IP Reservations', 'Add Port Assignment'], tip: 'Reserve the address of this computer on the same page first.' },
  { name: 'TP-Link Archer', path: ['Advanced', 'NAT Forwarding', 'Port Forwarding'], tip: 'Some models call the last step Virtual Servers.' },
  { name: 'TP-Link Deco', app: 'Deco', path: ['More', 'Advanced', 'NAT Forwarding', 'Port Forwarding'], tip: 'Pick this computer from the list. It has to be switched on.' },
  { name: 'UniFi', path: ['Settings', 'Policy Engine', 'Port Forwarding'], tip: 'In some versions it is Settings, Policy Table, Create New Policy, Port Forwarding.' },
  { name: 'Verizon Fios', path: ['Advanced', 'Security & Firewall', 'Port Forwarding'], tip: '' },
  { name: 'Xfinity gateway', app: 'Xfinity', path: ['WiFi', 'View WiFi equipment', 'Advanced Settings', 'Port forwarding', 'Add Port Forward'], tip: 'Older gateways have it on their web page, http://10.0.0.1, instead.' },
];
export const OTHER = { name: 'Another router', path: [], tip: 'Look for Port forwarding, Virtual server, NAT, or Apps and gaming. It is often under Advanced, Firewall or Security.' };
export default ROUTERS;
