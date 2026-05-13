import { AuthModule } from './auth/auth.module';
import { ScheduleModule } from '@nestjs/schedule';
import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { MachinesModule } from './machines/machines.module';
import { EventsModule } from './events/events.module';
import { TicketsModule } from './tickets/tickets.module';
import { EscalationModule } from './escalation/escalation.module';
import { NotificationsModule } from './notifications/notifications.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { PrismaModule } from './prisma/prisma.module';
import { MqttGatewayModule } from './mqtt-gateway/mqtt-gateway.module';
import { UsersModule } from './users/users.module';
import { KnowledgeModule } from './knowledge/knowledge.module';
import { UploadModule } from './upload/upload.module';
import { WakeModule } from './wake/wake.module';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    PrismaModule,
    MachinesModule,
    EventsModule,
    TicketsModule,
    EscalationModule,
    NotificationsModule,
    AnalyticsModule,
    MqttGatewayModule,
    UsersModule,
    KnowledgeModule,
    AuthModule,
    UploadModule,
    WakeModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}