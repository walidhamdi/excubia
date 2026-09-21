import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { JetsonsController } from './jetsons/jetsons.controller';
import { SensorsController } from './sensors/sensors.controller';
import { ContractController } from './contract/contract.controller';
import { SimulationService } from './simulation/simulation.service';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule],
  controllers: [JetsonsController, SensorsController, ContractController],
  providers: [SimulationService],
})
export class AppModule {}
