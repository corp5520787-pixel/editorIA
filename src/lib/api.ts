import type {
  AiAnalysisConfig,
  AiProviderId,
  BrollAsset,
  ContentType,
  EditPlan,
  EditSettings,
  JobRecord,
  ProjectDetailResponse,
  ProjectListItem,
  ProjectPreset,
  SystemCapabilities,
  UserInfo,
} from '../../shared/types';

// Keep auth token strictly in JS memory (never localStorage/sessionStorage)
let authToken: string | null = null;
const mediaTokenCache = new Map<string, { token: string; expiresAt: number }>();

export function setAuthToken(token: string | null): void {
  authToken = token;
  if (!token) {
    mediaTokenCache.clear();
  }
}

export function getAuthToken(): string | null {
  return authToken;
}

async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const resp = await fetch(url, { ...init, headers, credentials: 'same-origin' });
  const text = await resp.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text };
  }

  if (!resp.ok) {
    const errMsg =
      typeof data === 'object' && data && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Error del servidor (${resp.status})`;
    throw new Error(errMsg);
  }

  return data as T;
}

export async function getSignedMediaToken(resourceId: string): Promise<string> {
  const cached = mediaTokenCache.get(resourceId);
  if (cached && cached.expiresAt > Date.now() + 60_000) {
    return cached.token;
  }
  const res = await apiFetch<{ token: string }>('/api/media/sign', {
    method: 'POST',
    body: JSON.stringify({ resourceId }),
  });
  mediaTokenCache.set(resourceId, { token: res.token, expiresAt: Date.now() + 50 * 60_000 });
  return res.token;
}

export const api = {
  getCapabilities: () => apiFetch<SystemCapabilities>('/api/system/capabilities'),

  register: (payload: { name: string; email: string; password: string }) =>
    apiFetch<{ user: UserInfo; token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    apiFetch<{ user: UserInfo; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: () => apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  me: () => apiFetch<{ user: UserInfo }>('/api/auth/me'),

  listProjects: () =>
    apiFetch<{ projects: ProjectListItem[] }>('/api/projects'),

  createProject: (name: string, preset: ProjectPreset = 'reel_vertical', aiAnalysis?: AiAnalysisConfig) =>
    apiFetch<ProjectDetailResponse>('/api/projects', {
      method: 'POST',
      body: JSON.stringify({ name, preset, ...(aiAnalysis ? { aiAnalysis } : {}) }),
    }),

  getProject: (id: string) => apiFetch<ProjectDetailResponse>(`/api/projects/${id}`),

  updateProject: (
    id: string,
    payload: { name?: string; settings?: EditSettings; plan?: EditPlan }
  ) =>
    apiFetch<ProjectDetailResponse>(`/api/projects/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteProject: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/projects/${id}`, { method: 'DELETE' }),

  uploadClipWithProgress: (
    projectId: string,
    file: File,
    onProgress: (percent: number) => void
  ): Promise<ProjectDetailResponse> => {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/projects/${projectId}/clips`);
      xhr.withCredentials = true;
      xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
      if (authToken) {
        xhr.setRequestHeader('Authorization', `Bearer ${authToken}`);
      }
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          onProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      };
      xhr.onload = () => {
        try {
          const json = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(json as ProjectDetailResponse);
          } else {
            reject(new Error(json.error || `Error al subir video (${xhr.status})`));
          }
        } catch {
          reject(new Error(`Error inesperado al subir video (${xhr.status})`));
        }
      };
      xhr.onerror = () => reject(new Error('Error de conexión durante la subida del archivo.'));
      const form = new FormData();
      form.append('file', file);
      xhr.send(form);
    });
  },

  reorderClips: (projectId: string, clipIds: string[]) =>
    apiFetch<ProjectDetailResponse>(`/api/projects/${projectId}/clips/reorder`, {
      method: 'PATCH',
      body: JSON.stringify({ clipIds }),
    }),

  updateClipContentType: (projectId: string, clipId: string, contentType: ContentType) =>
    apiFetch<ProjectDetailResponse>(`/api/projects/${projectId}/clips/${clipId}`, {
      method: 'PATCH',
      body: JSON.stringify({ contentType }),
    }),

  deleteClip: (projectId: string, clipId: string) =>
    apiFetch<ProjectDetailResponse>(`/api/projects/${projectId}/clips/${clipId}`, {
      method: 'DELETE',
    }),

  detectSilences: (projectId: string) =>
    apiFetch<{ job: JobRecord; deduplicated: boolean }>(`/api/projects/${projectId}/detect-silences`, {
      method: 'POST',
    }),

  analyzeProject: (projectId: string, aiConfig?: { provider: string; model: string }) =>
    apiFetch<{ job: JobRecord; deduplicated: boolean }>(`/api/projects/${projectId}/analyze`, {
      method: 'POST',
      body: aiConfig ? JSON.stringify(aiConfig) : undefined,
    }),

  startAutoEdit: (
    projectId: string,
    options?: { provider?: AiProviderId; model?: string; forceReanalyze?: boolean }
  ) =>
    apiFetch<{ job: JobRecord; deduplicated: boolean }>(`/api/projects/${projectId}/auto-edit`, {
      method: 'POST',
      body: JSON.stringify(options || {}),
    }),

  renderPreview: (projectId: string) =>
    apiFetch<{ job: JobRecord; deduplicated: boolean }>(`/api/projects/${projectId}/render-preview`, {
      method: 'POST',
    }),

  exportVideo: (projectId: string) =>
    apiFetch<{ job: JobRecord; deduplicated: boolean }>(`/api/projects/${projectId}/export`, {
      method: 'POST',
    }),

  getProjectJobs: (projectId: string) =>
    apiFetch<{ jobs: JobRecord[] }>(`/api/projects/${projectId}/jobs`),

  cancelJob: (jobId: string) =>
    apiFetch<{ job: JobRecord }>(`/api/jobs/${jobId}/cancel`, { method: 'POST' }),

  listBroll: () => apiFetch<{ assets: BrollAsset[] }>('/api/broll'),

  uploadBroll: (
    file: File,
    meta: { title: string; tags: string; description: string },
    onProgress?: (pct: number) => void
  ): Promise<{ asset: BrollAsset }> => {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/broll');
      xhr.withCredentials = true;
      xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
      if (authToken) {
        xhr.setRequestHeader('Authorization', `Bearer ${authToken}`);
      }
      xhr.upload.onprogress = (ev) => {
        if (onProgress && ev.lengthComputable && ev.total > 0) {
          onProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      };
      xhr.onload = () => {
        try {
          const json = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300) resolve(json as { asset: BrollAsset });
          else reject(new Error(json.error || 'Error subiendo recurso B-roll.'));
        } catch {
          reject(new Error('Respuesta inválida del servidor.'));
        }
      };
      xhr.onerror = () => reject(new Error('Error de red al subir recurso B-roll.'));
      const form = new FormData();
      form.append('file', file);
      form.append('title', meta.title);
      form.append('tags', meta.tags);
      form.append('description', meta.description);
      xhr.send(form);
    });
  },

  deleteBroll: (id: string) => apiFetch<{ deleted: boolean }>(`/api/broll/${id}`, { method: 'DELETE' }),

  searchExternalBroll: (q: string, type: 'photo' | 'video') =>
    apiFetch<{
      provider: string;
      license: string;
      results: Array<{
        externalId: string;
        mediaType: 'image' | 'video';
        title: string;
        previewImage: string;
        downloadUrl: string;
        width: number;
        height: number;
        duration: number | null;
        attribution: string;
        sourceUrl: string;
        licenseInfo: string;
      }>;
    }>(`/api/broll/external/search?q=${encodeURIComponent(q)}&type=${type}`),

  importExternalBroll: (payload: {
    downloadUrl: string;
    mediaType: 'image' | 'video';
    title: string;
    tags: string[];
    attribution: string;
    licenseInfo: string;
    sourceUrl?: string;
  }) =>
    apiFetch<{ asset: BrollAsset }>('/api/broll/external/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

export function formatTimecode(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
