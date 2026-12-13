import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { resolveUserModules } from '../../core/permissions/user-modules';
import { PrismaService } from '../../core/prisma/prisma.service';

/** Entrada sin Google: solo con LOCAL_DEV_AUTH=1 y fuera de producción. */
export function isLocalDevAuth(config: ConfigService): boolean {
  return config.get<string>('LOCAL_DEV_AUTH') === '1' && config.get<string>('NODE_ENV') !== 'production';
}

/** No escribir lastSeenAt en cada request autenticado. */
const LAST_SEEN_THROTTLE_MS = 60_000;

export interface JwtPayload {
  sub: string;
  email: string;
  role: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  private readonly localDevAuth: boolean;

  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        (req: Request) => req?.cookies?.['mali_one_token'] ?? null,
      ]),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
    });
    this.localDevAuth = isLocalDevAuth(config);
  }

  async validate(payload: JwtPayload) {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: { moduleAccess: true },
    });
    if (!user || (user.googleId.startsWith('local-dev:') && !this.localDevAuth)) {
      return null;
    }

    const now = Date.now();
    const lastSeenMs = user.lastSeenAt?.getTime() ?? 0;
    if (now - lastSeenMs >= LAST_SEEN_THROTTLE_MS) {
      void this.prisma.user
        .update({
          where: { id: user.id },
          data: { lastSeenAt: new Date(now) },
        })
        .catch(() => undefined);
    }

    return {
      ...user,
      modules: resolveUserModules(user),
    };
  }
}
