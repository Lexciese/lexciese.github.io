import { describe, expect, it } from 'vitest'

import { retrieveContext, sourcesFromChunks, tokenize } from '../src/retrieval'
import { chunks } from './fixtures'

describe('tokenize', () => {
  it('keeps technical tokens intact and singularizes simple plurals', () => {
    expect(tokenize('C++ and C# with ROS2 projects')).toEqual([
      'c++',
      'and',
      'c#',
      'with',
      'ros2',
      'project'
    ])
  })

  it('normalizes accents and punctuation', () => {
    expect(tokenize('Éducation, robot-control & kinematics!')).toEqual([
      'education',
      'robot',
      'control',
      'kinematic'
    ])
  })
})

describe('retrieveContext', () => {
  it('returns projects for a project question and keeps profile context', () => {
    const result = retrieveContext(chunks, 'What projects has Falah built?')

    expect(result.chunks.map((chunk) => chunk.id)).toContain('projects-2')
    expect(result.chunks.some((chunk) => chunk.priority)).toBe(true)
    expect(result.chunks[0].priority).toBe(true)
    expect(result.sources.map((source) => source.path)).toContain('/projects')
    expect(result.sources.length).toBeLessThanOrEqual(4)
    expect(result.hasMatch).toBe(true)
  })

  it('boosts a section heading match so the project list chunk ranks first', () => {
    const result = retrieveContext(chunks, 'List Falah\'s latest projects')
    const nonPriorityIds = result.chunks.filter((chunk) => !chunk.priority).map((chunk) => chunk.id)

    expect(nonPriorityIds[0]).toBe('projects-2')
    expect(result.hasMatch).toBe(true)
  })

  it('returns contact details for contact questions', () => {
    const result = retrieveContext(chunks, 'How can I contact Falah?')

    expect(result.chunks.map((chunk) => chunk.id)).toContain('links-2')
    expect(result.sources.map((source) => source.path)).toContain('/links')

    // A pronoun-only follow-up still expands "contact" to the email chunk.
    const followUp = retrieveContext(chunks, 'How can I contact him?')
    expect(followUp.chunks.map((chunk) => chunk.id)).toContain('links-2')
  })

  it('supports Indonesian questions through query aliases', () => {
    const result = retrieveContext(chunks, 'Apa saja proyek yang pernah dibuat Falah?')

    expect(result.chunks.map((chunk) => chunk.id)).toContain('projects-2')
  })

  it('returns relative source paths and de-duplicates pages', () => {
    const sources = sourcesFromChunks(chunks)

    expect(sources[0]).toEqual({ title: 'Falah Naufal Zaki', path: '/' })
    expect(new Set(sources.map((source) => source.path)).size).toBe(sources.length)
  })

  it('handles empty input and returns only always-included chunks when nothing matches', () => {
    expect(retrieveContext([], 'anything')).toEqual({ chunks: [], sources: [], hasMatch: false })

    const result = retrieveContext(chunks, 'zzzz qqqq')
    expect(result.chunks.map((chunk) => chunk.id)).toEqual(['home-2', 'about-1'])
    expect(result.hasMatch).toBe(false)
  })

  it('allows broad profile questions with no content terms after stop-word removal', () => {
    const result = retrieveContext(chunks, 'Tell me about yourself')
    expect(result.hasMatch).toBe(true)
  })

  it('limits context size', () => {
    const result = retrieveContext(chunks, 'Falah robotics projects education contact ros2', 3)
    expect(result.chunks).toHaveLength(3)
  })
})
