import type { ProviderEnv } from './providers/index.ts'

/**
 * Resuelve la configuración del proveedor desde un mapa de variables de entorno.
 *
 * Lo llaman dos sitios: el plugin de Vite (que usa `loadEnv` en local) y la Netlify
 * Function (que usa `process.env`). Así no hay dos copias de los valores por defecto
 * que puedan diverger con el tiempo.
 */
export function providerEnvFrom(source: Record<string, string | undefined>): ProviderEnv {
  return {
    provider: source.AI_PROVIDER || 'gemini',
    apiKey: source.GEMINI_API_KEY ?? '',
    // Valores medidos el 2026-10-31: 3.5-flash-lite responde en 4-6 s; 3.8-flash tardaba 40 s.
    model: source.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    // Vacío desactiva la reserva; si no, es el modelo que se prueba tras un fallo del principal.
    fallbackModel: source.GEMINI_FALLBACK_MODEL ?? 'gemini-3.5-flash',
    timeoutMs: Number(source.GEMINI_TIMEOUT_MS) || 15_000,
    // Sin valor = no se envía thinkingConfig (menos llamadas y menos cupo).
    thinkingBudget: thinkingBudgetOf(source.GEMINI_THINKING_BUDGET),
    // Si el principal no contesta en este tiempo, sale la reserva en paralelo.
    hedgeDelayMs: Number(source.GEMINI_HEDGE_DELAY_MS) || 1500,
  }
}

/** `GEMINI_THINKING_BUDGET` vacío o inválido se traduce a "no enviar el campo". */
function thinkingBudgetOf(value: string | undefined): number | null {
  if (value === undefined || value.trim() === '') return null
  const budget = Number(value)
  return Number.isFinite(budget) ? budget : null
}
