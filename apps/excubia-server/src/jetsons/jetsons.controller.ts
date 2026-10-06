import { Body, Controller, Delete, Get, Headers, Ip, Param, Patch, Post, Query } from '@nestjs/common';
import { JetsonsService } from './jetsons.service';
import { MachineEnrollmentService, type EnrollDeviceDto } from '../machines/machine-enrollment.service';
import { Public } from '../auth/public.decorator';
import { Throttle } from '@nestjs/throttler';
import { CLAIM_THROTTLE, ENROLL_THROTTLE } from '../machines/enroll-throttle';
import type { JetsonCommand } from './jetson-command';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';
import { ValidatedBody } from '../common/validation.pipe';
import { adoptJetsonSchema, adoptNearbySchema, allocateJetsonSchema, bindJetsonSchema, claimJetsonSchema, createJetsonSchema, enrollSchema, jetsonCommandSchema, updateJetsonSchema } from '../common/schemas';
import { RequirePermission } from '../rbac/permissions.guard';

@Controller('jetsons')
export class JetsonsController {
  constructor(
    private readonly jetsons: JetsonsService,
    private readonly enrollment: MachineEnrollmentService,
  ) {}

  /**
   * Enrolement canonique d'un boitier. `POST /machines/register` en reste
   * l'alias historique, appele par les Jetson deja deployes.
   */
  @Throttle(ENROLL_THROTTLE)
  @Public()
  @Post('enroll')
  enroll(
    @ValidatedBody(enrollSchema) data: EnrollDeviceDto & { enrollmentSecret?: string; companyToken?: string },
    @Headers('x-enrollment-secret') headerSecret?: string,
    @Headers('x-company-token') headerCompanyToken?: string,
    @Ip() sourceIp?: string,
  ) {
    return this.enrollment.enroll(
      headerSecret || data?.enrollmentSecret,
      data,
      headerCompanyToken || data?.companyToken || undefined,
      sourceIp,
    );
  }

  /** Inventaire scope : sa societe pour un CLIENT_ADMIN, toute la flotte sinon. */
  @RequirePermission('jetson:read')
  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query('companyId') companyId?: string) {
    return this.jetsons.findAll(user, companyId);
  }

  /**
   * Boitiers vus sur le reseau mais PAS ENCORE configures.
   *
   * Reserve au SUPER_ADMIN : un boitier non configure n'appartient a aucune
   * societe, il n'y a donc personne d'autre a qui le montrer.
   */
  @RequirePermission('jetson:read-detected')
  @Get('detected')
  findDetected() {
    return this.jetsons.listDetected();
  }

  /**
   * Detectes visibles par un admin d'usine : ceux de SON reseau seulement
   * (voir `same-network.ts`). Meme permission que la reclamation par code —
   * c'est le meme geste, prouve par le reseau au lieu du code affiche.
   */
  @RequirePermission('jetson:bind-machine')
  @Get('detected/nearby')
  findNearbyDetected(@CurrentUser() user: AuthUser, @Ip() requestIp: string) {
    return this.jetsons.listNearbyDetected(user, requestIp);
  }

  /** Adopte un detecte de son reseau dans SA societe. */
  @RequirePermission('jetson:bind-machine')
  @Post('detected/:matricule/adopt')
  adoptNearby(
    @Param('matricule') matricule: string,
    @ValidatedBody(adoptNearbySchema) data: { label?: string },
    @CurrentUser() user: AuthUser,
    @Ip() requestIp: string,
  ) {
    return this.jetsons.adoptNearby(matricule, data?.label, user, requestIp);
  }

  /**
   * Adopte un boitier detecte : c'est ce geste qui le persiste.
   * `companyId` optionnel — on peut reconnaitre l'appareil avant de decider
   * de quelle usine il releve.
   */
  @RequirePermission('jetson:adopt')
  @Post('adopt')
  adopt(@ValidatedBody(adoptJetsonSchema) data: { matricule: string; label?: string; companyId?: string | null }) {
    return this.jetsons.adopt(data?.matricule, data ?? {});
  }

  /**
   * Reclame un boitier detecte par son code d'appairage et le lie a la
   * machine, en un geste. Ouvert a l'admin d'usine : le code, affiche par
   * l'appareil, prouve qu'il l'a sous la main. Plafond serre — c'est une
   * route qui accepte des essais sur un secret court.
   */
  @Throttle(CLAIM_THROTTLE)
  @RequirePermission('jetson:bind-machine')
  @Post('claim')
  claim(
    @ValidatedBody(claimJetsonSchema) data: { code: string; machineId: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.jetsons.claim(data.code, data.machineId, user);
  }

  /** Jeton a configurer sur un boitier pour qu'il rejoigne la societe tout seul. */
  @RequirePermission('jetson:bind-machine')
  @Get('enrollment-token')
  enrollmentToken(@CurrentUser() user: AuthUser, @Query('companyId') companyId?: string) {
    return this.jetsons.enrollmentToken(user, companyId);
  }

  /** Boitiers de la societe prets a etre affectes — alimente le selecteur d'affectation. */
  @RequirePermission('jetson:read')
  @Get('available')
  findAvailable(@CurrentUser() user: AuthUser, @Query('companyId') companyId?: string) {
    return this.jetsons.findAvailable(user, companyId);
  }
  @RequirePermission('jetson:read')
  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.jetsons.findOne(id, user);
  }

  /**
   * Declare un boitier. Sans matricule fourni, celui renvoye est ce qu'il
   * faut flasher ; avec, l'enregistrement matche un appareil deja flashe.
   * Reserve au SUPER_ADMIN : la flotte est un actif plateforme.
   */
  @RequirePermission('jetson:create')
  @Post()
  create(@ValidatedBody(createJetsonSchema) data: { label?: string; companyId?: string | null; matricule?: string | null }) {
    return this.jetsons.create(data);
  }

  /** Deplacement usine -> usine. `companyId: null` renvoie au pool plateforme. */
  @RequirePermission('jetson:allocate')
  @Post(':id/allocate')
  allocate(@Param('id') id: string, @ValidatedBody(allocateJetsonSchema) data: { companyId: string | null }) {
    return this.jetsons.allocate(id, data?.companyId ?? null);
  }

  /**
   * Affecte le boitier a une machine. Ouvert au CLIENT_ADMIN : deplacer un
   * boitier entre SES machines ne doit pas dependre de la plateforme.
   */
  @RequirePermission('jetson:bind-machine')
  @Post(':id/bind')
  bind(@Param('id') id: string, @ValidatedBody(bindJetsonSchema) data: { machineId: string }, @CurrentUser() user: AuthUser) {
    return this.jetsons.bind(id, data?.machineId, user);
  }

  /** Detache le boitier. Machine et historique restent intacts. */
  @RequirePermission('jetson:bind-machine')
  @Post(':id/unbind')
  unbind(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.jetsons.unbind(id, user);
  }

  /**
   * Renomme le boitier. Le matricule n'est PAS acceptable ici : c'est
   * l'identite emise par l'appareil, elle se fixe a la declaration ou a
   * l'adoption. Le corps ne l'expose donc meme pas.
   */
  @RequirePermission('jetson:update')
  @Patch(':id')
  update(
    @Param('id') id: string,
    @ValidatedBody(updateJetsonSchema) data: { label?: string | null },
    @CurrentUser() user: AuthUser,
  ) {
    return this.jetsons.update(id, { label: data?.label }, user);
  }

  /** Capteurs declares et observes — LECTURE SEULE, on ne configure rien. */
  @RequirePermission('jetson:read')
  @Get(':id/sensors')
  sensors(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.jetsons.sensors(id, user);
  }

  /** Ou le boitier a ete branche, et quand. */
  @RequirePermission('jetson:read')
  @Get(':id/history')
  history(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.jetsons.history(id, user);
  }

  /**
   * Commande device (on/off, refresh, check sensors).
   *
   * STUB assume : la reponse porte `delivered: false` tant qu'aucun canal
   * sortant n'existe. L'UI doit l'afficher tel quel — jamais simuler un succes.
   */
  @RequirePermission('jetson:command')
  @Post(':id/command')
  command(
    @Param('id') id: string,
    @ValidatedBody(jetsonCommandSchema) data: { command: JetsonCommand },
    @CurrentUser() user: AuthUser,
  ) {
    return this.jetsons.sendCommand(id, data?.command, user);
  }

  /** Ecarte un DETECTE de la liste en memoire — rien a supprimer en base. */
  @RequirePermission('jetson:adopt')
  @Delete('detected/:matricule')
  dismissDetected(@Param('matricule') matricule: string) {
    return this.jetsons.dismissDetected(matricule);
  }

  /**
   * Retire le boitier de la flotte. Un boitier encore lie est detache dans la
   * meme operation ; la machine et son historique sont conserves.
   */
  @RequirePermission('jetson:delete')
  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.jetsons.remove(id);
  }
}
