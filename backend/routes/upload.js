import express from 'express'
import fs from 'fs'
import { Octokit } from '@octokit/rest'
import { readConfig } from '../config.js'
import { pushBlobs } from '../utils/gitPush.js'

const router = express.Router()

const MAX_BATCH_BYTES = 200 * 1024 * 1024 // size of each git push, and the most temp disk used at once
const MAX_BATCH_FILES = 500
const TREE_CHUNK = 100 // tree entries per createTree call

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

  try {
    const { data: refData } = await octokit.git.getRef({ owner, repo, ref: `heads/${branch}` })
    let currentCommitSha = refData.object.sha

    const { data: baseCommit } = await octokit.git.getCommit({
      owner,
      repo,
      commit_sha: currentCommitSha,
    })
    let currentTreeSha = baseCommit.tree.sha

    for (const batch of makeBatches(files)) {
      // 1. Push the file contents with git, which avoids the API's size problems
      const { shas, tempBranch } = await pushBlobs({
        owner,
        repo,
        token: config.token,
        files: batch,
      })
      tempBranches.push(tempBranch)

      // 2. Build the real tree from blob SHAs, so these requests are tiny
      const treeItems = batch.map((file, i) => ({
        path: file.targetPath,
        mode: '100644',
        type: 'blob',
        sha: shas[i],
      }))
      for (let i = 0; i < treeItems.length; i += TREE_CHUNK) {
        const { data: newTree } = await octokit.git.createTree({
          owner,
          repo,
          base_tree: currentTreeSha,
          tree: treeItems.slice(i, i + TREE_CHUNK),
        })
        currentTreeSha = newTree.sha
      }

      // 3. One commit per batch
      const { data: newCommit } = await octokit.git.createCommit({
        owner,
        repo,
        message: message || `Add ${files.length} file(s) via GitDrop`,
        tree: currentTreeSha,
        parents: [currentCommitSha],
      })
      currentCommitSha = newCommit.sha
    }

    // The branch only moves once every batch has succeeded
    await octokit.git.updateRef({
      owner,
      repo,
      ref: `heads/${branch}`,
      sha: currentCommitSha,
    })

    res.json({
      success: true,
      commitUrl: `https://github.com/${owner}/${repo}/commit/${currentCommitSha}`,
    })
  } catch (err) {
    console.error(err)
    if (err.status === 404) {
      return res.status(404).json({ error: 'Repository not found — it may have been deleted or renamed' })
    }
    res.status(500).json({ error: err.message || 'Upload failed' })
  } finally {
    // Remove the temporary branches. The files stay, because the real branch now points at them.
    for (const name of tempBranches) {
      try {
        await octokit.git.deleteRef({ owner, repo, ref: `heads/${name}` })
      } catch {
        // best effort
      }
    }
  }
})

export default router