// Lists one directory using the Git Trees API, which isn't capped at 1,000 entries
export const EMPTY_TREE_SHA = '4b825dc642cb6eb9a060e54bf8d69288fbee4904' // Git's canonical empty tree

async function getTree(octokit, params) {
  const { data } = await octokit.git.getTree(params)
  if (data.truncated) {
    const err = new Error('Folder has too many entries for GitHub to list completely')
    err.status = 422
    throw err
  }
  return data
}

export async function listDirectory(octokit, { owner, repo, branch, dirPath }) {
  let treeSha
  try {
    const { data: ref } = await octokit.git.getRef({ owner, repo, ref: `heads/${branch}` })
    const { data: commit } = await octokit.git.getCommit({
      owner,
      repo,
      commit_sha: ref.object.sha,
    })
    treeSha = commit.tree.sha
  } catch (err) {
    if (err.status === 404) return [] // empty repo or missing branch
    throw err
  }

  // GitHub's API 404s when asked for the empty tree, so treat it as an empty folder.
  if (treeSha === EMPTY_TREE_SHA) return []

  for (const segment of (dirPath || '').split('/').filter(Boolean)) {
    const tree = await getTree(octokit, { owner, repo, tree_sha: treeSha })
    const next = tree.tree.find((e) => e.type === 'tree' && e.path === segment)
    if (!next) return [] // that folder doesn't exist yet
    treeSha = next.sha
    if (treeSha === EMPTY_TREE_SHA) return []
  }

  const data = await getTree(octokit, { owner, repo, tree_sha: treeSha })
  return data.tree.map((e) => ({
    name: e.path,
    path: dirPath ? `${dirPath}/${e.path}` : e.path,
    type: e.type === 'tree' ? 'dir' : 'file',
    size: e.size ?? 0,
    sha: e.sha,
  }))
}
