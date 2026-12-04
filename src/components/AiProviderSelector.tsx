import React, { useState } from 'react';
import { CheckCircle2, AlertTriangle, RefreshCw, Cpu, Sparkles } from 'lucide-react';
import {
  AI_PROVIDER_CATALOG,
  type AiAnalysisConfig,
  type AiProviderId,
  type SystemCapabilities,
} from '../../shared/types';

interface AiProviderSelectorProps {
  value: AiAnalysisConfig;
  capabilities: SystemCapabilities | null;
  clipsCount: number;
  isBusy: boolean;
  onChange: (next: AiAnalysisConfig) => void;
  onRunAnalysis: () => void;
  onRefreshCapabilities?: () => Promise<void> | void;
  showAnalyzeButton?: boolean;
}

const PROVIDER_ORDER: AiProviderId[] = ['gemini', 'deepseek', 'openai', 'anthropic'];

export function AiProviderSelector({
  value,
  capabilities,
  clipsCount,
  isBusy,
  onChange,
  onRunAnalysis,
  onRefreshCapabilities,
  showAnalyzeButton = true,
}: AiProviderSelectorProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [customModelMode, setCustomModelMode] = useState(false);

  const providersMap = new Map(
    (capabilities?.aiProviders || []).map((p) => [p.id, p])
  );

  const selectedMeta = AI_PROVIDER_CATALOG[value.provider];
  const selectedCap = providersMap.get(value.provider);
  const isSelectedConfigured = selectedCap
    ? selectedCap.configured
    : value.provider === 'gemini' && Boolean(capabilities?.geminiConfigured);

  const presetModels = selectedCap?.models || selectedMeta.models;
  const isCustomValue = !presetModels.some((m) => m.id === value.model);

  const handleSelectProvider = (provider: AiProviderId) => {
    const cap = providersMap.get(provider);
    const defaultModel = cap?.defaultModel || AI_PROVIDER_CATALOG[provider].defaultModel;
    setCustomModelMode(false);
    onChange({ provider, model: defaultModel });
  };

  const handleRefresh = async () => {
    if (!onRefreshCapabilities) return;
    setRefreshing(true);
    try {
      await onRefreshCapabilities();
    } finally {
      setRefreshing(false);
    }
  };

  const canAnalyze =
    !isBusy &&
    clipsCount > 0 &&
    isSelectedConfigured &&
    Boolean(capabilities?.ffmpegAvailable);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-white">
          <Cpu className="w-3.5 h-3.5 text-[#60A5FA]" />
          <span>Proveedor y modelo de análisis IA</span>
        </div>
        {onRefreshCapabilities && (
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            title="Comprobar claves configuradas en Settings > Secrets"
            className="flex items-center gap-1 text-[10px] text-slate-400 hover:text-white transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Verificar</span>
          </button>
        )}
      </div>

      {/* Provider selector grid */}
      <div className="grid grid-cols-2 gap-1.5">
        {PROVIDER_ORDER.map((providerId) => {
          const meta = AI_PROVIDER_CATALOG[providerId];
          const cap = providersMap.get(providerId);
          const configured = cap
            ? cap.configured
            : providerId === 'gemini' && Boolean(capabilities?.geminiConfigured);
          const active = value.provider === providerId;

          return (
            <button
              key={providerId}
              type="button"
              onClick={() => handleSelectProvider(providerId)}
              className={`px-2.5 py-2 rounded-lg border text-left transition-colors space-y-0.5 ${
                active
                  ? 'bg-[#182032] border-[#3B82F6] text-white'
                  : 'bg-[#0B0F19] border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold truncate">{meta.label}</span>
                {configured ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                )}
              </div>
              <div className="text-[10px] text-slate-400 truncate">
                {configured ? 'Clave activa en servidor' : `Falta ${meta.envVarName}`}
              </div>
            </button>
          );
        })}
      </div>

      {/* Model selector */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-slate-400">Modelo ({selectedMeta.label})</span>
          <button
            type="button"
            onClick={() => setCustomModelMode((v) => !v)}
            className="text-[10px] text-[#60A5FA] hover:underline"
          >
            {customModelMode || isCustomValue ? 'Usar lista' : 'ID personalizado'}
          </button>
        </div>

        {customModelMode || isCustomValue ? (
          <input
            type="text"
            value={value.model}
            onChange={(e) => onChange({ ...value, model: e.target.value })}
            placeholder={`Ej. ${selectedMeta.defaultModel}`}
            className="w-full px-2.5 py-1.5 bg-[#0B0F19] border border-slate-700 rounded-lg text-xs font-mono-tabular text-white placeholder-slate-500 focus:outline-none focus:border-[#3B82F6]"
          />
        ) : (
          <select
            value={value.model}
            onChange={(e) => onChange({ ...value, model: e.target.value })}
            className="w-full px-2.5 py-1.5 bg-[#0B0F19] border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-[#3B82F6]"
          >
            {presetModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Server-side secret instructions when external provider key is missing */}
      {!isSelectedConfigured && (
        <div className="p-2.5 rounded-lg bg-amber-950/40 border border-amber-800/70 text-[11px] text-amber-200 leading-relaxed space-y-1">
          <div className="font-semibold text-amber-300">
            Clave de {selectedMeta.label} no configurada todavía
          </div>
          <p>
            Por seguridad las claves API solo se guardan en el servidor. Abre{' '}
            <strong className="text-white">Settings &gt; Secrets</strong>, añade{' '}
            <code className="font-mono-tabular text-amber-100">{selectedMeta.envVarName}</code> con
            tu clave y pulsa «Verificar».
          </p>
        </div>
      )}

      {value.provider !== 'gemini' && isSelectedConfigured && (
        <p className="text-[10px] text-slate-400 leading-relaxed">
          Sin consumo de créditos de Google AI: la voz se transcribe con{' '}
          <span className="font-mono-tabular text-slate-300">
            {value.provider === 'openai' ? 'OpenAI Whisper' : 'Whisper local en servidor'}
          </span>{' '}
          y el plan editorial completo (cortes, zooms, títulos, B-roll y plantillas Remotion) se ejecuta con{' '}
          <span className="font-mono-tabular text-slate-200">{selectedMeta.label} ({value.model})</span>.
        </p>
      )}

      {showAnalyzeButton && (
        <button
          type="button"
          disabled={!canAnalyze}
          onClick={onRunAnalysis}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-45 text-white font-semibold transition-colors"
        >
          <Sparkles className="w-4 h-4" />
          <span>Analizar con {selectedMeta.label}</span>
        </button>
      )}
    </div>
  );
}
