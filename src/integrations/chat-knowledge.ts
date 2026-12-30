// Builds the retrieval index used by the Cloudflare Worker chatbot.
// The index is written to `dist/chat-knowledge.json`, so every deployment
// (GitHub Pages and Firebase Hosting) publishes the same public content.

import { readdir, readFile, writeFile } from 'node:fs/promises'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'

import { parseHTML } from 'linkedom'
import type { AstroIntegration } from 'astro'

const KNOWLEDGE_FILENAME = 'chat-knowledge.json'
const KNOWLEDGE_VERSION = 1
const SITE_ORIGIN = 'https://lexciese.github.io'

const MAX_CHUNK_CHARS = 900
const MIN_CHUNK_CHARS = 20
const MIN_PRIORITY_CHUNK_CHARS = 120
const PRIORITY_PATHS = new Set(['/', '/about'])

const SKIP_DIRECTORIES = new Set(['_astro', 'pagefind', 'images', 'fonts'])
const EXCLUDED_PATHS = new Set([
  '/404',
  '/search',
  '/archives',
  '/tags',
  '/docs/DocsContent',
  '/docs/docsContents'
])

const REMOVE_SELECTORS = [
  'script',
  'style',
  'noscript',
  'template',
  'svg',
  'canvas',
  'iframe',
  'object',
  'embed',
  'form',
  'button',
  'select',
  'textarea',
  'input',
  'pre',
  'nav',
  'footer',
  'aside#sidebar',
  'toc-heading',
  '#content-header > div[path]',
  'comment-component',
  'back-to-top',
  '[hidden]',
  '[aria-hidden="true"]',
  '[data-chat-ignore]'
].join(', ')

const BLOCK_TAGS = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'DD',
  'DETAILS',
  'DIV',
  'DL',
  'DT',
  'FIELDSET',
  'FIGCAPTION',
  'FIGURE',
  'HEADER',
  'HR',
  'LI',
  'MAIN',
  'OL',
  'P',
  'SECTION',
  'SUMMARY',
  'TABLE',
  'TBODY',
  'TD',
  'TFOOT',
  'TH',
  'THEAD',
  'TR',
  'UL'
])

const HEADING_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6'])

interface ChatKnowledgeChunk {
  id: string
  path: string
  title: string
  section: string
  text: string
  priority?: boolean
}

interface ChatKnowledge {
  version: number
  generatedAt: string
  chunks: ChatKnowledgeChunk[]
}

interface TextBlock {
  section: string
  text: string
}

export const chatKnowledge = (): AstroIntegration => ({
  name: 'chat-knowledge',
  hooks: {
    'astro:build:done': async ({ dir, logger }) => {
      const startedAt = Date.now()
      const outDir = fileURLToPath(dir)
      const htmlFiles = await collectHtmlFiles(outDir)
      const chunks: ChatKnowledgeChunk[] = []
      let indexedPages = 0

      for (const filePath of htmlFiles) {
        const relativePath = toPosixPath(path.relative(outDir, filePath))
        const html = await readFile(filePath, 'utf8')
        const page = buildPageChunks(html, relativePath)
        if (!page) continue

        chunks.push(...page)
        indexedPages += 1
      }

      const knowledge: ChatKnowledge = {
        version: KNOWLEDGE_VERSION,
        generatedAt: new Date().toISOString(),
        chunks
      }
      const serialized = JSON.stringify(knowledge)
      await writeFile(path.join(outDir, KNOWLEDGE_FILENAME), serialized, 'utf8')

      logger.info(
        `Indexed ${chunks.length} chunks from ${indexedPages} pages into ${KNOWLEDGE_FILENAME} (${Math.round(serialized.length / 1024)} kB) in ${Date.now() - startedAt} ms`
      )
    }
  }
})

async function collectHtmlFiles(directory: string): Promise<string[]> {
  const files: string[] = []
  const entries = await readdir(directory, { withFileTypes: true })

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SKIP_DIRECTORIES.has(entry.name)) continue
      files.push(...(await collectHtmlFiles(path.join(directory, entry.name))))
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) {
      files.push(path.join(directory, entry.name))
    }
  }

  return files.sort()
}

function buildPageChunks(html: string, relativePath: string): ChatKnowledgeChunk[] | null {
  const { document } = parseHTML(html)
  const main = document.querySelector('main') ?? document.body
  if (!main) return null

  const canonicalHref = document.querySelector("link[rel='canonical']")?.getAttribute('href') ?? null
  const canonical = parseUrl(canonicalHref, SITE_ORIGIN)
  const pagePath = canonical ? normalizePath(canonical.pathname) : pathFromFile(relativePath)
  if (isExcludedPath(pagePath)) return null

  const title = extractTitle(document, main, pagePath)
  const origin = canonical?.origin ?? SITE_ORIGIN

  for (const selector of REMOVE_SELECTORS.split(', ')) {
    main.querySelectorAll(selector).forEach((element) => element.remove())
  }

  const blocks = extractBlocks(main, title, origin)
  const pageChunks = chunkBlocks(blocks, pagePath, title)
  if (!pageChunks.length) return null

  if (PRIORITY_PATHS.has(pagePath)) {
    const priorityChunk =
      pageChunks.find((chunk) => chunk.text.length >= MIN_PRIORITY_CHUNK_CHARS) ?? pageChunks[0]
    priorityChunk.priority = true
  }

  return pageChunks
}

function extractTitle(document: Document, main: Element, pagePath: string): string {
  const text = (value: string | null | undefined) => normalizeText(value ?? '')

  const heading = text(main.querySelector('h1')?.textContent)
  if (heading) return heading

  const ogTitle = text(document.querySelector("meta[property='og:title']")?.getAttribute('content'))
  if (ogTitle) return ogTitle

  const documentTitle = text(document.querySelector('title')?.textContent)
  if (documentTitle) {
    return documentTitle.split(/\s+[•|–-]\s+/)[0]?.trim() || documentTitle
  }

  return pagePath === '/' ? 'Home' : (pagePath.split('/').pop() ?? 'Page')
}

function extractBlocks(root: Element, pageTitle: string, origin: string): TextBlock[] {
  const blocks: TextBlock[] = []
  let section = ''
  let buffer = ''

  const flush = () => {
    const text = normalizeText(buffer)
    buffer = ''
    if (text) blocks.push({ section, text })
  }

  const walk = (node: Node) => {
    // Text node
    if (node.nodeType === 3) {
      buffer += node.textContent ?? ''
      return
    }

    if (node.nodeType !== 1) return
    const element = node as Element
    const tag = element.tagName.toUpperCase()

    if (tag === 'BR') {
      buffer += ' '
      return
    }

    if (HEADING_TAGS.has(tag)) {
      flush()
      const heading = extractHeadingText(element)
      if (tag === 'H1' && heading.toLowerCase() === pageTitle.toLowerCase()) {
        section = ''
      } else if (heading) {
        section = heading
      }
      return
    }

    if (tag === 'A') {
      const href = element.getAttribute('href')
      const linkUrl = resolvePublicLink(href, origin)
      let linkText = normalizeText(collectInlineText(element))

      if (!linkText) {
        linkText = normalizeText(
          element.getAttribute('aria-label') ?? element.getAttribute('title') ?? ''
        )
      }

      if (linkText) {
        if (buffer && !/\s$/.test(buffer)) buffer += ' '
        buffer += linkText
      }

      if (linkText && linkUrl && !linkText.includes(linkUrl) && !buffer.includes(`(${linkUrl})`)) {
        buffer += ` (${linkUrl})`
      }
      return
    }

    const isBlock = BLOCK_TAGS.has(tag)
    if (isBlock) flush()
    element.childNodes.forEach(walk)
    if (isBlock) flush()
  }

  root.childNodes.forEach(walk)
  flush()

  return blocks
}

function collectInlineText(node: Node): string {
  if (node.nodeType === 3) return node.textContent ?? ''
  if (node.nodeType !== 1) return ''

  const element = node as Element
  const tag = element.tagName.toUpperCase()
  if (tag === 'BR') return ' '

  let text = ''
  element.childNodes.forEach((child) => {
    text += collectInlineText(child)
  })

  // Keep block-level children (for example <p> inside social links) from
  // running their text together with adjacent inline content.
  return BLOCK_TAGS.has(tag) ? ` ${text} ` : text
}

function extractHeadingText(element: Element): string {
  const clone = element.cloneNode(true) as Element
  clone.querySelectorAll('a.anchor').forEach((anchor) => anchor.remove())
  return normalizeText(clone.textContent ?? '')
}

function resolvePublicLink(href: string | null, origin: string): string | null {
  if (!href) return null
  const value = href.trim()
  if (!value || value.startsWith('#')) return null
  if (value.toLowerCase().startsWith('mailto:')) return value

  const url = parseUrl(value, origin)
  if (!url) return null
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  // Internal links are already represented by the page source.
  if (url.origin === origin) return null

  url.hash = ''
  return url.href
}

function chunkBlocks(blocks: TextBlock[], pagePath: string, pageTitle: string) {
  const chunks: ChatKnowledgeChunk[] = []
  let currentSection: string | null = null
  let parts: string[] = []
  let partLength = 0

  const flush = () => {
    const text = parts.join(' ').trim()
    parts = []
    partLength = 0
    if (text.length < MIN_CHUNK_CHARS) return

    const index = chunks.length + 1
    chunks.push({
      id: `${slugify(pagePath) || 'home'}-${index}`,
      path: pagePath,
      title: pageTitle,
      section: currentSection ?? '',
      text
    })
  }

  for (const block of blocks) {
    if (block.section !== currentSection) {
      flush()
      currentSection = block.section
    }

    for (const piece of splitLongText(block.text, MAX_CHUNK_CHARS)) {
      if (parts.length && partLength + piece.length + 1 > MAX_CHUNK_CHARS) {
        flush()
      }
      parts.push(piece)
      partLength += piece.length + 1
    }
  }

  flush()
  return chunks
}

function splitLongText(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text]

  const sentences = text.split(/(?<=[.!?])\s+/)
  const pieces: string[] = []
  let current = ''

  const pushCurrent = () => {
    if (current.trim()) pieces.push(current.trim())
    current = ''
  }

  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      pushCurrent()
      for (const word of sentence.split(/\s+/)) {
        if (!word) continue
        if (word.length > maxChars) {
          pushCurrent()
          for (let index = 0; index < word.length; index += maxChars) {
            pieces.push(word.slice(index, index + maxChars))
          }
          continue
        }
        if (current.length + word.length + 1 > maxChars) pushCurrent()
        current = current ? `${current} ${word}` : word
      }
      pushCurrent()
      continue
    }

    if (current.length + sentence.length + 1 > maxChars) pushCurrent()
    current = current ? `${current} ${sentence}` : sentence
  }
  pushCurrent()

  return pieces
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function normalizePath(pathname: string): string {
  if (!pathname || pathname === '/') return '/'
  const withoutSuffix = pathname.replace(/\/index\.html$/i, '').replace(/\/+$/, '')
  return withoutSuffix || '/'
}

function pathFromFile(relativePath: string): string {
  const withoutExtension = relativePath.replace(/\.html$/i, '')
  if (withoutExtension === 'index') return '/'
  if (withoutExtension.endsWith('/index')) {
    return `/${withoutExtension.slice(0, -'/index'.length)}`
  }
  return `/${withoutExtension}`
}

function isExcludedPath(pagePath: string): boolean {
  if (EXCLUDED_PATHS.has(pagePath)) return true
  if (pagePath.startsWith('/tags/')) return true
  if (/^\/blog\/\d+$/.test(pagePath)) return true
  return false
}

function parseUrl(value: string | null | undefined, base: string): URL | null {
  if (!value) return null
  try {
    return new URL(value, base)
  } catch {
    return null
  }
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function toPosixPath(value: string): string {
  return value.split(path.sep).join('/')
}
