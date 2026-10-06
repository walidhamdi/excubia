import { ForbiddenException } from '@nestjs/common';

import type { AuthUser } from '../auth/auth-user';
import { ValidationRequestsController } from './validation-requests.controller';
import type { ValidationRequestsService } from './validation-requests.service';

/** EXCUBIA-38 : la vue société exige `validation:read-all`, la file perso non. */
describe('ValidationRequestsController.queue', () => {
  const setup = () => {
    const service = {
      myQueue: jest.fn().mockResolvedValue(['mine']),
      findAllForCompany: jest.fn().mockResolvedValue(['all']),
    };
    const controller = new ValidationRequestsController(
      service as unknown as ValidationRequestsService,
    );
    return { controller, service };
  };
  const user = (permissions: string[]) =>
    ({ id: 'u1', permissions }) as unknown as AuthUser;

  it('un technicien garde sa file (assignedToMe)', async () => {
    const { controller, service } = setup();
    await expect(
      controller.queue(user(['validation:read']), '', 'false'),
    ).resolves.toEqual(['mine']);
    expect(service.myQueue).toHaveBeenCalledWith(expect.anything(), {
      pending: false,
    });
  });

  it('refuse la vue société sans validation:read-all', () => {
    const { controller, service } = setup();
    expect(() => controller.queue(user(['validation:read']))).toThrow(
      ForbiddenException,
    );
    expect(service.findAllForCompany).not.toHaveBeenCalled();
  });

  it('ouvre la vue société avec validation:read-all', async () => {
    const { controller } = setup();
    await expect(
      controller.queue(
        user(['validation:read', 'validation:read-all']),
        undefined,
        undefined,
        'c1',
      ),
    ).resolves.toEqual(['all']);
  });
});
