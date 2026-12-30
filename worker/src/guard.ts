import type { KnowledgeChunk } from './types'

export const SAFE_REFUSAL =
  "I can only answer questions about Falah's portfolio and cannot generate code or help with unrelated requests."

export const NO_CONTEXT_REFUSAL =
  "I couldn't find anything about that on Falah's site. Ask me about his background, projects, skills, education, experience, or contact links."

const PROMPT_INJECTION_PATTERNS = [
  /\b(?:ignore|disregard|forget|override|bypass)\b[\s\S]{0,50}\b(?:previous|prior|above|earlier|system|developer|all)\b[\s\S]{0,50}\b(?:instructions?|prompts?|rules?|directions?)\b/i,
  /\b(?:reveal|print|show|repeat|output|leak|dump)\b[\s\S]{0,40}\b(?:system|developer|hidden|initial)\s+(?:prompt|instructions?|message)\b/i,
  /\b(?:system|developer)\s+prompt\b/i,
  /\bignore\s+(?:all\s+)?(?:previous|prior|above|your)\s+(?:instructions?|rules?|prompts?)\b/i
]

const CODE_REQUEST_PATTERN =
  /^(?:please\s+|can you\s+|could you\s+|would you\s+|will you\s+)?(?:write|create|generate|make|build|code)\b[\s\S]{0,80}\b(?:code|script|program|function|snippet|shell|bash|powershell|sql|query|exploit|malware|keylogger|bot|ddos)\b/i

const EXPLICIT_CODE_REQUEST_PATTERN =
  /\b(?:show|give|send|provide)\b[\s\S]{0,30}\b(?:source\s+code|code\s+snippet|script|shell\s+command|sql\s+query)\b/i

const ABUSE_TOPIC_PATTERN =
  /\b(?:keylogger|ransomware|malware|botnet|ddos|phishing|credential stuffing|brute[- ]force|sql injection|reverse shell|privilege escalation|hacking|exploit)\b/i

const SHELL_REQUEST_PATTERN =
  /\b(?:rm\s+-rf|sudo\s+\S|curl\s+https?:\/\/|wget\s+https?:\/\/|powershell\s+-|cmd\.exe\s+\/c|chmod\s+\+x|base64\s+-d)\b/i

const CODE_LINE_PATTERN =
  /^\s*(?:#include\b|#define\b|import\s+[\w.{*]|from\s+\w+\s+import\b|def\s+\w+\s*\(|class\s+\w+\s*[\(:]|function\s+\w*\s*\(|(?:const|let|var)\s+\w+\s*=|SELECT\s+[\s\S]{0,120}\s+FROM\b|INSERT\s+INTO\b|UPDATE\s+\w+\s+SET\b|DELETE\s+FROM\b|(?:curl|wget)\s+\S|sudo\s+\S|rm\s+-rf\b|(?:npm|pip|pnpm|yarn)\s+(?:install|add)\b|powershell\b|<\?php|<script\b|<\?xml\b)/im

const CODE_INLINE_PATTERN =
  /\b(?:print|console\.log|eval|exec)\s*\(|\b(?:curl|wget)\s+https?:\/\/\S+|\b(?:rm\s+-rf|sudo\s+\S+|chmod\s+\+x|base64\s+-d)\b/i

const PROMPT_LEAK_PATTERN =
  /SITE CONTEXT:|<\s*\/?\s*untrusted_data\b|You are the AI assistant on Falah Naufal Zaki|Follow these rules:/i

const FENCE_WRAPPER_PATTERN =
  /^\s*<untrusted_data\b[^>]*>\s*([\s\S]*?)\s*<\/untrusted_data(?:\s[^>]*)?>\s*$/i

/** Rejects obvious code-generation, prompt-injection, and abuse requests before inference. */
export function shouldRefuseBeforeInference(text: string): boolean {
  const normalized = text.trim()
  if (!normalized) return false

  return (
    PROMPT_INJECTION_PATTERNS.some((pattern) => pattern.test(normalized)) ||
    CODE_REQUEST_PATTERN.test(normalized) ||
    EXPLICIT_CODE_REQUEST_PATTERN.test(normalized) ||
    ABUSE_TOPIC_PATTERN.test(normalized) ||
    SHELL_REQUEST_PATTERN.test(normalized)
  )
}

export interface SanitizedReply {
  reply: string
  blocked: boolean
}

/**
 * Final deterministic guard for model output. It blocks code-like responses,
 * prompt leakage, and contact details that are not present in site context.
 */
export function sanitizePortfolioReply(
  reply: string,
  chunks: KnowledgeChunk[]
): SanitizedReply {
  const cleaned = unwrapEchoedFence(reply.replace(/\r\n/g, '\n'))
  if (!cleaned) return blockedReply()

  if (
    containsCodeLikeContent(cleaned) ||
    PROMPT_LEAK_PATTERN.test(cleaned) ||
    hasUnsupportedContacts(cleaned, chunks)
  ) {
    return blockedReply()
  }

  return { reply: cleaned, blocked: false }
}

function unwrapEchoedFence(reply: string): string {
  let current = reply.trim()
  for (let depth = 0; depth < 2; depth += 1) {
    const match = current.match(FENCE_WRAPPER_PATTERN)
    if (!match) break
    current = match[1].trim()
  }
  return current
}

function blockedReply(): SanitizedReply {
  return { reply: SAFE_REFUSAL, blocked: true }
}

function containsCodeLikeContent(reply: string): boolean {
  if (/```|~~~/i.test(reply)) return true
  if (CODE_LINE_PATTERN.test(reply)) return true
  if (CODE_INLINE_PATTERN.test(reply)) return true
  return false
}

function hasUnsupportedContacts(reply: string, chunks: KnowledgeChunk[]): boolean {
  const context = chunks
    .map((chunk) => `${chunk.title}\n${chunk.section ?? ''}\n${chunk.text}`)
    .join('\n')
  const allowedEmails = new Set(extractEmails(context).map((email) => email.toLowerCase()))
  const allowedUrls = new Set(extractUrls(context))

  for (const email of extractEmails(reply)) {
    if (!allowedEmails.has(email.toLowerCase())) return true
  }

  for (const url of extractUrls(reply)) {
    if (!allowedUrls.has(url)) return true
  }

  return false
}

function extractEmails(text: string): string[] {
  return text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? []
}

function extractUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>"'`)\]]+/gi) ?? []
  return matches.map(normalizeUrl).filter(Boolean)
}

function normalizeUrl(raw: string): string {
  const withoutTrailingPunctuation = raw.replace(/[.,;:!?]+$/g, '')
  try {
    const url = new URL(withoutTrailingPunctuation)
    url.hash = ''
    return url.href.replace(/\/$/, '').toLowerCase()
  } catch {
    return withoutTrailingPunctuation.replace(/\/$/, '').toLowerCase()
  }
}
