import { spawn } from 'child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import ffmpegStatic from 'ffmpeg-static';

function resolveFfmpegBin(): string {
  const fromEnv = process.env.FFMPEG_PATH?.trim();
  if (fromEnv) return fromEnv;
  if (ffmpegStatic) return ffmpegStatic;
  return 'ffmpeg';
}

function resolveFfprobeBin(): string {
  const fromEnv = process.env.FFPROBE_PATH?.trim();
  if (fromEnv) return fromEnv;
  const ffmpeg = resolveFfmpegBin();
  if (/ffmpeg(\.exe)?$/i.test(ffmpeg)) {
    return ffmpeg.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1');
  }
  return 'ffprobe';
}

export function isMovUpload(mime: string, fileName: string): boolean {
  const m = mime.toLowerCase();
  if (m === 'video/quicktime' || m === 'video/x-quicktime') return true;
  return /\.mov$/i.test(fileName);
}

export function isMp4Upload(mime: string, fileName: string): boolean {
  const m = mime.toLowerCase();
  if (m === 'video/mp4') return true;
  return /\.mp4$/i.test(fileName);
}

export function isVideoUpload(mime: string, fileName: string): boolean {
  return isMovUpload(mime, fileName) || isMp4Upload(mime, fileName);
}

function inputExtensionForUpload(fileName: string, mime: string): string {
  if (isMovUpload(mime, fileName)) return '.mov';
  return '.mp4';
}

export const SCREEN_CAST_VIDEO_LIMIT_BYTES = 10 * 1024 * 1024;

function encodeVideo(inPath: string, outPath: string, maxKbps?: number): Promise<void> {
  const bin = resolveFfmpegBin();
  // Keep the vertical canvas at full size for short clips and reduce the
  // resolution on longer clips when the bitrate budget is tighter.
  const edge = maxKbps === undefined || maxKbps >= 1200 ? 1920 : maxKbps >= 600 ? 1280 : 960;
  const args = [
    '-hide_banner', '-y', '-i', inPath,
    '-map', '0:v:0', '-map', '0:a:0?',
    '-c:v', 'libx264', '-preset', 'veryfast', '-threads', '2',
    '-crf', maxKbps === undefined ? '23' : '24',
    ...(maxKbps === undefined ? [] : ['-maxrate', `${maxKbps}k`, '-bufsize', `${maxKbps}k`]),
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', maxKbps === undefined ? '128k' : '96k', '-ac', '2',
    '-movflags', '+faststart',
    '-vf',
    `scale='min(${edge},iw)':'min(${edge},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`,
    outPath,
  ];
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr?.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-8000);
    });
    proc.on('error', (error) => reject(new Error(`No se pudo ejecutar ffmpeg (${bin}): ${error.message}`)));
    proc.on('close', (status) => {
      if (status === 0) resolve();
      else reject(new Error(stderr.trim().slice(-600) || `ffmpeg terminó con código ${status}`));
    });
  });
}

/** Produce a fast-start H.264 MP4 within the Screen Cast delivery budget. */
export async function normalizeVideoToH264Mp4(
  input: Buffer,
  opts: { fileName?: string; mime?: string } = {},
): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'screen-cast-vid-'));
  const ext = inputExtensionForUpload(opts.fileName ?? 'video.mp4', opts.mime ?? '');
  const inPath = join(dir, `input${ext}`);
  const outPath = join(dir, 'output.mp4');
  try {
    await writeFile(inPath, input);
    if (input.length <= SCREEN_CAST_VIDEO_LIMIT_BYTES) {
      await encodeVideo(inPath, outPath);
      if ((await stat(outPath)).size <= SCREEN_CAST_VIDEO_LIMIT_BYTES) return await readFile(outPath);
    }

    const durationMs = await probeVideoDurationMs(inPath);
    if (!durationMs) throw new Error('No se pudo medir la duración para comprimir el video');
    // Reserve room for audio, MP4 overhead and peaks in the rate control.
    const budget = Math.min(2200, Math.floor(SCREEN_CAST_VIDEO_LIMIT_BYTES * 8 * 0.9 / durationMs - 96));
    for (const maxKbps of [budget, Math.floor(budget * 0.8)]) {
      if (maxKbps < 150) break;
      await encodeVideo(inPath, outPath, maxKbps);
      if ((await stat(outPath)).size <= SCREEN_CAST_VIDEO_LIMIT_BYTES) return await readFile(outPath);
    }
    throw new Error('No se pudo reducir el video a 10 MB. Acorta el clip o súbelo con menor resolución');
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function parseFfmpegDuration(stderr: string): number | null {
  const match = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number.parseFloat(match[3]);
  if (!Number.isFinite(hours + minutes + seconds)) return null;
  const total = hours * 3600 + minutes * 60 + seconds;
  if (total <= 0) return null;
  return Math.round(total * 1000);
}

async function probeWithFfprobe(input: string): Promise<number | null> {
  const ffprobe = resolveFfprobeBin();
  return new Promise<number | null>((resolve) => {
    const args = [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      input,
    ];
    const proc = spawn(ffprobe, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    proc.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    proc.on('error', () => resolve(null));
    proc.on('close', (code) => {
      if (code !== 0) {
        resolve(null);
        return;
      }
      const sec = Number.parseFloat(stdout.trim());
      if (Number.isFinite(sec) && sec > 0) {
        resolve(Math.round(sec * 1000));
        return;
      }
      resolve(null);
    });
  });
}

async function probeWithFfmpeg(input: string): Promise<number | null> {
  const ffmpeg = resolveFfmpegBin();
  return new Promise<number | null>((resolve) => {
    const args = ['-hide_banner', '-i', input, '-f', 'null', '-'];
    const proc = spawn(ffmpeg, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    let settled = false;
    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      proc.kill('SIGKILL');
      resolve(value);
    };
    proc.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
      if (stderr.length > 12000) stderr = stderr.slice(-8000);
      const parsed = parseFfmpegDuration(stderr);
      if (parsed) finish(parsed);
    });
    proc.on('error', () => finish(null));
    proc.on('close', () => finish(parseFfmpegDuration(stderr)));
  });
}

/** Read MP4/MOV duration via ffprobe/ffmpeg (buffer or public URL). */
export async function probeVideoDurationMs(
  source: string | Buffer,
): Promise<number | null> {
  let input = typeof source === 'string' ? source : '';
  let tempDir: string | null = null;

  try {
    if (Buffer.isBuffer(source)) {
      tempDir = await mkdtemp(join(tmpdir(), 'screen-cast-probe-'));
      input = join(tempDir, 'input.mp4');
      await writeFile(input, source);
    }

    const fromFfprobe = await probeWithFfprobe(input);
    if (fromFfprobe) return fromFfprobe;
    return await probeWithFfmpeg(input);
  } finally {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
