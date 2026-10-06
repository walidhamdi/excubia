import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { EventsGateway } from './events.gateway';

/**
 * Passerelle temps reel : authentification du handshake, cloisonnement par
 * societe, et coupure a l'expiration du jeton.
 *
 * Teste ici plutot qu'en e2e parce que `socket.io-client` n'est pas installe
 * et que le lot n'autorise que deux dependances. Ce n'est pas une degradation :
 * `broadcast()` est le SEUL endroit qui decide qui recoit quoi, donc affirmer
 * sur les rooms visees prouve exactement la propriete recherchee.
 */

const JWT_SECRET = 'secret-de-test-suffisamment-long-pour-passer-32';
const JWT_CONFIG = {
  secret: JWT_SECRET,
  accessExpiresIn: '15m',
  refreshExpiresIn: '7d',
  issuer: 'excubia',
  audience: 'excubia-api',
};

/** Socket minimal : on n'observe que ce que la passerelle en fait. */
const fakeSocket = (token?: string) => {
  const rooms = new Set<string>();
  return {
    handshake: { auth: token !== undefined ? { token } : {}, headers: {} },
    data: {} as Record<string, unknown>,
    rooms,
    join: jest.fn(async (r: string) => { rooms.add(r); }),
    leave: jest.fn((r: string) => { rooms.delete(r); }),
    emit: jest.fn(),
    disconnect: jest.fn(),
  };
};

describe('EventsGateway', () => {
  let gateway: EventsGateway;
  let jwt: JwtService;
  let prisma: { user: { findUnique: jest.Mock } };
  let emit: jest.Mock;
  let to: jest.Mock;

  const USER_A = { id: 'u-a', role: 'CLIENT_ADMIN', companyId: 'societe-a', isActive: true };
  const USER_B = { id: 'u-b', role: 'CLIENT_ADMIN', companyId: 'societe-b', isActive: true };
  const SUPER = { id: 'u-s', role: 'SUPER_ADMIN', companyId: null, isActive: true };

  const sign = (id: string, expiresIn = '15m') =>
    jwt.sign({ id }, {
      algorithm: 'HS256',
      expiresIn: expiresIn as `${number}m`,
      issuer: 'excubia',
      audience: 'excubia-api',
    });

  beforeEach(() => {
    jwt = new JwtService({ secret: JWT_SECRET });
    prisma = { user: { findUnique: jest.fn() } };
    emit = jest.fn();
    to = jest.fn(() => ({ emit }));

    const config = { get: () => JWT_CONFIG } as unknown as ConfigService<any, true>;
    // Le principal passe par PrincipalService ; on le branche sur le faux
    // Prisma pour garder les attentes de ce fichier inchangees.
    const principals = { load: (id: string) => prisma.user.findUnique({ where: { id } }) ,
      isCompanyActive: () => Promise.resolve(true),
    };
    gateway = new EventsGateway(jwt, principals as any, config);
    gateway.server = { to, sockets: { sockets: new Map() } } as any;
  });

  describe('handshake', () => {
    it('refuse une connexion SANS jeton', async () => {
      const socket = fakeSocket();
      await gateway.handleConnection(socket as any);
      expect(socket.disconnect).toHaveBeenCalledWith(true);
      expect(socket.emit).toHaveBeenCalledWith('auth:error', expect.anything());
      expect(socket.rooms.size).toBe(0);
    });

    it('refuse un jeton signe avec un AUTRE secret', async () => {
      const foreign = new JwtService({ secret: 'un-autre-secret-tout-aussi-long-32-car' });
      const socket = fakeSocket(
        foreign.sign({ id: 'u-a' }, { issuer: 'excubia', audience: 'excubia-api' }),
      );
      await gateway.handleConnection(socket as any);
      expect(socket.disconnect).toHaveBeenCalledWith(true);
    });

    it('refuse un jeton dont l audience ne correspond pas', async () => {
      // Un jeton emis pour une AUTRE application, meme signe avec le meme
      // secret (environnement de recette partage, par exemple).
      const socket = fakeSocket(
        jwt.sign({ id: 'u-a' }, { issuer: 'excubia', audience: 'une-autre-api' }),
      );
      await gateway.handleConnection(socket as any);
      expect(socket.disconnect).toHaveBeenCalledWith(true);
    });

    it('refuse un compte desactive, meme avec un jeton valide', async () => {
      // Le compte est RELU en base : le jeton dit qui, la base dit si.
      prisma.user.findUnique.mockResolvedValue({ ...USER_A, isActive: false });
      const socket = fakeSocket(sign('u-a'));
      await gateway.handleConnection(socket as any);
      expect(socket.disconnect).toHaveBeenCalledWith(true);
    });

    it('place chaque societe dans SA room', async () => {
      prisma.user.findUnique.mockResolvedValue(USER_A);
      const socket = fakeSocket(sign('u-a'));
      await gateway.handleConnection(socket as any);
      expect([...socket.rooms]).toEqual(['company:societe-a']);
    });

    it('place un SUPER_ADMIN dans la room plateforme', async () => {
      prisma.user.findUnique.mockResolvedValue(SUPER);
      const socket = fakeSocket(sign('u-s'));
      await gateway.handleConnection(socket as any);
      expect([...socket.rooms]).toEqual(['platform']);
    });
  });

  describe('cloisonnement des emissions', () => {
    it('un evenement de la societe A ne vise JAMAIS la room de B', () => {
      gateway.emitNewEvent('societe-a', { id: 'e1' });
      expect(to).toHaveBeenCalledWith(['company:societe-a', 'platform']);
      const [rooms] = to.mock.calls[0] as [string[]];
      expect(rooms).not.toContain('company:societe-b');
    });

    it('vaut pour toutes les emissions, pas seulement les evenements', () => {
      gateway.emitMachineUpdate('societe-a', { id: 'm1' });
      gateway.emitNewTicket('societe-a', { id: 't1' });
      gateway.emitTicketUpdate('societe-a', { id: 't1' });
      gateway.emitWakePending('societe-a', {});
      for (const [rooms] of to.mock.calls as [string[]][]) {
        expect(rooms).not.toContain('company:societe-b');
      }
      expect(to.mock.calls.length).toBeGreaterThanOrEqual(6);
    });

    it('la room de zone est prefixee par la societe', () => {
      // Deux usines ont chacune leur « Zone A » : sans prefixe, leurs
      // techniciens se melangeraient.
      gateway.emitWakeDone('societe-a', { zone: 'Zone A' });
      expect(to).toHaveBeenCalledWith(['company:societe-a:zone:Zone A', 'platform']);
    });
  });

  describe('selecteur de societe (SUPER_ADMIN)', () => {
    it('restreint le FLUX a la societe choisie', async () => {
      prisma.user.findUnique.mockResolvedValue(SUPER);
      const socket = fakeSocket(sign('u-s'));
      await gateway.handleConnection(socket as any);
      expect([...socket.rooms]).toEqual(['platform']);

      await gateway.handleSelectCompany(socket as any, { companyId: 'societe-a' });
      // La room plateforme est QUITTEE : sans cela le super-admin recevrait
      // encore tout, et le filtrage resterait cote navigateur.
      expect([...socket.rooms]).toEqual(['company:societe-a']);
    });

    it('« Toutes » ramene a la room plateforme', async () => {
      prisma.user.findUnique.mockResolvedValue(SUPER);
      const socket = fakeSocket(sign('u-s'));
      await gateway.handleConnection(socket as any);
      await gateway.handleSelectCompany(socket as any, { companyId: 'societe-a' });
      await gateway.handleSelectCompany(socket as any, { companyId: null });
      expect([...socket.rooms]).toEqual(['platform']);
    });

    it('un CLIENT_ADMIN ne peut PAS changer de room par ce message', async () => {
      prisma.user.findUnique.mockResolvedValue(USER_A);
      const socket = fakeSocket(sign('u-a'));
      await gateway.handleConnection(socket as any);
      const res = await gateway.handleSelectCompany(socket as any, { companyId: 'societe-b' });
      expect(res).toEqual({ ok: false, reason: 'non applicable' });
      expect([...socket.rooms]).toEqual(['company:societe-a']);
    });
  });

  describe('revalidation du jeton (A) et balayage (B)', () => {
    it('prolonge la connexion sur presentation d un jeton neuf', async () => {
      prisma.user.findUnique.mockResolvedValue(USER_A);
      const socket = fakeSocket(sign('u-a'));
      await gateway.handleConnection(socket as any);
      const before = (socket.data.user as { tokenExpiresAt: number }).tokenExpiresAt;

      const res = await gateway.handleAuthRefresh(socket as any, { token: sign('u-a', '30m') });
      expect(res.ok).toBe(true);
      expect((socket.data.user as { tokenExpiresAt: number }).tokenExpiresAt).toBeGreaterThan(before);
      expect(socket.disconnect).not.toHaveBeenCalled();
    });

    it('refuse le jeton d un AUTRE compte sur une connexion deja ouverte', async () => {
      // Sinon un socket deja place dans la room de A pourrait etre repris.
      prisma.user.findUnique.mockResolvedValueOnce(USER_A).mockResolvedValueOnce(USER_B);
      const socket = fakeSocket(sign('u-a'));
      await gateway.handleConnection(socket as any);
      const res = await gateway.handleAuthRefresh(socket as any, { token: sign('u-b') });
      expect(res.ok).toBe(false);
      expect(socket.disconnect).toHaveBeenCalledWith(true);
    });

    it('change de room quand le compte a change de societe entre deux jetons', async () => {
      prisma.user.findUnique
        .mockResolvedValueOnce(USER_A)
        .mockResolvedValueOnce({ ...USER_A, companyId: 'societe-b' });
      const socket = fakeSocket(sign('u-a'));
      await gateway.handleConnection(socket as any);
      await gateway.handleAuthRefresh(socket as any, { token: sign('u-a') });
      expect([...socket.rooms]).toEqual(['company:societe-b']);
    });

    it('deconnecte a la revalidation si le compte a ete desactive', async () => {
      prisma.user.findUnique
        .mockResolvedValueOnce(USER_A)
        .mockResolvedValueOnce({ ...USER_A, isActive: false });
      const socket = fakeSocket(sign('u-a'));
      await gateway.handleConnection(socket as any);
      await gateway.handleAuthRefresh(socket as any, { token: sign('u-a') });
      expect(socket.disconnect).toHaveBeenCalledWith(true);
    });

    it('le balayage ferme un socket dont le jeton a expire', () => {
      const stale = fakeSocket();
      stale.data.user = { id: 'u-a', role: 'CLIENT_ADMIN', companyId: 'societe-a',
        // expire il y a deux minutes : au-dela des 30 s de marge.
        tokenExpiresAt: Date.now() - 120_000 };
      const fresh = fakeSocket();
      fresh.data.user = { id: 'u-b', role: 'CLIENT_ADMIN', companyId: 'societe-b',
        tokenExpiresAt: Date.now() + 600_000 };

      gateway.server = {
        to,
        sockets: { sockets: new Map([['1', stale], ['2', fresh]]) },
      } as any;
      gateway.sweepExpiredSockets();

      expect(stale.disconnect).toHaveBeenCalledWith(true);
      expect(fresh.disconnect).not.toHaveBeenCalled();
    });

    it('le balayage epargne un jeton tout juste expire (marge de 30 s)', () => {
      // Une coupure a la seconde pres couperait pendant que la requete de
      // rafraichissement est en vol.
      const justExpired = fakeSocket();
      justExpired.data.user = { id: 'u-a', role: 'CLIENT_ADMIN', companyId: 'societe-a',
        tokenExpiresAt: Date.now() - 5_000 };
      gateway.server = { to, sockets: { sockets: new Map([['1', justExpired]]) } } as any;
      gateway.sweepExpiredSockets();
      expect(justExpired.disconnect).not.toHaveBeenCalled();
    });
  });
});
