import express from 'express'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { Octokit } from '@octokit/rest'
import { readConfig } from '../config.js'
import { listDirectory } from '../utils/listDir.js'
import { isPathAllowed } from './fs.js'

const router = express.Router()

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
    console.error(err)
    res.status(500).json({ error: err.message || 'Failed to browse repo' })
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

    const targetPath = path.join(targetDir, path.basename(data.name))
    if (!isPathAllowed(targetPath)) {
      return res.status(400).json({ error: 'Destination path not allowed' })
    }
    // Don't follow a symlink at the file name either.
    const existing = fs.lstatSync(targetPath, { throwIfNoEntry: false })
    if (existing?.isSymbolicLink()) {
      return res.status(400).json({ error: 'Destination path not allowed' })
    }

    const fileStream = fs.createWriteStream(targetPath)
    await new Promise((resolve, reject) => {
      fileRes.body.pipeTo(
        new WritableStream({
          write(chunk) {
            fileStream.write(chunk)
          },
          close() {
            fileStream.end()
            resolve()
          },
          abort(err) {
            reject(err)
          },
        })
      ).catch(reject)
    })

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