import { ConflictException, ForbiddenException } from '@nestjs/common';
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Request } from 'express';

export type Progress = { running: boolean; done: number; added: number; expires?: number; error?: string };
const jobs = new Map<string, Progress>();
const idle = { running: false, done: 0, added: 0 };

export function bcpLocal(req: Request & { user: { id: string } }, action: 'start' | 'status' | 'rows', item?: string | null) {
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');
  const loopback = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
  const dev = process.env.NODE_ENV === 'development' ||
    (!process.env.NODE_ENV && process.env.npm_lifecycle_event === 'dev');
  if (!local || !dev || !loopback.test('http://' + req.headers.host) ||
      ((action === 'start' || req.method === 'POST') && !loopback.test(req.headers.origin ?? '')))
    throw new ForbiddenException('Abre MALI ONE en localhost con la API en modo desarrollo.');
  const key = createHash('sha256').update(req.user.id).digest('hex');
  const file = join(homedir(), '.mali-one', 'bcp', key + '.json');
  if (action === 'rows') return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { rows: [], accounts: {} };
  if (action === 'status') return jobs.get(key) ?? idle;
  if ([...jobs.values()].some(job => job.running)) throw new ConflictException('Ya hay una sesión BCP abierta.');
  const job: Progress = { ...idle, running: true };
  jobs.set(key, job);
  const script = resolve(__dirname, '../../../../../scripts/finance-runtime/bcp.cjs');
  const child = fork(script, [file], {
    execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([k]) =>
        /^(PATH|HOME|USERPROFILE|TEMP|TMP|SYSTEMROOT|LOCALAPPDATA|APPDATA|PROGRAMFILES(\(X86\))?|COMSPEC|WINDIR)$/i.test(k))),
      ...(item ? {
        FINANCE_VAULT_ITEM_ID: item, FINANCE_VAULT_URL: process.env.FINANCE_VAULT_URL,
        FINANCE_VAULT_CLIENT_ID: process.env.FINANCE_VAULT_CLIENT_ID,
        FINANCE_VAULT_CLIENT_SECRET: process.env.FINANCE_VAULT_CLIENT_SECRET,
        FINANCE_VAULT_MASTER_PASSWORD: process.env.FINANCE_VAULT_MASTER_PASSWORD,
      } : {}),
    },
  });
  child.on('message', (msg: { done?: number; added?: number; seconds?: number; error?: string }) => {
    job.done = msg.done ?? job.done;
    job.added = msg.added ?? job.added;
    if (msg.seconds) job.expires = Date.now() + msg.seconds * 1000;
    if (msg.error) job.error = msg.error;
  });
  child.once('error', () => { job.error = 'portal'; });
  child.once('close', code => {
    job.running = false;
    delete job.expires;
    if (code !== 0 || job.done !== 5) job.error ??= 'portal';
  });
  return job;
}
