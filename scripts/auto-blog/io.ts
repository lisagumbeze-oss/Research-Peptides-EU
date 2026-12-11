import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export function ensureDir(dirPath: string): void {
  fs.mkdirSync(dirPath, { recursive: true });
}

export function readJsonFile<T>(filePath: string): T {
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw) as T;
}

export function readJsonOrNull<T>(filePath: string): T | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    return readJsonFile<T>(filePath);
  } catch {
    return null;
  }
}

export function writeJsonFile(filePath: string, data: unknown): void {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

export function appendLogLine(filePath: string, line: string): void {
  ensureDir(path.dirname(filePath));
  fs.appendFileSync(filePath, `${line.replace(/\r?\n/g, ' ')}\n`, 'utf8');
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function slugify(text: string, maxLen = 72): string {
  const clean = String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!clean) return 'research-post';
  if (clean.length <= maxLen) return clean;
  return clean.slice(0, maxLen).replace(/-[^-]*$/, '') || clean.slice(0, maxLen);
}

export function stripMarkdownToWords(markdown: string): string[] {
  const plain = String(markdown || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .toLowerCase();
  return plain.split(/\s+/).filter(Boolean);
}

export function extractMarkdownLinks(markdown: string): Array<{ anchor: string; href: string }> {
  const links: Array<{ anchor: string; href: string }> = [];
  const regex = /(?<!!)\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(markdown)) !== null) {
    links.push({ anchor: match[1].trim(), href: match[2].trim() });
  }
  return links;
}

export async function withFileLock<T>(
  lockPath: string,
  fn: () => Promise<T>,
  staleMs = 15 * 60 * 1000,
): Promise<T> {
  ensureDir(path.dirname(lockPath));
  if (fs.existsSync(lockPath)) {
    const stat = fs.statSync(lockPath);
    if (Date.now() - stat.mtimeMs < staleMs) {
      throw new Error(`Lock active (${lockPath}); another auto-blog run is in progress.`);
    }
    fs.unlinkSync(lockPath);
  }
  fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }), 'utf8');
  try {
    return await fn();
  } finally {
    if (fs.existsSync(lockPath)) fs.unlinkSync(lockPath);
  }
}
