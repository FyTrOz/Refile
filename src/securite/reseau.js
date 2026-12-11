// =============================================================================
// Refile : adresses du réseau local (installation sans code depuis la maison).
// =============================================================================

import net from 'node:net';

const LOCALES = new net.BlockList();
LOCALES.addSubnet('127.0.0.0', 8, 'ipv4');
LOCALES.addSubnet('10.0.0.0', 8, 'ipv4');
LOCALES.addSubnet('172.16.0.0', 12, 'ipv4');
LOCALES.addSubnet('192.168.0.0', 16, 'ipv4');
LOCALES.addSubnet('169.254.0.0', 16, 'ipv4');
LOCALES.addAddress('::1', 'ipv6');
LOCALES.addSubnet('fc00::', 7, 'ipv6');
LOCALES.addSubnet('fe80::', 10, 'ipv6');

/** Vrai pour une adresse de boucle locale ou d'un réseau privé. */
export function adresseLocale(ip) {
  if (typeof ip !== 'string' || ip === '') return false;
  const v4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (net.isIPv4(v4)) return LOCALES.check(v4, 'ipv4');
  if (net.isIPv6(ip)) return LOCALES.check(ip, 'ipv6');
  return false;
}
