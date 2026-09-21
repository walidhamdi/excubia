import { BadRequestException } from '@nestjs/common';

import { DowntimeController } from './downtime.controller';

/**
 * La fenêtre temporelle, qui décide de tout le reste.
 *
 * Une borne illisible silencieusement remplacée par « maintenant » produirait
 * un total parfaitement plausible et faux, que personne ne remarquerait. Elle
 * est donc refusée.
 */
describe('DowntimeController — bornes de la fenêtre', () => {
  const captured: any[] = [];
  const service: any = {
    summary: async (q: any) => {
      captured.push(q);
      return {};
    },
  };
  const controller = new DowntimeController(service);
  const user: any = { id: 'u1', role: 'SUPER_ADMIN' };

  beforeEach(() => {
    captured.length = 0;
  });

  it('par défaut, les 7 derniers jours', async () => {
    await controller.summary(user);
    const { from, to } = captured[0];
    const days = (to.getTime() - from.getTime()) / 86_400_000;
    expect(Math.round(days)).toBe(7);
  });

  it('accepte des bornes ISO explicites', async () => {
    await controller.summary(user, '2026-01-10T00:00:00Z', '2026-01-20T00:00:00Z');
    const { from, to } = captured[0];
    expect(from.toISOString()).toBe('2026-01-10T00:00:00.000Z');
    expect(to.toISOString()).toBe('2026-01-20T00:00:00.000Z');
  });

  // Levée SYNCHRONE, avant tout accès à la base : la fenêtre est validée dans
  // le contrôleur, donc une requête mal formée ne touche jamais Postgres.
  it('REFUSE une date illisible plutôt que de la remplacer', () => {
    expect(() => controller.summary(user, 'hier')).toThrow(BadRequestException);
    expect(() => controller.summary(user, undefined, 'demain')).toThrow(BadRequestException);
    expect(captured).toHaveLength(0);
  });

  it('REFUSE une fenêtre inversée ou vide', () => {
    expect(() =>
      controller.summary(user, '2026-01-20T00:00:00Z', '2026-01-10T00:00:00Z'),
    ).toThrow(BadRequestException);
    expect(() =>
      controller.summary(user, '2026-01-10T00:00:00Z', '2026-01-10T00:00:00Z'),
    ).toThrow(BadRequestException);
    expect(captured).toHaveLength(0);
  });
});
