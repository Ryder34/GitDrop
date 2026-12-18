import express from 'express'
import fs from 'fs'
import { Octokit } from '@octokit/rest'
import { readConfig } from '../config.js'
import { pushBlobs } from '../utils/gitPush.js'
import { withRetry } from '../utils/retry.js'

const router = express.Router()

const MAX_BATCH_BYTES = 200 * 1024 * 1024 // size of each git push, and the most temp disk used at once
const MAX_BATCH_FILES = 500
const TREE_CHUNK = 100 // tree entries per createTree call

// One upload at a time per repo+branch. Two uploads reading the same branch
// head would otherwise fight over updateRef (non-fast-forward) and interleave
// batches. In-process only; GitDrop runs as a single local process.
const branchLocks = new Map()

async function acquireBranchLock(key) {
  const previous = branchLocks.get(key) || Promise.resolve()
  let release
  const current = new Promise((resolve) => (release = resolve))
  const tail = previous.then(() => current)
  branchLocks.set(key, tail)
  await previous
  return () => {
    release()
    if (branchLocks.get(key) === tail) branchLocks.delete(key)
  }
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

// POST /api/upload
// body: { owner, repo, branch, files: [{ path, targetPath }], message }
router.post('/', async (req, res) => {
  const config = readConfig()
  if (!config.token) {
    return res.status(401).json({ error: 'Not connected' })
  }

  const { owner, repo, branch, files, message } = req.body
  const octokit = new Octokit({ auth: config.token })
  const tempBranches = []
  let result
  let statusCode = 200

  const release = await acquireBranchLock(`${owner}/${repo}/${branch}`)
  try {
    const { data: refData } = await withRetry(
      () => octokit.git.getRef({ owner, repo, ref: `heads/${branch}` }),
      { label: 'getRef' }
    )
    let currentCommitSha = refData.object.sha

    const { data: baseCommit } = await withRetry(
      () => octokit.git.getCommit({ owner, repo, commit_sha: currentCommitSha }),
      { label: 'getCommit' }
    )
    let currentTreeSha = baseCommit.tree.sha

    for (const batch of makeBatches(files)) {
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
              base_tree: currentTreeSha,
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
            message: message || `Add ${files.length} file(s) via GitDrop`,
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
    statusCode = err.status === 404 ? 404 : 500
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
    release()
  }

  res.status(statusCode).json(result)
})

export default router