import { UnauthorizedException } from '@nestjs/common';
import { MachineEnrollmentService } from './machine-enrollment.service';
import { DetectedDevicesRegistry } from '../jetsons/detected-devices.registry';

const COMPANY = { id: 'c1', name: 'Usine A' };

/**
 * Prisma minimal : une table `jetson` en memoire et une societe connue par
 * son jeton. Assez pour verifier QUI decide de l'allocation.
 */
const makePrisma = (rows: any[] = []) => ({
  rows,
  company: {
    findFirst: jest.fn(async ({ where }) => (where.enrollmentToken === 'tok-A' ? COMPANY : null)),
  },
  jetson: {
    findUnique: jest.fn(async ({ where }) => rows.find((r) => r.matricule === where.matricule) ?? null),
    findUniqueOrThrow: jest.fn(async ({ where }) => rows.find((r) => r.id === where.id)),
    update: jest.fn(async ({ where, data }) => {
      const row = rows.find((r) => r.id === where.id);
      Object.assign(row, data);
      return { ...row, machine: null, company: null };
    }),
  },
});

describe('MachineEnrollmentService', () => {
  const env = process.env.DEVICE_ENROLLMENT_SECRET;
  let detected: DetectedDevicesRegistry;
  let registry: { adoptDetected: jest.Mock };
  let gateway: { emitJetsonPresence: jest.Mock; emitDetectedChanged: jest.Mock };

  const build = (prisma: ReturnType<typeof makePrisma>) =>
    new MachineEnrollmentService(prisma as never, detected, registry as never, gateway as never);

  beforeEach(() => {
    process.env.DEVICE_ENROLLMENT_SECRET = 's3cret';
    detected = new DetectedDevicesRegistry(null);
    gateway = { emitJetsonPresence: jest.fn(), emitDetectedChanged: jest.fn() };
  });
  afterAll(() => {
    process.env.DEVICE_ENROLLMENT_SECRET = env;
  });

  it('sans jeton : detecte, avec un code d appairage, rien en base', async () => {
    const prisma = makePrisma();
    registry = { adoptDetected: jest.fn() };
    const res: any = await build(prisma).enroll('s3cret', { name: 'Sim 1' });

    expect(res.status).toBe('DETECTED');
    expect(res.pairingCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect((await detected.findByCode(res.pairingCode))?.matricule).toBe(res.matricule);
    expect(registry.adoptDetected).not.toHaveBeenCalled();
  });

  it('jeton de societe : adopte et alloue a cette societe, sans passer par les detectes', async () => {
    const prisma = makePrisma();
    registry = {
      adoptDetected: jest.fn(async (matricule, data) => {
        const row = { id: 'j1', matricule, companyId: data.companyId, machineId: null };
        prisma.rows.push(row);
        return row;
      }),
    };
    const res: any = await build(prisma).enroll('s3cret', { name: 'Sim 2', jetsonIp: '10.0.0.9' }, 'tok-A');

    expect(registry.adoptDetected).toHaveBeenCalledWith(
      res.matricule,
      { companyId: 'c1' },
      expect.objectContaining({ label: 'Sim 2', ip: '10.0.0.9' }),
    );
    expect(res.status).toBe('AVAILABLE');
    expect(gateway.emitJetsonPresence).toHaveBeenCalledWith('c1', expect.objectContaining({ id: 'j1' }));
    expect(await detected.list()).toHaveLength(0);
  });

  it('jeton inconnu : 401, rien detecte ni adopte', async () => {
    const prisma = makePrisma();
    registry = { adoptDetected: jest.fn() };
    await expect(build(prisma).enroll('s3cret', {}, 'faux')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(registry.adoptDetected).not.toHaveBeenCalled();
    expect(await detected.list()).toHaveLength(0);
  });

  it('jeton sur un boitier du pool : il est alloue', async () => {
    const prisma = makePrisma([{ id: 'j1', matricule: 'JTS-1', companyId: null, machineId: null, label: null }]);
    registry = { adoptDetected: jest.fn() };
    await build(prisma).enroll('s3cret', { matricule: 'JTS-1' }, 'tok-A');
    expect(prisma.rows[0].companyId).toBe('c1');
    // La Flotte de la societe doit le voir arriver sans rechargement.
    expect(gateway.emitJetsonPresence).toHaveBeenCalledWith('c1', expect.objectContaining({ id: 'j1' }));
  });

  it('jeton sur un boitier deja alloue ailleurs : il ne bouge pas', async () => {
    const prisma = makePrisma([{ id: 'j1', matricule: 'JTS-1', companyId: 'c2', machineId: null, label: null }]);
    registry = { adoptDetected: jest.fn() };
    await build(prisma).enroll('s3cret', { matricule: 'JTS-1' }, 'tok-A');
    expect(prisma.rows[0].companyId).toBe('c2');
    expect(gateway.emitJetsonPresence).not.toHaveBeenCalled();
  });
});
