export interface GalleryInput {
  type: 'image' | 'youtube'
  src: string
  alt?: string
  caption?: string
}

export interface ProjectGallerySource {
  image?: string
  gallery?: GalleryInput[]
  links?: {
    type: string
    href: string
  }[]
}

export interface GalleryImageItem {
  type: 'image'
  src: string
  alt?: string
  caption?: string
}

export interface GalleryYoutubeItem {
  type: 'youtube'
  videoId: string
  url: string
  caption?: string
}

export type ResolvedGalleryItem = GalleryImageItem | GalleryYoutubeItem

export interface ResolvedGallery {
  items: ResolvedGalleryItem[]
  coverIndex: number
}

const YOUTUBE_ID_PATTERN =
  /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/

export function getYouTubeId(input: string): string | null {
  const match = input.match(YOUTUBE_ID_PATTERN)
  return match?.[1] ?? null
}

export function youtubeThumbnail(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
}

export function youtubeEmbedUrl(videoId: string): string {
  return `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0`
}

function normalizeImageName(src: string): string {
  return src.replace(/^\/?src\/assets\/projects\//, '')
}

/**
 * Builds the ordered gallery for a project.
 *
 * An explicit `gallery` is the source of truth (with `image` prepended when it
 * is not already included). When no gallery is defined, the cover image and
 * any YouTube links are collected automatically for backwards compatibility.
 */
export function resolveProjectGallery(source: ProjectGallerySource): ResolvedGallery {
  const items: ResolvedGalleryItem[] = []
  const seenImages = new Set<string>()
  const seenVideos = new Set<string>()

  const addImage = (src: string, alt?: string, caption?: string) => {
    const normalized = normalizeImageName(src.trim())
    if (!normalized || seenImages.has(normalized)) return
    seenImages.add(normalized)
    items.push({ type: 'image', src: normalized, alt, caption })
  }

  const addYoutube = (src: string, caption?: string) => {
    const videoId = getYouTubeId(src)
    if (!videoId || seenVideos.has(videoId)) return
    seenVideos.add(videoId)
    items.push({ type: 'youtube', videoId, url: src, caption })
  }

  if (source.image) {
    addImage(source.image)
  }

  if (source.gallery?.length) {
    for (const entry of source.gallery) {
      if (entry.type === 'image') addImage(entry.src, entry.alt, entry.caption)
      else if (entry.type === 'youtube') addYoutube(entry.src, entry.caption)
    }
  } else {
    for (const link of source.links ?? []) {
      if (getYouTubeId(link.href)) {
        addYoutube(link.href, link.type)
      }
    }
  }

  const coverImage = source.image ? normalizeImageName(source.image.trim()) : undefined
  const coverIndex = coverImage
    ? Math.max(
        0,
        items.findIndex((item) => item.type === 'image' && item.src === coverImage)
      )
    : 0

  return {
    items,
    coverIndex: items.length ? coverIndex : 0
  }
}
