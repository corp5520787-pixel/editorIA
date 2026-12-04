import React, { useState } from 'react';
import { Film, Lock, ShieldCheck, UserPlus, LogIn } from 'lucide-react';
import { api, setAuthToken } from '../lib/api';
import type { SystemCapabilities, UserInfo } from '../../shared/types';

interface AuthViewProps {
  capabilities: SystemCapabilities | null;
  onAuthenticated: (user: UserInfo) => void;
}

export function AuthView({ capabilities, onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res =
        mode === 'register'
          ? await api.register({ name, email, password })
          : await api.login({ email, password });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la autenticación.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0F19] text-[#F1F5F9] flex flex-col">
      <header className="flex items-center justify-between gap-8 px-8 py-4 border-b border-slate-800/80">
        <span className="text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0">
          ANDRES AI EDITOR
        </span>
        <div className="hidden md:flex items-center gap-6 text-sm text-slate-400">
          <span className="whitespace-nowrap">Edición automática real</span>
          <span className="whitespace-nowrap">Silencios y sincronización</span>
          <span className="whitespace-nowrap">Subtítulos y exportación MP4</span>
        </div>
        <div className="text-xs text-slate-400 font-mono-tabular whitespace-nowrap shrink-0">
          {capabilities?.ffmpegAvailable ? 'Motor FFmpeg listo' : 'Comprobando motor'}
        </div>
      </header>

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 items-center max-w-6xl w-full mx-auto px-6 py-12 gap-12">
        <section className="lg:col-span-7 space-y-6">
          <p className="text-sm font-medium text-[#60A5FA]">
            Estudio de edición automática en español para creadores
          </p>
          <h1
            className="text-3xl sm:text-4xl lg:text-[2.75rem] font-bold tracking-tight text-white leading-[1.15]"
            style={{ textWrap: 'balance' }}
          >
            Sube tus clips y obtén un montaje real listo para publicar
          </h1>
          <p className="text-base text-slate-300 leading-relaxed max-w-xl">
            Elimina silencios sin cortar palabras, sincroniza subtítulos personalizables con acentos y ñ, aplica zooms editoriales, inserta tu biblioteca B-roll y exporta en MP4 verificado.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-800/80">
            <div className="space-y-1">
              <div className="text-sm font-semibold text-white">Procesamiento real en servidor</div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Metadatos con ffprobe, detección de voz con FFmpeg, cola de trabajos persistente y verificación automática de cada MP4.
              </p>
            </div>
            <div className="space-y-1">
              <div className="text-sm font-semibold text-white">Proyectos privados por cuenta</div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Tus videos, borradores y biblioteca B-roll se almacenan en directorios aislados y protegidos para tu usuario.
              </p>
            </div>
          </div>

          {capabilities && (
            <div className="pt-4 border-t border-slate-800/80 text-xs text-slate-400 flex flex-wrap items-center gap-x-4 gap-y-2 font-mono-tabular">
              <span>
                FFmpeg: <strong className={capabilities.ffmpegAvailable ? 'text-emerald-400' : 'text-rose-400'}>{capabilities.ffmpegAvailable ? 'Disponible' : 'No detectado'}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Gemini IA: <strong className={capabilities.geminiConfigured ? 'text-emerald-400' : 'text-amber-400'}>{capabilities.geminiConfigured ? capabilities.geminiModel : 'Pendiente GEMINI_API_KEY'}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Límite: {capabilities.limits.maxVideoSizeMb} MB / clip · {capabilities.limits.maxProjectDurationMin} min
              </span>
            </div>
          )}
        </section>

        <section className="lg:col-span-5">
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-6 sm:p-8 space-y-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Film className="w-5 h-5 text-[#3B82F6]" />
                <h2 className="text-lg font-semibold text-white">
                  {mode === 'register' ? 'Crear cuenta de creador' : 'Iniciar sesión'}
                </h2>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0F19] rounded-lg border border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  mode === 'register'
                    ? 'bg-[#1E293B] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Crear cuenta
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-[#1E293B] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Ya tengo cuenta
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300" htmlFor="auth-name">
                    Tu nombre
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ej. Andrés"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#0B0F19] border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-[#3B82F6]"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300" htmlFor="auth-email">
                  Correo electrónico
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="tu@correo.com"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#0B0F19] border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-[#3B82F6]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300" htmlFor="auth-password">
                  Contraseña
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#0B0F19] border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-[#3B82F6]"
                />
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-rose-950/60 border border-rose-800/80 text-xs text-rose-200">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-sm font-semibold text-white transition-colors"
              >
                {mode === 'register' ? <UserPlus className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
                <span>
                  {submitting
                    ? 'Verificando...'
                    : mode === 'register'
                      ? 'Crear cuenta y entrar al estudio'
                      : 'Iniciar sesión'}
                </span>
              </button>
            </form>

            <div className="flex items-start gap-2.5 pt-2 border-t border-slate-800 text-xs text-slate-400">
              <ShieldCheck className="w-4 h-4 text-[#8B5CF6] shrink-0 mt-0.5" />
              <span>
                Contraseña cifrada en servidor con <code className="font-mono-tabular text-slate-300">scrypt</code> y acceso privado por sesión.
              </span>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
