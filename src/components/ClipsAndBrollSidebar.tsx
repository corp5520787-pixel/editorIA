import React, { useEffect, useState } from 'react';
import {
  Upload,
  GripVertical,
  Trash2,
  AlertTriangle,
  Image as ImageIcon,
  Film,
  Search,
  Download,
  VolumeX,
} from 'lucide-react';
import { api, formatBytes, formatTimecode, getSignedMediaToken } from '../lib/api';
import type {
  AspectFormat,
  BrollAsset,
  ClipRecord,
  ContentType,
  FitMode,
  SystemCapabilities,
} from '../../shared/types';

interface ClipsAndBrollSidebarProps {
  projectId: string;
  clips: ClipRecord[];
  selectedClipId: string | null;
  hasMixedFormats: boolean;
  aspectFormat: AspectFormat;
  fitMode: FitMode;
  brollAssets: BrollAsset[];
  capabilities: SystemCapabilities | null;
  onSelectClip: (clipId: string) => void;
  onClipsChanged: () => Promise<void>;
  onBrollChanged: () => Promise<void>;
  onUploadClip: (file: File, onProgress: (pct: number) => void) => Promise<void>;
  onReorderClips: (clipIds: string[]) => Promise<void>;
  onUpdateClipContentType: (clipId: string, contentType: ContentType) => Promise<void>;
  onDeleteClip: (clipId: string) => Promise<void>;
  onUpdateFormatAndFit: (aspectFormat: AspectFormat, fitMode: FitMode) => void;
}

const CONTENT_TYPE_LABELS: Record<ContentType, string> = {
  persona_camara: 'Persona hablando a cámara',
  grabacion_pantalla: 'Grabación de pantalla',
  video_mixto: 'Video mixto',
};

const ORIENTATION_LABELS = {
  horizontal: 'Horizontal',
  vertical: 'Vertical',
  cuadrado: 'Cuadrado',
};

export function ClipsAndBrollSidebar({
  projectId,
  clips,
  selectedClipId,
  hasMixedFormats,
  aspectFormat,
  fitMode,
  brollAssets,
  capabilities,
  onSelectClip,
  onBrollChanged,
  onUploadClip,
  onReorderClips,
  onUpdateClipContentType,
  onDeleteClip,
  onUpdateFormatAndFit,
}: ClipsAndBrollSidebarProps) {
  const [tab, setTab] = useState<'clips' | 'broll'>('clips');
  const [uploadState, setUploadState] = useState<{ fileName: string; percent: number } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});

  // B-roll upload state
  const [brollTitle, setBrollTitle] = useState('');
  const [brollTags, setBrollTags] = useState('');
  const [brollDesc, setBrollDesc] = useState('');
  const [brollUploading, setBrollUploading] = useState<number | null>(null);
  const [brollError, setBrollError] = useState<string | null>(null);

  // Optional Pexels search
  const [stockQuery, setStockQuery] = useState('');
  const [stockType, setStockType] = useState<'photo' | 'video'>('video');
  const [stockSearching, setStockSearching] = useState(false);
  const [stockResults, setStockResults] = useState<
    Array<{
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
    }>
  >([]);

  // Load signed thumbnail URLs for clips and B-roll
  useEffect(() => {
    let active = true;
    async function signThumbs() {
      const next: Record<string, string> = {};
      for (const c of clips) {
        if (c.thumbFilename) {
          const tok = await getSignedMediaToken(c.id);
          next[c.id] = `/api/projects/${projectId}/clips/${c.id}/thumb?token=${encodeURIComponent(tok)}`;
        }
      }
      for (const b of brollAssets) {
        const tok = await getSignedMediaToken(b.id);
        next[b.id] = `/api/broll/${b.id}/file?thumb=1&token=${encodeURIComponent(tok)}`;
      }
      if (active) setThumbUrls(next);
    }
    void signThumbs();
    return () => {
      active = false;
    };
  }, [clips, brollAssets, projectId]);

  const handleVideoFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError(null);
    const files = Array.from(fileList);
    for (const file of files) {
      setUploadState({ fileName: file.name, percent: 0 });
      try {
        await onUploadClip(file, (pct) => setUploadState({ fileName: file.name, percent: pct }));
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : `Error subiendo ${file.name}`);
        break;
      }
    }
    setUploadState(null);
  };

  const handleDropReorder = async (targetId: string) => {
    if (!draggedId || draggedId === targetId) return;
    const ids = clips.map((c) => c.id);
    const fromIdx = ids.indexOf(draggedId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, draggedId);
    setDraggedId(null);
    await onReorderClips(ids);
  };

  const handleBrollFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBrollError(null);
    setBrollUploading(0);
    try {
      await api.uploadBroll(
        file,
        {
          title: brollTitle.trim() || file.name.replace(/\.[^.]+$/, ''),
          tags: brollTags,
          description: brollDesc,
        },
        (pct) => setBrollUploading(pct)
      );
      setBrollTitle('');
      setBrollTags('');
      setBrollDesc('');
      await onBrollChanged();
    } catch (err) {
      setBrollError(err instanceof Error ? err.message : 'Error subiendo recurso B-roll.');
    } finally {
      setBrollUploading(null);
      e.target.value = '';
    }
  };

  const handleSearchStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockQuery.trim()) return;
    setBrollError(null);
    setStockSearching(true);
    try {
      const res = await api.searchExternalBroll(stockQuery.trim(), stockType);
      setStockResults(res.results);
    } catch (err) {
      setBrollError(err instanceof Error ? err.message : 'No se pudo consultar Pexels.');
    } finally {
      setStockSearching(false);
    }
  };

  const handleImportStock = async (item: (typeof stockResults)[number]) => {
    setBrollError(null);
    try {
      await api.importExternalBroll({
        downloadUrl: item.downloadUrl,
        mediaType: item.mediaType,
        title: item.title,
        tags: stockQuery.split(/\s+/).filter(Boolean),
        attribution: item.attribution,
        licenseInfo: item.licenseInfo,
        sourceUrl: item.sourceUrl,
      });
      await onBrollChanged();
    } catch (err) {
      setBrollError(err instanceof Error ? err.message : 'No se pudo importar el recurso.');
    }
  };

  return (
    <aside className="bg-[#111827] border border-slate-800/90 rounded-xl flex flex-col overflow-hidden h-full">
      <div className="p-2.5 border-b border-slate-800/80">
        <div className="grid grid-cols-2 gap-1 p-0.5 bg-[#0B0F19] border border-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('clips')}
            className={`py-1.5 px-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'clips' ? 'bg-[#1E293B] text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Videos ({clips.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('broll')}
            className={`py-1.5 px-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'broll' ? 'bg-[#1E293B] text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            B-Roll ({brollAssets.length})
          </button>
        </div>
      </div>

      {tab === 'clips' ? (
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {/* Upload dropzone */}
          <label className="block border border-dashed border-slate-700 hover:border-[#3B82F6] bg-[#0B0F19] rounded-lg p-3.5 text-center cursor-pointer transition-colors">
            <input
              type="file"
              accept="video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.mov,.webm,.mkv"
              multiple
              disabled={Boolean(uploadState) || !capabilities?.ffmpegAvailable}
              onChange={(e) => {
                void handleVideoFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <Upload className="w-4 h-4 text-[#60A5FA] mx-auto mb-1.5" />
            <div className="text-xs font-semibold text-white">Subir uno o varios videos</div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              MP4, MOV, WebM · máx. {capabilities?.limits.maxVideoSizeMb || 250} MB
            </div>
          </label>

          {uploadState && (
            <div className="p-2.5 bg-[#0B0F19] border border-slate-800 rounded-lg space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-200 truncate">{uploadState.fileName}</span>
                <span className="font-mono-tabular text-[#60A5FA]">
                  {uploadState.percent < 100 ? `Subiendo ${uploadState.percent}%` : 'Analizando metadatos...'}
                </span>
              </div>
              <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#3B82F6] transition-all duration-150"
                  style={{ width: `${uploadState.percent}%` }}
                />
              </div>
            </div>
          )}

          {uploadError && (
            <div className="p-2.5 bg-rose-950/60 border border-rose-800 rounded-lg text-xs text-rose-200">
              {uploadError}
            </div>
          )}

          {/* Mixed format warning */}
          {hasMixedFormats && (
            <div className="p-3 bg-amber-950/40 border border-amber-700/70 rounded-lg space-y-2 text-xs">
              <div className="flex items-start gap-2 text-amber-200 font-medium">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                <span>Clips con formatos distintos detectados</span>
              </div>
              <p className="text-[11px] text-amber-100/80 leading-relaxed">
                Elige el formato final y cómo adaptar los planos sin deformar la imagen:
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={aspectFormat}
                  onChange={(e) => onUpdateFormatAndFit(e.target.value as AspectFormat, fitMode)}
                  className="px-2 py-1.5 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white"
                >
                  <option value="original">Original (primer clip)</option>
                  <option value="16:9">Horizontal 16:9</option>
                  <option value="9:16">Vertical 9:16</option>
                  <option value="1:1">Cuadrado 1:1</option>
                </select>
                <select
                  value={fitMode}
                  onChange={(e) => onUpdateFormatAndFit(aspectFormat, e.target.value as FitMode)}
                  className="px-2 py-1.5 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white"
                >
                  <option value="ajustar_fondo">Ajustar con fondo</option>
                  <option value="recortar">Recortar (sin estirar)</option>
                </select>
              </div>
            </div>
          )}

          {/* Clips list (drag to reorder) */}
          <div className="space-y-2">
            {clips.map((clip, idx) => {
              const selected = clip.id === selectedClipId;
              const meta = clip.metadata;
              return (
                <div
                  key={clip.id}
                  draggable
                  onDragStart={() => setDraggedId(clip.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => void handleDropReorder(clip.id)}
                  onClick={() => onSelectClip(clip.id)}
                  className={`p-2.5 rounded-lg border transition-colors cursor-pointer space-y-2 ${
                    selected
                      ? 'bg-[#182032] border-[#3B82F6]'
                      : 'bg-[#0B0F19] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <GripVertical className="w-4 h-4 text-slate-500 shrink-0 mt-0.5 cursor-grab" />
                    <div className="w-14 h-10 rounded bg-slate-900 overflow-hidden shrink-0 flex items-center justify-center border border-slate-800">
                      {thumbUrls[clip.id] ? (
                        <img
                          src={thumbUrls[clip.id]}
                          alt={clip.originalName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Film className="w-4 h-4 text-slate-600" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-white truncate">
                        {idx + 1}. {clip.originalName}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono-tabular mt-0.5 leading-snug">
                        {meta.displayWidth}×{meta.displayHeight} · {ORIENTATION_LABELS[meta.orientation]} ({meta.aspectLabel})
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono-tabular flex flex-wrap items-center gap-x-1.5">
                        <span>{formatTimecode(meta.duration)}</span>
                        <span>·</span>
                        <span>{meta.fps} fps</span>
                        <span>·</span>
                        {meta.hasAudio ? (
                          <span>Audio {meta.audioCodec || 'sí'}</span>
                        ) : (
                          <span className="text-amber-400 inline-flex items-center gap-0.5">
                            <VolumeX className="w-3 h-3" /> Sin audio
                          </span>
                        )}
                        {meta.rotation !== 0 && (
                          <>
                            <span>·</span>
                            <span className="text-[#60A5FA]">Rot. {meta.rotation}°</span>
                          </>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onDeleteClip(clip.id);
                      }}
                      title="Eliminar clip"
                      className="p-1 text-slate-500 hover:text-rose-400 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Manual content-type override */}
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-800/80">
                    <span className="text-[11px] text-slate-400 whitespace-nowrap">Tipo:</span>
                    <select
                      value={clip.contentType}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => void onUpdateClipContentType(clip.id, e.target.value as ContentType)}
                      className="flex-1 px-2 py-1 bg-[#111827] border border-slate-700 rounded text-[11px] text-slate-200 focus:outline-none focus:border-[#3B82F6]"
                    >
                      {Object.entries(CONTENT_TYPE_LABELS).map(([val, label]) => (
                        <option key={val} value={val}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
          {clips.length > 1 && (
            <p className="text-[11px] text-slate-500 text-center">
              Arrastra los clips para cambiar el orden del montaje final.
            </p>
          )}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {/* Upload own B-Roll */}
          <div className="p-3 bg-[#0B0F19] border border-slate-800 rounded-lg space-y-2.5">
            <div className="text-xs font-semibold text-white">Subir recurso a tu biblioteca</div>
            <input
              type="text"
              value={brollTitle}
              onChange={(e) => setBrollTitle(e.target.value)}
              placeholder="Título (ej. Empaquetado Amazon FBA)"
              className="w-full px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-white placeholder-slate-500"
            />
            <input
              type="text"
              value={brollTags}
              onChange={(e) => setBrollTags(e.target.value)}
              placeholder="Etiquetas separadas por coma (cajas, envío, almacén)"
              className="w-full px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-white placeholder-slate-500"
            />
            <input
              type="text"
              value={brollDesc}
              onChange={(e) => setBrollDesc(e.target.value)}
              placeholder="Contexto de uso opcional"
              className="w-full px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-white placeholder-slate-500"
            />
            <label className="flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-semibold text-white cursor-pointer transition-colors">
              <Upload className="w-3.5 h-3.5" />
              <span>{brollUploading !== null ? `Subiendo ${brollUploading}%...` : 'Elegir imagen o video'}</span>
              <input
                type="file"
                accept="image/*,video/*"
                disabled={brollUploading !== null}
                onChange={(e) => void handleBrollFile(e)}
                className="hidden"
              />
            </label>
          </div>

          {brollError && (
            <div className="p-2.5 bg-rose-950/60 border border-rose-800 rounded-lg text-xs text-rose-200">
              {brollError}
            </div>
          )}

          {/* User B-Roll library list */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-300">Tu biblioteca ({brollAssets.length})</div>
            {brollAssets.length === 0 ? (
              <p className="text-xs text-slate-500">
                Sube imágenes o clips propios con etiquetas para que la IA los elija por contexto al analizar tu video.
              </p>
            ) : (
              brollAssets.map((asset) => (
                <div
                  key={asset.id}
                  className="p-2 bg-[#0B0F19] border border-slate-800 rounded-lg flex items-start gap-2.5"
                >
                  <div className="w-12 h-10 rounded bg-slate-900 overflow-hidden shrink-0 border border-slate-800 flex items-center justify-center">
                    {thumbUrls[asset.id] ? (
                      <img
                        src={thumbUrls[asset.id]}
                        alt={asset.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ImageIcon className="w-4 h-4 text-slate-600" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-white truncate">{asset.title}</div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {asset.tags.length > 0 ? asset.tags.join(' · ') : asset.mediaType}
                    </div>
                    <div className="text-[10px] text-slate-500 font-mono-tabular">
                      {asset.width}×{asset.height} ·{' '}
                      {asset.source === 'pexels'
                        ? 'Pexels'
                        : asset.source === 'wikimedia'
                          ? 'Wikimedia'
                          : asset.source === 'openverse'
                            ? 'Openverse'
                            : 'Local'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.deleteBroll(asset.id);
                      await onBrollChanged();
                    }}
                    className="p-1 text-slate-500 hover:text-rose-400"
                    title="Borrar recurso B-roll"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Optional External Stock Bank (Pexels) */}
          <div className="pt-3 border-t border-slate-800 space-y-2">
            <div className="text-xs font-semibold text-slate-200">Banco externo oficial (Pexels)</div>
            {!capabilities?.pexelsConfigured ? (
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Al pulsar <strong className="text-slate-200">Analizar con IA</strong>, el servidor busca e importa automáticamente B-roll HD con licencia abierta (Wikimedia / Openverse). Para añadir también videos de Pexels, configura <code className="font-mono-tabular text-slate-300">PEXELS_API_KEY</code> en Settings &gt; Secrets.
              </p>
            ) : (
              <>
                <form onSubmit={handleSearchStock} className="flex gap-1.5">
                  <input
                    type="text"
                    value={stockQuery}
                    onChange={(e) => setStockQuery(e.target.value)}
                    placeholder="Buscar en Pexels..."
                    className="flex-1 px-2.5 py-1.5 text-xs bg-[#0B0F19] border border-slate-700 rounded text-white"
                  />
                  <select
                    value={stockType}
                    onChange={(e) => setStockType(e.target.value as 'photo' | 'video')}
                    className="px-2 py-1.5 text-xs bg-[#0B0F19] border border-slate-700 rounded text-slate-200"
                  >
                    <option value="video">Video</option>
                    <option value="photo">Foto</option>
                  </select>
                  <button
                    type="submit"
                    disabled={stockSearching}
                    className="p-2 rounded bg-[#3B82F6] text-white"
                  >
                    <Search className="w-3.5 h-3.5" />
                  </button>
                </form>
                <div className="space-y-2">
                  {stockResults.map((r) => (
                    <div key={r.externalId} className="p-2 bg-[#0B0F19] border border-slate-800 rounded flex items-center gap-2">
                      <img
                        src={r.previewImage}
                        alt={r.title}
                        referrerPolicy="no-referrer"
                        className="w-12 h-9 object-cover rounded shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] text-white truncate">{r.title}</div>
                        <div className="text-[10px] text-slate-400 truncate">{r.attribution}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleImportStock(r)}
                        className="p-1.5 rounded bg-[#1E293B] hover:bg-[#3B82F6] text-white"
                        title="Importar a mi biblioteca"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
