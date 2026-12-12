import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { env } from "./env.js";

export async function ensureUploadDir(): Promise<void> {
  await mkdir(env.uploadDir, { recursive: true });
}

export async function saveUpload(buffer: Buffer): Promise<string> {
  await ensureUploadDir();
  const filePath = path.join(env.uploadDir, `${randomUUID()}.pdf`);
  await writeFile(filePath, buffer, { mode: 0o600 });
  return filePath;
}

export function isManagedPath(filePath: string): boolean {
  const root = path.resolve(env.uploadDir) + path.sep;
  return path.resolve(filePath).startsWith(root);
}

export async function removeUpload(filePath: string): Promise<void> {
  if (!isManagedPath(filePath)) throw new Error(`refusing to delete outside upload dir: ${filePath}`);
  await rm(filePath, { force: true });
}
