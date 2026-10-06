import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  Headers,
  Ip,
} from '@nestjs/common';
import { MachinesService } from './machines.service';
import { MachineEnrollmentService, type EnrollDeviceDto } from './machine-enrollment.service';
import { Public } from '../auth/public.decorator';
import { Throttle } from '@nestjs/throttler';
import { ENROLL_THROTTLE } from './enroll-throttle';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';
import { ValidatedBody } from '../common/validation.pipe';
import { analyticsQuerySchema, createMachineSchema, enrollSchema, learningModeSchema, plannedStopSchema, setZoneSchema, sleepSchema, updateMachineSchema, wakeExtendSchema, wakeSchema } from '../common/schemas';
import { RequirePermission } from '../rbac/permissions.guard';

@Controller('machines')
export class MachinesController {
  constructor(
    private readonly machinesService: MachinesService,
    private readonly enrollmentService: MachineEnrollmentService,
  ) {}

  /** `companyId` is the SUPER_ADMIN company selector; ignored for other roles. */
  @RequirePermission('machine:read')
  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query('companyId') companyId?: string) {
    return this.machinesService.findAll(user, companyId);
  }

  @RequirePermission('machine:read')
  @Get('heartbeats')
  getAllHeartbeats(@CurrentUser() user: AuthUser, @Query('companyId') companyId?: string) {
    return this.machinesService.getAllHeartbeats(user, companyId);
  }

  @RequirePermission('machine:read')
  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.machinesService.findOne(id, user);
  }

  @RequirePermission('machine:read')
  @Get(':id/heartbeat')
  getHeartbeat(@Param('id') id: string) {
    return this.machinesService.getHeartbeat(id);
  }

  /**
   * Declares a machine and returns its generated `matricule` — the identifier
   * to flash onto the Jetson, which then binds itself via POST /machines/register.
   *
   * `companyId` in the body is honoured for SUPER_ADMIN only; a CLIENT_ADMIN's
   * machine always lands in its own company whatever the body says.
   */
  @RequirePermission('machine:create')
  @Post()
  create(
    @ValidatedBody(createMachineSchema)
    data: {
      name: string;
      type?: string;
      brand?: string;
      line?: string;
      zoneId?: string | null;
      companyId?: string;
    },
    @CurrentUser() user: AuthUser,
  ) {
    return this.machinesService.create(data, user);
  }
  @RequirePermission('machine:update')
  @Put(':id')
  update(@Param('id') id: string, @ValidatedBody(updateMachineSchema) data: any) {
    return this.machinesService.update(id, data);
  }
  @RequirePermission('machine:delete')
  @Delete(':id')
  delete(@Param('id') id: string) {
    return this.machinesService.delete(id);
  }

  /**
   * Enrolement d'un BOITIER dans la flotte — plus la creation d'une machine.
   *
   * Conserve sous `/machines/register` : c'est l'URL que les Jetson deja
   * deployes appellent, et ce lot ne doit pas exiger de les modifier. La route
   * `POST /jetsons/enroll` en est l'alias canonique.
   *
   * @Public() au sens du JWT uniquement : le boitier n'a pas de session, il est
   * authentifie par le secret plateforme `x-enrollment-secret`.
   */
  @Throttle(ENROLL_THROTTLE)
  @Public()
  @Post('register')
  register(
    @ValidatedBody(enrollSchema) data: EnrollDeviceDto & { enrollmentSecret?: string; companyToken?: string },
    @Headers('x-enrollment-secret') headerSecret?: string,
    @Headers('x-company-token') headerCompanyToken?: string,
    @Ip() sourceIp?: string,
  ) {
    return this.enrollmentService.enroll(
      headerSecret || data?.enrollmentSecret,
      data,
      headerCompanyToken || data?.companyToken || undefined,
      sourceIp,
    );
  }

  // ---- Affectation zone / techniciens (CLIENT_ADMIN) ----------------------
  @RequirePermission('machine:bind-zone')
  @Put(':id/zone')
  setZone(
    @Param('id') id: string,
    @ValidatedBody(setZoneSchema) data: { zoneId: string | null },
    @CurrentUser() user: AuthUser,
  ) {
    return this.machinesService.setZone(id, data?.zoneId ?? null, user);
  }

  @RequirePermission('machine:read')
  @Get(':id/technicians')
  listTechnicians(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.machinesService.listTechnicians(id, user);
  }
  @RequirePermission('machine:assign-technician')
  @Post(':id/technicians/:userId')
  assignTechnician(
    @Param('id') id: string,
    @Param('userId') userId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.machinesService.assignTechnician(id, userId, user);
  }
  @RequirePermission('machine:assign-technician')
  @Delete(':id/technicians/:userId')
  unassignTechnician(
    @Param('id') id: string,
    @Param('userId') userId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.machinesService.unassignTechnician(id, userId, user);
  }
  @RequirePermission('learning:manage')
  @Post(':id/learning-mode')
  setLearningMode(@Param('id') id: string, @ValidatedBody(learningModeSchema) data: { mode: 'SHADOW' | 'VALIDATION' | 'ACTIVE'; durationDays?: number }) {
    return this.machinesService.setLearningMode(id, data.mode, data.durationDays);
  }

  @RequirePermission('machine:sleep')
  @Post(':id/sleep')
  setSleepMode(
    @Param('id') id: string,
    @ValidatedBody(sleepSchema) data: {
      sleep: boolean;
      reason?: string;
      durationMinutes?: number;
      autoWake?: boolean;
      source?: 'ADMIN_DASHBOARD' | 'TECH_JETSON' | 'TECH_MOBILE';
      userId?: string;
    },
  ) {
    return this.machinesService.setSleepMode(
      id,
      data.sleep,
      data.reason,
      data.durationMinutes,
      data.autoWake,
      data.source,
      data.userId,
    );
  }

  @RequirePermission('machine:sleep')
  @Post(':id/wake')
  wake(
    @Param('id') id: string,
    @ValidatedBody(wakeSchema) data: {
      method: 'ADMIN_DASHBOARD' | 'TECH_JETSON' | 'TECH_MOBILE';
      userId?: string;
    },
  ) {
    return this.machinesService.wake(id, data.method, data.userId);
  }

  @RequirePermission('machine:sleep')
  @Post(':id/wake-extend')
  wakeExtend(
    @Param('id') id: string,
    @ValidatedBody(wakeExtendSchema) data: { additionalMinutes: number; userId?: string },
  ) {
    return this.machinesService.wakeExtend(id, data.additionalMinutes, data.userId);
  }

  @RequirePermission('machine:read')
  @Get(':id/sleep-history')
  getSleepHistory(@Param('id') id: string) {
    return this.machinesService.getSleepHistory(id);
  }

  @RequirePermission('machine:read')
  @Get(':id/learning-status')
  getLearningStatus(@Param('id') id: string) {
    return this.machinesService.getLearningStatus(id);
  }

  /**
   * Timeline de la machine : evenements du plus recent au plus ancien.
   *
   * Pagine par `skip`/`take` plutot que par curseur : la timeline se consulte
   * par pages successives dans l'UI, pas en flux infini, et le total permet
   * d'afficher un compteur.
   */
  @RequirePermission('machine:read')
  @Get(':id/timeline')
  timeline(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Query('skip') skip?: string,
    @Query('take') take?: string,
  ) {
    return this.machinesService.timeline(id, user, Number(skip) || 0, Number(take) || 25);
  }

  /** Arrets planifies de CETTE machine. */
  /**
   * Historique des PANNES — distinct de `/timeline`, qui liste les releves.
   *
   * `ticket:read` et non `machine:read` : ce sont des ordres de reparation
   * qu'on expose, avec leurs rapports et leurs enregistrements. Le droit doit
   * suivre la donnee, pas l'URL.
   */
  @RequirePermission('ticket:read')
  @Get(':id/fault-history')
  faultHistory(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Query('take') take?: string,
  ) {
    return this.machinesService.faultHistory(id, user, Number.parseInt(take ?? '20', 10) || 20);
  }

  @RequirePermission('plannedstop:read')
  @Get(':id/planned-stops')
  plannedStops(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.machinesService.plannedStops(id, user);
  }
  @RequirePermission('plannedstop:create')
  @Post(':id/planned-stops')
  createPlannedStop(
    @Param('id') id: string,
    @ValidatedBody(plannedStopSchema) data: { type: string; description?: string; startAt: string; endAt: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.machinesService.createPlannedStop(id, data, user);
  }
  @RequirePermission('plannedstop:delete')
  @Delete(':id/planned-stops/:stopId')
  deletePlannedStop(@Param('stopId') stopId: string) {
    return this.machinesService.deletePlannedStop(stopId);
  }

  /**
   * Analytics conversationnelle.
   *
   * STUB assume : aucun moteur (LLM/RAG) n'est branche. La reponse porte
   * `answered: false` et l'UI doit l'afficher telle quelle — produire une
   * reponse plausible serait pire que ne rien repondre.
   *
   * TODO(lot analytics) : brancher le moteur reel.
   */
  @RequirePermission('analytics:read')
  @Post(':id/analytics/query')
  analyticsQuery(
    @Param('id') id: string,
    @ValidatedBody(analyticsQuerySchema) data: { question: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.machinesService.analyticsQuery(id, data?.question ?? '', user);
  }
}
