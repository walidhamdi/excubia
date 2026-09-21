import { Controller, Get } from '@nestjs/common';
import skillsCatalog from './skills.json';
import { NoPermissionRequired } from '../rbac/permissions.guard';

/**
 * Referentiel de competences propose a la saisie.
 *
 * Servi depuis un fichier VERSIONNE plutot qu'une table : editer la liste ne
 * demande alors aucune migration, et l'historique git dit qui a ajoute quoi.
 * C'est une SUGGESTION — `User.skills` accepte des valeurs libres, un
 * technicien peut porter une competence absente du catalogue.
 *
 * Lecture ouverte a tout compte authentifie : la liste ne contient aucune
 * donnee client.
 */
@Controller('skills')
export class SkillsController {
  @NoPermissionRequired("referentiel versionne, aucune donnee client")
  @Get()
  list(): { skills: string[] } {
    return { skills: skillsCatalog.skills };
  }
}
