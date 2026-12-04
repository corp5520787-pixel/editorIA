import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { BrollAsset, BrollPlacement } from '../../shared/types.ts';
import { isPexelsConfigured } from '../config.ts';
import { db } from '../db.ts';
import { getUserBrollDir } from '../storage.ts';
import { generateThumbnail, probeImageDimensions, probeMedia } from '../worker/ffmpeg.ts';

const USER_AGENT = 'AndresAIEditor/1.0 (https://andresaieditor.local)';
const MAX_AUTO_BROLL_BYTES = 28 * 1024 * 1024;
const MAX_AUTO_IMPORTS_PER_JOB = 7;

interface StockCandidate {
  downloadUrl: string;
  mediaType: 'image' | 'video';
  title: string;
  tags: string[];
  source: 'pexels' | 'openverse' | 'wikimedia';
  licenseInfo: string;
  attribution: string;
  sourceUrl: string | null;
  allowedHosts?: string[];
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }
  const ipVer = net.isIP(lower);
  if (ipVer === 4) {
    const parts = lower.split('.').map(Number);
    if (
      parts[0] === 10 ||
      parts[0] === 127 ||
      parts[0] === 0 ||
      (parts[0] === 169 && parts[1] === 254) ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168)
    ) {
      return true;
    }
  }
  if (ipVer === 6) {
    if (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      return true;
    }
  }
  return false;
}

function validateDownloadUrl(rawUrl: string, allowedHosts?: string[]): URL | null {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return null;
    if (isPrivateOrBlockedHost(u.hostname)) return null;
    if (allowedHosts && allowedHosts.length > 0) {
      const ok = allowedHosts.some((h) => u.hostname === h || u.hostname.endsWith('.' + h));
      if (!ok) return null;
    }
    return u;
  } catch {
    return null;
  }
}

function tokenizeKeywords(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
}

function findBestExistingLibraryMatch(query: string, library: BrollAsset[]): BrollAsset | null {
  const qTokens = new Set(tokenizeKeywords(query));
  if (qTokens.size === 0 || library.length === 0) return null;

  let best: BrollAsset | null = null;
  let bestScore = 0;

  for (const asset of library) {
    const assetText = `${asset.title} ${asset.description} ${(asset.tags || []).join(' ')}`;
    const aTokens = tokenizeKeywords(assetText);
    let hits = 0;
    for (const t of aTokens) {
      if (qTokens.has(t)) hits++;
    }
    const score = hits / Math.max(1, qTokens.size);
    if (hits >= 2 || (hits >= 1 && score >= 0.5)) {
      if (score > bestScore) {
        bestScore = score;
        best = asset;
      }
    }
  }
  return best;
}

function buildCleanSearchQuery(rawQuery: string): string {
  const cleaned = rawQuery
    .replace(/["""''()[\]{}:;!?¿¡]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = cleaned.split(' ').filter((w) => w.length >= 2);
  return words.slice(0, 5).join(' ');
}

async function searchPexelsStock(query: string): Promise<StockCandidate[]> {
  if (!isPexelsConfigured()) return [];
  const apiKey = process.env.PEXELS_API_KEY!;
  const candidates: StockCandidate[] = [];
  const allowedHosts = ['images.pexels.com', 'videos.pexels.com', 'player.vimeo.com'];

  // 1. Prefer real HD stock videos from Pexels
  try {
    const resp = await fetch(
      `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=4`,
      {
        headers: { Authorization: apiKey, 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(8000),
      }
    );
    if (resp.ok) {
      const data = (await resp.json()) as { videos?: Array<Record<string, unknown>> };
      for (const v of data.videos || []) {
        const files = Array.isArray(v.video_files) ? (v.video_files as Array<Record<string, unknown>>) : [];
        const hd =
          files.find((f) => Number(f.height) >= 720 && Number(f.height) <= 1080 && String(f.file_type || '').includes('mp4')) ||
          files.find((f) => String(f.file_type || '').includes('mp4')) ||
          files[0];
        const link = String(hd?.link || '');
        if (!link) continue;
        const user = (v.user || {}) as Record<string, unknown>;
        candidates.push({
          downloadUrl: link,
          mediaType: 'video',
          title: `${query} — ${String(user.name || 'Pexels')}`.slice(0, 90),
          tags: tokenizeKeywords(query).slice(0, 6),
          source: 'pexels',
          licenseInfo: 'Pexels License',
          attribution: `Video por ${String(user.name || 'Pexels')} en Pexels`,
          sourceUrl: typeof v.url === 'string' ? v.url : null,
          allowedHosts,
        });
      }
    }
  } catch {
    // continue to photos
  }

  // 2. Also gather HD Pexels photos as fallback
  if (candidates.length === 0) {
    try {
      const resp = await fetch(
        `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=4`,
        {
          headers: { Authorization: apiKey, 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(8000),
        }
      );
      if (resp.ok) {
        const data = (await resp.json()) as { photos?: Array<Record<string, unknown>> };
        for (const p of data.photos || []) {
          const src = (p.src || {}) as Record<string, unknown>;
          const link = String(src.large2x || src.large || '');
          if (!link) continue;
          candidates.push({
            downloadUrl: link,
            mediaType: 'image',
            title: String(p.alt || query).slice(0, 90),
            tags: tokenizeKeywords(query).slice(0, 6),
            source: 'pexels',
            licenseInfo: 'Pexels License',
            attribution: `Foto por ${String(p.photographer || 'Pexels')} en Pexels`,
            sourceUrl: typeof p.url === 'string' ? p.url : null,
            allowedHosts,
          });
        }
      }
    } catch {
      // ignore
    }
  }

  return candidates;
}

async function searchWikimediaStock(query: string): Promise<StockCandidate[]> {
  try {
    const url =
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search` +
      `&gsrsearch=${encodeURIComponent(query)}&gsrnamespace=6&gsrlimit=6` +
      `&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1280&format=json`;

    const resp = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return [];

    const data = (await resp.json()) as {
      query?: { pages?: Record<string, { title?: string; imageinfo?: Array<Record<string, unknown>> }> };
    };
    const pages = Object.values(data.query?.pages || {});
    const candidates: StockCandidate[] = [];

    for (const page of pages) {
      const info = page.imageinfo?.[0];
      if (!info) continue;
      const mime = String(info.mime || '').toLowerCase();
      if (mime !== 'image/jpeg' && mime !== 'image/png' && mime !== 'image/webp') continue;
      const w = Number(info.width || 0);
      const h = Number(info.height || 0);
      if (w < 640 || h < 360) continue;

      const downloadUrl = String(info.thumburl || info.url || '');
      if (!downloadUrl) continue;

      const extMeta = (info.extmetadata || {}) as Record<string, { value?: string }>;
      const license = String(extMeta.LicenseShortName?.value || 'Wikimedia Commons CC').replace(/<[^>]+>/g, '').slice(0, 120);
      const artist = String(extMeta.Artist?.value || 'Wikimedia Commons').replace(/<[^>]+>/g, '').trim().slice(0, 100);
      const cleanTitle = String(page.title || query)
        .replace(/^File:/i, '')
        .replace(/\.[a-z0-9]+$/i, '')
        .replace(/_/g, ' ')
        .trim()
        .slice(0, 90);

      candidates.push({
        downloadUrl,
        mediaType: 'image',
        title: cleanTitle || query.slice(0, 90),
        tags: tokenizeKeywords(`${query} ${cleanTitle}`).slice(0, 6),
        source: 'wikimedia',
        licenseInfo: license || 'Wikimedia Commons',
        attribution: artist ? `${artist} (Wikimedia Commons)` : 'Wikimedia Commons',
        sourceUrl: typeof info.descriptionurl === 'string' ? info.descriptionurl : null,
        allowedHosts: ['upload.wikimedia.org', 'thumb.wikimedia.org'],
      });
    }
    return candidates;
  } catch {
    return [];
  }
}

async function searchOpenverseStock(query: string): Promise<StockCandidate[]> {
  try {
    const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=6&license_type=commercial`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return [];

    const data = (await resp.json()) as { results?: Array<Record<string, unknown>> };
    const candidates: StockCandidate[] = [];

    for (const item of data.results || []) {
      const imgUrl = String(item.url || '');
      if (!imgUrl.startsWith('https://')) continue;
      const w = Number(item.width || 0);
      const h = Number(item.height || 0);
      if ((w > 0 && w < 600) || (h > 0 && h < 340)) continue;
      if (/\.(svg|gif)(\?|$)/i.test(imgUrl)) continue;

      const title = String(item.title || query).trim().slice(0, 90);
      const creator = String(item.creator || 'Openverse').trim().slice(0, 80);
      const license = String(item.license || 'CC').toUpperCase();

      candidates.push({
        downloadUrl: imgUrl,
        mediaType: 'image',
        title: title || query.slice(0, 90),
        tags: tokenizeKeywords(`${query} ${title}`).slice(0, 6),
        source: 'openverse',
        licenseInfo: `Openverse (${license})`,
        attribution: `${creator} vía Openverse (${license})`,
        sourceUrl: typeof item.foreign_landing_url === 'string' ? item.foreign_landing_url : null,
      });
    }
    return candidates;
  } catch {
    return [];
  }
}

async function downloadAndSaveCandidate(
  userId: string,
  candidate: StockCandidate
): Promise<BrollAsset | null> {
  const validUrl = validateDownloadUrl(candidate.downloadUrl, candidate.allowedHosts);
  if (!validUrl) return null;

  try {
    const resp = await fetch(validUrl.toString(), {
      headers: { 'User-Agent': USER_AGENT },
      redirect: 'follow',
      signal: AbortSignal.timeout(14000),
    });
    if (!resp.ok) return null;

    // Validate final redirected URL is still HTTPS & non-private
    if (resp.url) {
      const finalUrl = validateDownloadUrl(resp.url, candidate.allowedHosts);
      if (!finalUrl) return null;
    }

    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    const isVideo = candidate.mediaType === 'video' && contentType.includes('video/');
    const isImage =
      candidate.mediaType === 'image' &&
      (contentType.includes('image/jpeg') ||
        contentType.includes('image/png') ||
        contentType.includes('image/webp') ||
        contentType.includes('image/jpg'));

    if (!isVideo && !isImage) return null;

    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length < 4096 || buf.length > MAX_AUTO_BROLL_BYTES) return null;

    const ext = isVideo
      ? '.mp4'
      : contentType.includes('png')
        ? '.png'
        : contentType.includes('webp')
          ? '.webp'
          : '.jpg';
    const mimeType = isVideo
      ? 'video/mp4'
      : ext === '.png'
        ? 'image/png'
        : ext === '.webp'
          ? 'image/webp'
          : 'image/jpeg';

    const storedFilename = `auto_${candidate.source}_${crypto.randomUUID().slice(0, 12)}${ext}`;
    const brollDir = getUserBrollDir(userId);
    const outPath = path.join(brollDir, storedFilename);
    fs.writeFileSync(outPath, buf);

    let width = 1280;
    let height = 720;
    let duration: number | null = null;
    let thumbFilename: string | null = null;

    try {
      if (isVideo) {
        const meta = await probeMedia(outPath);
        width = meta.displayWidth;
        height = meta.displayHeight;
        duration = meta.duration;
        thumbFilename = `thumb_${path.parse(storedFilename).name}.jpg`;
        await generateThumbnail(outPath, path.join(brollDir, thumbFilename), 0.3).catch(() => {
          thumbFilename = null;
        });
      } else {
        const dims = await probeImageDimensions(outPath);
        width = dims.width;
        height = dims.height;
        if (width < 400 || height < 240) {
          fs.unlinkSync(outPath);
          return null;
        }
        thumbFilename = storedFilename;
      }
    } catch {
      try {
        fs.unlinkSync(outPath);
      } catch {
        // ignore
      }
      return null;
    }

    const id = `brl_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO broll_assets (
        id, user_id, original_name, stored_filename, thumb_filename, media_type, mime_type,
        title, tags_json, description, duration, width, height, source, license_info, attribution, source_url, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      userId,
      storedFilename,
      storedFilename,
      thumbFilename,
      candidate.mediaType,
      mimeType,
      candidate.title,
      JSON.stringify(candidate.tags),
      candidate.attribution,
      duration,
      width,
      height,
      candidate.source,
      candidate.licenseInfo,
      candidate.attribution,
      candidate.sourceUrl,
      now
    );

    return {
      id,
      userId,
      originalName: storedFilename,
      storedFilename,
      thumbFilename,
      mediaType: candidate.mediaType,
      mimeType,
      title: candidate.title,
      tags: candidate.tags,
      description: candidate.attribution,
      duration,
      width,
      height,
      source: candidate.source,
      licenseInfo: candidate.licenseInfo,
      attribution: candidate.attribution,
      sourceUrl: candidate.sourceUrl,
      createdAt: now,
    };
  } catch {
    return null;
  }
}

/**
 * Automatically resolves and downloads real commercial-licensed B-roll assets
 * for unmatched AI placements (User Library -> Pexels -> Wikimedia Commons -> Openverse).
 */
export async function autoFulfillBrollPlacements(params: {
  userId: string;
  placements: BrollPlacement[];
  existingLibrary: BrollAsset[];
  brollEnabled: boolean;
}): Promise<{ placements: BrollPlacement[]; importedAssets: BrollAsset[] }> {
  const library: BrollAsset[] = [...params.existingLibrary];
  const importedAssets: BrollAsset[] = [];
  const queryCache = new Map<string, BrollAsset | null>();
  const usedAssetIds = new Set<string>();
  const updated: BrollPlacement[] = [];

  for (const placement of params.placements) {
    // Already matched to a valid asset
    if (placement.assetId && placement.status === 'matched') {
      usedAssetIds.add(placement.assetId);
      updated.push(placement);
      continue;
    }

    const cleanQuery = buildCleanSearchQuery(placement.suggestedQuery || placement.reason || '');
    if (!cleanQuery) {
      updated.push(placement);
      continue;
    }

    const cacheKey = cleanQuery.toLowerCase();
    let matchedAsset: BrollAsset | null = queryCache.has(cacheKey)
      ? queryCache.get(cacheKey) || null
      : null;

    // 1. Check existing library (preferring unused assets for visual variety)
    if (!matchedAsset) {
      const unusedPool = library.filter((a) => !usedAssetIds.has(a.id));
      matchedAsset =
        findBestExistingLibraryMatch(cleanQuery, unusedPool) ||
        findBestExistingLibraryMatch(cleanQuery, library);
    }

    // 2. Fetch real stock B-roll automatically (Pexels -> Wikimedia Commons -> Openverse)
    if (!matchedAsset && importedAssets.length < MAX_AUTO_IMPORTS_PER_JOB) {
      const candidateLists = [
        await searchPexelsStock(cleanQuery),
        await searchWikimediaStock(cleanQuery),
        await searchOpenverseStock(cleanQuery),
      ];

      // If multi-word query yielded nothing, retry with top 2 keywords
      const flatInitial = candidateLists.flat();
      let allCandidates = flatInitial;
      if (allCandidates.length === 0) {
        const shortQuery = cleanQuery.split(' ').slice(0, 2).join(' ');
        if (shortQuery && shortQuery !== cleanQuery) {
          allCandidates = [
            ...(await searchPexelsStock(shortQuery)),
            ...(await searchWikimediaStock(shortQuery)),
            ...(await searchOpenverseStock(shortQuery)),
          ];
        }
      }

      for (const cand of allCandidates.slice(0, 5)) {
        const saved = await downloadAndSaveCandidate(params.userId, cand);
        if (saved) {
          matchedAsset = saved;
          library.unshift(saved);
          importedAssets.push(saved);
          break;
        }
      }
      queryCache.set(cacheKey, matchedAsset);
    }

    if (matchedAsset) {
      usedAssetIds.add(matchedAsset.id);
      const sourceLabel =
        matchedAsset.source === 'pexels'
          ? 'Pexels'
          : matchedAsset.source === 'wikimedia'
            ? 'Wikimedia Commons'
            : matchedAsset.source === 'openverse'
              ? 'Openverse'
              : 'Biblioteca local';
      updated.push({
        ...placement,
        assetId: matchedAsset.id,
        assetTitle: matchedAsset.title,
        status: 'matched',
        enabled: params.brollEnabled,
        reason: placement.reason.replace(/\s*\(Sin recurso compatible[^)]*\)/i, '').trim() +
          ` · Recurso asignado automáticamente (${sourceLabel}).`,
      });
    } else {
      updated.push(placement);
    }
  }

  return { placements: updated, importedAssets };
}
