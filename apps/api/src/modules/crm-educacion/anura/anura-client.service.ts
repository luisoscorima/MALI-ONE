import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { validEmail } from '../educacion-advisor';

/** Lee el vencimiento (`exp`) del JWT de sesión de Anura; null si no es JWT. */
export function anuraRefreshTokenExpiry(token: string | undefined): Date | null {
  const part = token?.trim().split('.')[1];
  if (!part) return null;
  try {
    const exp = (JSON.parse(Buffer.from(part, 'base64url').toString()) as { exp?: unknown }).exp;
    return typeof exp === 'number' && Number.isFinite(exp) ? new Date(exp * 1000) : null;
  } catch {
    return null;
  }
}

/** Shape real de GET /GCAPI/rest/tenants/stats/cdrs/ (Perú, verificado 2026-11-18). */
export type AnuraCdr = {
  id: number;
  duration?: number;
  billSeconds?: number;
  price?: number;
  status?: string;
  direction?: string;
  calling?: string;
  called?: string;
  callingName?: string;
  calledName?: string;
  dialTime?: number;
  wasRecorded?: boolean;
  lastAction?: string | null;
  routePriceTypeName?: string | null;
  account?: { id?: number; name?: string | null } | null;
};

export type AnuraAccount = { id: number; name: string; email: string | null };

const ACCOUNTS_TTL_MS = 24 * 60 * 60_000;
/** Anura puede cortar el acceso si se pide el token muchas veces: tras un fallo se espera antes de reintentar. */
const ACCOUNTS_RETRY_MS = 10 * 60_000;

/**
 * Cliente Anura (Perú por defecto).
 * Spike: refresh de sesión (ANURA_REFRESH_TOKEN + ANURA_CLIENT_ID).
 * Prod: preferir client_credentials offline de Soporte.
 */
@Injectable()
export class AnuraClientService {
  private readonly logger = new Logger(AnuraClientService.name);
  private accessToken: string | null = null;
  private accessExpiresAt = 0;
  private lastTokenError: string | null = null;
  private accountsCache: AnuraAccount[] = [];
  private accountsNextAt = 0;
  private accountsLoading: Promise<AnuraAccount[]> | null = null;

  /** Estado del ANURA_REFRESH_TOKEN: avisa 3 días antes de vencer o tras un rechazo del SSO. */
  tokenHealth(now = new Date()): { expiresAt: string | null; daysLeft: number | null; warning: string | null } {
    const refresh = process.env.ANURA_REFRESH_TOKEN?.trim();
    if (!refresh) {
      return { expiresAt: null, daysLeft: null, warning: this.lastTokenError };
    }
    const exp = anuraRefreshTokenExpiry(refresh);
    const expiresAt = exp ? exp.toISOString() : null;
    const daysLeft = exp ? Math.max(0, Math.ceil((exp.getTime() - now.getTime()) / 86_400_000)) : null;
    if (this.lastTokenError) {
      return { expiresAt, daysLeft, warning: 'La sesión de Anura falló: renueva ANURA_REFRESH_TOKEN en el servidor.' };
    }
    if (!exp) {
      return { expiresAt: null, daysLeft: null, warning: 'ANURA_REFRESH_TOKEN está incompleto o no es válido: cópialo entero.' };
    }
    if (exp.getTime() <= now.getTime()) {
      return { expiresAt, daysLeft: 0, warning: `ANURA_REFRESH_TOKEN venció el ${expiresAt!.slice(0, 10)}: renuévalo para importar llamadas.` };
    }
    if (daysLeft! <= 3) {
      return {
        expiresAt, daysLeft,
        warning: `ANURA_REFRESH_TOKEN vence en ${daysLeft === 1 ? '1 día' : `${daysLeft} días`} (${expiresAt!.slice(0, 10)}): renuévalo antes de que expire.`,
      };
    }
    return { expiresAt, daysLeft, warning: null };
  }

  get enabled(): boolean {
    return Boolean(
      process.env.ANURA_REFRESH_TOKEN?.trim()
      || (process.env.ANURA_CLIENT_ID?.trim() && process.env.ANURA_CLIENT_SECRET?.trim()),
    );
  }

  private get apiBase(): string {
    return (process.env.ANURA_API_BASE ?? 'https://api.anura.com.pe').replace(/\/$/, '');
  }

  /** SSO = api.anura.com.X → sso.anura.com.X/auth/realms/anura */
  private get ssoBase(): string {
    const fromApi = this.apiBase.replace('://api.', '://sso.');
    return `${fromApi}/auth/realms/anura`.replace(/\/$/, '');
  }

  private get clientId(): string {
    return process.env.ANURA_CLIENT_ID?.trim() || 'controlpanel-new';
  }

  /** Cuentas con el correo de su usuario de panel. Si Anura no responde, devuelve la última lista leída. */
  async accounts(): Promise<AnuraAccount[]> {
    if (!this.enabled || Date.now() < this.accountsNextAt) return this.accountsCache;
    this.accountsLoading ??= this.loadAccounts().finally(() => { this.accountsLoading = null; });
    return this.accountsLoading;
  }

  private async loadAccounts(): Promise<AnuraAccount[]> {
    try {
      const rows = await this.getList('/tenants/config/accounts/info', 'cuentas') as Array<{
        account?: { id?: number; name?: string } | null; userPanelUsername?: string | null;
      }>;
      this.accountsCache = rows.flatMap(row => row.account?.id == null ? [] : [{
        id: row.account.id, name: row.account.name?.trim() ?? '', email: validEmail(row.userPanelUsername),
      }]);
      this.accountsNextAt = Date.now() + ACCOUNTS_TTL_MS;
    } catch (err) {
      this.accountsNextAt = Date.now() + ACCOUNTS_RETRY_MS;
      this.logger.warn(`Cuentas de Anura: ${err instanceof Error ? err.message : err}`);
    }
    return this.accountsCache;
  }

  async listCdrs(input: { start: Date; end: Date }): Promise<AnuraCdr[]> {
    const qs = new URLSearchParams({
      startDate: this.formatAnuraDate(input.start),
      endDate: this.formatAnuraDate(input.end),
      filter: '',
    });
    return await this.getList(`/tenants/stats/cdrs/?${qs}`, 'CDRs') as AnuraCdr[];
  }

  private async getList(path: string, label: string): Promise<unknown[]> {
    const token = await this.getAccessToken();
    const res = await fetch(`${this.apiBase}/GCAPI/rest${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(
        Number(process.env.ANURA_CDR_TIMEOUT_MS ?? 15_000),
      ),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Anura ${label} HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    const body = await res.json() as unknown;
    return Array.isArray(body) ? body : [];
  }

  private formatAnuraDate(value: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())} ${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}`;
  }

  private async getAccessToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.accessExpiresAt - 15_000) {
      return this.accessToken;
    }
    const refresh = process.env.ANURA_REFRESH_TOKEN?.trim();
    if (refresh) {
      return this.refreshAccess(refresh);
    }
    const secret = process.env.ANURA_CLIENT_SECRET?.trim();
    if (!secret) throw new Error('Falta ANURA_REFRESH_TOKEN o ANURA_CLIENT_SECRET');
    const offline = await this.formToken({
      grant_type: 'client_credentials',
      scope: 'offline_access',
    }, true);
    const offlineRefresh = String(offline.refresh_token ?? '');
    if (!offlineRefresh) throw new Error('Anura no devolvió refresh_token offline');
    return this.refreshAccess(offlineRefresh);
  }

  private async refreshAccess(refreshToken: string): Promise<string> {
    const data = await this.formToken({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: this.clientId,
    }, Boolean(process.env.ANURA_CLIENT_SECRET?.trim()));
    const access = String(data.access_token ?? '');
    if (!access) throw new Error('Anura no devolvió access_token');
    const expiresIn = Number(data.expires_in ?? 300);
    this.accessToken = access;
    this.accessExpiresAt = Date.now() + Math.max(60, expiresIn) * 1000;
    return access;
  }

  private async formToken(
    fields: Record<string, string>,
    withBasicAuth: boolean,
  ): Promise<Record<string, unknown>> {
    const body = new URLSearchParams(fields);
    const headers: Record<string, string> = {
      'Content-Type': 'application/x-www-form-urlencoded',
    };
    const secret = process.env.ANURA_CLIENT_SECRET?.trim();
    if (withBasicAuth && secret) {
      headers.Authorization = `Basic ${Buffer.from(`${this.clientId}:${secret}`).toString('base64')}`;
    }
    const res = await fetch(`${this.ssoBase}/protocol/openid-connect/token`, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(
        Number(process.env.ANURA_TOKEN_TIMEOUT_MS ?? 10_000),
      ),
    });
    if (!res.ok) {
      const text = await res.text();
      this.lastTokenError = `HTTP ${res.status}`;
      this.logger.warn(`Anura token HTTP ${res.status}: ${text.slice(0, 160)}`);
      if (res.status === 400 || res.status === 401) {
        throw new BadRequestException('La sesión de Anura venció o es inválida (renueva ANURA_REFRESH_TOKEN)');
      }
      throw new Error(`Anura token HTTP ${res.status}`);
    }
    this.lastTokenError = null;
    return await res.json() as Record<string, unknown>;
  }
}
