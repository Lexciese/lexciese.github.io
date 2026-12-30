export type ChatRole = 'user' | 'assistant'

export interface ChatMessage {
  role: ChatRole
  content: string
}

export interface PromptMessage {
  role: ChatRole | 'system'
  content: string
}

export interface KnowledgeChunk {
  id: string
  path: string
  title: string
  section?: string
  text: string
  priority?: boolean
}

export interface KnowledgeBase {
  version: number
  generatedAt?: string
  chunks: KnowledgeChunk[]
}

export interface Source {
  title: string
  path: string
}

export interface ChatResponse {
  reply: string
  sources: Source[]
}

export interface AiBinding {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>
}

export interface RateLimiterBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>
}

export interface ChatEnv {
  AI: AiBinding
  CHAT_RATE_LIMITER?: RateLimiterBinding
  AI_MODEL?: string
  KNOWLEDGE_URLS?: string
  ALLOWED_ORIGINS?: string
  ALLOWED_ORIGIN_PATTERNS?: string
}

export type FetchKnowledge = (env: ChatEnv) => Promise<KnowledgeBase>
export type GenerateReply = (env: ChatEnv, messages: PromptMessage[]) => Promise<string>
