import type { ChatEnv, KnowledgeBase, KnowledgeChunk } from './types'

const KNOWLEDGE_VERSION = 1
const EDGE_CACHE_TTL_SECONDS = 300
const MEMORY_CACHE_TTL_MS = 5 * 60 * 1000
const FETCH_TIMEOUT_MS = 8_000
const MAX_CHUNKS = 1_000
const MAX_CHUNK_TEXT_CHARS = 5_000

interface MemoryCacheEntry {
  key: string
  knowledge: KnowledgeBase
  expiresAt: number
}

let memoryCache: MemoryCacheEntry | null = null

export function clearKnowledgeCache(): void {
  memoryCache = null
}

/**
 * Loads the public site index. URLs are tried in order (GitHub Pages first,
 * Firebase Hosting second) and successful responses are cached at the edge and
 * briefly in the Worker isolate.
 */
export async function getKnowledge(env: ChatEnv): Promise<KnowledgeBase> {
  const urls = parseKnowledgeUrls(env.KNOWLEDGE_URLS)
  if (!urls.length) {
    throw new Error('KNOWLEDGE_URLS is not configured')
  }

  const cacheKey = urls.join(',')
  if (memoryCache && memoryCache.key === cacheKey && memoryCache.expiresAt > Date.now()) {
    return memoryCache.knowledge
  }

  const failures: string[] = []

  for (const url of urls) {
    try {
      const response = await fetch(url, {
        headers: { accept: 'application/json' },
        cf: {
          cacheEverything: true,
          cacheTtl: EDGE_CACHE_TTL_SECONDS
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      })

      if (!response.ok) {
        failures.push(`${url} (HTTP ${response.status})`)
        continue
      }

      const payload: unknown = await response.json()
      const knowledge = validateKnowledge(payload)
      if (!knowledge) {
        failures.push(`${url} (invalid knowledge format)`)
        continue
      }

      memoryCache = {
        key: cacheKey,
        knowledge,
        expiresAt: Date.now() + MEMORY_CACHE_TTL_MS
      }
      return knowledge
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'fetch failed'
      failures.push(`${url} (${reason})`)
    }
  }

  throw new Error(`Unable to load chatbot knowledge: ${failures.join('; ')}`)
}

export function parseKnowledgeUrls(value: string | undefined): string[] {
  if (!value) return []

  const urls: string[] = []
  for (const raw of value.split(',')) {
    const candidate = raw.trim()
    if (!candidate) continue
    try {
      const url = new URL(candidate)
      if (url.protocol === 'https:' || url.protocol === 'http:') {
        urls.push(url.href)
      }
    } catch {
      // Ignore malformed configuration entries.
    }
  }
  return urls
}

/**
 * Validates the generated JSON before any of it is sent to the model.
 * The Worker fails closed if the payload shape is unexpected.
 */
export function validateKnowledge(value: unknown): KnowledgeBase | null {
  if (!isRecord(value) || value.version !== KNOWLEDGE_VERSION) return null
  if (!Array.isArray(value.chunks) || value.chunks.length === 0) return null
  if (value.chunks.length > MAX_CHUNKS) return null

  const chunks: KnowledgeChunk[] = []
  for (const item of value.chunks) {
    if (!isRecord(item)) return null

    const id = boundedString(item.id, 120)
    const path = boundedString(item.path, 300)
    const title = boundedString(item.title, 200)
    const text = boundedString(item.text, MAX_CHUNK_TEXT_CHARS)
    const section =
      item.section === undefined || item.section === '' ? '' : boundedString(item.section, 200)

    if (!id || !path || !title || !text || section === null) return null
    if (!path.startsWith('/') || path.startsWith('//')) return null
    if (item.priority !== undefined && typeof item.priority !== 'boolean') return null

    chunks.push({
      id,
      path,
      title,
      section,
      text,
      ...(item.priority === true ? { priority: true } : {})
    })
  }

  return {
    version: KNOWLEDGE_VERSION,
    ...(typeof value.generatedAt === 'string' ? { generatedAt: value.generatedAt } : {}),
    chunks
  }
}

function boundedString(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null
  if (value.length === 0 || value.length > maxLength) return null
  return value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
