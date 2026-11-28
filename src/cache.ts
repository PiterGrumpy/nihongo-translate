import type { Mode, Segment, TranslationRequest, TranslationResult } from './types'

/**
 * Caché en memoria de resultados ya pedidos.
 *
 * Antes se guardaba un resultado por (dirección, modo, frase). Ahora se guarda **el más
 * completo de cada frase**: los modos son acumulativos (grammar ⊃ breakdown ⊃ translate),
 * así que un resultado de gramática ya contiene la traducción y el desglose. Cambiar de
 * pestaña con el mismo texto no debe repetir trabajo: si ya pedimos gramática, las otras
 * dos pestañas se sirven recortando ese resultado; si solo pedimos desglose, Traductor se
 * sirve de él y Gramática hace **una** petición nueva.
 *
 * La clave incluye la dirección: el mismo texto en `ja-to-es` y en `es-to-ja` no es la
 * misma petición. Vive solo en memoria (decisión de la V1: nada de `localStorage`): al
 * recargar se vacía. Tampoco hay que invalidarla a mano: cada respuesta es inmutable.
 */

/** Tope para que la caché no crezca sin control en una sesión larga. */
const MAX_ENTRIES = 100

/** Orden acumulativo de los modos: cuánto información contiene cada uno. */
const RANK: Record<Mode, number> = { translate: 1, breakdown: 2, grammar: 3 }

const results = new Map<string, TranslationResult>()

function keyOf(request: TranslationRequest): string {
  return `${request.direction}|${request.text}`
}

/**
 * Resultado ya pedido para el modo solicitado, o `null` si hay que llamar a la IA.
 *
 * Solo se reutiliza si lo guardado tiene **al menos** el nivel del modo pedido. Pedir
 * gramática habiendo visto solo desglose no se puede inventar: devuelve `null`.
 */
export function cachedResult(request: TranslationRequest): TranslationResult | null {
  const stored = results.get(keyOf(request))
  if (!stored || RANK[stored.mode] < RANK[request.mode]) return null
  return project(stored, request.mode)
}

/** Guarda un resultado recién llegado, aprovechando lo que ya había para esa frase. */
export function rememberResult(request: TranslationRequest, result: TranslationResult): void {
  const key = keyOf(request)
  const stored = results.get(key)

  if (!stored) {
    save(key, result)
    return
  }

  // Solo se mezclan análisis de la **misma traducción**. Si la IA tradujo distinto,
  // los segmentos y la gramática viejos ya no describen el texto nuevo: se descartan.
  if (!sameTranslation(stored.translation, result.translation)) {
    save(key, result)
    return
  }

  const winner = RANK[result.mode] >= RANK[stored.mode] ? result : stored
  const donor = winner === result ? stored : result

  save(key, {
    mode: winner.mode,
    translation: winner.translation,
    // Si el modo nuevo omitió lectura o significado, los rescatamos del anterior.
    segments: mergeSegments(donor.segments, winner.segments),
    ...(winner.grammar ? { grammar: winner.grammar } : {}),
  })
}

/** Recorta un resultado a un modo inferior, sin perder lectura ni significado. */
function project(result: TranslationResult, mode: Mode): TranslationResult {
  if (result.mode === mode) return result

  return {
    mode,
    translation: result.translation,
    segments: result.segments.map(({ text, reading, meaning }) => {
      const segment: Segment = { text }
      if (reading) segment.reading = reading
      if (mode !== 'translate' && meaning) segment.meaning = meaning
      return segment
    }),
  }
}

/** Copia campos que el resultado nuevo no trae pero el antiguo sí tenía. */
function mergeSegments(donor: Segment[], winner: Segment[]): Segment[] {
  return winner.map((segment) => {
    const previous = donor.find((item) => item.text === segment.text)
    if (!previous) return segment

    return {
      text: segment.text,
      ...(segment.reading || previous.reading ? { reading: segment.reading ?? previous.reading } : {}),
      ...(segment.meaning || previous.meaning ? { meaning: segment.meaning ?? previous.meaning } : {}),
    }
  })
}

/** Compara traducciones con un criterio práctico: espacios y punto final no cuentan. */
function sameTranslation(a: string, b: string): boolean {
  return normalize(a) === normalize(b)
}

function normalize(text: string): string {
  return text.trim().replace(/\s+/g, ' ').replace(/[.。!?！？]+$/, '')
}

/** Guarda y aplica el tope, tirando la entrada más antigua. */
function save(key: string, result: TranslationResult): void {
  if (results.size >= MAX_ENTRIES) {
    const oldest = results.keys().next().value
    if (oldest !== undefined) results.delete(oldest)
  }
  results.set(key, result)
}
