import { NO_CONTEXT_REFUSAL, SAFE_REFUSAL, sanitizePortfolioReply, shouldRefuseBeforeInference } from './guard'
import { getKnowledge } from './knowledge'
import { generateReply as defaultGenerateReply } from './model'
import { buildPromptMessages, greetingReply, isGreeting } from './prompt'
import { retrieveContext } from './retrieval'
import type { RetrievalResult } from './retrieval'
import type {
  ChatEnv,
  ChatResponse,
  FetchKnowledge,
  GenerateReply,
} from './types'
import { MAX_BODY_BYTES, validateChatRequest } from './validation'

const CHAT_PATH = '/api/chat'
const HEALTH_PATH = '/health'
const RETRIEVAL_LIMIT = 8

export interface ChatDependencies {
  getKnowledge?: FetchKnowledge
  generateReply?: GenerateReply
}

interface ErrorBody {
  error: {
    code: string
    message: string
  }
}

const worker = {
  async fetch(request: Request, env: ChatEnv): Promise<Response> {
    return handleRequest(request, env)
  }
} satisfies ExportedHandler<ChatEnv>

export default worker

export async function handleRequest(
  request: Request,
  env: ChatEnv,
  deps: ChatDependencies = {}
): Promise<Response> {
  const url = new URL(request.url)

  if (url.pathname === HEALTH_PATH && request.method === 'GET') {
    return jsonResponse({ ok: true }, 200)
  }

  if (url.pathname !== CHAT_PATH) {
    return errorResponse(404, 'not_found', 'Not found.')
  }

  const origin = request.headers.get('origin')
  const normalizedOrigin = normalizeOrigin(origin)
  const originAllowed = normalizedOrigin !== null && isOriginAllowed(normalizedOrigin, env)
  const cors = originAllowed && normalizedOrigin ? corsHeaders(normalizedOrigin) : {}

  if (request.method === 'OPTIONS') {
    if (!originAllowed) return errorResponse(403, 'forbidden_origin', 'Origin not allowed.')
    return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Max-Age': '86400' } })
  }

  if (request.method !== 'POST') {
    return errorResponse(405, 'method_not_allowed', 'Only POST is supported.', {
      ...cors,
      Allow: 'POST, OPTIONS'
    })
  }

  if (!originAllowed) {
    return errorResponse(403, 'forbidden_origin', 'This origin is not allowed to use the chat.')
  }

  const rateLimit = await checkRateLimit(request, env)
  if (!rateLimit.allowed) {
    return errorResponse(429, 'rate_limited', 'Too many questions right now. Please wait a minute and try again.', {
      ...cors,
      'Retry-After': String(rateLimit.retryAfterSeconds)
    })
  }

  const contentType = request.headers.get('content-type')?.toLowerCase() ?? ''
  if (!contentType.startsWith('application/json')) {
    return errorResponse(415, 'unsupported_media_type', 'Use a JSON request body.', cors)
  }

  const declaredLength = Number(request.headers.get('content-length') ?? '0')
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return errorResponse(413, 'payload_too_large', 'The request body is too large.', cors)
  }

  let rawBody: string
  try {
    rawBody = await request.text()
  } catch {
    return errorResponse(400, 'invalid_body', 'Unable to read the request body.', cors)
  }

  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return errorResponse(413, 'payload_too_large', 'The request body is too large.', cors)
  }

  let parsedBody: unknown
  try {
    parsedBody = JSON.parse(rawBody)
  } catch {
    return errorResponse(400, 'invalid_json', 'Request body must be valid JSON.', cors)
  }

  const validation = validateChatRequest(parsedBody)
  if (!validation.ok) {
    return errorResponse(400, 'invalid_request', validation.error, cors)
  }

  const messages = validation.messages
  const latestMessage = messages[messages.length - 1].content

  if (isGreeting(latestMessage)) {
    return jsonResponse<ChatResponse>(
      { reply: greetingReply(latestMessage), sources: [] },
      200,
      cors
    )
  }

  if (shouldRefuseBeforeInference(latestMessage)) {
    return jsonResponse<ChatResponse>({ reply: SAFE_REFUSAL, sources: [] }, 200, cors)
  }

  let retrieval: RetrievalResult
  try {
    const knowledge = await (deps.getKnowledge ?? getKnowledge)(env)
    retrieval = retrieveContext(knowledge.chunks, latestMessage, RETRIEVAL_LIMIT)
    if (!retrieval.chunks.length) {
      return errorResponse(503, 'chat_unavailable', 'The assistant is unavailable right now.', cors)
    }
  } catch (error) {
    console.error('Chat knowledge unavailable:', error instanceof Error ? error.message : error)
    return errorResponse(503, 'chat_unavailable', 'The assistant is unavailable right now.', cors)
  }

  if (!retrieval.hasMatch) {
    return jsonResponse<ChatResponse>({ reply: NO_CONTEXT_REFUSAL, sources: [] }, 200, cors)
  }

  let reply: string
  try {
    const promptMessages = buildPromptMessages(messages, retrieval.chunks)
    reply = (await (deps.generateReply ?? defaultGenerateReply)(env, promptMessages)).trim()
  } catch (error) {
    console.error('Chat model request failed:', error instanceof Error ? error.message : error)
    return errorResponse(503, 'chat_unavailable', "The assistant couldn't answer right now. Please try again shortly.", cors)
  }

  if (!reply) {
    return errorResponse(503, 'chat_unavailable', "The assistant couldn't answer right now. Please try again shortly.", cors)
  }

  const sanitized = sanitizePortfolioReply(reply, retrieval.chunks)
  return jsonResponse<ChatResponse>(
    {
      reply: sanitized.reply,
      sources: sanitized.blocked ? [] : retrieval.sources
    },
    200,
    cors
  )
}

function normalizeOrigin(value: string | null): string | null {
  if (!value || value.length > 256) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return url.origin
  } catch {
    return null
  }
}

function isOriginAllowed(origin: string, env: ChatEnv): boolean {
  const allowedOrigins = new Set(
    parseConfigList(env.ALLOWED_ORIGINS)
      .map(normalizeOrigin)
      .filter((value): value is string => value !== null)
  )
  if (allowedOrigins.has(origin)) return true

  for (const pattern of parseConfigList(env.ALLOWED_ORIGIN_PATTERNS)) {
    try {
      if (new RegExp(pattern).test(origin)) return true
    } catch {
      // Ignore malformed patterns instead of breaking all requests.
    }
  }

  return false
}

function parseConfigList(value: string | undefined): string[] {
  if (!value) return []
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

async function checkRateLimit(
  request: Request,
  env: ChatEnv
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  if (!env.CHAT_RATE_LIMITER) return { allowed: true, retryAfterSeconds: 60 }

  // Cloudflare always sets cf-connecting-ip in production. The limiter binding
  // is approximate and scoped per Cloudflare location; it is abuse protection,
  // not a strict billing cap.
  const clientKey =
    request.headers.get('cf-connecting-ip')?.trim() ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'anonymous'

  try {
    const { success } = await env.CHAT_RATE_LIMITER.limit({ key: clientKey })
    return { allowed: success, retryAfterSeconds: 60 }
  } catch (error) {
    console.error('Rate limiter unavailable:', error instanceof Error ? error.message : error)
    return { allowed: true, retryAfterSeconds: 60 }
  }
}

function corsHeaders(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin'
  }
}

function jsonResponse<T>(body: T, status: number, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...extraHeaders
    }
  })
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  extraHeaders: Record<string, string> = {}
): Response {
  const body: ErrorBody = { error: { code, message } }
  return jsonResponse(body, status, extraHeaders)
}
