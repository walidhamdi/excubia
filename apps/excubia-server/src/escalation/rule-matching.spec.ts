import { matchRule, type RuleWithLevels } from './rule-matching';

/**
 * La precedence de `matchRule` doit etre EXACTEMENT celle des huit
 * `findFirst` qu'elle remplace. Chaque cas ci-dessous oppose un palier au
 * suivant : si l'ordre bougeait, c'est la mauvaise equipe qui serait appelee.
 */
let seq = 0;
const rule = (over: Partial<RuleWithLevels>): RuleWithLevels => ({
  id: `r${++seq}`,
  companyId: 'c1',
  name: `regle ${seq}`,
  machineId: null,
  zone: null,
  machineType: null,
  brand: null,
  priority: null,
  isDefault: false,
  isActive: true,
  createdAt: new Date(2026, 0, seq),
  levels: [],
  ...over,
});

const MACHINE = { id: 'm1', zone: 'Zone A', brand: 'KOMAX', type: 'CUT' };
const pick = (rules: RuleWithLevels[], priority = 'HIGH') =>
  matchRule(rules, MACHINE, priority)?.name ?? null;

describe('matchRule — precedence', () => {
  const byMachine = rule({ name: 'machine', machineId: 'm1' });
  const zoneBrandType = rule({
    name: 'zone+marque+type',
    zone: 'Zone A',
    brand: 'KOMAX',
    machineType: 'CUT',
  });
  const zoneBrand = rule({
    name: 'zone+marque',
    zone: 'Zone A',
    brand: 'KOMAX',
  });
  const zoneType = rule({
    name: 'zone+type',
    zone: 'Zone A',
    machineType: 'CUT',
  });
  const zoneOnly = rule({ name: 'zone', zone: 'Zone A' });
  const brandOnly = rule({ name: 'marque', brand: 'KOMAX' });
  const byPriority = rule({ name: 'priorite', priority: 'HIGH' });
  const fallback = rule({ name: 'defaut', isDefault: true });
  const ladder = [
    fallback,
    byPriority,
    brandOnly,
    zoneOnly,
    zoneType,
    zoneBrand,
    zoneBrandType,
    byMachine,
  ];

  it.each([
    ['machine', 0],
    ['zone+marque+type', 1],
    ['zone+marque', 2],
    ['zone+type', 3],
    ['zone', 4],
    ['marque', 5],
    ['priorite', 6],
    ['defaut', 7],
  ])('palier %s gagne sur tous les suivants', (expected, dropped) => {
    // On retire les paliers plus specifiques que celui teste.
    const order = [
      'machine',
      'zone+marque+type',
      'zone+marque',
      'zone+type',
      'zone',
      'marque',
      'priorite',
      'defaut',
    ];
    const kept = ladder.filter((r) => order.indexOf(r.name) >= dropped);
    expect(pick(kept)).toBe(expected);
  });

  it('aucune regle : null', () => {
    expect(pick([])).toBeNull();
  });
});

describe('matchRule — ce que chaque palier contraint', () => {
  it('une regle d une AUTRE machine ne matche jamais, meme par defaut', () => {
    expect(pick([rule({ machineId: 'm2', isDefault: true })])).toBeNull();
  });

  it('zone+marque exige un type NUL : une regle typee autrement ne passe pas', () => {
    expect(
      pick([
        rule({
          name: 'x',
          zone: 'Zone A',
          brand: 'KOMAX',
          machineType: 'PRESS',
        }),
      ]),
    ).toBeNull();
  });

  it('marque seule ne contraint PAS le type (comme le findFirst)', () => {
    expect(
      pick([
        rule({ name: 'marque typee', brand: 'KOMAX', machineType: 'PRESS' }),
      ]),
    ).toBe('marque typee');
  });

  it('marque seule exige une zone NULLE', () => {
    expect(pick([rule({ brand: 'KOMAX', zone: 'Zone B' })])).toBeNull();
  });

  it('priorite : seulement celle de l ordre', () => {
    const r = rule({ name: 'critique', priority: 'CRITICAL' });
    expect(pick([r], 'HIGH')).toBeNull();
    expect(pick([r], 'CRITICAL')).toBe('critique');
  });

  it('egalite STRICTE : la casse compte, comme en SQL', () => {
    expect(pick([rule({ zone: 'zone a' })])).toBeNull();
  });

  it('a palier egal, la plus ANCIENNE gagne (ordre de chargement)', () => {
    const older = rule({ name: 'ancienne', zone: 'Zone A' });
    const newer = rule({ name: 'recente', zone: 'Zone A' });
    expect(pick([older, newer])).toBe('ancienne');
  });
});
