import { RepairOrdersService } from './repair-orders.service';

/**
 * Chaque transition d'etat diffuse `repair-order:update` a la societe de la
 * machine : c'est ce qui fait redescendre en direct la pastille « non pris en
 * charge » du dashboard.
 */
describe('RepairOrdersService — diffusion des transitions', () => {
  const stored = { id: 'ro-1', status: 'CLOSED', machineId: 'm-1', machine: { companyId: 'c-1' } };

  function setup() {
    const prisma = {
      repairOrder: {
        update: jest.fn().mockResolvedValue({ id: 'ro-1' }),
        findFirst: jest.fn().mockResolvedValue(stored),
      },
    };
    const gateway = { emitRepairOrderUpdate: jest.fn() };
    const delivery = { acknowledge: jest.fn().mockResolvedValue(undefined) };
    const service = new RepairOrdersService(
      prisma as any,
      {} as any,
      {} as any,
      {} as any,
      delivery as any,
      {} as any,
      {} as any,
      gateway as any,
    );
    return { service, prisma, gateway };
  }

  it('close diffuse le nouvel etat a la societe de la machine', async () => {
    const { service, gateway } = setup();
    await service.close('ro-1');
    expect(gateway.emitRepairOrderUpdate).toHaveBeenCalledWith('c-1', {
      id: 'ro-1',
      status: 'CLOSED',
      machineId: 'm-1',
    });
  });

  it('assign et start diffusent aussi', async () => {
    const { service, gateway } = setup();
    await service.assign('ro-1', 'u-1');
    await service.start('ro-1');
    expect(gateway.emitRepairOrderUpdate).toHaveBeenCalledTimes(2);
  });

  it("un echec de diffusion ne fait pas echouer la transition", async () => {
    const { service, prisma, gateway } = setup();
    prisma.repairOrder.findFirst.mockRejectedValue(new Error('db down'));
    await expect(service.close('ro-1')).resolves.toEqual({ id: 'ro-1' });
    expect(gateway.emitRepairOrderUpdate).not.toHaveBeenCalled();
  });
});
