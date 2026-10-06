import { normalizeIp, onAnyNetwork, sameNetwork } from './same-network';

describe('same-network', () => {
  it('normalise les formes IPv6 de l IPv4 et de la boucle locale', () => {
    expect(normalizeIp('::ffff:192.168.1.20')).toBe('192.168.1.20');
    expect(normalizeIp('::1')).toBe('127.0.0.1');
    expect(normalizeIp('  ')).toBeNull();
  });

  it('compare les IPv4 au /24', () => {
    expect(sameNetwork('192.168.1.20', '::ffff:192.168.1.254')).toBe(true);
    expect(sameNetwork('192.168.1.20', '192.168.2.20')).toBe(false);
    expect(sameNetwork('::1', '127.0.0.1')).toBe(true);
  });

  it('exige une adresse connue des deux cotes', () => {
    expect(sameNetwork(null, '10.0.0.1')).toBe(false);
    expect(onAnyNetwork([null, '10.0.0.7'], [undefined, '10.0.0.1'])).toBe(true);
    expect(onAnyNetwork(['10.0.0.7'], [])).toBe(false);
  });
});
