import { Controller, Get } from '@nestjs/common';
import { SENSOR_THRESHOLDS, SENSOR_BAND_SPEC } from './sensor-thresholds';

/**
 * Expose les seuils/bandes au front (indicateur non-technique + légende).
 *
 * Source unique côté simulateur : `sensor-thresholds.ts`. Le web ne code AUCUN
 * seuil en dur — il lit cet endpoint, exactement comme il lit déjà
 * `GET /jetsons/defaults`.
 */
@Controller('contract')
export class ContractController {
  @Get('thresholds')
  thresholds() {
    return { thresholds: SENSOR_THRESHOLDS, sensors: SENSOR_BAND_SPEC };
  }
}
