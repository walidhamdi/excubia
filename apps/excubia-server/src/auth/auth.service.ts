import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';

const BCRYPT_COST = 10;
const BCRYPT_PREFIX_PATTERN = /^\$2[aby]\$/;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
  ) {}

  async login(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) throw new UnauthorizedException('Email ou mot de passe incorrect');

    const stored = user.password;
    const isBcryptHash = typeof stored === 'string' && BCRYPT_PREFIX_PATTERN.test(stored);

    let passwordMatches = false;
    if (isBcryptHash) {
      passwordMatches = await bcrypt.compare(password, stored);
    } else {
      // Lazy migration: legacy plaintext row. Verify, then upgrade in place.
      // This branch will be removed once all known users have logged in at least once.
      passwordMatches = stored === password;
      if (passwordMatches) {
        try {
          const upgraded = await bcrypt.hash(password, BCRYPT_COST);
          await this.prisma.user.update({ where: { id: user.id }, data: { password: upgraded } });
          this.logger.warn(`Migrated user ${user.email} from plaintext password to bcrypt hash`);
        } catch (err) {
          // Login still succeeds; the next login will retry the upgrade.
          this.logger.error(`Failed to upgrade ${user.email} to bcrypt: ${(err as Error).message}`);
        }
      }
    }

    if (!passwordMatches) throw new UnauthorizedException('Email ou mot de passe incorrect');

    const token = this.jwt.sign({ id: user.id, role: user.role });

    return {
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        zone: user.zone,
        skills: user.skills,
      },
    };
  }

  async me(token: string) {
    try {
      const payload = this.jwt.verify(token);
      const user = await this.prisma.user.findUnique({ where: { id: payload.id } });
      if (!user) throw new UnauthorizedException();
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        zone: user.zone,
        skills: user.skills,
      };
    } catch {
      throw new UnauthorizedException('Token invalide');
    }
  }
}