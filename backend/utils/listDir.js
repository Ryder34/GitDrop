// Lists one directory using the Git Trees API, which isn't capped at 1,000 entries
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

  for (const segment of (dirPath || '').split('/').filter(Boolean)) {
    const { data: tree } = await octokit.git.getTree({ owner, repo, tree_sha: treeSha })
    const next = tree.tree.find((e) => e.type === 'tree' && e.path === segment)
    if (!next) return [] // that folder doesn't exist yet
    treeSha = next.sha
  }

  const { data } = await octokit.git.getTree({ owner, repo, tree_sha: treeSha })
  return data.tree.map((e) => ({
    name: e.path,
    path: dirPath ? `${dirPath}/${e.path}` : e.path,
    type: e.type === 'tree' ? 'dir' : 'file',
    size: e.size ?? 0,
    sha: e.sha,
  }))
}