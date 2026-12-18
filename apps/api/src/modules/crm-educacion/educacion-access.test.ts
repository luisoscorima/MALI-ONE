import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UserRole } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { JwtStrategy } from '../auth-google/jwt.strategy';
import type { PrismaService } from '../../core/prisma/prisma.service';
import {
  canManageEducacionTeam,
  educacionAccessOf,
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
  it('cada rol abre su vista', () => {
    assert.equal(educacionAccessOf('asesor_comercial'), 'advisor');
    assert.equal(educacionAccessOf('cajero'), 'cashier');
    for (const role of ['coordinador', 'supervisor', 'gestor', 'analista', 'master']) assert.equal(educacionAccessOf(role), 'full');
    assert.equal(educacionAccessOf(null), 'none');
  });

  it('sin pasar por el control de rol nadie coordina, salvo el administrador', () => {
    assert.equal(isEducacionCoordinator(user({ email: 'a@mali.pe' })), false);
    assert.equal(isEducacionCoordinator(user({ email: 'a@mali.pe', educacionAccess: 'advisor' })), false);
    assert.equal(isEducacionCoordinator(user({ email: 'a@mali.pe', educacionAccess: 'full' })), true);
    assert.equal(isEducacionCoordinator(user({ email: 'a@mali.pe', role: UserRole.admin })), true);
  });

  it('ver las tres vistas no basta para cambiar roles', () => {
    assert.equal(canManageEducacionTeam(user({ email: 'a@mali.pe', educacionAccess: 'full', educacionRole: 'analista' })), false);
    assert.equal(canManageEducacionTeam(user({ email: 'a@mali.pe', educacionAccess: 'full', educacionRole: 'coordinador' })), true);
  });

  it('la sesión local no sirve en producción', async () => {
    const coord = user({
      googleId: 'google-profile',
      email: 'coord@mali.pe',
      lastSeenAt: new Date(),
    });
    const prisma = {
      user: { findUnique: async () => coord },
    } as unknown as PrismaService;
    const strategy = new JwtStrategy(new ConfigService({ JWT_SECRET: 'test-only' }), prisma);
    const payload = { sub: 'coord', email: coord.email, role: UserRole.operator };
    const authenticated = await strategy.validate(payload);
    assert.ok(authenticated);

    coord.googleId = 'local-dev:coord@mali.pe';
    assert.equal(await strategy.validate(payload), null);

    const local = new JwtStrategy(new ConfigService({ JWT_SECRET: 'test-only', LOCAL_DEV_AUTH: '1', NODE_ENV: 'development' }), prisma);
    assert.ok(await local.validate(payload));
    const prod = new JwtStrategy(new ConfigService({ JWT_SECRET: 'test-only', LOCAL_DEV_AUTH: '1', NODE_ENV: 'production' }), prisma);
    assert.equal(await prod.validate(payload), null);
  });
});
