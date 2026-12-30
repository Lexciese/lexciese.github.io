import { describe, expect, it, vi } from 'vitest'

import { DEFAULT_MODEL, generateReply } from '../src/model'
import type { PromptMessage } from '../src/types'
import { makeEnv } from './fixtures'

const messages: PromptMessage[] = [
  { role: 'system', content: 'Answer from the site context.' },
  { role: 'user', content: 'What does Falah work on?' }
]

describe('generateReply', () => {
  it('uses GLM-4.7-Flash by default and disables hidden thinking', async () => {
    const run = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            role: 'assistant',
            content: 'Falah works on humanoid robotics using ROS2 and C++.'
          }
        }
      ]
    })
    const env = makeEnv({ AI_MODEL: undefined, AI: { run } })

    const reply = await generateReply(env, messages)

    expect(reply).toBe('Falah works on humanoid robotics using ROS2 and C++.')
    expect(run).toHaveBeenCalledWith(DEFAULT_MODEL, {
      messages,
      max_tokens: 320,
      temperature: 0.2,
      chat_template_kwargs: { enable_thinking: false }
    })
  })

  it('supports the legacy response field for non-GLM models', async () => {
    const run = vi.fn().mockResolvedValue({ response: '  Falah studies robotics.  ' })
    const env = makeEnv({ AI_MODEL: '@cf/meta/example-model', AI: { run } })

    const reply = await generateReply(env, messages)

    expect(reply).toBe('Falah studies robotics.')
    expect(run).toHaveBeenCalledWith('@cf/meta/example-model', {
      messages,
      max_tokens: 320,
      temperature: 0.2
    })
  })

  it('throws when the model returns no usable text', async () => {
    const run = vi.fn().mockResolvedValue({
      choices: [{ message: { role: 'assistant', content: null } }]
    })
    const env = makeEnv({ AI: { run } })

    await expect(generateReply(env, messages)).rejects.toThrow(
      'Workers AI returned an empty response'
    )
  })
})
