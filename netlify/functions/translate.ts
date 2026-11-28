import { providerEnvFrom } from '../../server/env.ts'
import { ProviderError } from '../../server/providers/index.ts'
import { InvalidRequestError, parseTranslationRequest, translate } from '../../server/translate.ts'

/** Mismo límite que el middleware local de `vite.config.ts`. */
const MAX_BODY_BYTES = 10_000

/**
 * Netlify Function detrás de `/api/translate`.
 *
 * Es el equivalente en producción al plugin de Vite: convierte la `Request` de la
 * plataforma en los datos que entiende `translate()` y devuelve una `Response` con
 * el mismo contrato. No sabe de prompts ni de Gemini: eso ya está en `server/`.
 *
 * La clave se lee de `process.env`, que Netlify rellena desde su panel. Nunca se
 * serializa en la respuesta ni llega al navegador.
 */
export default async (request: Request): Promise<Response> => {
  if (request.method !== 'POST') {
    return json({ error: 'Método no permitido. Usa POST.' }, 405, { Allow: 'POST' })
  }

  try {
    const raw = await readBody(request)

    let body: unknown
    try {
      body = JSON.parse(raw)
    } catch {
      return json({ error: 'El cuerpo no es JSON válido.' }, 400)
    }

    const parsed = parseTranslationRequest(body)
    return json(await translate(parsed, providerEnvFrom(process.env)), 200)
  } catch (error) {
    if (error instanceof InvalidRequestError) return json({ error: error.message }, 400)
    if (error instanceof ProviderError) return json({ error: error.message }, error.status)
    console.error('[api/translate]', error)
    return json({ error: 'Error interno del servidor.' }, 500)
  }
}

/**
 * Declarar la ruta aquí evita una redirección en `netlify.toml`: la URL pública es
 * la misma que usa `src/api.ts`, así que el cliente no necesita saber dónde corre.
 */
export const config = {
  path: '/api/translate',
}

async function readBody(request: Request): Promise<string> {
  const raw = await request.text()
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
    throw new InvalidRequestError('La petición es demasiado grande.')
  }
  return raw
}

function json(payload: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  })
}
