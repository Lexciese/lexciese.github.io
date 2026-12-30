import type { KnowledgeChunk, Source } from './types'

export const DEFAULT_RETRIEVAL_LIMIT = 8
export const MAX_PRIORITY_CHUNKS = 2
export const MAX_SOURCES = 4

const MAX_CHUNKS_PER_PATH = 3
const BM25_K1 = 1.5
const BM25_B = 0.75
const SECTION_MATCH_BOOST = 3

// Small bilingual query expansion list for common Indonesian question words.
// Site content is in English, so this keeps Indonesian questions retrievable.
const QUERY_ALIASES: Record<string, string[]> = {
  pekerjaan: ['work', 'job', 'role', 'experience'],
  kerja: ['work', 'job', 'role', 'experience'],
  profesi: ['profession', 'role', 'job'],
  karier: ['career', 'work', 'experience'],
  karir: ['career', 'work', 'experience'],
  pengalaman: ['experience'],
  proyek: ['project'],
  proyeknya: ['project'],
  keahlian: ['skill'],
  keterampilan: ['skill'],
  kemampuan: ['skill', 'ability'],
  pendidikan: ['education'],
  kuliah: ['education', 'university'],
  sekolah: ['education', 'university'],
  kampus: ['university', 'education'],
  jurusan: ['education', 'major'],
  contact: ['email', 'reach', 'connect'],
  contacts: ['email', 'reach', 'connect'],
  email: ['contact', 'reach'],
  kontak: ['contact', 'email'],
  menghubungi: ['contact', 'email'],
  hubungi: ['contact', 'email'],
  organisasi: ['organization'],
  alat: ['tool'],
  teknologi: ['technology', 'tool'],
  biografi: ['about', 'profile'],
  profil: ['profile', 'about'],
  minat: ['interest'],
  artikel: ['blog', 'post', 'article'],
  tulisan: ['blog', 'post', 'article'],
  postingan: ['blog', 'post'],
  karya: ['project'],
  dibuat: ['built', 'project'],
  prestasi: ['achievement'],
  pencapaian: ['achievement'],
  jadwal: ['date', 'current'],
  lokasi: ['location', 'indonesia'],
  alamat: ['location', 'indonesia'],
  bahasa: ['language', 'programming'],
  job: ['work', 'role', 'experience'],
  career: ['work', 'experience'],
  study: ['education', 'university'],
  studies: ['education', 'university'],
  major: ['education'],
  reach: ['contact', 'email'],
  article: ['blog', 'post'],
  articles: ['blog', 'post'],
  writing: ['blog', 'post'],
  built: ['project', 'built'],
  make: ['built', 'project'],
  made: ['built', 'project'],
  ig: ['instagram'],
  insta: ['instagram'],
  latest: ['recent', 'new'],
  newest: ['recent', 'new']
}

const STOP_WORDS = new Set([
  'a', 'about', 'after', 'again', 'against', 'all', 'also', 'am', 'an', 'and', 'any', 'are', 'as',
  'at', 'be', 'because', 'been', 'before', 'being', 'below', 'between', 'both', 'but', 'by', 'can',
  'could', 'did', 'do', 'does', 'doing', 'done', 'down', 'during', 'each', 'few', 'for', 'from',
  'further', 'had', 'has', 'have', 'having', 'he', 'her', 'here', 'hers', 'herself', 'him',
  'himself', 'his', 'how', 'i', 'if', 'in', 'into', 'is', 'it', 'its', 'itself', 'just', 'know',
  'list', 'me', 'more', 'most', 'my', 'myself', 'no', 'nor', 'not', 'now', 'of', 'off', 'on',
  'once', 'only', 'or', 'other', 'our', 'ours', 'ourselves', 'out', 'over', 'own', 'please',
  's', 'same', 'say', 'she', 'should', 'show', 'so', 'some', 'such', 't', 'tell', 'than', 'that',
  'the', 'their', 'theirs', 'them', 'themselves', 'then', 'there', 'these', 'they', 'this',
  'those', 'through', 'to', 'too', 'under', 'until', 'up', 'very', 'was', 'we', 'were', 'what',
  'when', 'where', 'which', 'while', 'who', 'whom', 'why', 'will', 'with', 'would', 'you', 'your',
  'yours', 'yourself', 'yourselves', 'info', 'information', 'explain', 'describe', 'find', 'give',
  // Indonesian function words
  'ada', 'adalah', 'apa', 'apakah', 'atau', 'bagaimana', 'bagaimanakah', 'banyak', 'beberapa',
  'begitu', 'berapa', 'bisa', 'boleh', 'dalam', 'dan', 'dapat', 'dari', 'dengan', 'di', 'dia',
  'dimana', 'harus', 'hal', 'ini', 'itu', 'jelaskan', 'jika', 'juga', 'kalau', 'kami', 'kamu',
  'kapan', 'karena', 'kenapa', 'ke', 'kita', 'lagi', 'lebih', 'maka', 'mana', 'masih', 'mengapa',
  'mohon', 'nya', 'oleh', 'pada', 'para', 'sebutkan', 'sedang', 'seperti', 'siapa', 'sudah',
  'tentang', 'tersebut', 'tolong', 'untuk', 'yang'
])

interface PreparedChunk {
  chunk: KnowledgeChunk
  termFrequency: Map<string, number>
  sectionTerms: Set<string>
  length: number
}

interface RankedChunk {
  chunk: KnowledgeChunk
  score: number
}

export interface RetrievalResult {
  chunks: KnowledgeChunk[]
  sources: Source[]
  hasMatch: boolean
}

/**
 * Tokenizes text for lexical retrieval while keeping technical tokens such as
 * "c++", "c#" and "ros2" intact. Tokens are lowercased and lightly singularized.
 */
export function tokenize(text: string): string[] {
  return rawTokens(text).map(canonicalToken)
}

function rawTokens(text: string): string[] {
  const normalized = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9+#]+/g, ' ')

  const tokens: string[] = []
  for (const raw of normalized.split(' ')) {
    const trimmed = raw.replace(/^[+#]+/, '')
    if (trimmed.length < 2 || !/[a-z0-9]/.test(trimmed)) continue
    tokens.push(trimmed)
  }
  return tokens
}

function contentTokens(text: string): string[] {
  return rawTokens(text)
    .filter((token) => !STOP_WORDS.has(token))
    .map(canonicalToken)
}

function canonicalToken(token: string): string {
  if (token.length > 4 && token.endsWith('ies')) return `${token.slice(0, -3)}y`
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) {
    return token.slice(0, -1)
  }
  return token
}

function expandQuery(query: string): string[] {
  const expanded = new Set<string>()
  for (const token of contentTokens(query)) {
    expanded.add(token)
    for (const alias of QUERY_ALIASES[token] ?? []) {
      const canonical = canonicalToken(alias)
      if (!STOP_WORDS.has(canonical)) expanded.add(canonical)
    }
  }
  return [...expanded]
}

function prepareChunk(chunk: KnowledgeChunk): PreparedChunk {
  const termFrequency = new Map<string, number>()
  const add = (tokens: string[], weight: number) => {
    for (const token of tokens) {
      termFrequency.set(token, (termFrequency.get(token) ?? 0) + weight)
    }
  }

  add(contentTokens(chunk.text), 1)
  add(contentTokens(`${chunk.title} ${chunk.section ?? ''}`), 2)
  const sectionTerms = new Set(contentTokens(chunk.section ?? ''))

  let length = 0
  for (const frequency of termFrequency.values()) length += frequency

  return { chunk, termFrequency, sectionTerms, length }
}

/**
 * Selects a compact, diverse context for the model: up to two always-included
 * profile chunks plus the highest-scoring BM25 matches for the visitor's
 * question. Section-heading matches get an extra boost so dedicated pages such
 * as the project list outrank passing mentions elsewhere.
 */
export function retrieveContext(
  chunks: KnowledgeChunk[],
  query: string,
  limit = DEFAULT_RETRIEVAL_LIMIT
): RetrievalResult {
  const safeLimit = Math.max(1, Math.min(limit, 12))
  if (!chunks.length) return { chunks: [], sources: [], hasMatch: false }

  const prepared = chunks.map(prepareChunk)
  const queryTerms = expandQuery(query)
  const totalChunks = prepared.length

  const documentFrequency = new Map<string, number>()
  let totalLength = 0
  for (const item of prepared) {
    totalLength += item.length
    for (const term of queryTerms) {
      if (item.termFrequency.has(term)) {
        documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1)
      }
    }
  }
  const averageLength = totalLength / totalChunks || 1

  const ranked: RankedChunk[] = []
  for (const item of prepared) {
    let score = 0
    for (const term of queryTerms) {
      const frequency = item.termFrequency.get(term) ?? 0
      if (!frequency) continue

      const df = documentFrequency.get(term) ?? 0
      const idf = Math.log(1 + (totalChunks - df + 0.5) / (df + 0.5))
      const denominator =
        frequency + BM25_K1 * (1 - BM25_B + (BM25_B * item.length) / averageLength)
      score += idf * ((frequency * (BM25_K1 + 1)) / denominator)
    }

    for (const term of queryTerms) {
      if (item.sectionTerms.has(term)) score += SECTION_MATCH_BOOST
    }

    if (score > 0) ranked.push({ chunk: item.chunk, score })
  }

  ranked.sort((a, b) => b.score - a.score)

  const selected: KnowledgeChunk[] = []
  const selectedIds = new Set<string>()
  const perPath = new Map<string, number>()

  const select = (chunk: KnowledgeChunk) => {
    selected.push(chunk)
    selectedIds.add(chunk.id)
    perPath.set(chunk.path, (perPath.get(chunk.path) ?? 0) + 1)
  }

  const priorityChunks = chunks.filter((chunk) => chunk.priority).slice(0, MAX_PRIORITY_CHUNKS)
  for (const chunk of priorityChunks) {
    if (selected.length >= safeLimit) break
    select(chunk)
  }

  for (const candidate of ranked) {
    if (selected.length >= safeLimit) break
    if (selectedIds.has(candidate.chunk.id)) continue
    if ((perPath.get(candidate.chunk.path) ?? 0) >= MAX_CHUNKS_PER_PATH) continue
    select(candidate.chunk)
  }

  return {
    chunks: selected,
    sources: sourcesFromChunks(selected),
    hasMatch: queryTerms.length === 0 || ranked.length > 0
  }
}

export function sourcesFromChunks(
  chunks: KnowledgeChunk[],
  limit = MAX_SOURCES
): Source[] {
  const sources: Source[] = []
  const seen = new Set<string>()

  for (const chunk of chunks) {
    if (seen.has(chunk.path)) continue
    seen.add(chunk.path)
    sources.push({ title: chunk.title, path: chunk.path })
    if (sources.length >= limit) break
  }

  return sources
}
