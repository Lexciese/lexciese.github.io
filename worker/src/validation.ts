import type { ChatMessage, ChatRole } from './types'

export const MAX_BODY_BYTES = 16_384
export const MAX_MESSAGES = 8
export const MAX_USER_CHARS = 600
export const MAX_ASSISTANT_CHARS = 4_000
export const MAX_TOTAL_CHARS = 12_000

export type ValidationResult =
  | { ok: true; messages: ChatMessage[] }
  | { ok: false; error: string }

/**
 * Validates and normalizes a chat completion request.
 * Conversation history is supplied by the browser and never stored server-side.
 */
export function validateChatRequest(value: unknown): ValidationResult {
  if (!isRecord(value)) {
    return { ok: false, error: 'Request body must be a JSON object.' }
  }

  if (!Array.isArray(value.messages)) {
    return { ok: false, error: 'The "messages" field must be an array.' }
  }

  if (value.messages.length === 0) {
    return { ok: false, error: 'At least one message is required.' }
  }

  if (value.messages.length > MAX_MESSAGES) {
    return { ok: false, error: `A maximum of ${MAX_MESSAGES} messages is allowed.` }
  }

  const messages: ChatMessage[] = []
  let totalChars = 0

  for (const item of value.messages) {
    if (!isRecord(item)) {
      return { ok: false, error: 'Each message must be an object.' }
    }

    if (item.role !== 'user' && item.role !== 'assistant') {
      return { ok: false, error: 'Messages may only use the "user" or "assistant" role.' }
    }

    if (typeof item.content !== 'string') {
      return { ok: false, error: 'Each message must have string content.' }
    }

    const content = sanitizeContent(item.content)
    if (!content) {
      return { ok: false, error: 'Messages cannot be empty.' }
    }

    const limit = item.role === 'user' ? MAX_USER_CHARS : MAX_ASSISTANT_CHARS
    if (content.length > limit) {
      return {
        ok: false,
        error: `Each ${item.role} message must be ${limit} characters or fewer.`
      }
    }

    totalChars += content.length
    if (totalChars > MAX_TOTAL_CHARS) {
      return { ok: false, error: 'The conversation history is too long.' }
    }

    messages.push({ role: item.role as ChatRole, content })
  }

  if (messages[messages.length - 1].role !== 'user') {
    return { ok: false, error: 'The last message must be from the user.' }
  }

  return { ok: true, messages }
}

function sanitizeContent(value: string): string {
  // Remove control characters except tab and line breaks, then trim.
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
