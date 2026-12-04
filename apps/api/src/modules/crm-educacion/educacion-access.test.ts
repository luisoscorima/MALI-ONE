import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AppModule, UserRole } from '@prisma/client';
import { ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtStrategy } from '../auth-google/jwt.strategy';
import type { PrismaService } from '../../core/prisma/prisma.service';
import {
  isEducacionCaja,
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

describe('educacion-access · Caja y coordinador', () => {
  it('asesor común no es Caja ni coordinador', () => {
    const asesor = user({
      email: 'asesor@mali.pe',
      moduleAccess: [{ module: AppModule.crm_educacion }],
    });
    assert.equal(isEducacionCaja(asesor), false);
    assert.equal(isEducacionCoordinator(asesor), false);
  });

  it('usuario con módulo treasury es Caja', () => {
    const caja = user({
      email: 'caja@mali.pe',
      moduleAccess: [
        { module: AppModule.crm_educacion },
        { module: AppModule.treasury },
      ],
    });
    assert.equal(isEducacionCaja(caja), true);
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
    assert.equal(isEducacionCoordinator(authenticated), true);
    assert.equal(isEducacionCaja(authenticated), false);

    coord.googleId = 'local-dev:coord@mali.pe';
    assert.equal(await strategy.validate(payload), null);
  });
});

describe('confirm-caja · gate en controller (simulado)', () => {
  it('asesor recibe 403; Caja pasa el gate', () => {
    const asesor = user({
      email: 'asesor@mali.pe',
      moduleAccess: [{ module: AppModule.crm_educacion }],
    });
    const caja = user({
      email: 'caja@mali.pe',
      moduleAccess: [
        { module: AppModule.crm_educacion },
        { module: AppModule.treasury },
      ],
    });

    const gate = (u: EducacionAuthUser) => {
      if (!isEducacionCaja(u)) {
        throw new ForbiddenException('Solo Caja puede confirmar el pago');
      }
      return true;
    };

    assert.throws(() => gate(asesor), ForbiddenException);
    assert.equal(gate(caja), true);
  });
});
