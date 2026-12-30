import type { ChatEnv, PromptMessage } from './types'

export const DEFAULT_MODEL = '@cf/zai-org/glm-4.7-flash'
export const MODEL_MAX_OUTPUT_TOKENS = 320
export const MODEL_TEMPERATURE = 0.2
const MAX_REPLY_CHARS = 4_000

/** Calls Cloudflare Workers AI through the Worker's AI binding. */
export async function generateReply(env: ChatEnv, messages: PromptMessage[]): Promise<string> {
  const model = env.AI_MODEL?.trim() || DEFAULT_MODEL

  // GLM-4.7-Flash is a reasoning model. Disable hidden thinking so the small
  // output budget is spent on the visitor-facing answer.
  const thinkingConfig = model.startsWith('@cf/zai-org/glm-')
    ? { chat_template_kwargs: { enable_thinking: false } }
    : {}

  const result = await env.AI.run(model, {
    messages,
    max_tokens: MODEL_MAX_OUTPUT_TOKENS,
    temperature: MODEL_TEMPERATURE,
    ...thinkingConfig
  })

  const reply = extractResponseText(result)
  if (!reply) {
    throw new Error('Workers AI returned an empty response')
  }

  return reply.slice(0, MAX_REPLY_CHARS)
}

function extractResponseText(result: unknown): string {
  if (!result || typeof result !== 'object') return ''
  const record = result as Record<string, unknown>

  if (typeof record.response === 'string') {
    return cleanReply(record.response)
  }

  // Support OpenAI-style chat-completion responses returned by some models.
  if (Array.isArray(record.choices)) {
    const first = record.choices[0]
    if (first && typeof first === 'object') {
      const message = (first as Record<string, unknown>).message
      if (message && typeof message === 'object') {
        const content = (message as Record<string, unknown>).content
        if (typeof content === 'string') return cleanReply(content)
      }
    }
  }

  return ''
}

function cleanReply(value: string): string {
  return value.replace(/\r\n/g, '\n').trim()
}
