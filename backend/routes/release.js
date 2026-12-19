import express from 'express'
import fs from 'fs'
import { Octokit } from '@octokit/rest'
import { readConfig } from '../config.js'

import { getOrCreateJob, cleanupJob, createTrackedStream } from '../utils/progressTracker.js'
import { withRetry } from '../utils/retry.js'
import { isPreviewTooLarge, previewContentType, sendPreview } from '../utils/preview.js'
import { resolveAllowedFile } from './fs.js'

const router = express.Router()
const RELEASE_TAG = 'gitdrop-storage'

// GitHub replaces characters it doesn't allow in release asset names.
// Spaces and most non-alphanumeric characters become dots.
function sanitizeAssetName(name) {
  return name
    .replace(/[^a-zA-Z0-9._-]/g, '.')
    .replace(/\.+/g, '.') // collapse consecutive dots into one, matching GitHub's own behavior
}
function findAvailableName(desiredName, existingNames) {
  const sanitizedDesired = sanitizeAssetName(desiredName)
  if (!existingNames.has(sanitizedDesired)) return sanitizedDesired

  const dotIndex = desiredName.lastIndexOf('.')
  const base = dotIndex > 0 ? desiredName.slice(0, dotIndex) : desiredName
  const ext = dotIndex > 0 ? desiredName.slice(dotIndex) : ''

  let counter = 1
  let candidate
  do {
    candidate = sanitizeAssetName(`${base} (${counter})${ext}`)
    counter++
  } while (existingNames.has(candidate))

  return candidate
}
// A 502 during an upload can leave an empty asset in "starter" state. It never
// finishes on its own, is safe to delete, and would block a retry by name.
// Returns the assets that are still usable.
async function deleteStarterAssets(octokit, owner, repo, assets) {
  const live = []
  for (const asset of assets) {
    if (asset.state !== 'starter') {
      live.push(asset)
      continue
    }
    try {
      await octokit.repos.deleteReleaseAsset({ owner, repo, asset_id: asset.id })
    } catch (err) {
      if (err.status !== 404) throw err
    }
  }
  return live
}

// Release responses can cap their embedded assets array, so always page through the endpoint.
async function listReleaseAssets(octokit, owner, repo, releaseId) {
  return octokit.paginate(octokit.repos.listReleaseAssets, {
    owner,
    repo,
    release_id: releaseId,
    per_page: 100,
  })
}

// Finds the GitDrop release, creating it if it doesn't exist yet.
async function getOrCreateRelease(octokit, owner, repo) {
  try {
    const { data } = await octokit.repos.getReleaseByTag({
      owner,
      repo,
      tag: RELEASE_TAG,
    })
    return data
  } catch (err) {
    if (err.status !== 404) throw err
  }

  const { data } = await octokit.repos.createRelease({
    owner,
    repo,
    tag_name: RELEASE_TAG,
    name: 'GitDrop Files',
    body: 'Large files stored by GitDrop. Do not delete this release.',
    draft: false,
    prerelease: false,
  })
  return data
}

// POST /api/release/check
// body: { owner, repo, files: [{ name }] }
router.post('/check', async (req, res) => {
  const config = readConfig()
  if (!config.token) {
    return res.status(401).json({ error: 'Not connected' })
  }

  const { owner, repo, files } = req.body
  if (
    typeof owner !== 'string' || !owner ||
    typeof repo !== 'string' || !repo ||
    !Array.isArray(files) ||
    !files.every((f) => f && typeof f.name === 'string' && f.name)
  ) {
    return res.status(400).json({ error: 'Invalid release check request' })
  }
  const octokit = new Octokit({ auth: config.token })

  try {
    const release = await getOrCreateRelease(octokit, owner, repo)
    const allAssets = await listReleaseAssets(octokit, owner, repo, release.id)
    const assets = await deleteStarterAssets(octokit, owner, repo, allAssets)
    const takenNames = new Set(assets.map((a) => a.name))

    const results = files.map((file) => {
      const sanitizedName = sanitizeAssetName(file.name)
      const exists = takenNames.has(sanitizedName)
      takenNames.add(sanitizedName) // a second file with the same name in one batch is a conflict too
      return {
        name: file.name,
        status: exists ? 'conflict' : 'new',
      }
    })

    res.json({ releaseId: release.id, results })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message || 'Failed to check release assets' })
  }
})

// POST /api/release/upload
// body: { owner, repo, releaseId, files: [{ path, name }], jobId }
router.post('/upload', async (req, res) => {
  const config = readConfig()
  if (!config.token) {
    return res.status(401).json({ error: 'Not connected' })
  }

  const { owner, repo, releaseId, files, jobId } = req.body
  const octokit = new Octokit({ auth: config.token })

  const validReleaseId =
    (typeof releaseId === 'number' && Number.isInteger(releaseId) && releaseId > 0) ||
    (typeof releaseId === 'string' && /^\d+$/.test(releaseId))
  if (!validReleaseId) {
    return res.status(400).json({ error: 'Missing valid releaseId for uploading assets.' })
  }
  if (
    typeof owner !== 'string' || !owner ||
    typeof repo !== 'string' || !repo ||
    !Array.isArray(files) ||
    !files.every((f) => f && typeof f.name === 'string' && f.name && typeof f.path === 'string')
  ) {
    return res.status(400).json({ error: 'Invalid release upload request' })
  }
  const preparedFiles = []
  for (const file of files) {
    const resolvedPath = resolveAllowedFile(file.path)
    if (!resolvedPath) {
      return res.status(400).json({ error: 'File not found or outside allowed folders' })
    }
    preparedFiles.push({ ...file, path: resolvedPath })
  }

  const emitter = jobId ? getOrCreateJob(jobId) : null

  try {
    const { data: release } = await octokit.repos.getRelease({
      owner,
      repo,
      release_id: releaseId,
    })
    const currentAssets = await listReleaseAssets(octokit, owner, repo, releaseId)
    const assetsArray = await deleteStarterAssets(octokit, owner, repo, currentAssets)
    const existingByName = new Map(assetsArray.map((a) => [a.name, a]))

    const uploaded = []
    for (const file of preparedFiles) {
      const stats = fs.statSync(file.path)
      if (stats.size === 0) {
        const err = new Error(`"${file.name}" is empty and cannot be uploaded to Releases`)
        err.status = 400
        throw err
      }

      let sanitizedName
      let existing
      if (file.forceRename) {
        // "Keep both" was chosen — find the next actually-free name instead of guessing (1)
        sanitizedName = findAvailableName(file.name, new Set(existingByName.keys()))
        existing = null // it's guaranteed free, no delete needed
      } else {
        sanitizedName = sanitizeAssetName(file.name)
        existing = existingByName.get(sanitizedName)
      }

      if (existing) {
        await octokit.repos.deleteReleaseAsset({ owner, repo, asset_id: existing.id })
        existingByName.delete(sanitizedName)

        let stillExists = true
        let attempts = 0
        while (stillExists && attempts < 10) {
          await new Promise((resolve) => setTimeout(resolve, 1000))
          const checkAssets = await listReleaseAssets(octokit, owner, repo, releaseId)
          stillExists = checkAssets.some((a) => a.name === sanitizedName)
          attempts++
        }
        if (stillExists) {
          throw new Error(`Could not confirm deletion of ${file.name} after 10s — try again`)
        }
      }

      // Use the tracked stream so we can report real upload progress.
      // A fresh stream is needed for every attempt because a stream can't be replayed.
      let activeStream = null
      const makeStream = () => {
        activeStream = emitter
          ? createTrackedStream(file.path, stats.size, (sent, total) => {
              emitter.emit('progress', { fileName: file.name, sent, total, percent: Math.round((sent / total) * 100) })
            })
          : fs.createReadStream(file.path)
        return activeStream
      }

      // GitHub has no resumable upload API, so a retry restarts this file from zero.
      let attempt = 0
      const { data: asset } = await withRetry(
        async () => {
          if (attempt++ > 0) {
            const latestAssets = await listReleaseAssets(octokit, owner, repo, releaseId)
            const finished = latestAssets.find(
              (a) => a.name === sanitizedName && a.state === 'uploaded' && a.size === stats.size
            )
            // The previous attempt may have finished even though its response was lost.
            if (finished) return { data: finished }
            await deleteStarterAssets(octokit, owner, repo, latestAssets)
            if (emitter) {
              emitter.emit('progress', { fileName: file.name, sent: 0, total: stats.size, percent: 0 })
            }
          }
          try {
            return await octokit.repos.uploadReleaseAsset({
              owner,
              repo,
              release_id: releaseId,
              name: sanitizedName,
              data: makeStream(),
              headers: {
                'content-type': 'application/octet-stream',
                'content-length': stats.size,
              },
            })
          } catch (err) {
            // Stop the old read before the retry starts its own, or it keeps
            // pushing progress events from the previous attempt.
            activeStream?.destroy()
            throw err
          }
        },
        { attempts: 3, label: `release upload ${file.name}` }
      )
      uploaded.push({ name: asset.name, url: asset.browser_download_url })
      existingByName.set(asset.name, asset)
    }

    if (emitter) {
      emitter.emit('done')
      cleanupJob(jobId)
    }

    res.json({ success: true, uploaded, releaseUrl: release.html_url })
  } catch (err) {
    console.error(err)
    if (emitter) {
      emitter.emit('done')
      cleanupJob(jobId)
    }
    const status = err.status === 400 ? 400 : err.status === 404 ? 404 : 500
    res.status(status).json({ error: err.message || 'Release upload failed' })
  }
})

// GET /api/release/:owner/:repo/asset/:assetId/preview
// Streams an image/video release asset through the stored token for thumbnails.
router.get('/:owner/:repo/asset/:assetId/preview', async (req, res) => {
  const config = readConfig()
  if (!config.token) {
    return res.status(401).json({ error: 'Not connected' })
  }

  const { owner, repo, assetId } = req.params
  if (!/^\d+$/.test(assetId)) {
    return res.status(400).json({ error: 'Invalid asset id' })
  }
  const octokit = new Octokit({ auth: config.token })

  try {
    const { data: asset } = await octokit.repos.getReleaseAsset({ owner, repo, asset_id: assetId })
    const contentType = previewContentType(asset.name)
    if (!contentType) {
      return res.status(415).json({ error: 'No preview available for this asset type' })
    }
    if (isPreviewTooLarge(contentType, asset.size)) {
      return res.status(413).json({ error: 'Image is too large to preview' })
    }

    const headers = {
      Authorization: `Bearer ${config.token}`,
      Accept: 'application/octet-stream',
      'User-Agent': 'GitDrop',
      'Accept-Encoding': 'identity',
    }
    if (typeof req.headers.range === 'string' && req.headers.range.startsWith('bytes=')) {
      headers.Range = req.headers.range
    }
    const upstream = await fetch(asset.url, { headers, redirect: 'follow' })
    if (!upstream.ok) throw new Error(`GitHub returned ${upstream.status}`)
    await sendPreview(res, upstream, contentType)
  } catch (err) {
    if (res.headersSent) {
      if (!res.destroyed) res.destroy()
      return
    }
    console.error(err)
    res.status(err.status === 404 ? 404 : 500).json({
      error: err.status === 404 ? 'Release asset not found' : 'Preview failed',
    })
  }
})

// GET /api/release/:owner/:repo
// Lists all assets in the GitDrop release (or empty if none exists yet)
router.get('/:owner/:repo', async (req, res) => {
  const config = readConfig()
  if (!config.token) {
    return res.status(401).json({ error: 'Not connected' })
  }

  const { owner, repo } = req.params
  const octokit = new Octokit({ auth: config.token })

  try {
    const { data } = await octokit.repos.getReleaseByTag({
      owner,
      repo,
      tag: RELEASE_TAG,
    })
    const allAssets = await listReleaseAssets(octokit, owner, repo, data.id)
    const assets = allAssets.map((a) => ({
      id: a.id,
      name: a.name,
      size: a.size,
      url: a.browser_download_url,
      createdAt: a.created_at,
    }))
    res.json({ assets, releaseUrl: data.html_url })
  } catch (err) {
    if (err.status === 404) {
      return res.json({ assets: [], releaseUrl: null }) // no release yet
    }
    console.error(err)
    res.status(500).json({ error: err.message || 'Failed to fetch release assets' })
  }
})

// DELETE /api/release/:owner/:repo/asset/:assetId
router.delete('/:owner/:repo/asset/:assetId', async (req, res) => {
  const config = readConfig()
  if (!config.token) {
    return res.status(401).json({ error: 'Not connected' })
  }

  const { owner, repo, assetId } = req.params
  const octokit = new Octokit({ auth: config.token })

  try {
    await octokit.repos.deleteReleaseAsset({ owner, repo, asset_id: assetId })
    res.json({ success: true })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message || 'Delete failed' })
  }
})

export default router