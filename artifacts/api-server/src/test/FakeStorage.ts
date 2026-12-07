import { readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import type { CompletedPart, Storage } from "../lib/storage";

/**
 * In-memory Storage double for tests — honours the same contract as R2
 * (multipart lifecycle, prefix deletes, file streaming) without touching the
 * network. This proves OUR logic, NOT live R2 integration: real-account
 * verification remains an external blocker (documented in the status doc).
 */
export class FakeStorage implements Storage {
  objects = new Map<string, Uint8Array>();
  multiparts = new Map<string, { key: string; parts: Map<number, Uint8Array> }>();
  abortedUploadIds: string[] = [];
  /** Presigned URLs issued — tests can assert part authorizations happened. */
  issuedParts: Array<{ uploadId: string; key: string; partNumber: number }> = [];

  async createMultipart(key: string, _contentType: string): Promise<string> {
    const id = randomUUID();
    this.multiparts.set(id, { key, parts: new Map() });
    return id;
  }

  async presignPart(uploadId: string, key: string, partNumber: number): Promise<string> {
    if (!this.multiparts.has(uploadId)) throw new Error("storage_error");
    this.issuedParts.push({ uploadId, key, partNumber });
    return `fake-r2://part/${uploadId}/${partNumber}?sig=test`;
  }

  /** Test helper: simulates the browser PUT of one part. */
  async sendPart(uploadId: string, partNumber: number, data: Uint8Array): Promise<void> {
    const mp = this.multiparts.get(uploadId);
    if (!mp) throw new Error("no_such_multipart");
    mp.parts.set(partNumber, data);
  }

  async completeMultipart(uploadId: string, key: string, parts: CompletedPart[]): Promise<void> {
    const mp = this.multiparts.get(uploadId);
    if (!mp || mp.key !== key) throw new Error("storage_error");
    const ordered = parts.slice().sort((a, b) => a.partNumber - b.partNumber);
    const total = ordered.reduce((n, p) => {
      const part = mp.parts.get(p.partNumber);
      if (!part) throw new Error("missing_part");
      return n + part.length;
    }, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const p of ordered) {
      const part = mp.parts.get(p.partNumber)!;
      out.set(part, offset);
      offset += part.length;
    }
    this.objects.set(key, out);
    this.multiparts.delete(uploadId);
  }

  async abortMultipart(uploadId: string, _key: string): Promise<void> {
    this.abortedUploadIds.push(uploadId);
    this.multiparts.delete(uploadId);
  }

  async putObject(key: string, body: Uint8Array | string, _contentType: string): Promise<void> {
    this.objects.set(
      key,
      typeof body === "string" ? new TextEncoder().encode(body) : body,
    );
  }

  async getObject(key: string): Promise<Uint8Array> {
    const obj = this.objects.get(key);
    if (!obj) throw new Error("object_not_found");
    return obj;
  }

  async headObject(key: string): Promise<{ size: number } | null> {
    const obj = this.objects.get(key);
    return obj ? { size: obj.length } : null;
  }

  async getObjectToFile(key: string, filePath: string): Promise<void> {
    const obj = await this.getObject(key);
    await writeFile(filePath, obj);
  }

  async putFile(key: string, filePath: string, _contentType: string): Promise<void> {
    this.objects.set(key, new Uint8Array(await readFile(filePath)));
  }

  async deletePrefix(prefix: string): Promise<void> {
    for (const key of [...this.objects.keys()]) {
      if (key.startsWith(prefix)) this.objects.delete(key);
    }
  }

  /** Test double for owner-only temporary receipt access. */
  async getSignedReadUrl(key: string, expiresInSeconds: number): Promise<string> {
    if (!this.objects.has(key)) throw new Error("object_not_found");
    return `fake-r2://read/${key}?expires=${expiresInSeconds}`;
  }

  text(key: string): string {
    const obj = this.objects.get(key);
    if (!obj) throw new Error(`missing ${key}`);
    return new TextDecoder().decode(obj);
  }
}
