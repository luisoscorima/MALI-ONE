import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { BcpMovement, Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';

const budget = 6 * 60_000;
type Account = { suffix: string; currency: string; count: number; at: string };
type Batch = {
  accountHash: string; account: Account;
  rows: Omit<BcpMovement, 'accountHash' | 'sourceId' | 'importedAt'>[];
};

@Injectable()
export class BcpSyncService {
  constructor(private readonly db: PrismaService) {}

  async status(sourceId: string) {
    if (!sourceId || typeof sourceId !== 'string') throw new BadRequestException('Falta la fuente BCP.');
    const state = await this.db.bcpSyncState.findUnique({ where: { sourceId } });
    const stale = state && !state.finishedAt && Date.now() - state.startedAt.getTime() > budget;
    const running = !!state && !state.finishedAt && !stale;
    return { server: true, running, done: state?.done ?? 0, added: state?.added ?? 0,
      expires: running ? state.expiresAt?.getTime() : undefined, error: stale ? 'timeout' : state?.error };
  }

  async rows(sourceId: string, cursor?: string) {
    if (!sourceId || typeof sourceId !== 'string') throw new BadRequestException('Falta la fuente BCP.');
    const [state, rows] = await Promise.all([
      this.db.bcpSyncState.findUnique({ where: { sourceId }, select: { accounts: true } }),
      this.db.bcpMovement.findMany({
        where: { sourceId }, take: 201, orderBy: [{ importedAt: 'desc' }, { id: 'desc' }],
        ...(cursor ? { cursor: { sourceId_id: { sourceId, id: cursor } }, skip: 1 } : {}),
        select: { id: true, account: true, currency: true, date: true, valueDate: true,
          operation: true, description: true, amount: true, agency: true },
      }),
    ]);
    return { accounts: state?.accounts ?? {}, rows: rows.slice(0, 200), next: rows.length > 200 ? rows[199].id : null };
  }

  async claim(sourceId: string, actorId: string) {
    const runId = randomUUID();
    await this.db.$transaction(async tx => {
      // Una sesión del banco a la vez, incluso con varias réplicas de la API.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(71423019)`;
      const active = await tx.bcpSyncState.findFirst({
        where: { finishedAt: null, startedAt: { gt: new Date(Date.now() - budget) } },
      });
      if (active) throw new ConflictException('Ya hay una sincronización BCP en curso.');
      const run = { runId, actorId, startedAt: new Date() };
      await tx.bcpSyncState.upsert({ where: { sourceId }, create: { sourceId, ...run },
        update: { ...run, finishedAt: null, error: null, expiresAt: null, done: 0, added: 0 } });
    });
    return runId;
  }

  async save(sourceId: string, runId: string, batch: Batch) {
    const { accountHash, account, rows } = batch;
    if (!/^[a-f0-9]{64}$/.test(accountHash) || rows.length !== account.count || rows.length > 4000 ||
      rows.some(r => r.currency !== account.currency || r.account !== account.suffix)) throw Error('tabla');
    return this.db.$transaction(async tx => {
      const state = await tx.bcpSyncState.findUniqueOrThrow({ where: { sourceId, runId, finishedAt: null } });
      const accounts = state.accounts as Prisma.JsonObject;
      const records = rows.map(r => ({ ...r, sourceId, accountHash }));
      let added = 0;
      for (let i = 0; i < records.length; i += 500) {
        const result = await tx.bcpMovement.createMany({ data: records.slice(i, i + 500), skipDuplicates: true });
        added += result.count;
      }
      await tx.bcpSyncState.update({
        where: { sourceId, runId, finishedAt: null, done: state.done },
        data: { accounts: { ...accounts, [accountHash]: account }, done: { increment: 1 }, added: { increment: added } },
      });
      return added;
    }, { timeout: 25000 });
  }

  async start(sourceId: string, actorId: string) {
    if (!sourceId || typeof sourceId !== 'string') throw new BadRequestException('Falta la fuente BCP.');
    const source = await this.db.treasurySource.findFirst({ where: { id: sourceId, active: true, provider: 'bcp' } });
    if (!source?.vaultItemId) throw new BadRequestException('Activa la fuente BCP y vincula su elemento de Vaultwarden.');
    const env = process.env;
    const script = env.BCP_LOGIN_SCRIPT;
    if (!script || !env.FINANCE_VAULT_URL || !env.FINANCE_VAULT_CLIENT_ID ||
      !env.FINANCE_VAULT_CLIENT_SECRET || !env.FINANCE_VAULT_MASTER_PASSWORD)
      throw new ServiceUnavailableException('Falta configurar Vaultwarden o el conector BCP en la API.');
    const runId = await this.claim(sourceId, actorId);
    void this.execute(sourceId, runId, script, source.vaultItemId).catch(() => {
      // Un fallo al escribir el estado final queda limitado por el plazo de la reserva.
    });
    return this.status(sourceId);
  }

  private async execute(sourceId: string, runId: string, script: string, item: string) {
    let error: string | null = null;
    const seen = new Set<string>();
    const where = { sourceId, runId, finishedAt: null };
    try {
      const env = process.env;
      const child = fork(script, [], {
        execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        env: { PATH: env.PATH, HOME: env.HOME, PLAYWRIGHT_BROWSERS_PATH: env.PLAYWRIGHT_BROWSERS_PATH,
          FINANCE_VAULT_ITEM_ID: item, FINANCE_VAULT_URL: env.FINANCE_VAULT_URL,
          FINANCE_VAULT_CLIENT_ID: env.FINANCE_VAULT_CLIENT_ID, FINANCE_VAULT_CLIENT_SECRET: env.FINANCE_VAULT_CLIENT_SECRET,
          FINANCE_VAULT_MASTER_PASSWORD: env.FINANCE_VAULT_MASTER_PASSWORD },
      });
      const timer = setTimeout(() => { error = 'timeout'; child.kill('SIGKILL'); }, budget - 10000);
      try {
        child.on('message', (msg: { error?: string; batch?: Batch; seconds?: number }) => {
          if (msg.error) error = msg.error;
          if (msg.seconds) {
            void this.db.bcpSyncState.updateMany({ where, data: { expiresAt: new Date(Date.now() + msg.seconds * 1000) } })
              .catch(() => { error = 'database'; });
          }
          if (msg.batch) {
            const batch = msg.batch;
            if (seen.has(batch.accountHash) || seen.size >= 5) { error = 'cuentas'; child.kill(); return; }
            seen.add(batch.accountHash);
            void this.save(sourceId, runId, batch).then(added => {
              if (child.connected) child.send({ added });
            }).catch(() => { error = 'database'; child.kill(); });
          }
        });
        const code = await new Promise<number | null>((resolve, reject) => {
          child.once('error', reject);
          child.once('close', resolve);
        });
        if (code !== 0 || seen.size !== 5) error ??= 'portal';
      } finally { clearTimeout(timer); }
    } catch { error ??= 'portal'; }
    await this.db.bcpSyncState.updateMany({ where, data: { finishedAt: new Date(), error } });
  }
}
