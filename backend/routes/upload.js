import express from 'express'
import fs from 'fs'
import { Octokit } from '@octokit/rest'
import { readConfig } from '../config.js'
import { pushBlobs } from '../utils/gitPush.js'
import { withRetry } from '../utils/retry.js'
import { EMPTY_TREE_SHA } from '../utils/listDir.js'
import { isSafeTreePath } from '../utils/layout.js'
import { resolveAllowedFile } from './fs.js'

const router = express.Router()

const MAX_BATCH_BYTES = 200 * 1024 * 1024 // size of each git push, and the most temp disk used at once
const MAX_BATCH_FILES = 500
const TREE_CHUNK = 100 // tree entries per createTree call
const LOCK_WAIT_MS = 15 * 60 * 1000 // stop waiting for a stuck upload instead of hanging forever

// One upload at a time per repo+branch. Two uploads reading the same branch
// head would otherwise fight over updateRef (non-fast-forward) and interleave
// batches. In-process only; GitDrop runs as a single local process.
const branchLocks = new Map()

export function acquireBranchLock(key, waitMs = LOCK_WAIT_MS) {
  let lock = branchLocks.get(key)
  if (!lock) {
    lock = { busy: false, waiters: [] }
    branchLocks.set(key, lock)
  }

  const makeRelease = () => {
    let released = false
    return () => {
      if (released) return
      released = true
      const next = lock.waiters.shift()
      if (next) {
        next.grant()
      } else {
        lock.busy = false
        if (branchLocks.get(key) === lock) branchLocks.delete(key)
      }
    }
  }

  if (!lock.busy) {
    lock.busy = true
    return Promise.resolve(makeRelease())
  }

  return new Promise((resolve, reject) => {
    let timer
    const waiter = {
      grant: () => {
        clearTimeout(timer)
        lock.busy = true
        resolve(makeRelease())
      },
    }
    timer = setTimeout(() => {
      const index = lock.waiters.indexOf(waiter)
      if (index !== -1) lock.waiters.splice(index, 1)
      const err = new Error('Another upload to this branch is still running — try again shortly')
      err.status = 409
      reject(err)
    }, waitMs)
    lock.waiters.push(waiter)
  })
}

function makeBatches(files) {
  const batches = []
  let current = []
  let size = 0
  for (const file of files) {
    const fileSize = fs.statSync(file.path).size
    if (current.length > 0 && (current.length >= MAX_BATCH_FILES || size + fileSize > MAX_BATCH_BYTES)) {
      batches.push(current)
      current = []
      size = 0
    }
    current.push(file)
    size += fileSize
  }
  if (current.length > 0) batches.push(current)
  return batches
}

// Commit uploads only send local path + destination path (name is used by /api/plan and releases).
export function isValidUploadRequest(body) {
  if (!body || typeof body !== 'object') return false
  const { owner, repo, branch, files, message } = body
  return (
    typeof owner === 'string' && owner &&
    typeof repo === 'string' && repo &&
    typeof branch === 'string' && branch &&
    Array.isArray(files) &&
    (message === undefined || typeof message === 'string') &&
    files.every((f) => f && typeof f.path === 'string' && isSafeTreePath(f.targetPath))
  )
}

// POST /api/upload
// body: { owner, repo, branch, files: [{ path, targetPath }], message }
router.post('/', async (req, res) => {
  const config = readConfig()
  if (!config.token) {
    return res.status(401).json({ error: 'Not connected' })
  }

  if (!isValidUploadRequest(req.body)) {
    return res.status(400).json({ error: 'Invalid upload request' })
  }
  const { owner, repo, branch, files, message } = req.body

  const preparedFiles = []
  for (const file of files) {
    const resolvedPath = resolveAllowedFile(file.path)
    if (!resolvedPath) {
      return res.status(400).json({ error: 'File not found or outside allowed folders' })
    }
    preparedFiles.push({ ...file, path: resolvedPath })
  }

  const octokit = new Octokit({ auth: config.token })
  const tempBranches = []
  let result
  let statusCode = 200
  let releaseLock = null

  try {
    releaseLock = await acquireBranchLock(`${owner}/${repo}/${branch}`)

    let refData
    try {
      ;({ data: refData } = await withRetry(
        () => octokit.git.getRef({ owner, repo, ref: `heads/${branch}` }),
        { label: 'getRef' }
      ))
    } catch (err) {
      if (err.status !== 404) throw err
      // Tell a missing repo apart from a repo whose branch has no commits yet.
      let repoExists = false
      try {
        await octokit.repos.get({ owner, repo })
        repoExists = true
      } catch (repoErr) {
        if (repoErr.status !== 404) throw repoErr
      }
      if (!repoExists) throw err
      const empty = new Error(`Branch "${branch}" has no commits yet — push an initial commit first`)
      empty.status = 400
      throw empty
    }
    let currentCommitSha = refData.object.sha

    const { data: baseCommit } = await withRetry(
      () => octokit.git.getCommit({ owner, repo, commit_sha: currentCommitSha }),
      { label: 'getCommit' }
    )
    // Git's empty-tree SHA cannot be used as base_tree, so start without one.
    let currentTreeSha = baseCommit.tree.sha === EMPTY_TREE_SHA ? null : baseCommit.tree.sha

    for (const batch of makeBatches(preparedFiles)) {
      // 1. Push the file contents with git, which avoids the API's size problems
      const { shas } = await pushBlobs({
        owner,
        repo,
        token: config.token,
        files: batch,
        onTempBranch: (name) => tempBranches.push(name),
      })

      // 2. Build the real tree from blob SHAs, so these requests are tiny
      const treeItems = batch.map((file, i) => ({
        path: file.targetPath,
        mode: '100644',
        type: 'blob',
        sha: shas[i],
      }))
      for (let i = 0; i < treeItems.length; i += TREE_CHUNK) {
        const { data: newTree } = await withRetry(
          () =>
            octokit.git.createTree({
              owner,
              repo,
              ...(currentTreeSha ? { base_tree: currentTreeSha } : {}),
              tree: treeItems.slice(i, i + TREE_CHUNK),
            }),
          { label: 'createTree' }
        )
        currentTreeSha = newTree.sha
      }

      // 3. One commit per batch
      const { data: newCommit } = await withRetry(
        () =>
          octokit.git.createCommit({
            owner,
            repo,
            message: message || `Add ${preparedFiles.length} file(s) via GitDrop`,
            tree: currentTreeSha,
            parents: [currentCommitSha],
          }),
        { label: 'createCommit' }
      )
      currentCommitSha = newCommit.sha

      // Move the branch after every batch. If a later batch fails, the work
      // already committed stays on the branch and the next plan skips it.
      await withRetry(
        () =>
          octokit.git.updateRef({
            owner,
            repo,
            ref: `heads/${branch}`,
            sha: currentCommitSha,
          }),
        { label: 'updateRef' }
      )
    }

    result = {
      success: true,
      commitUrl: `https://github.com/${owner}/${repo}/commit/${currentCommitSha}`,
    }
  } catch (err) {
    console.error(err)
    statusCode = err.status === 404 ? 404 : [400, 409].includes(err.status) ? err.status : 500
    result =
      err.status === 404
        ? { error: 'Repository not found — it may have been deleted or renamed' }
        : { error: err.message || 'Upload failed' }
  } finally {
    // Remove the temporary branches before responding. The files stay, because
    // the real branch now points at them; a failed batch is discarded.
    for (const name of tempBranches) {
      try {
        await octokit.git.deleteRef({ owner, repo, ref: `heads/${name}` })
      } catch {
        // best effort
      }
    }
    releaseLock?.()
  }

  res.status(statusCode).json(result)
})

export default router