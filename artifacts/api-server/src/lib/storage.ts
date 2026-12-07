import { z } from "zod";
import {
  S3Client,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
  GetObjectCommand,
  PutObjectCommand,
  ListObjectsV2Command,
  DeleteObjectsCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createReadStream, createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";

/**
 * Object storage abstraction over Cloudflare R2's S3-compatible API.
 *
 * - Credentials live ONLY here, server-side. Presigned URLs are short-lived
 *   upload authorizations, never read access to the bucket.
 * - The bucket is private: nothing in this file makes an object public.
 * - Keys are built exclusively by the helpers below (randomized — user file
 *   names never become paths).
 * - Tests inject an in-memory implementation via setStorageForTest(); the R2
 *   implementation itself is only exercised against a real account (documented
 *   as an external blocker until credentials exist).
 */

const R2Env = z.object({
  R2_ACCOUNT_ID: z.string().min(1).optional(),
  R2_ACCESS_KEY_ID: z.string().min(1).optional(),
  R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  R2_BUCKET: z.string().min(1).optional(),
  R2_ENDPOINT: z.string().url().optional(),
});

export type R2Config = z.infer<typeof R2Env>;

export function r2Config(): R2Config {
  return R2Env.parse(process.env);
}

export function storageConfigured(): boolean {
  const c = r2Config();
  return Boolean(
    c.R2_ACCOUNT_ID &&
      c.R2_ACCESS_KEY_ID &&
      c.R2_SECRET_ACCESS_KEY &&
      c.R2_BUCKET,
  );
}

// ── Object key layout (private bucket, one prefix per asset class) ──────────

export const KEY_PREFIXES = {
  original: "originals", // raw uploaded videos
  processed: "processed", // HLS master + variant playlists + segments
  thumbnail: "thumbnails", // generated video thumbnails / course covers
  attachment: "attachments", // course files
} as const;

export function originalKey(lessonId: string, ext: string): string {
  return `${KEY_PREFIXES.original}/${lessonId}/${randomUUID()}.${ext}`;
}

export function processedPrefix(lessonId: string): string {
  return `${KEY_PREFIXES.processed}/${lessonId}/`;
}

export function manifestKey(lessonId: string): string {
  return `${processedPrefix(lessonId)}master.m3u8`;
}

export function videoThumbnailKey(lessonId: string): string {
  return `${KEY_PREFIXES.thumbnail}/${lessonId}/${randomUUID()}.jpg`;
}

// ── Validation constants ────────────────────────────────────────────────────

/** Allowed original-video uploads (extension + MIME, both checked). */
export const ALLOWED_VIDEO = {
  exts: ["mp4", "webm", "mov"],
  mimes: ["video/mp4", "video/webm", "video/quicktime"],
} as const;

// 4 GiB ceiling — larger than anything a KVM2 host should process at once.
export const MAX_UPLOAD_BYTES =
  Number(process.env.VIDEO_MAX_UPLOAD_BYTES) || 4 * 1024 * 1024 * 1024;

/** Abandoned multipart uploads die after this TTL (hours). */
export const UPLOAD_TTL_HOURS = Number(process.env.VIDEO_UPLOAD_TTL_HOURS) || 24;

// S3 multipart minimum part size is 5 MiB (last part exempt); 8 MiB keeps
// part counts low for multi-GB videos while bounding per-request memory.
export const PART_SIZE_BYTES = 8 * 1024 * 1024;
export const MAX_PARTS = 10_000;

export function allowedUpload(fileName: string, mimeType: string, sizeBytes: number): string | null {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (!(ALLOWED_VIDEO.exts as readonly string[]).includes(ext)) return "unsupported_extension";
  if (!(ALLOWED_VIDEO.mimes as readonly string[]).includes(mimeType)) return "unsupported_mime";
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) return "invalid_size";
  if (sizeBytes > MAX_UPLOAD_BYTES) return "file_too_large";
  if (Math.ceil(sizeBytes / PART_SIZE_BYTES) > MAX_PARTS) return "file_too_large";
  return null;
}

// ── Storage interface ───────────────────────────────────────────────────────

export interface CompletedPart {
  partNumber: number;
  etag: string;
}

export interface Storage {
  /** Starts a multipart upload; returns the storage-side upload id. */
  createMultipart(key: string, contentType: string): Promise<string>;
  /** Short-lived, single-part upload authorization for the browser. */
  presignPart(uploadId: string, key: string, partNumber: number): Promise<string>;
  completeMultipart(uploadId: string, key: string, parts: CompletedPart[]): Promise<void>;
  abortMultipart(uploadId: string, key: string): Promise<void>;
  /** Server-side write (worker output: playlists, segments, thumbnails). */
  putObject(key: string, body: Uint8Array | string, contentType: string): Promise<void>;
  /** Reads a whole object (playlists/thumbnails — never huge segments in tests). */
  getObject(key: string): Promise<Uint8Array>;
  headObject(key: string): Promise<{ size: number } | null>;
  /** Streams a large object to a local file (worker download of originals). */
  getObjectToFile(key: string, filePath: string): Promise<void>;
  /** Streams a local file up (worker upload of encoded segments). */
  putFile(key: string, filePath: string, contentType: string): Promise<void>;
  /** Best-effort delete of every object under a prefix (replacement cleanup). */
  deletePrefix(prefix: string): Promise<void>;
  /** Short-lived READ authorization for one private object (owner review). */
  getSignedReadUrl(key: string, expiresInSeconds: number): Promise<string>;
}

// ── R2 (production) implementation ──────────────────────────────────────────

class R2Storage implements Storage {
  private client: S3Client | null = null;
  private bucket: string | null = null;

  private ensure(): { client: S3Client; bucket: string } {
    const cfg = r2Config();
    if (
      !cfg.R2_ACCOUNT_ID ||
      !cfg.R2_ACCESS_KEY_ID ||
      !cfg.R2_SECRET_ACCESS_KEY ||
      !cfg.R2_BUCKET
    ) {
      throw new Error("storage_not_configured");
    }
    if (!this.client) {
      this.client = new S3Client({
        region: "auto",
        endpoint:
          cfg.R2_ENDPOINT ?? `https://${cfg.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: cfg.R2_ACCESS_KEY_ID,
          secretAccessKey: cfg.R2_SECRET_ACCESS_KEY,
        },
      });
      this.bucket = cfg.R2_BUCKET;
    }
    return { client: this.client, bucket: this.bucket ?? cfg.R2_BUCKET };
  }

  async createMultipart(key: string, contentType: string): Promise<string> {
    const { client, bucket } = this.ensure();
    const res = await client.send(
      new CreateMultipartUploadCommand({ Bucket: bucket, Key: key, ContentType: contentType }),
    );
    if (!res.UploadId) throw new Error("storage_error");
    return res.UploadId;
  }

  async presignPart(uploadId: string, key: string, partNumber: number): Promise<string> {
    const { client, bucket } = this.ensure();
    return getSignedUrl(
      client,
      new UploadPartCommand({
        Bucket: bucket,
        Key: key,
        UploadId: uploadId,
        PartNumber: partNumber,
      }),
      { expiresIn: 900 }, // 15 minutes to push one part
    );
  }

  async completeMultipart(uploadId: string, key: string, parts: CompletedPart[]): Promise<void> {
    const { client, bucket } = this.ensure();
    await client.send(
      new CompleteMultipartUploadCommand({
        Bucket: bucket,
        Key: key,
        UploadId: uploadId,
        MultipartUpload: {
          Parts: parts
            .slice()
            .sort((a, b) => a.partNumber - b.partNumber)
            .map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })),
        },
      }),
    );
  }

  async abortMultipart(uploadId: string, key: string): Promise<void> {
    const { client, bucket } = this.ensure();
    await client.send(
      new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId }),
    );
  }

  async putObject(key: string, body: Uint8Array | string, contentType: string): Promise<void> {
    const { client, bucket } = this.ensure();
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async getObject(key: string): Promise<Uint8Array> {
    const { client, bucket } = this.ensure();
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) throw new Error("object_not_found");
    return new Uint8Array(await res.Body.transformToByteArray());
  }

  async headObject(key: string): Promise<{ size: number } | null> {
    const { client, bucket } = this.ensure();
    try {
      const res = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      return { size: res.ContentLength ?? 0 };
    } catch {
      return null;
    }
  }

  async getObjectToFile(key: string, filePath: string): Promise<void> {
    const { client, bucket } = this.ensure();
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) throw new Error("object_not_found");
    await pipeline(res.Body as unknown as NodeJS.ReadableStream, createWriteStream(filePath));
  }

  async putFile(key: string, filePath: string, contentType: string): Promise<void> {
    const { client, bucket } = this.ensure();
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: createReadStream(filePath),
        ContentType: contentType,
      }),
    );
  }

  async deletePrefix(prefix: string): Promise<void> {
    const { client, bucket } = this.ensure();
    let token: string | undefined;
    do {
      const list = await client.send(
        new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }),
      );
      const keys = (list.Contents ?? []).map((o) => o.Key).filter((k): k is string => Boolean(k));
      if (keys.length) {
        await client.send(
          new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
          }),
        );
      }
      token = list.IsTruncated ? list.NextContinuationToken : undefined;
    } while (token);
  }

  async getSignedReadUrl(key: string, expiresInSeconds: number): Promise<string> {
    const { client, bucket } = this.ensure();
    return getSignedUrl(
      client,
      new GetObjectCommand({ Bucket: bucket, Key: key }),
      { expiresIn: expiresInSeconds },
    );
  }
}

// ── Pluggable singleton (tests swap the implementation) ─────────────────────

let storage: Storage = new R2Storage();

export function getStorage(): Storage {
  if (!storageConfigured() && process.env.NODE_ENV !== "test") {
    // Fail loudly instead of silently returning "503" from every route.
    throw new Error("storage_not_configured");
  }
  return storage;
}

export function setStorageForTest(s: Storage): void {
  storage = s;
}

/** Restores the real R2 implementation (test teardown). */
export function resetStorage(): void {
  storage = new R2Storage();
}
