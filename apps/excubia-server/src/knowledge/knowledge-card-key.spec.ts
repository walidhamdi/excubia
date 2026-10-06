import { KnowledgeBaseHintProvider } from '../mqtt-gateway/knowledge-base-hint-provider';
import { KnowledgeBaseRecorder } from '../repair-orders/knowledge-base-recorder';
import { cardCandidatesWhere, pickCard } from './knowledge-card-key';

/** EXCUBIA-46 : une fiche = (société, code, type, marque) ; on compte les pannes, pas les lectures. */

const komax = { type: 'Sertisseuse', brand: 'KOMAX', companyId: 'c1' };
const schleuniger = {
  type: 'Sertisseuse',
  brand: 'SCHLEUNIGER',
  companyId: 'c1',
};

const card = (over: Record<string, unknown>) => ({
  id: 'k',
  errorCode: 'E42',
  companyId: 'c1',
  machineType: 'Sertisseuse',
  brand: 'KOMAX',
  solutions: ['Changer la lame'],
  occurrences: 3,
  ...over,
});

describe('pickCard', () => {
  it('préfère la fiche exacte (type + marque) à la générique', () => {
    const generic = card({ id: 'g', machineType: null, brand: '' });
    const exact = card({ id: 'x' });
    expect(pickCard([generic, exact], komax)?.id).toBe('x');
  });

  it("retombe sur la générique, jamais sur la fiche d'une autre marque", () => {
    const other = card({ id: 'o', brand: 'SCHLEUNIGER' });
    const generic = card({ id: 'g', machineType: '', brand: null });
    expect(pickCard([other, generic], komax)?.id).toBe('g');
    expect(pickCard([other], komax)).toBeUndefined();
  });

  it('borne la recherche à la société de la machine', () => {
    expect(cardCandidatesWhere('E42', 'c1', komax)).toMatchObject({
      errorCode: 'E42',
      companyId: 'c1',
    });
  });
});

describe('KnowledgeBaseHintProvider.fetchHint', () => {
  const setup = (rows: unknown[]) => {
    const prisma = {
      knowledgeBase: {
        findMany: jest.fn().mockResolvedValue(rows),
        update: jest.fn(),
      },
    };
    return { prisma, hints: new KnowledgeBaseHintProvider(prisma as any) };
  };

  it('renvoie la solution de la fiche de la machine sans toucher au compteur', async () => {
    const { prisma, hints } = setup([card({})]);
    await expect(hints.fetchHint('E42', komax)).resolves.toBe(
      ' | Solution connue: Changer la lame',
    );
    expect(prisma.knowledgeBase.update).not.toHaveBeenCalled();
    const [[query]] = prisma.knowledgeBase.findMany.mock.calls as [
      [{ where: Record<string, unknown> }],
    ];
    expect(query.where).toMatchObject({ companyId: 'c1' });
  });

  it("ne propose pas la fiche d'une autre marque au même code", async () => {
    const { hints } = setup([card({ brand: 'KOMAX' })]);
    await expect(hints.fetchHint('E42', schleuniger)).resolves.toBe('');
  });

  it('ne cherche rien sans code ni société', async () => {
    const { prisma, hints } = setup([card({})]);
    await expect(hints.fetchHint(undefined, komax)).resolves.toBe('');
    await expect(
      hints.fetchHint('E42', { type: 'x', brand: 'y' }),
    ).resolves.toBe('');
    expect(prisma.knowledgeBase.findMany).not.toHaveBeenCalled();
  });
});

describe('KnowledgeBaseRecorder.recordResolution', () => {
  const setup = (rows: unknown[]) => {
    const prisma = {
      knowledgeBase: {
        findMany: jest.fn().mockResolvedValue(rows),
        findFirst: jest.fn(),
        update: jest.fn(),
        create: jest.fn(),
      },
    };
    return { prisma, recorder: new KnowledgeBaseRecorder(prisma as any) };
  };

  it('incrémente la fiche de CETTE machine, une fois', async () => {
    const { prisma, recorder } = setup([card({ id: 'x' })]);
    await recorder.recordResolution({
      errorCode: 'E42',
      description: null,
      machine: komax,
    });
    expect(prisma.knowledgeBase.update).toHaveBeenCalledTimes(1);
    expect(prisma.knowledgeBase.update).toHaveBeenCalledWith({
      where: { id: 'x' },
      data: { occurrences: { increment: 1 } },
    });
    expect(prisma.knowledgeBase.create).not.toHaveBeenCalled();
  });

  it("crée une fiche propre à la machine plutôt que d'incrémenter celle d'une autre marque", async () => {
    const { prisma, recorder } = setup([card({ id: 'komax-card' })]);
    await recorder.recordResolution({
      errorCode: 'E42',
      description: 'Lame',
      machine: schleuniger,
    });
    expect(prisma.knowledgeBase.update).not.toHaveBeenCalled();
    const [[created]] = prisma.knowledgeBase.create.mock.calls as [
      [{ data: Record<string, unknown> }],
    ];
    expect(created.data).toMatchObject({
      errorCode: 'E42',
      machineType: 'Sertisseuse',
      brand: 'SCHLEUNIGER',
      companyId: 'c1',
      occurrences: 1,
    });
  });
});
