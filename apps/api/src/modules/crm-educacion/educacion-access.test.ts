import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AppModule, UserRole } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { JwtStrategy } from '../auth-google/jwt.strategy';
import type { PrismaService } from '../../core/prisma/prisma.service';
import {
  EDUCACION_ROLES_ACTIVE,
  hasEducacionCoordinatorRole,
  isEducacionCoordinator,
  type EducacionAuthUser,
} from './educacion-access';

function user(partial: Partial<EducacionAuthUser> & { email: string }): EducacionAuthUser {
  return {
    role: UserRole.operator,
    moduleAccess: [],
    ...partial,
  } as EducacionAuthUser;
}

describe('educacion-access · coordinador', () => {
  it('sin roles activos, todo usuario del CRM hace lo del coordinador', () => {
    const asesor = user({
      email: 'asesor@mali.pe',
      moduleAccess: [{ module: AppModule.crm_educacion }],
    });
    assert.equal(EDUCACION_ROLES_ACTIVE, false);
    assert.equal(isEducacionCoordinator(asesor), true);
  });

  it('con roles activos, el asesor común no es coordinador', () => {
    const asesor = user({
      email: 'asesor@mali.pe',
      moduleAccess: [{ module: AppModule.crm_educacion }],
    });
    assert.equal(isEducacionCoordinator(asesor, true), false);
    assert.equal(hasEducacionCoordinatorRole(asesor), false);
  });

  it('resuelve coordinación desde los permisos persistidos al validar la sesión', async () => {
    const coord = user({
      googleId: 'google-profile',
      email: 'coord@mali.pe',
      lastSeenAt: new Date(),
      moduleAccess: [
        { module: AppModule.crm_educacion },
        { module: AppModule.crm_educacion_coordinator },
      ],
    });
    const prisma = {
      user: { findUnique: async () => coord },
    } as unknown as PrismaService;
    const strategy = new JwtStrategy(new ConfigService({ JWT_SECRET: 'test-only' }), prisma);
    const payload = { sub: 'coord', email: coord.email, role: UserRole.operator };
    const authenticated = await strategy.validate(payload);
    assert.ok(authenticated);
    assert.equal(isEducacionCoordinator(authenticated, true), true);

    coord.googleId = 'local-dev:coord@mali.pe';
    assert.equal(await strategy.validate(payload), null);

    const local = new JwtStrategy(new ConfigService({ JWT_SECRET: 'test-only', LOCAL_DEV_AUTH: '1', NODE_ENV: 'development' }), prisma);
    assert.ok(await local.validate(payload));
    const prod = new JwtStrategy(new ConfigService({ JWT_SECRET: 'test-only', LOCAL_DEV_AUTH: '1', NODE_ENV: 'production' }), prisma);
    assert.equal(await prod.validate(payload), null);
  });
});
