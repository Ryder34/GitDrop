import fs from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

// Keep image previews bounded; videos stream via Range and are not held in memory.
export const MAX_IMAGE_PREVIEW_BYTES = 32 * 1024 * 1024

// Only formats a browser can decode as an image or seek for a video frame.
const PREVIEW_TYPES = new Map([
  ['.avif', 'image/avif'],
  ['.bmp', 'image/bmp'],
  ['.gif', 'image/gif'],
  ['.ico', 'image/x-icon'],
  ['.jpeg', 'image/jpeg'],
  ['.jpg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.webp', 'image/webp'],
  ['.m4v', 'video/mp4'],
  ['.mov', 'video/quicktime'],
  ['.mp4', 'video/mp4'],
  ['.ogv', 'video/ogg'],
  ['.webm', 'video/webm'],
])

export function previewContentType(name) {
  if (typeof name !== 'string') return null
  const dot = name.lastIndexOf('.')
  if (dot < 1) return null
  return PREVIEW_TYPES.get(name.slice(dot).toLowerCase()) || null
}

export function isPreviewTooLarge(contentType, size) {
  return contentType.startsWith('image/') && Number.isFinite(size) && size > MAX_IMAGE_PREVIEW_BYTES
}

function setPreviewHeaders(res, contentType) {
  res.setHeader('Content-Type', contentType)
  res.setHeader('Cache-Control', 'private, max-age=60')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  // Opening an SVG preview directly must not let it run scripts in the app origin.
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
}

// Stream an authenticated GitHub preview to the browser without buffering it.
export async function sendPreview(res, upstream, contentType) {
  res.status(upstream.status)
  setPreviewHeaders(res, contentType)
  for (const [from, to] of [
    ['content-length', 'Content-Length'],
    ['content-range', 'Content-Range'],
    ['accept-ranges', 'Accept-Ranges'],
  ]) {
    const value = upstream.headers.get(from)
    if (value) res.setHeader(to, value)
  }
  if (!upstream.body) return res.end()
  await pipeline(Readable.fromWeb(upstream.body), res)
}

// Returns { start, end } for a single valid range, or null when absent/invalid.
export function parseByteRange(header, size) {
  if (typeof header !== 'string' || !header.trim().toLowerCase().startsWith('bytes=')) return null
  const spec = header.trim().slice(6).trim()
  if (!spec || spec.includes(',')) return null
  const match = /^(\d*)-(\d*)$/.exec(spec)
  if (!match || (match[1] === '' && match[2] === '')) return null
  let start
  let end
  if (match[1] === '') {
    const suffix = Number(match[2])
    if (!Number.isSafeInteger(suffix) || suffix <= 0 || size <= 0) return null
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(match[1])
    if (!Number.isSafeInteger(start) || start < 0 || start >= size) return null
    if (match[2] === '') {
      end = size - 1
    } else {
      end = Number(match[2])
      if (!Number.isSafeInteger(end) || end < start) return null
      end = Math.min(end, size - 1)
    }
  }
  return { start, end }
}

// Stream a local allowed image/video with Range support for thumbnails and video previews.
export async function sendFilePreview(req, res, filePath, size, contentType) {
  setPreviewHeaders(res, contentType)
  res.setHeader('Accept-Ranges', 'bytes')
  if (typeof req.headers.range === 'string' && req.headers.range.trim().toLowerCase().startsWith('bytes=')) {
    const range = parseByteRange(req.headers.range, size)
    if (!range) {
      res.setHeader('Content-Range', `bytes */${size}`)
      res.status(416).end()
      return
    }
    res.status(206)
    res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${size}`)
    res.setHeader('Content-Length', range.end - range.start + 1)
    await pipeline(fs.createReadStream(filePath, { start: range.start, end: range.end }), res)
    return
  }
  res.status(200)
  res.setHeader('Content-Length', size)
  await pipeline(fs.createReadStream(filePath), res)
}
