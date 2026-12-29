/** Album art comes from slow sites; Orion keeps a copy of each picture it has shown once. */
const KEPT_COPIES = /^https:\/\/([\w-]+\.freetls\.fastly\.net|is\d-ssl\.mzstatic\.com)\//i;
const ON_THE_SERVER = /^https?:\/\/localhost(:\d+)?(?=\/api\/)/i;

/** Orion's own picture addresses, and those of picture services. Anything else is not a picture. */
export function pictureUrl(value) {
  if (typeof value !== 'string') return null;
  const address = value.replace(ON_THE_SERVER, '');
  if (address.startsWith('/api/')) return window.location.origin + address;
  if (/^(\\\\|\/\/)/.test(address)) return `${window.location.origin}/api/localimage?path=${encodeURIComponent(address)}`;
  if (!/^https?:\/\//i.test(address)) return null;
  return KEPT_COPIES.test(address) ? `${window.location.origin}/api/poster?u=${encodeURIComponent(address)}` : address;
}
