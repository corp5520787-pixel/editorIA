import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import { STORAGE_ROOT } from './config.ts';

function ensureSafeSegment(segment: string): string {
  if (!/^[a-zA-Z0-9._-]+$/.test(segment) || segment.includes('..')) {
    throw new Error('Identificador de archivo no válido.');
  }
  return segment;
}

export function safeResolveInStorage(...segments: string[]): string {
  const cleaned = segments.map(ensureSafeSegment);
  const resolved = path.resolve(STORAGE_ROOT, ...cleaned);
  if (!resolved.startsWith(STORAGE_ROOT + path.sep)) {
    throw new Error('Acceso fuera del directorio privado de almacenamiento.');
  }
  return resolved;
}

export function getUserProjectDir(userId: string, projectId: string): string {
  const dir = safeResolveInStorage('users', userId, 'projects', projectId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getUserBrollDir(userId: string): string {
  const dir = safeResolveInStorage('users', userId, 'broll');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getProjectSubdir(userId: string, projectId: string, sub: 'clips' | 'thumbs' | 'exports' | 'work'): string {
  const dir = safeResolveInStorage('users', userId, 'projects', projectId, sub);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getClipFilePath(userId: string, projectId: string, storedFilename: string): string {
  return safeResolveInStorage('users', userId, 'projects', projectId, 'clips', storedFilename);
}

export function getThumbFilePath(userId: string, projectId: string, thumbFilename: string): string {
  return safeResolveInStorage('users', userId, 'projects', projectId, 'thumbs', thumbFilename);
}

export function getExportFilePath(userId: string, projectId: string, storedFilename: string): string {
  return safeResolveInStorage('users', userId, 'projects', projectId, 'exports', storedFilename);
}

export function getBrollFilePath(userId: string, storedFilename: string): string {
  return safeResolveInStorage('users', userId, 'broll', storedFilename);
}

export function removeFileSafe(filePath: string): void {
  try {
    if (filePath.startsWith(STORAGE_ROOT + path.sep) && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // ignore cleanup errors
  }
}

export function removeProjectDirectory(userId: string, projectId: string): void {
  try {
    const dir = safeResolveInStorage('users', userId, 'projects', projectId);
    if (dir.startsWith(STORAGE_ROOT + path.sep) && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } catch {
    // ignore cleanup errors
  }
}

export function streamPrivateMediaFile(req: Request, res: Response, filePath: string, mimeType: string, downloadName?: string): void {
  if (!filePath.startsWith(STORAGE_ROOT + path.sep) || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Archivo no encontrado.' });
    return;
  }

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('Accept-Ranges', 'bytes');

  if (downloadName) {
    const safeName = downloadName.replace(/[^a-zA-Z0-9._ -]/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  }

  const range = req.headers.range;
  if (range) {
    const match = range.match(/bytes=(\d*)-(\d*)/);
    if (!match) {
      res.status(416).end();
      return;
    }
    const start = match[1] ? parseInt(match[1], 10) : 0;
    const end = match[2] ? Math.min(parseInt(match[2], 10), fileSize - 1) : fileSize - 1;
    if (start >= fileSize || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Content-Length': chunkSize,
      'Content-Type': mimeType,
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': mimeType,
    });
    fs.createReadStream(filePath).pipe(res);
  }
}
