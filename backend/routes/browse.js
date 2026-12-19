import express from 'express'
import fs from 'fs'
import os from 'os'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import path from 'path'
import { Octokit } from '@octokit/rest'
import { readConfig } from '../config.js'
import { listDirectory } from '../utils/listDir.js'
import { isPreviewTooLarge, previewContentType, sendPreview } from '../utils/preview.js'
import { isPathAllowed } from './fs.js'

const router = express.Router()

// Avoid overwriting local files (including symlinks) when a name is already taken.
function findAvailableTarget(dir, fileName) {
  const dot = fileName.lastIndexOf('.')
  const base = dot > 0 ? fileName.slice(0, dot) : fileName
  const ext = dot > 0 ? fileName.slice(dot) : ''
  for (let i = 0; i < 1000; i++) {
    const candidate = path.join(dir, i === 0 ? fileName : `${base} (${i})${ext}`)
    if (!fs.lstatSync(candidate, { throwIfNoEntry: false })) return candidate
  }
  throw new Error('Could not find an available file name')
}

// GET /api/browse/:owner/:repo?path=&branch=
// Lists both files and folders (unlike /api/tree, which only returns folders)
router.get('/:owner/:repo', async (req, res) => {
  const config = readConfig()
  if (!config.token) {
    return res.status(401).json({ error: 'Not connected' })
  }

  const { owner, repo } = req.params
  const { path: folderPath = '', branch } = req.query
  const octokit = new Octokit({ auth: config.token })

  try {
    const entries = await listDirectory(octokit, { owner, repo, branch, dirPath: folderPath })

    res.json({ entries })
  } catch (err) {
    if (err.status === 404) {
      return res.json({ entries: [] })
    }
    if (err.status === 422) {
      return res.status(422).json({ error: err.message })
    }
    console.error(err)
    res.status(500).json({ error: err.message || 'Failed to browse repo' })
  }
})

// GET /api/browse/:owner/:repo/preview?path=&branch=
// Streams an image/video preview through the stored token for private repos.
router.get('/:owner/:repo/preview', async (req, res) => {
  const config = readConfig()
  if (!config.token) {
    return res.status(401).json({ error: 'Not connected' })
  }

  const { owner, repo } = req.params
  const { path: filePath, branch } = req.query
  if (typeof filePath !== 'string' || !filePath) {
    return res.status(400).json({ error: 'path is required' })
  }

  const octokit = new Octokit({ auth: config.token })

  try {
    const { data } = await octokit.repos.getContent({
      owner,
      repo,
      path: filePath,
      ref: branch,
    })
    if (Array.isArray(data) || data.type !== 'file') {
      return res.status(400).json({ error: 'Path is not a file' })
    }
    const contentType = previewContentType(data.name)
    if (!contentType) {
      return res.status(415).json({ error: 'No preview available for this file type' })
    }
    if (isPreviewTooLarge(contentType, data.size)) {
      return res.status(413).json({ error: 'Image is too large to preview' })
    }

    const headers = { 'Accept-Encoding': 'identity' }
    if (typeof req.headers.range === 'string' && req.headers.range.startsWith('bytes=')) {
      headers.Range = req.headers.range
    }
    const upstream = await fetch(data.download_url, { headers })
    if (!upstream.ok) throw new Error(`GitHub returned ${upstream.status}`)
    await sendPreview(res, upstream, contentType)
  } catch (err) {
    if (res.headersSent) {
      if (!res.destroyed) res.destroy()
      return
    }
    console.error(err)
    res.status(err.status === 404 ? 404 : 500).json({
      error: err.status === 404 ? 'File not found' : 'Preview failed',
    })
  }
})

// GET /api/browse/:owner/:repo/download?path=&branch=&saveTo=
// Downloads a single file from the repo to a local path
router.get('/:owner/:repo/download', async (req, res) => {
  const config = readConfig()
  if (!config.token) {
    return res.status(401).json({ error: 'Not connected' })
  }

  const { owner, repo } = req.params
  const { path: filePath, branch, saveTo } = req.query

  if (!filePath) {
    return res.status(400).json({ error: 'path is required' })
  }
  // Resolve symlinks too; otherwise a link inside an allowed root can point outside it.
  let targetDir
  try {
    targetDir = fs.realpathSync(path.resolve(saveTo || os.homedir()))
  } catch {
    return res.status(400).json({ error: 'Destination folder not found' })
  }
  if (!isPathAllowed(targetDir)) {
    return res.status(400).json({ error: 'Destination path not allowed' })
  }

  const octokit = new Octokit({ auth: config.token })

  try {
    // Get the raw download URL for this file, then fetch it and stream to disk
    const { data } = await octokit.repos.getContent({
      owner,
      repo,
      path: filePath,
      ref: branch,
    })

    if (Array.isArray(data) || data.type !== 'file') {
      return res.status(400).json({ error: 'Path is not a file' })
    }

    const fileRes = await fetch(data.download_url)
    if (!fileRes.ok) throw new Error('Failed to fetch file content')

    const targetPath = findAvailableTarget(targetDir, path.basename(data.name))
    if (!isPathAllowed(targetPath)) {
      return res.status(400).json({ error: 'Destination path not allowed' })
    }

    // 'wx' fails instead of clobbering if the name appeared in the meantime.
    const fileStream = fs.createWriteStream(targetPath, { flags: 'wx' })
    let opened = false
    fileStream.on('open', () => {
      opened = true
    })
    try {
      await pipeline(Readable.fromWeb(fileRes.body), fileStream)
    } catch (err) {
      if (opened) await fs.promises.rm(targetPath, { force: true }).catch(() => {})
      throw err
    }

    res.json({ success: true, savedTo: targetPath })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message || 'Download failed' })
  }
})

// DELETE /api/browse/:owner/:repo?path=&branch=
router.delete('/:owner/:repo', async (req, res) => {
  const config = readConfig()
  if (!config.token) {
    return res.status(401).json({ error: 'Not connected' })
  }

  const { owner, repo } = req.params
  const { path: filePath, branch } = req.query

  if (!filePath) {
    return res.status(400).json({ error: 'path is required' })
  }

  const octokit = new Octokit({ auth: config.token })

  try {
    // Need the file's current sha before deleting — GitHub requires it
    const { data } = await octokit.repos.getContent({
      owner,
      repo,
      path: filePath,
      ref: branch,
    })

    if (Array.isArray(data) || data.type !== 'file') {
      return res.status(400).json({ error: 'Path is not a file' })
    }

    await octokit.repos.deleteFile({
      owner,
      repo,
      path: filePath,
      message: `Delete ${data.name} via GitDrop`,
      sha: data.sha,
      branch,
    })

    res.json({ success: true })
  } catch (err) {
    console.error(err)
    if (err.status === 404) {
      return res.status(404).json({ error: 'File not found' })
    }
    res.status(500).json({ error: err.message || 'Delete failed' })
  }
})

export default router