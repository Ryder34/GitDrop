import { Octokit } from '@octokit/rest'
import { readConfig } from './config.js'

const [owner, repo, branch, dirPath, flag] = process.argv.slice(2)
const apply = flag === '--apply'
const PER_PART = 900
const CHUNK = 50

if (!owner || !repo || !branch || !dirPath) {
  console.log('Usage: node split-folder.js <owner> <repo> <branch> <folder> [--apply]')
  process.exit(1)
}

const octokit = new Octokit({ auth: readConfig().token })
const segments = dirPath.split('/').filter(Boolean)
const partName = (i) => `part-${String(i + 1).padStart(3, '0')}`

async function withRetry(fn, attempts = 5) {
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn()
    } catch (err) {
      const timedOut = err.status === 422 && /timed out/i.test(err.message)
      const retryable = !err.status || err.status >= 500 || timedOut
      if (!retryable || i === attempts) throw err
      console.log(`  GitHub returned ${err.status ?? 'a network error'}${timedOut ? ' (timed out)' : ''}, retrying (${i}/${attempts - 1})...`)
      await new Promise((r) => setTimeout(r, 3000 * i))
    }
  }
}

// Builds a tree from many entries in chunks, each chunk adding to the previous one
async function buildTree(entries) {
  let treeSha
  for (let i = 0; i < entries.length; i += CHUNK) {
    const { data } = await withRetry(() =>
      octokit.git.createTree({
        owner,
        repo,
        ...(treeSha ? { base_tree: treeSha } : {}),
        tree: entries.slice(i, i + CHUNK),
      })
    )
    treeSha = data.sha
    await new Promise((r) => setTimeout(r, 300))
  }
  return treeSha
}
// Walks from a root tree down to the folder and returns the folder's tree SHA
async function walkTo(rootSha) {
  let sha = rootSha
  for (const segment of segments) {
    const { data } = await octokit.git.getTree({ owner, repo, tree_sha: sha })
    const next = data.tree.find((e) => e.type === 'tree' && e.path === segment)
    if (!next) return null
    sha = next.sha
  }
  return sha
}

async function blobShas(treeSha) {
  const { data } = await octokit.git.getTree({ owner, repo, tree_sha: treeSha, recursive: 'true' })
  if (data.truncated) throw new Error('Listing was truncated, cannot verify')
  return data.tree.filter((e) => e.type === 'blob').map((e) => e.sha).sort()
}

const { data: ref } = await octokit.git.getRef({ owner, repo, ref: `heads/${branch}` })
const { data: commit } = await octokit.git.getCommit({ owner, repo, commit_sha: ref.object.sha })

const dirSha = await walkTo(commit.tree.sha)
if (!dirSha) {
  console.log(`Folder not found: ${dirPath}`)
  process.exit(1)
}

const { data: dir } = await octokit.git.getTree({ owner, repo, tree_sha: dirSha })
if (dir.truncated) throw new Error('Folder listing was truncated, stopping')
if (dir.tree.some((e) => /^part-\d{3}$/.test(e.path))) {
  console.log('This folder already has part folders, stopping.')
  process.exit(1)
}

const files = dir.tree.filter((e) => e.type === 'blob').sort((a, b) => a.path.localeCompare(b.path))
const others = dir.tree.filter((e) => e.type !== 'blob') // subfolders stay where they are

const parts = []
for (let i = 0; i < files.length; i += PER_PART) parts.push(files.slice(i, i + PER_PART))

console.log(`${dirPath}: ${files.length} files, ${others.length} other entries`)
parts.forEach((p, i) => console.log(`  ${partName(i)}: ${p.length} files`))

if (files.length <= PER_PART) {
  console.log('Nothing to split.')
  process.exit(0)
}
if (!apply) {
  console.log('Dry run only. Add --apply to make the change.')
  process.exit(0)
}

const partEntries = []
for (let i = 0; i < parts.length; i++) {
  const sha = await buildTree(
    parts[i].map((e) => ({ path: e.path, mode: e.mode, type: 'blob', sha: e.sha }))
  )
  partEntries.push({ path: partName(i), mode: '040000', type: 'tree', sha })
  console.log(`Built ${partName(i)}`)
}

const newDirSha = await buildTree([
  ...others.map((e) => ({ path: e.path, mode: e.mode, type: e.type, sha: e.sha })),
  ...partEntries,
])

const { data: newRoot } = await withRetry(() =>
  octokit.git.createTree({
    owner,
    repo,
    base_tree: commit.tree.sha,
    tree: [{ path: dirPath, mode: '040000', type: 'tree', sha: newDirSha }],
  })
)

// Check the result before the branch is moved
if ((await walkTo(newRoot.sha)) !== newDirSha) {
  throw new Error('Verification failed: the folder was not replaced, nothing was changed')
}
const before = await blobShas(dirSha)
const after = await blobShas(newDirSha)
if (before.length !== after.length || before.some((s, i) => s !== after[i])) {
  throw new Error('Verification failed: file contents differ, nothing was changed')
}

const { data: newCommit } = await octokit.git.createCommit({
  owner,
  repo,
  message: `Split ${dirPath} into part folders of ${PER_PART} files via GitDrop`,
  tree: newRoot.sha,
  parents: [ref.object.sha],
})
await octokit.git.updateRef({ owner, repo, ref: `heads/${branch}`, sha: newCommit.sha })

console.log(`Done: https://github.com/${owner}/${repo}/commit/${newCommit.sha}`)
console.log(`Previous commit, in case you need to roll back: ${ref.object.sha}`)