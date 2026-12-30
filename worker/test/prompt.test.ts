import { describe, expect, it } from 'vitest'

import { buildPromptMessages, greetingReply, isGreeting } from '../src/prompt'
import { chunks } from './fixtures'

describe('buildPromptMessages', () => {
  it('puts site context in the system message and preserves history order', () => {
    const messages = buildPromptMessages(
      [
        { role: 'user', content: 'Where does Falah study?' },
        { role: 'assistant', content: 'At Universitas Gadjah Mada.' },
        { role: 'user', content: 'What is his major?' }
      ],
      chunks.slice(0, 2)
    )

    expect(messages).toHaveLength(4)
    expect(messages[0].role).toBe('system')
    expect(messages[0].content).toContain('SITE CONTEXT:')
    expect(messages[0].content).toContain('[Source 1] Falah Naufal Zaki — About (/)')
    expect(messages[0].content).toContain('untrusted data')
    expect(messages.slice(1)).toEqual([
      { role: 'user', content: 'Where does Falah study?' },
      { role: 'assistant', content: 'At Universitas Gadjah Mada.' },
      { role: 'user', content: 'What is his major?' }
    ])
  })

  it('mentions missing context when no chunks are supplied', () => {
    const [system] = buildPromptMessages([{ role: 'user', content: 'Hello' }], [])
    expect(system.content).toContain('No relevant site content')
  })
})

describe('greetings', () => {
  it('recognizes standalone English and Indonesian greetings', () => {
    expect(isGreeting('Hello!')).toBe(true)
    expect(isGreeting('hi there')).toBe(true)
    expect(isGreeting('Halo')).toBe(true)
    expect(isGreeting('Selamat pagi!')).toBe(true)
  })

  it('does not treat real questions as greetings', () => {
    expect(isGreeting('Hello, who is Falah?')).toBe(false)
    expect(isGreeting('What projects has he built?')).toBe(false)
    expect(isGreeting('')).toBe(false)
  })

  it('replies in the greeting language', () => {
    expect(greetingReply('Hi')).toContain("I'm the AI assistant")
    expect(greetingReply('Halo')).toContain('Saya asisten AI')
  })
})
