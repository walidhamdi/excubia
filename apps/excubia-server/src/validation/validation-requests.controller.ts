import {
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import * as Joi from 'joi';
import {
  ValidationRequestsService,
  type AnswerInput,
} from './validation-requests.service';
import { RequirePermission } from '../rbac/permissions.guard';
import { ValidatedBody } from '../common/validation.pipe';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';

/**
 * AUCUNE CLE D'INSTANTANE ICI, ET C'EST LE POINT.
 *
 * Le pipe s'appuie sur le defaut Joi `unknown(false)` : une cle inconnue est
 * REFUSEE, pas retiree en silence. `machineRegime`, `detectedEventType`,
 * `policyVersion`, `windowStart`… ne peuvent donc pas arriver d'un client. Le
 * service ecrit ensuite par liste blanche, et le declencheur en base refuse la
 * modification. Trois couches, chacune bouchant un trou des deux autres.
 */
const answerSchema = Joi.object({
  label: Joi.string()
    .valid('REAL_FAULT', 'FALSE_ALARM', 'PLANNED_MAINTENANCE')
    .optional(),
  faultType: Joi.string()
    .valid('BearingWear', 'OverCurrent', 'SensorFailure', 'PacketLoss')
    .optional(),
  // Conserve : vocabulaire STOP_REASON, et repli du mobile actuel sur
  // FAULT_REAL (REAL / FALSE_ALARM). N'est plus `required` — `label` peut le
  // remplacer — mais l'un des deux doit etre la.
  answer: Joi.string().trim().max(32).optional(),
  comment: Joi.string().trim().max(500).allow('', null).optional(),
}).or('label', 'answer');

@Controller('validation-requests')
export class ValidationRequestsController {
  constructor(private readonly requests: ValidationRequestsService) {}

  /**
   * LA FILE DU TECHNICIEN — la route que l'application mobile appelle à chaque
   * ouverture.
   *
   * C'est elle qui rend vraie la promesse « la demande est déjà là » : le push
   * a pu se perdre et le socket être fermé, la question est encore ici. Le
   * temps réel ne fait qu'éviter l'attente ; cette route fait foi.
   *
   * Doublement bornée — société ET assignation — dans le service.
   */
  @RequirePermission('validation:read')
  @Get()
  queue(
    @CurrentUser() user: AuthUser,
    @Query('assignedToMe') assignedToMe?: string,
    @Query('pending') pending?: string,
    @Query('companyId') companyId?: string,
  ) {
    // Le mobile appelle `?assignedToMe&pending`. Sans `assignedToMe`, c'est la
    // vue société du dashboard — et elle exige une permission plus large :
    // voir les questions posées aux autres n'est pas la même chose que voir
    // les siennes.
    if (assignedToMe !== undefined) {
      return this.requests.myQueue(user, { pending: pending !== 'false' });
    }
    // Le commentaire ci-dessus l'annoncait, le code ne le faisait pas : la vue
    // societe n'exigeait que `validation:read`, que TOUT role possede — un
    // technicien listait les questions posees a tous (EXCUBIA-38).
    if (!user.permissions?.includes('validation:read-all')) {
      throw new ForbiddenException('Permission requise : validation:read-all');
    }
    return this.requests.findAllForCompany(user, companyId);
  }

  /**
   * Répondre. Retire la demande de la file de TOUS ses destinataires : deux
   * techniciens assignés à la même machine ont vu le même fait.
   */
  @RequirePermission('validation:answer')
  @Post(':id/answer')
  answer(
    @Param('id') id: string,
    @ValidatedBody(answerSchema) body: AnswerInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.requests.answer(id, body, user);
  }
}
