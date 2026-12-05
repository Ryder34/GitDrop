import { spawn } from 'child_process'
import fs from 'fs/promises'
import os from 'os'
import path from 'path'

function gitEnv(pairs) {
  const env = { GIT_CONFIG_COUNT: String(pairs.length) }
  pairs.forEach(([key, value], i) => {
    env[`GIT_CONFIG_KEY_${i}`] = key
    env[`GIT_CONFIG_VALUE_${i}`] = value
  })
  return env
}

function runGit(args, { gitDir, env = {}, input = '' } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('git', args, {
      env: {
        ...process.env,
        ...(gitDir ? { GIT_DIR: gitDir } : {}),
        GIT_TERMINAL_PROMPT: '0', // fail instead of hanging on a password prompt
        ...env,
      },
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('error', (err) =>
      reject(err.code === 'ENOENT' ? new Error('git is not installed or not on PATH') : err)
    )
    child.on('close', (code) => {
      if (code === 0) return resolve(stdout.trim())
      reject(new Error(`git ${args[0]} failed: ${stderr.trim() || `exit code ${code}`}`))
    })
    child.stdin.on('error', () => {}) // ignore EPIPE if git exits early
    child.stdin.end(input)
  })
}

// Stores `files` as blobs in a throwaway bare repo, pushes them to a temporary
// branch on GitHub, and returns each file's blob SHA (same order as `files`).
export async function pushBlobs({ owner, repo, token, files }) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'gitdrop-'))
  const gitDir = path.join(tmp, 'repo.git')
  const indexFile = path.join(tmp, 'index')
  const tempBranch = `gitdrop-tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64')

  const authEnv = gitEnv([
    ['http.extraheader', `Authorization: Basic ${basic}`],
    ['http.postBuffer', '524288000'],
    ['pack.window', '0'], // skip delta search, it doesn't help photos and videos
  ])
  const identity = {
    GIT_AUTHOR_NAME: 'GitDrop',
    GIT_AUTHOR_EMAIL: 'gitdrop@localhost',
    GIT_COMMITTER_NAME: 'GitDrop',
    GIT_COMMITTER_EMAIL: 'gitdrop@localhost',
  }

  try {
    await runGit(['init', '--bare', gitDir])

    // Store each file as a blob, raw bytes with no line-ending conversion
    const out = await runGit(['hash-object', '-w', '--no-filters', '--stdin-paths'], {
      gitDir,
      input: files.map((f) => f.path).join('\n') + '\n',
    })
    const shas = out.split('\n')
    if (shas.length !== files.length) {
      throw new Error('git returned an unexpected number of hashes')
    }

    // A flat tree holding just these blobs, so one commit can carry them to GitHub
    const indexInfo = shas.map((sha, i) => `100644 ${sha}\tf${i}`).join('\n') + '\n'
    await runGit(['update-index', '--index-info'], {
      gitDir,
      env: { GIT_INDEX_FILE: indexFile },
      input: indexInfo,
    })
    const treeSha = await runGit(['write-tree'], {
      gitDir,
      env: { GIT_INDEX_FILE: indexFile },
    })
    const commitSha = await runGit(
      ['commit-tree', treeSha, '-m', 'GitDrop temporary upload'],
      { gitDir, env: identity }
    )

    await runGit(
      ['push', `https://github.com/${owner}/${repo}.git`, `${commitSha}:refs/heads/${tempBranch}`],
      { gitDir, env: authEnv }
    )

    return { shas, tempBranch }
  } catch (err) {
    err.message = err.message.replaceAll(token, '***').replaceAll(basic, '***')
    throw err
  } finally {
    await fs.rm(tmp, { recursive: true, force: true })
  }
}