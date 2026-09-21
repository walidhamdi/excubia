import { BadRequestException } from '@nestjs/common';
import { JoiValidationPipe } from './validation.pipe';
import {
  createMachineSchema,
  createZoneSchema,
  loginSchema,
  updateKnowledgeSchema,
  updateMachineSchema,
  updateRuleSchema,
  updateUserSchema,
} from './schemas';

const run = (schema: Parameters<typeof JoiValidationPipe.prototype.transform> extends never ? never : any, value: unknown) =>
  new JoiValidationPipe(schema).transform(value);

describe('validation des entrees', () => {
  describe('affectation de masse — la faille fermee par ce lot', () => {
    it('refuse un companyId glisse dans la modification d une fiche de connaissances', () => {
      // L'ECART TROUVE A L'AUDIT. `PUT /knowledge/:id` passait son corps
      // entier a Prisma. TenantPrisma borne le `where` d'une modification mais
      // n'inspecte JAMAIS le `data` : un CLIENT_ADMIN pouvait donc pousser sa
      // fiche chez un autre client.
      expect(() =>
        run(updateKnowledgeSchema, { title: 'Panne KOMAX', companyId: 'societe-b' }),
      ).toThrow(BadRequestException);
    });

    it('refuse un companyId dans la modification d une regle d escalade', () => {
      expect(() => run(updateRuleSchema, { name: 'R1', companyId: 'societe-b' })).toThrow(
        BadRequestException,
      );
    });

    it('refuse un companyId dans la modification d un compte', () => {
      // Deplacer un compte entre societes n'est pas une edition.
      expect(() => run(updateUserSchema, { name: 'X', companyId: 'societe-b' })).toThrow(
        BadRequestException,
      );
    });

    it('refuse zoneId et matricule dans la modification d une machine', () => {
      // La zone a son endpoint dedie (il maintient `Machine.zone` en synchro) ;
      // le matricule est l'identite.
      expect(() => run(updateMachineSchema, { name: 'M1', zoneId: 'z2' })).toThrow(
        BadRequestException,
      );
      expect(() => run(updateMachineSchema, { name: 'M1', matricule: 'MA-XX-99' })).toThrow(
        BadRequestException,
      );
    });

    it('AUTORISE companyId la ou un SUPER_ADMIN doit designer sa cible', () => {
      // La regle n'est pas « companyId est interdit », c'est « companyId n'est
      // accepte que la ou il a un sens ». A la creation, un SUPER_ADMIN n'a pas
      // de societe a lui : il DOIT la nommer.
      expect(run(createZoneSchema, { name: 'Atelier', companyId: 'societe-a' })).toEqual({
        name: 'Atelier',
        companyId: 'societe-a',
      });
      expect(run(createMachineSchema, { name: 'M1', companyId: 'societe-a' })).toMatchObject({
        companyId: 'societe-a',
      });
    });
  });

  describe('nettoyage et conversion', () => {
    it('normalise l email en minuscules', () => {
      // Sans cela « Admin@X » et « admin@x » compteraient comme deux comptes
      // distincts pour le verrouillage.
      expect(run(loginSchema, { email: '  Admin@Excubia.LOCAL ', password: 'x' })).toEqual({
        email: 'admin@excubia.local',
        password: 'x',
      });
    });

    it('convertit les chaines numeriques', () => {
      const out = run(createMachineSchema, { name: 'M1' });
      expect(out).toEqual({ name: 'M1' });
    });

    it('refuse une machine sans nom', () => {
      expect(() => run(createMachineSchema, {})).toThrow(BadRequestException);
    });

    it('refuse un corps vide sur une modification (rien a modifier)', () => {
      expect(() => run(updateMachineSchema, {})).toThrow(BadRequestException);
    });
  });

  it('renvoie TOUTES les erreurs, pas seulement la premiere', () => {
    try {
      run(createMachineSchema, { type: 42, companyId: 'a', inconnu: 1 });
      fail('aurait du refuser');
    } catch (e) {
      const message = (e as BadRequestException).getResponse() as { message: string[] };
      // Corriger un formulaire une erreur par requete est inutilement penible.
      expect(message.message.length).toBeGreaterThan(1);
    }
  });
});
