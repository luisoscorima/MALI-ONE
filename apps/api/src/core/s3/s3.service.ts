import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3ServiceException,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'crypto';
import { addAbortListener } from 'node:events';
import { Readable } from 'stream';
import { optionalAwsCredentials } from '../aws/aws-client-options';

@Injectable()
export class S3Service {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly region: string;
  private readonly publicRead: boolean;

  constructor(private readonly config: ConfigService) {
    this.region = config.getOrThrow<string>('AWS_REGION');
    this.bucket = config.getOrThrow<string>('AWS_S3_BUCKET');
    this.publicRead = config.get<string>('S3_PUBLIC_READ') === 'true';

    const credentials = optionalAwsCredentials(config, 'AWS');
    this.client = new S3Client({
      region: this.region,
      // Avoid the optional checksum header on PutObject in the deployed runtime.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      ...(credentials ? { credentials } : {}),
    });
  }

  buildKey(fileName: string): string {
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    return `uploads/${year}/${month}/${randomUUID()}-${safeName}`;
  }

  buildScreenCastKey(fileName: string): string {
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    return `screen-cast/${year}/${month}/${randomUUID()}-${safeName}`;
  }

  buildQrLogoKey(linkId: string, fileName: string): string {
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    return `qr-logos/${linkId}/${randomUUID()}-${safeName}`;
  }

  buildNewsletterAssetKey(slugOrBrand: string, fileName: string): string {
    const scope = slugOrBrand.replace(/[^a-zA-Z0-9._-]/g, '_');
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    return `newsletters/${scope}/${randomUUID()}-${safeName}`;
  }

  getPublicUrl(key: string): string {
    return `https://${this.bucket}.s3.${this.region}.amazonaws.com/${key}`;
  }

  async isPubliclyReadable(key: string): Promise<boolean> {
    const response = await fetch(this.getPublicUrl(key), {
      method: 'HEAD',
      redirect: 'error',
      signal: AbortSignal.timeout(5_000),
    });
    return response.ok;
  }

  async uploadFile(
    key: string,
    body: Buffer,
    mimeType: string,
    abortSignal?: AbortSignal,
  ): Promise<string> {
    // Do not set object ACL: modern buckets use "Bucket owner enforced"
    // (ACLs disabled). Public access comes from bucket policy when
    // S3_PUBLIC_READ=true.
    await this.sendWrite(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: mimeType,
        ContentLength: body.length,
      }),
      abortSignal,
    );

    if (this.publicRead) {
      return this.getPublicUrl(key);
    }

    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      { expiresIn: 60 * 60 * 24 * 7 },
    );
  }

  async deleteFile(key: string, abortSignal?: AbortSignal): Promise<void> {
    await this.sendWrite(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
      abortSignal,
    );
  }

  async headFile(key: string, abortSignal?: AbortSignal) {
    try {
      return await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
        { abortSignal },
      );
    } catch (error) {
      if (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404) {
        return null;
      }
      throw error;
    }
  }

  /** Publish an immutable object without overwriting the winner of a concurrent upload. */
  async putFileIfAbsent(
    key: string,
    body: Buffer,
    mimeType: string,
    metadata: Record<string, string>,
    abortSignal: AbortSignal,
  ): Promise<boolean> {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      Body: body,
      ContentType: mimeType,
      ContentLength: body.length,
      Metadata: metadata,
      IfNoneMatch: '*',
    });
    for (let attempt = 0; ; attempt += 1) {
      try {
        await this.sendWrite(command, abortSignal);
        return true;
      } catch (error) {
        if (!(error instanceof S3ServiceException)) throw error;
        if (error.$metadata.httpStatusCode === 412) return false;
        if (error.$metadata.httpStatusCode !== 409 || attempt >= 1) throw error;
      }
    }
  }

  private async sendWrite(
    command: PutObjectCommand | DeleteObjectCommand,
    abortSignal?: AbortSignal,
  ): Promise<void> {
    if (!abortSignal) {
      await this.client.send(command);
      return;
    }

    abortSignal.throwIfAborted();
    let rejectOnAbort!: (reason: unknown) => void;
    const aborted = new Promise<never>((_, reject) => {
      rejectOnAbort = reject;
    });
    const listener = addAbortListener(abortSignal, () => rejectOnAbort(abortSignal.reason));
    try {
      // End the caller's wait even if the SDK is sleeping before a retry.
      await Promise.race([this.client.send(command, { abortSignal }), aborted]);
    } finally {
      listener[Symbol.dispose]();
    }
  }

  async getReadableUrl(key: string): Promise<string> {
    if (this.publicRead) {
      return `https://${this.bucket}.s3.${this.region}.amazonaws.com/${key}`;
    }

    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      { expiresIn: 60 * 60 * 24 * 7 },
    );
  }

  /**
   * Pipe an object straight from S3 instead of materialising it. A 20 MB clip
   * held in a Buffer while a slow kiosk drains it pins memory for minutes and
   * the resulting GC pauses freeze the event loop, which takes every open
   * WebSocket down with it. Range is forwarded so players can seek.
   */
  async getFileStream(
    key: string,
    range?: string,
    bucket = this.bucket,
    signal?: AbortSignal,
  ): Promise<{
    stream: Readable;
    contentType: string;
    contentLength?: number;
    contentRange?: string;
    etag?: string;
    lastModified?: string;
  }> {
    const result = await this.client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        ...(range ? { Range: range } : {}),
      }),
      { abortSignal: signal },
    );
    const body = result.Body;
    if (!body || !(body instanceof Readable)) {
      throw new Error(`Objeto S3 no transmitible: ${key}`);
    }
    return {
      stream: body,
      contentType: result.ContentType ?? 'application/octet-stream',
      contentLength: result.ContentLength,
      contentRange: result.ContentRange,
      etag: result.ETag,
      lastModified: result.LastModified?.toUTCString(),
    };
  }

  async getFileBuffer(
    key: string,
  ): Promise<{ buffer: Buffer; contentType: string }> {
    const result = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    );
    const bytes = await result.Body?.transformToByteArray();
    if (!bytes) {
      throw new Error(`Objeto S3 vacío: ${key}`);
    }
    return {
      buffer: Buffer.from(bytes),
      contentType: result.ContentType ?? 'application/octet-stream',
    };
  }
}
