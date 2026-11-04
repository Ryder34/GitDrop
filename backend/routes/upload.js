import express from 'express'
import fs from 'fs'
import { Octokit } from '@octokit/rest'
import { readConfig } from '../config.js'

const router = express.Router()

async function createBlobWithRetry(octokit, params, retries = 2) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await octokit.git.createBlob(params)
    } catch (err) {
      if (attempt === retries) throw err
      await new Promise((r) => setTimeout(r, 1000))
    }
  }
}

// POST /api/upload
// body: { owner, repo, branch, destPath, files: [{ path, name }], message }
router.post('/', async (req, res) => {
  const config = readConfig()
  if (!config.token) {
    return res.status(401).json({ error: 'Not connected' })
  }

  const { owner, repo, branch, files, message } = req.body
  const octokit = new Octokit({ auth: config.token })

  try {
    // 1. Get the current commit and tree for the branch
    const { data: refData } = await octokit.git.getRef({
      owner,
      repo,
      ref: `heads/${branch}`,
    })
    const baseCommitSha = refData.object.sha

    const { data: baseCommit } = await octokit.git.getCommit({
      owner,
      repo,
      commit_sha: baseCommitSha,
    })
    const baseTreeSha = baseCommit.tree.sha

    // 2. Upload each file as a blob
    const BATCH_SIZE = 15

    let currentTreeSha = baseTreeSha
    let currentBaseCommitSha = baseCommitSha

    for (let i = 0; i < files.length; i += BATCH_SIZE) {
      const batch = files.slice(i, i + BATCH_SIZE)
      const treeItems = []

      for (const file of batch) {
        const content = fs.readFileSync(file.path, { encoding: 'base64' })
        const { data: blob } = await createBlobWithRetry(octokit,{
          owner,
          repo,
          content,
          encoding: 'base64',
        })

        treeItems.push({
          path: file.targetPath,
          mode: '100644',
          type: 'blob',
          sha: blob.sha,
        })
      }

      const { data: newTree } = await octokit.git.createTree({
        owner,
        repo,
        base_tree: currentTreeSha,
        tree: treeItems,
      })

      const { data: newCommit } = await octokit.git.createCommit({
        owner,
        repo,
        message: message || `Add ${files.length} file(s) via GitDrop`,
        tree: newTree.sha,
        parents: [currentBaseCommitSha],
      })

      currentTreeSha = newTree.sha
      currentBaseCommitSha = newCommit.sha
    }

    await octokit.git.updateRef({
      owner,
      repo,
      ref: `heads/${branch}`,
      sha: currentBaseCommitSha,
    })

    res.json({ success: true, commitUrl: `https://github.com/${owner}/${repo}/commit/${currentBaseCommitSha}` })
  } catch (err) {
    console.error(err)
    if (err.status === 404) {
      return res.status(404).json({ error: 'Repository not found — it may have been deleted or renamed' })
    }
    res.status(500).json({ error: err.message || 'Upload failed' })
  }
})

export default router