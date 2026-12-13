import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { User, UserRole, AppModule } from '@prisma/client';
import { isAccentHex, isAccentThemeId } from '@mali-one/shared';
import { PrismaService } from '../../core/prisma/prisma.service';
import { resolveUserModules } from '../../core/permissions/user-modules';
import { JwtPayload } from './jwt.strategy';

function parseAccentTheme(value: string | null | undefined): string | null {
  if (!value) return null;
  if (isAccentThemeId(value)) return value;
  if (isAccentHex(value)) return value.toLowerCase();
  return null;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async validateGoogleProfile(profile: {
    id: string;
    emails?: { value: string }[];
    displayName?: string;
    photos?: { value: string }[];
    _json?: { hd?: string };
  }): Promise<User> {
    const email = profile.emails?.[0]?.value;
    const hd = profile._json?.hd;
    const allowedDomain = this.config.getOrThrow<string>('ALLOWED_DOMAIN');

    if (!email?.endsWith(`@${allowedDomain}`) || hd !== allowedDomain) {
      throw new ForbiddenException(`Solo cuentas @${allowedDomain}`);
    }

    const bootstrapAdmin = this.config.get<string>('BOOTSTRAP_ADMIN_EMAIL');
    const shouldBeAdmin = bootstrapAdmin && email === bootstrapAdmin;
    const now = new Date();
    const name = profile.displayName ?? email;
    const picture = profile.photos?.[0]?.value ?? null;

    const existing = await this.prisma.user.findUnique({ where: { email } });
    const user = existing
      ? await this.prisma.user.update({
          where: { email },
          data: {
            googleId: profile.id,
            name,
            picture,
            role: shouldBeAdmin ? UserRole.admin : UserRole.operator,
            lastLoginAt: now,
            lastSeenAt: now,
          },
        })
      : await this.prisma.user.create({
          data: {
            googleId: profile.id,
            email,
            name,
            picture,
            role: shouldBeAdmin ? UserRole.admin : UserRole.operator,
            lastLoginAt: now,
            lastSeenAt: now,
          },
        });

    await this.prisma.adminAuditLog.create({
      data: {
        actorId: user.id,
        actorEmail: user.email,
        action: 'USER_LOGIN',
        targetEmail: user.email,
        payload: { googleId: profile.id, name: user.name },
      },
    });

    return user;
  }

  signToken(user: User): string {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
    };
    return this.jwt.sign(payload);
  }

  toAuthUser(user: User & { moduleAccess?: { module: AppModule }[] }) {
    const bootstrap = this.config.get<string>('BOOTSTRAP_ADMIN_EMAIL');
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      picture: user.picture,
      role: user.role,
      isSuperAdmin: !!bootstrap && user.email === bootstrap,
      modules: resolveUserModules(user),
      accentTheme: parseAccentTheme(user.accentTheme),
    };
  }

  findUserByEmail(email: string) {
    return this.prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  }

  listUsersForDevLogin() {
    return this.prisma.user.findMany({ select: { email: true, name: true }, orderBy: { email: 'asc' } });
  }

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { moduleAccess: true },
    });
    if (!user) {
      throw new UnauthorizedException();
    }
    return this.toAuthUser(user);
  }

  async updateAccentTheme(userId: string, accentTheme: string) {
    const normalized =
      parseAccentTheme(accentTheme) ??
      (isAccentHex(accentTheme) ? accentTheme.toLowerCase() : accentTheme);
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: { accentTheme: normalized },
      include: { moduleAccess: true },
    });
    return this.toAuthUser(user);
  }
}
