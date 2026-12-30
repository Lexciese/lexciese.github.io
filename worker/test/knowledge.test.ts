import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  clearKnowledgeCache,
  getKnowledge,
  parseKnowledgeUrls,
  validateKnowledge
} from '../src/knowledge'
import { knowledge, makeEnv } from './fixtures'

describe('validateKnowledge', () => {
  it('accepts the generated knowledge shape', () => {
    const result = validateKnowledge(knowledge)

    expect(result).not.toBeNull()
    expect(result?.chunks).toHaveLength(knowledge.chunks.length)
    expect(result?.chunks[0].priority).toBe(true)
  })

  it('rejects unknown versions, empty chunks, and unsafe paths', () => {
    expect(validateKnowledge({ ...knowledge, version: 2 })).toBeNull()
    expect(validateKnowledge({ version: 1, chunks: [] })).toBeNull()
    expect(
      validateKnowledge({
        version: 1,
        chunks: [{ ...knowledge.chunks[0], path: 'https://evil.example' }]
      })
    ).toBeNull()
    expect(
      validateKnowledge({
        version: 1,
        chunks: [{ ...knowledge.chunks[0], path: '/about', text: '' }]
      })
    ).toBeNull()
  })
})

describe('parseKnowledgeUrls', () => {
  it('keeps valid HTTP(S) URLs in order and ignores malformed entries', () => {
    expect(
      parseKnowledgeUrls(
        ' https://lexciese.github.io/chat-knowledge.json , not-a-url, http://localhost:4321/chat-knowledge.json, file:///etc/passwd '
      )
    ).toEqual([
      'https://lexciese.github.io/chat-knowledge.json',
      'http://localhost:4321/chat-knowledge.json'
    ])
  })

  it('returns an empty list when unset', () => {
    expect(parseKnowledgeUrls(undefined)).toEqual([])
    expect(parseKnowledgeUrls('  ')).toEqual([])
  })
})

describe('getKnowledge', () => {
  afterEach(() => {
    clearKnowledgeCache()
    vi.unstubAllGlobals()
  })

  it('falls back to the next URL when the primary source fails', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('not found', { status: 404 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify(knowledge), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )

    vi.stubGlobal('fetch', fetchMock)

    const result = await getKnowledge(
      makeEnv({
        KNOWLEDGE_URLS:
          'https://lexciese.github.io/chat-knowledge.json,https://falahnaufalzaki.web.app/chat-knowledge.json'
      })
    )

    expect(result.chunks).toHaveLength(knowledge.chunks.length)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1][0]).toBe('https://falahnaufalzaki.web.app/chat-knowledge.json')

    // A second call uses the Worker isolate cache instead of refetching.
    await getKnowledge(
      makeEnv({
        KNOWLEDGE_URLS:
          'https://lexciese.github.io/chat-knowledge.json,https://falahnaufalzaki.web.app/chat-knowledge.json'
      })
    )
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('throws when no configured source can be loaded', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(new Response('nope', { status: 500 }))
    )

    await expect(getKnowledge(makeEnv())).rejects.toThrow('Unable to load chatbot knowledge')
  })

  it('throws when no URLs are configured', async () => {
    await expect(getKnowledge(makeEnv({ KNOWLEDGE_URLS: '' }))).rejects.toThrow(
      'KNOWLEDGE_URLS is not configured'
    )
  })
})
