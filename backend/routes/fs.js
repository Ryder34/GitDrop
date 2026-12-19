import express from 'express'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { walkFolder } from '../utils/walkFolder.js'
import { RELEASE_ASSET_MAX_BYTES } from '../limits.js'

const router = express.Router()
const allowedRoots = [
  os.homedir(),
  '/media',
  '/mnt',
  '/run/media',
  `/run/user/${process.getuid()}/gvfs`,
]

const DROP_ROOT = path.join(os.homedir(), '.gitdrop', 'drops')
const DROP_MAX_AGE_MS = 24 * 60 * 60 * 1000

export function isPathAllowed(resolved) {
  return allowedRoots.some((root) => resolved === root || resolved.startsWith(root + '/'))
}

// ponytail: lazy flat temp area; a real cleanup job if drops ever need to survive restarts.
async function cleanupOldDrops() {
  try {
    const entries = await fs.promises.readdir(DROP_ROOT, { withFileTypes: true })
    const now = Date.now()
    await Promise.all(entries.filter((e) => e.isDirectory()).map(async (e) => {
      const full = path.join(DROP_ROOT, e.name)
      try {
        const stat = await fs.promises.stat(full)
        if (now - stat.mtimeMs > DROP_MAX_AGE_MS) {
          await fs.promises.rm(full, { recursive: true, force: true })
        }
      } catch {
        // ignore entries that disappear mid-cleanup
      }
    }))
  } catch {
    // no drop folder yet
  }
}

function resolveDropPath(batch, relative) {
  const parts = relative.replaceAll('\\', '/').split('/').filter(Boolean)
  if (parts.length === 0) return null
  for (const part of parts) {
    if (part === '.' || part === '..' || part.startsWith('.') || part.includes('\0')) return null
  }
  const base = path.join(DROP_ROOT, batch)
  const dest = path.join(base, ...parts)
  if (!dest.startsWith(base + path.sep)) return null
  return { base, dest }
}

router.get('/list', (req, res) => {
  const requestedPath = req.query.path || os.homedir()
  const resolved = path.resolve(requestedPath)

  // Security: don't allow escaping outside the home directory
  if (!isPathAllowed(resolved)) {
    return res.status(400).json({ error: 'Path not allowed' })
  }

  try {
    const entries = fs.readdirSync(resolved, { withFileTypes: true })
    const items = entries
      .filter((e) => !e.name.startsWith('.')) // hide dotfiles/folders
      .map((e) => {
        const fullPath = path.join(resolved, e.name)
        const isDir = e.isDirectory()
        return {
          name: e.name,
          path: fullPath,
          isDir,
          size: isDir ? null : fs.statSync(fullPath).size,
        }
      })
      .sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name))

    res.json({ path: resolved, items })
  } catch (err) {
    res.status(500).json({ error: 'Failed to read directory' })
  }
})

router.get('/defaults', (req, res) => {
  const home = os.homedir()
  res.json({
    home,
    downloads: path.join(home, 'Downloads'),
  })
})

router.get('/walk', (req, res) => {
  const requestedPath = req.query.path
  if (!requestedPath) {
    return res.status(400).json({ error: 'path is required' })
  }

  const resolved = path.resolve(requestedPath)
  if (!isPathAllowed(resolved)) {
    return res.status(400).json({ error: 'Path not allowed' })
  }

  try {
    const files = walkFolder(resolved)
    const totalSize = files.reduce((sum, f) => sum + f.size, 0)
    res.json({
      rootName: path.basename(resolved),
      fileCount: files.length,
      totalSize,
      files,
    })
  } catch (err) {
    res.status(500).json({ error: 'Failed to walk folder' })
  }
})

// Streams one dropped file into ~/.gitdrop/drops/<batch>/<relative path>.
// The frontend sends application/octet-stream so express.json never consumes it.
router.post('/drop', async (req, res) => {
  const batch = String(req.headers['x-drop-batch'] || '')
  if (!/^[a-z0-9-]{8,64}$/i.test(batch)) {
    return res.status(400).json({ error: 'Invalid drop batch' })
  }

  let relative
  try {
    relative = decodeURIComponent(String(req.headers['x-drop-rel'] || ''))
  } catch {
    return res.status(400).json({ error: 'Invalid file name' })
  }
  if (relative.length > 512) {
    return res.status(400).json({ error: 'Invalid file name' })
  }

  const target = resolveDropPath(batch, relative)
  if (!target) {
    return res.status(400).json({ error: 'Invalid file name' })
  }

  const declared = Number(req.headers['content-length'])
  if (Number.isFinite(declared) && declared > RELEASE_ASSET_MAX_BYTES) {
    return res.status(413).json({ error: 'File is too large' })
  }

  await cleanupOldDrops()
  await fs.promises.mkdir(path.dirname(target.dest), { recursive: true })

  let received = 0
  const limiter = new Transform({
    transform(chunk, encoding, callback) {
      received += chunk.length
      if (received > RELEASE_ASSET_MAX_BYTES) callback(new Error('File is too large'))
      else callback(null, chunk)
    },
  })

  try {
    await pipeline(req, limiter, fs.createWriteStream(target.dest))
    res.json({ path: target.dest, name: path.basename(target.dest), size: received })
  } catch (err) {
    await fs.promises.rm(target.dest, { force: true }).catch(() => {})
    if (!res.headersSent && !res.destroyed) {
      const tooLarge = err.message === 'File is too large'
      res.status(tooLarge ? 413 : 400).json({ error: tooLarge ? 'File is too large' : 'Upload failed' })
    }
  }
})

router.delete('/drop/:batch', async (req, res) => {
  const batch = req.params.batch
  if (!/^[a-z0-9-]{8,64}$/i.test(batch)) {
    return res.status(400).json({ error: 'Invalid drop batch' })
  }
  await fs.promises.rm(path.join(DROP_ROOT, batch), { recursive: true, force: true })
  res.json({ ok: true })
})

export default router