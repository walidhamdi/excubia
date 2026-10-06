import { DetectedDevicesRegistry, normalizePairingCode } from './detected-devices.registry';

describe('DetectedDevicesRegistry — code d appairage', () => {
  let registry: DetectedDevicesRegistry;

  beforeEach(() => {
    registry = new DetectedDevicesRegistry(null);
  });

  it('emet un code XXXX-XXXX a la premiere detection, stable ensuite', async () => {
    await registry.remember('JTS-1', { ip: '10.0.0.1' });
    const first = (await registry.get('JTS-1'))!.pairingCode;
    expect(first).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(first).not.toMatch(/[01OIL]/);

    await registry.remember('JTS-1', { ip: '10.0.0.2' });
    expect((await registry.get('JTS-1'))!.pairingCode).toBe(first);
  });

  it('deux appareils ont deux codes distincts', async () => {
    await registry.remember('JTS-1');
    await registry.remember('JTS-2');
    const [a, b] = await registry.list();
    expect(a.pairingCode).not.toBe(b.pairingCode);
  });

  it('findByCode tolere casse, tiret et espaces', async () => {
    await registry.remember('JTS-1');
    const code = (await registry.get('JTS-1'))!.pairingCode;
    const sloppy = ` ${code.toLowerCase().replace('-', ' ')} `;
    expect((await registry.findByCode(sloppy))?.matricule).toBe('JTS-1');
    expect(normalizePairingCode(code)).toHaveLength(8);
  });

  it('un code inconnu, trop court ou oublie ne repond pas', async () => {
    await registry.remember('JTS-1');
    const code = (await registry.get('JTS-1'))!.pairingCode;
    expect(await registry.findByCode('AAAA-AAAA')).toBeNull();
    expect(await registry.findByCode('ABC')).toBeNull();

    await registry.forget('JTS-1');
    expect(await registry.findByCode(code)).toBeNull();
  });

  it('un detecte expire ne se reclame plus', async () => {
    jest.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') });
    await registry.remember('JTS-1');
    const code = (await registry.get('JTS-1'))!.pairingCode;
    jest.setSystemTime(new Date('2026-01-01T00:31:00Z'));
    expect(await registry.findByCode(code)).toBeNull();
    jest.useRealTimers();
  });
});
