import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

/**
 * Filet de securite : AUCUN handler ne doit accepter un corps non valide.
 *
 * Ce test ne verifie pas un comportement, il verifie une PROPRIETE du code —
 * et c'est voulu. Le risque reel n'est pas que la validation existante soit
 * fausse : c'est qu'une route ajoutee dans six mois oublie son schema et
 * rouvre l'affectation de masse sans que personne ne le remarque. Une revue
 * humaine ne rattrape pas ca de facon fiable ; une assertion, si.
 */

const SRC = join(__dirname, '..');

const controllerFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return controllerFiles(full);
    return entry.endsWith('.controller.ts') ? [full] : [];
  });

describe('couverture de la validation', () => {
  const files = controllerFiles(SRC);

  it('trouve bien les controllers', () => {
    expect(files.length).toBeGreaterThanOrEqual(14);
  });

  it('aucun @Body() sans schema', () => {
    const offenders: string[] = [];
    for (const file of files) {
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          // `@Body()` nu. `@ValidatedBody(...)` est un decorateur different et
          // ne correspond pas.
          if (/@Body\(\s*\)/.test(line)) {
            offenders.push(`${file.replace(SRC, 'src')}:${i + 1}`);
          }
        });
    }
    expect(offenders).toEqual([]);
  });

  /**
   * AUCUNE route ne peut supprimer un ordre de reparation.
   *
   * Regle STRUCTURELLE et non conventionnelle : un ordre est la trace d'une
   * intervention. Le catalogue ne comporte aucune permission `ticket:delete`,
   * et les deux endpoints ont ete retires au lot RBAC v2 — jusque-la, la
   * regle ne tenait qu'au fait qu'aucun front ne les appelait.
   */
  it('aucune route ne peut supprimer un ordre de reparation', () => {
    const offenders: string[] = [];
    for (const file of files.filter((f) => /repair-orders|tickets/.test(f))) {
      if (/@Delete\(\s*['"`]:id['"`]\s*\)/.test(readFileSync(file, 'utf8'))) {
        offenders.push(file.replace(SRC, 'src'));
      }
    }
    expect(offenders).toEqual([]);
  });
});
