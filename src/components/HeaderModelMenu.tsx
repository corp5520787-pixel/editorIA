import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, Check, Cpu, AlertTriangle, RefreshCw } from 'lucide-react';
import {
  AI_PROVIDER_CATALOG,
  type AiAnalysisConfig,
  type AiProviderId,
  type SystemCapabilities,
} from '../../shared/types';

interface HeaderModelMenuProps {
  value: AiAnalysisConfig;
  capabilities: SystemCapabilities | null;
  onChange: (next: AiAnalysisConfig) => void;
  onRefreshCapabilities: () => Promise<void>;
}

const PROVIDER_ORDER: AiProviderId[] = ['deepseek', 'gemini', 'openai', 'anthropic'];

export function HeaderModelMenu({
  value,
  capabilities,
  onChange,
  onRefreshCapabilities,
}: HeaderModelMenuProps) {
  const [open, setOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [customModel, setCustomModel] = useState('');
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const providersMap = new Map(
    (capabilities?.aiProviders || []).map((p) => [p.id, p])
  );

  const selectedMeta = AI_PROVIDER_CATALOG[value.provider];
  const selectedCap = providersMap.get(value.provider);
  const selectedConfigured = selectedCap
    ? selectedCap.configured
    : value.provider === 'gemini' && Boolean(capabilities?.geminiConfigured);

  // Order configured providers first so DeepSeek and Gemini appear at the top
  const sortedProviders = [...PROVIDER_ORDER].sort((a, b) => {
    const aConf = providersMap.get(a)?.configured ? 1 : 0;
    const bConf = providersMap.get(b)?.configured ? 1 : 0;
    return bConf - aConf;
  });

  const handleSelectModel = (provider: AiProviderId, model: string) => {
    onChange({ provider, model });
    setOpen(false);
  };

  const handleApplyCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customModel.trim();
    if (!cleaned) return;
    onChange({ provider: value.provider, model: cleaned });
    setCustomModel('');
    setOpen(false);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshCapabilities();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Cambiar proveedor y modelo de IA para analizar el video"
        className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#111827] hover:bg-[#182032] border border-slate-700/90 text-xs text-slate-200 transition-colors whitespace-nowrap"
      >
        <Cpu className={`w-3.5 h-3.5 shrink-0 ${selectedConfigured ? 'text-emerald-400' : 'text-amber-400'}`} />
        <span className="font-semibold text-white">{selectedMeta.label}</span>
        <span className="text-slate-500" aria-hidden="true">·</span>
        <span className="font-mono-tabular text-[11px] text-slate-300 max-w-[130px] truncate">
          {value.model}
        </span>
        <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className="absolute right-0 mt-2 w-80 bg-[#111827] border border-slate-700/90 rounded-xl shadow-2xl z-50 overflow-hidden"
          >
            <div className="px-3.5 py-2.5 border-b border-slate-800 bg-[#0E1320] flex items-center justify-between">
              <span className="text-xs font-semibold text-white">Seleccionar modelo de IA</span>
              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={refreshing}
                className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-white transition-colors"
              >
                <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Verificar claves</span>
              </button>
            </div>

            <div className="max-h-[360px] overflow-y-auto divide-y divide-slate-800/80">
              {sortedProviders.map((providerId) => {
                const meta = AI_PROVIDER_CATALOG[providerId];
                const cap = providersMap.get(providerId);
                const configured = cap
                  ? cap.configured
                  : providerId === 'gemini' && Boolean(capabilities?.geminiConfigured);
                const models = cap?.models || meta.models;

                return (
                  <div key={providerId} className="p-2.5 space-y-1">
                    <div className="px-1.5 pb-1 flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-200">{meta.label}</span>
                      {configured ? (
                        <span className="text-[10px] font-medium text-emerald-400">
                          API conectada
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-500 flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3 text-amber-500/80" />
                          <span>Falta {meta.envVarName}</span>
                        </span>
                      )}
                    </div>

                    <div className="space-y-0.5">
                      {models.map((m) => {
                        const isSelected =
                          value.provider === providerId && value.model === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => handleSelectModel(providerId, m.id)}
                            className={`w-full px-2.5 py-1.5 rounded-lg text-left flex items-center justify-between gap-2 transition-colors ${
                              isSelected
                                ? 'bg-[#182032] border border-[#3B82F6] text-white'
                                : 'hover:bg-[#182032]/70 text-slate-300 border border-transparent'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium truncate">{m.id}</div>
                              <div className="text-[10px] text-slate-400 truncate">{m.label}</div>
                            </div>
                            {isSelected && (
                              <Check className="w-3.5 h-3.5 text-[#60A5FA] shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Optional custom model ID for active provider */}
            <form
              onSubmit={handleApplyCustom}
              className="p-2.5 border-t border-slate-800 bg-[#0E1320] flex items-center gap-1.5"
            >
              <input
                type="text"
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder={`Otro modelo de ${selectedMeta.label}...`}
                className="flex-1 px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] font-mono-tabular text-white placeholder-slate-500 focus:outline-none focus:border-[#3B82F6]"
              />
              <button
                type="submit"
                disabled={!customModel.trim()}
                className="px-2.5 py-1 rounded bg-[#1E293B] hover:bg-[#334155] disabled:opacity-40 text-[11px] font-semibold text-white whitespace-nowrap"
              >
                Usar
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
