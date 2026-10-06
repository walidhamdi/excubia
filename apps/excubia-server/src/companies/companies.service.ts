import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import { ensureCompanySystemRoles, findCompanySystemRole } from '../rbac/company-roles';
import { PrincipalService } from '../auth/principal.service';

const BCRYPT_COST = 10;

/** "Usine Nord #2" -> "usine-nord-2" */
const slugify = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export interface CreateCompanyDto {
  name: string;
  slug?: string;
  admin: { name: string; email: string; password: string; phone?: string };
}

/**
 * Platform-owner surface. Every route on the controller is SUPER_ADMIN-only,
 * and SUPER_ADMIN bypasses TenantPrisma, so these queries legitimately span
 * companies. TenantPrisma is still the injected client rather than the raw one:
 * if the role guard were ever loosened, the extension would refuse a
 * CLIENT_ADMIN's company reads and creates instead of silently serving them.
 */
@Injectable()
export class CompaniesService {
  constructor(
    @Inject(TENANT_PRISMA) private prisma: TenantPrisma,
    private principals: PrincipalService,
  ) {}

  findAll() {
    return this.prisma.company.findMany({
      orderBy: { name: 'asc' },
      include: {
        _count: { select: { users: true, zones: true, machines: true } },
      },
    });
  }

  async findOne(id: string) {
    const company = await this.prisma.company.findUnique({
      where: { id },
      include: {
        _count: { select: { users: true, zones: true, machines: true } },
      },
    });
    if (!company) throw new NotFoundException('Societe introuvable');
    return company;
  }

  /**
   * Creates a company together with its first CLIENT_ADMIN, in one
   * transaction: a company with no way to log into it is not a usable state,
   * so the two rows commit or roll back together.
   */
  async create(dto: CreateCompanyDto) {
    if (!dto?.name?.trim())
      throw new BadRequestException('Nom de societe requis');
    if (!dto?.admin?.email || !dto?.admin?.password) {
      throw new BadRequestException(
        'Email et mot de passe du CLIENT_ADMIN requis',
      );
    }

    const slug = slugify(dto.slug || dto.name);
    if (!slug) throw new BadRequestException('Slug de societe invalide');

    const [slugTaken, emailTaken] = await Promise.all([
      this.prisma.company.findUnique({ where: { slug } }),
      this.prisma.user.findUnique({ where: { email: dto.admin.email } }),
    ]);
    if (slugTaken)
      throw new ConflictException(`Le slug "${slug}" est deja utilise`);
    if (emailTaken)
      throw new ConflictException(
        `L'email ${dto.admin.email} est deja utilise`,
      );

    const password = await bcrypt.hash(dto.admin.password, BCRYPT_COST);

    return this.prisma.$transaction(async (tx) => {
      const company = await tx.company.create({
        data: { name: dto.name.trim(), slug },
      });
      // Le role est attache DANS la transaction : depuis RBAC v2, un compte
      // sans role n'a AUCUNE permission. Sans cette ligne, creer une societe
      // produisait un administrateur qui pouvait se connecter et ne rien
      // faire — un compte inerte, et un 403 sur chaque ecran.
      //
      // La societe recoit d'abord SES roles de base : ils lui appartiennent, et
      // les modifier ne touchera jamais une autre societe.
      await ensureCompanySystemRoles(tx, company.id);
      const clientAdmin = await findCompanySystemRole(tx, company.id, 'client_admin');
      const admin = await tx.user.create({
        data: {
          name: dto.admin.name || dto.admin.email,
          email: dto.admin.email,
          phone: dto.admin.phone,
          password,
          role: 'CLIENT_ADMIN',
          companyId: company.id,
          roleId: clientAdmin?.id,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          companyId: true,
        },
      });
      return { company, admin };
    });
  }

  async update(id: string, data: { name?: string; isActive?: boolean }) {
    await this.findOne(id);
    const updated = await this.prisma.company.update({
      where: { id },
      // slug and enrollmentToken are intentionally not updatable here: the slug
      // is destined for MQTT topic ACLs and the token is held by deployed
      // Jetsons. Rotating the token is a separate, explicit action.
      data: { name: data.name, isActive: data.isActive },
    });
    // A (de)activation takes effect on the next request of every account of
    // this company, not when their cached principal expires.
    await this.principals.invalidateCompany(id);
    return updated;
  }

  /** Rotates the enrollment token — invalidates it for every Jetson holding it. */
  async rotateEnrollmentToken(id: string) {
    await this.findOne(id);
    const company = await this.prisma.company.update({
      where: { id },
      data: { enrollmentToken: crypto.randomUUID() },
      select: { id: true, slug: true, enrollmentToken: true },
    });
    return company;
  }
}
