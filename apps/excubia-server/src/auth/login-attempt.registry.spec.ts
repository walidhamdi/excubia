import {
  LOCKOUT_STEPS_MS,
  LOCKOUT_THRESHOLD,
  LoginAttemptRegistry,
} from './login-attempt.registry';

describe('LoginAttemptRegistry', () => {
  let registry: LoginAttemptRegistry;
  const t0 = 1_700_000_000_000;

  beforeEach(() => {
    registry = new LoginAttemptRegistry();
  });

  it('laisse passer les 4 premiers echecs, verrouille au 5e', () => {
    for (let i = 1; i < LOCKOUT_THRESHOLD; i++) {
      expect(registry.fail('a@x.fr', '10.0.0.1', t0)).toBe(false);
      expect(registry.check('a@x.fr', '10.0.0.1', t0).locked).toBe(false);
    }
    expect(registry.fail('a@x.fr', '10.0.0.1', t0)).toBe(true);
    expect(registry.check('a@x.fr', '10.0.0.1', t0)).toEqual({
      locked: true,
      retryAfterSec: 30,
    });
  });

  it('allonge le verrou a chaque echec supplementaire, puis plafonne', () => {
    const observed: number[] = [];
    for (let i = 0; i < LOCKOUT_THRESHOLD + 4; i++) {
      registry.fail('a@x.fr', undefined, t0);
      observed.push(registry.check('a@x.fr', undefined, t0).retryAfterSec);
    }
    // 4 premiers echecs : aucun verrou. Puis 30 s, 2 min, 15 min, et 15 min
    // ensuite — le dernier palier se repete au lieu de croitre sans fin.
    expect(observed).toEqual([0, 0, 0, 0, 30, 120, 900, 900, 900]);
    expect(LOCKOUT_STEPS_MS).toHaveLength(3);
  });

  it('libere le compte une fois le delai ecoule', () => {
    for (let i = 0; i < LOCKOUT_THRESHOLD; i++) registry.fail('a@x.fr', undefined, t0);
    expect(registry.check('a@x.fr', undefined, t0 + 29_000).locked).toBe(true);
    expect(registry.check('a@x.fr', undefined, t0 + 31_000).locked).toBe(false);
  });

  it('verrouille par IP meme quand chaque tentative vise un compte different', () => {
    // Pulverisation : un seul essai par compte, donc aucun compteur par compte
    // n'atteint jamais le seuil. Seule la dimension IP l'arrete.
    for (let i = 0; i < LOCKOUT_THRESHOLD; i++) {
      registry.fail(`victime${i}@x.fr`, '10.0.0.9', t0);
    }
    expect(registry.check('victime0@x.fr', undefined, t0).locked).toBe(false);
    expect(registry.check('jamais-vu@x.fr', '10.0.0.9', t0).locked).toBe(true);
  });

  it('un succes efface le compteur du compte mais PAS celui de l IP', () => {
    // Sinon un attaquant disposant d'un compte valide s'en servirait de remise
    // a zero entre deux salves contre les autres comptes.
    for (let i = 0; i < LOCKOUT_THRESHOLD; i++) registry.fail(`v${i}@x.fr`, '10.0.0.9', t0);
    registry.succeed('sien@x.fr');
    expect(registry.check('sien@x.fr', '10.0.0.9', t0).locked).toBe(true);
  });

  it('repart de zero quand les echecs sont trop espaces', () => {
    for (let i = 0; i < LOCKOUT_THRESHOLD - 1; i++) registry.fail('a@x.fr', undefined, t0);
    // 20 minutes plus tard : serie interrompue, l'echec suivant est le premier.
    expect(registry.fail('a@x.fr', undefined, t0 + 1_200_000)).toBe(false);
    expect(registry.check('a@x.fr', undefined, t0 + 1_200_000).locked).toBe(false);
  });

  it('ignore la casse de l email', () => {
    for (let i = 0; i < LOCKOUT_THRESHOLD; i++) registry.fail('Admin@X.FR', undefined, t0);
    expect(registry.check('admin@x.fr', undefined, t0).locked).toBe(true);
  });

  it('retient le verrou le plus long des deux dimensions', () => {
    for (let i = 0; i < LOCKOUT_THRESHOLD + 2; i++) registry.fail('a@x.fr', undefined, t0);
    for (let i = 0; i < LOCKOUT_THRESHOLD; i++) registry.fail('b@x.fr', '10.0.0.1', t0);
    // compte a@x.fr : 15 min ; IP 10.0.0.1 : 30 s. Le plus contraignant gagne.
    expect(registry.check('a@x.fr', '10.0.0.1', t0).retryAfterSec).toBe(900);
  });
});
