import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import {
  UNMANAGED_DB_OBJECTS,
  createsObject,
  dropsObject,
  type UnmanagedDbObject,
} from './unmanaged-db-objects';

/**
 * Garde-fou EXCUBIA-48 : aucune migration ne doit supprimer un objet que
 * Prisma ne sait pas exprimer. Voir `unmanaged-db-objects.ts`.
 */
const MIGRATIONS_DIR = join(__dirname, '..', '..', 'prisma', 'migrations');

const migrations = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
  .filter(
    (d) =>
      d.isDirectory() &&
      existsSync(join(MIGRATIONS_DIR, d.name, 'migration.sql')),
  )
  .map((d) => ({
    name: d.name,
    sql: readFileSync(join(MIGRATIONS_DIR, d.name, 'migration.sql'), 'utf8'),
  }));

describe('objets de base hors schema.prisma (garde-fou des migrations)', () => {
  it('trouve les migrations', () => {
    expect(migrations.length).toBeGreaterThan(0);
  });

  describe.each(UNMANAGED_DB_OBJECTS.map((o) => [o.name, o] as const))(
    '%s',
    (_name, obj) => {
      it(`est créé par ${obj.createdIn}`, () => {
        const origin = migrations.find((m) => m.name === obj.createdIn);
        expect(origin).toBeDefined();
        expect(createsObject(origin!.sql, obj)).toBe(true);
      });

      it("n'est supprimé par aucune migration", () => {
        const offenders = migrations
          .filter((m) => dropsObject(m.sql, obj))
          .map((m) => m.name);
        // Si ce test casse : une migration générée supprime un objet que Prisma
        // ne voit pas. Retirer ce DROP de la migration ; si la suppression est
        // VOULUE, ajouter `-- unmanaged-drop-ok: <nom>` et sortir l'objet de la
        // liste.
        expect(offenders).toEqual([]);
      });
    },
  );
});

describe('détection des DROP (le garde-fou lui-même)', () => {
  const index: UnmanagedDbObject = {
    name: 'MachineStateSpan_open_key',
    kind: 'INDEX',
    createdIn: 'x',
    why: 'test',
  };
  const check: UnmanagedDbObject = {
    name: 'MachineStateSpan_interval_chk',
    kind: 'CONSTRAINT',
    createdIn: 'x',
    why: 'test',
  };

  it.each([
    '-- DropIndex\nDROP INDEX "MachineStateSpan_open_key";',
    'DROP INDEX IF EXISTS "MachineStateSpan_open_key";',
    'DROP INDEX CONCURRENTLY "public"."MachineStateSpan_open_key";',
    'drop index MachineStateSpan_open_key;',
  ])('repère un DROP INDEX : %s', (sql) => {
    expect(dropsObject(sql, index)).toBe(true);
  });

  it('repère un DROP CONSTRAINT', () => {
    expect(
      dropsObject(
        'ALTER TABLE "MachineStateSpan" DROP CONSTRAINT "MachineStateSpan_interval_chk";',
        check,
      ),
    ).toBe(true);
  });

  it('ignore les commentaires, les noms voisins et les suppressions autorisées', () => {
    expect(
      dropsObject(
        '-- il faudra peut-etre DROP INDEX "MachineStateSpan_open_key"',
        index,
      ),
    ).toBe(false);
    expect(
      dropsObject('DROP INDEX "MachineStateSpan_open_key_old";', index),
    ).toBe(false);
    expect(
      dropsObject(
        '-- unmanaged-drop-ok: MachineStateSpan_open_key\nDROP INDEX "MachineStateSpan_open_key";',
        index,
      ),
    ).toBe(false);
  });

  it('repère la création, pas une simple mention', () => {
    expect(
      createsObject(
        'CREATE UNIQUE INDEX "MachineStateSpan_open_key"\n  ON "X" ("a") WHERE "b" IS NULL;',
        index,
      ),
    ).toBe(true);
    expect(
      createsObject(
        '-- CREATE UNIQUE INDEX "MachineStateSpan_open_key" (',
        index,
      ),
    ).toBe(false);
  });
});
