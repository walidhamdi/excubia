import { Controller, Post, Param } from '@nestjs/common';
import { MqttGatewayService } from './mqtt-gateway.service';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';
import { RequirePermission } from '../rbac/permissions.guard';

/**
 * Reset manuel de l'etat d'erreur d'une machine (« Reinitialiser / Acquitter »).
 *
 * Vit dans le module MQTT car c'est lui qui detient l'etat d'episode
 * (FaultEpisodeRegistry) et la projection temps reel. CONDITION-DRIVEN : ne
 * lance aucune minuterie ; efface l'etat affiche, et l'etat continue de suivre
 * les lectures recues.
 */
@Controller('machines')
export class MachineResetController {
  constructor(private readonly gateway: MqttGatewayService) {}
  @RequirePermission('machine:reset')
  @Post(':id/reset')
  reset(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.gateway.resetMachineState(id, user);
  }
}
