import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Run: node backend/utils/hardening.test.js
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gitdrop-hardening-'))
const fakeHome = path.join(tmpRoot, 'home')
fs.mkdirSync(fakeHome)
const realHome = process.env.HOME
process.env.HOME = fakeHome // allowedRoots is computed when routes/fs.js loads

try {
  const { isPathInside, isPathAllowed, resolveAllowedPath, resolveAllowedFile } = await import(
    '../routes/fs.js'
  )
  const { walkFolder } = await import('./walkFolder.js')
  const { listDirectory, EMPTY_TREE_SHA } = await import('./listDir.js')
  const { routeFile } = await import('../limits.js')
  const { isSafeTreePath } = await import('./layout.js')
  const { previewContentType, isPreviewTooLarge, MAX_IMAGE_PREVIEW_BYTES, parseByteRange } = await import('./preview.js')
  const { acquireBranchLock, isValidUploadRequest } = await import('../routes/upload.js')
  const { pushBlobs } = await import('./gitPush.js')
  const { writeConfig, readConfig } = await import('../config.js')

  // Windows path containment works without process.getuid or forward-slash hacks.
  assert.equal(isPathInside('C:\\Users\\Me', 'c:\\users\\me\\docs\\a.txt', path.win32), true)
  assert.equal(isPathInside('C:\\Users\\Me', 'C:\\Users\\Me', path.win32), true)
  assert.equal(isPathInside('C:\\Users\\Me', 'C:\\Users\\Me2\\a.txt', path.win32), false)
  assert.equal(isPathInside('C:\\Users\\Me', 'D:\\a.txt', path.win32), false)
  assert.equal(isPathInside('C:\\Users\\Me', 'C:\\Users\\Me\\..\\Windows', path.win32), false)
  assert.equal(isPathInside('/home/me', '/home/me/a', path.posix), true)
  assert.equal(isPathInside('/home/me', '/home/me2/a', path.posix), false)
  assert.equal(isPathInside('/home/me', '/home/me/../etc', path.posix), false)

  // Symlinks may not escape the allowed roots.
  const outsideDir = path.join(tmpRoot, 'outside')
  fs.mkdirSync(outsideDir)
  const outsideFile = path.join(outsideDir, 'secret.txt')
  fs.writeFileSync(outsideFile, 'secret')
  const insideDir = path.join(fakeHome, 'docs')
  fs.mkdirSync(insideDir)
  const insideFile = path.join(insideDir, 'inside.txt')
  fs.writeFileSync(insideFile, 'hello')
  const escapeLink = path.join(fakeHome, 'escape')
  fs.symlinkSync(outsideFile, escapeLink)
  const insideLink = path.join(fakeHome, 'inside-link')
  fs.symlinkSync(insideFile, insideLink)
  const brokenLink = path.join(fakeHome, 'broken')
  fs.symlinkSync(path.join(fakeHome, 'missing'), brokenLink)
  const outsideDirLink = path.join(fakeHome, 'outside-dir')
  fs.symlinkSync(outsideDir, outsideDirLink)

  assert.equal(isPathAllowed(fs.realpathSync(fakeHome)), true)
  assert.equal(isPathAllowed('/etc'), false)
  assert.equal(resolveAllowedPath(outsideDirLink), null)
  assert.equal(resolveAllowedFile(escapeLink), null)
  assert.equal(resolveAllowedFile(brokenLink), null)
  assert.equal(resolveAllowedFile(insideLink), fs.realpathSync(insideFile))
  assert.equal(resolveAllowedFile(insideFile), fs.realpathSync(insideFile))
  assert.equal(resolveAllowedFile(insideDir), null) // a folder is not a file
  assert.equal(resolveAllowedPath(42), null)

  // walkFolder skips symlinks/broken links and unreadable subfolders instead of throwing.
  const walkRoot = path.join(tmpRoot, 'walk')
  fs.mkdirSync(path.join(walkRoot, 'sub'), { recursive: true })
  fs.mkdirSync(path.join(walkRoot, '.hidden-dir'))
  fs.writeFileSync(path.join(walkRoot, 'a.txt'), 'aaa')
  fs.writeFileSync(path.join(walkRoot, 'sub', 'b.txt'), 'bb')
  fs.writeFileSync(path.join(walkRoot, '.hidden'), 'x')
  fs.writeFileSync(path.join(walkRoot, '.hidden-dir', 'h.txt'), 'x')
  fs.symlinkSync(path.join(walkRoot, 'a.txt'), path.join(walkRoot, 'link-file'))
  fs.symlinkSync(path.join(walkRoot, 'sub'), path.join(walkRoot, 'link-dir'))
  fs.symlinkSync(path.join(walkRoot, 'missing'), path.join(walkRoot, 'broken'))
  const lockedDir = path.join(walkRoot, 'locked')
  fs.mkdirSync(lockedDir)
  fs.writeFileSync(path.join(lockedDir, 'secret.txt'), 'x')
  fs.chmodSync(lockedDir, 0o000)
  try {
    const walked = walkFolder(walkRoot)
    assert.deepEqual(
      walked.map((f) => ({ rel: f.relativePath, size: f.size })).sort((a, b) => a.rel.localeCompare(b.rel)),
      [
        { rel: 'a.txt', size: 3 },
        { rel: 'sub/b.txt', size: 2 },
      ]
    )
  } finally {
    fs.chmodSync(lockedDir, 0o755)
  }

  // listDirectory: empty tree, normal listing, missing folder, truncated tree.
  function fakeOctokit({ rootTree = 'root', truncated = false, missingRef = false } = {}) {
    return {
      git: {
        getRef: async () => {
          if (missingRef) throw Object.assign(new Error('Not Found'), { status: 404 })
          return { data: { object: { sha: 'commit1' } } }
        },
        getCommit: async () => ({ data: { tree: { sha: rootTree } } }),
        getTree: async ({ tree_sha }) => {
          if (tree_sha === EMPTY_TREE_SHA) {
            throw Object.assign(new Error('Not Found'), { status: 404 })
          }
          if (tree_sha === 'root') {
            return {
              data: {
                truncated,
                tree: [
                  { path: 'docs', type: 'tree', sha: 'docs-tree' },
                  { path: 'a.txt', type: 'blob', sha: 'a-sha', size: 12 },
                  { path: 'empty', type: 'tree', sha: EMPTY_TREE_SHA },
                ],
              },
            }
          }
          if (tree_sha === 'docs-tree') {
            return {
              data: {
                truncated,
                tree: [{ path: 'b.txt', type: 'blob', sha: 'b-sha', size: 3 }],
              },
            }
          }
          throw new Error('unexpected tree ' + tree_sha)
        },
      },
    }
  }
  const args = { owner: 'o', repo: 'r', branch: 'main' }
  assert.deepEqual(await listDirectory(fakeOctokit({ rootTree: EMPTY_TREE_SHA }), { ...args, dirPath: '' }), [])
  // No ref yet (unborn/masterless repo) or a missing branch means an empty folder, not an error.
  assert.deepEqual(await listDirectory(fakeOctokit({ missingRef: true }), { ...args, dirPath: '' }), [])
  assert.deepEqual(await listDirectory(fakeOctokit({ missingRef: true }), { ...args, dirPath: 'docs' }), [])
  const rootEntries = await listDirectory(fakeOctokit(), { ...args, dirPath: '' })
  assert.equal(rootEntries.length, 3)
  assert.deepEqual(await listDirectory(fakeOctokit(), { ...args, dirPath: 'docs' }), [
    { name: 'b.txt', path: 'docs/b.txt', type: 'file', size: 3, sha: 'b-sha' },
  ])
  assert.deepEqual(await listDirectory(fakeOctokit(), { ...args, dirPath: 'empty' }), [])
  assert.deepEqual(await listDirectory(fakeOctokit(), { ...args, dirPath: 'missing' }), [])
  await assert.rejects(
    () => listDirectory(fakeOctokit({ truncated: true }), { ...args, dirPath: '' }),
    (err) => err.status === 422 && /too many entries/.test(err.message)
  )
  await assert.rejects(
    () => listDirectory(fakeOctokit({ truncated: true }), { ...args, dirPath: 'docs' }),
    (err) => err.status === 422
  )

  // Preview types are limited to formats browsers can display and images are capped in size.
  assert.equal(previewContentType('photo.JPG'), 'image/jpeg')
  assert.equal(previewContentType('diagram.svg'), 'image/svg+xml')
  assert.equal(previewContentType('clip.mp4'), 'video/mp4')
  assert.equal(previewContentType('clip.WEBM'), 'video/webm')
  assert.equal(previewContentType('song.mp3'), null)
  assert.equal(previewContentType('notes.txt'), null)
  assert.equal(previewContentType('.png'), null)
  assert.equal(previewContentType(null), null)
  assert.equal(isPreviewTooLarge('image/png', MAX_IMAGE_PREVIEW_BYTES), false)
  assert.equal(isPreviewTooLarge('image/png', MAX_IMAGE_PREVIEW_BYTES + 1), true)
  assert.equal(isPreviewTooLarge('video/mp4', MAX_IMAGE_PREVIEW_BYTES + 1), false)

  // Byte ranges are clamped, support suffixes, and reject invalid/unsatisfiable ranges.
  assert.deepEqual(parseByteRange('bytes=0-49', 185), { start: 0, end: 49 })
  assert.deepEqual(parseByteRange('bytes=100-', 185), { start: 100, end: 184 })
  assert.deepEqual(parseByteRange('bytes=0-999', 185), { start: 0, end: 184 })
  assert.deepEqual(parseByteRange('bytes=-50', 185), { start: 135, end: 184 })
  assert.deepEqual(parseByteRange('bytes=-999', 185), { start: 0, end: 184 })
  for (const bad of ['bytes=185-', 'bytes=50-10', 'bytes=abc', 'bytes=-0', 'bytes=0-1,3-4', 'items=0-1', 'bytes=-', null]) {
    assert.equal(parseByteRange(bad, 185), null, `expected no range: ${JSON.stringify(bad)}`)
  }
  assert.equal(parseByteRange('bytes=0-0', 0), null)

  // Empty files go to commit so GitHub Releases never gets a zero-byte asset.
  assert.equal(routeFile(0, 'clip.mp4'), 'commit')
  assert.equal(routeFile(1, 'clip.mp4'), 'release')
  assert.equal(routeFile(0, 'empty.txt'), 'commit')
  assert.equal(routeFile(96 * 1024 * 1024 + 1, 'big.bin'), 'release')
  assert.equal(routeFile(2 * 1024 * 1024 * 1024 + 1, 'huge.bin'), 'blocked')

  // Commit uploads from the frontend send only path + targetPath (no name field).
  assert.equal(
    isValidUploadRequest({
      owner: 'o',
      repo: 'r',
      branch: 'main',
      files: [{ path: '/tmp/a.txt', targetPath: 'a.txt' }],
    }),
    true
  )
  assert.equal(
    isValidUploadRequest({
      owner: 'o',
      repo: 'r',
      branch: 'main',
      files: [{ path: '/tmp/a.txt', targetPath: 'a.txt' }],
      message: 'msg',
    }),
    true
  )
  assert.equal(
    isValidUploadRequest({
      owner: 'o',
      repo: 'r',
      branch: 'main',
      files: [{ path: '/tmp/a.txt', targetPath: 'a.txt', name: 'a.txt' }],
    }),
    true
  )
  assert.equal(
    isValidUploadRequest({
      owner: 'o',
      repo: 'r',
      branch: 'main',
      files: [{ path: '/tmp/a.txt' }],
    }),
    false
  )
  assert.equal(
    isValidUploadRequest({
      owner: 'o',
      repo: 'r',
      branch: 'main',
      files: [{ path: '/tmp/a.txt', targetPath: '../a.txt' }],
    }),
    false
  )
  assert.equal(isValidUploadRequest(undefined), false)
  assert.equal(isValidUploadRequest(null), false)

  // Repository target paths must stay relative and clean.
  assert.equal(isSafeTreePath('a/b.txt'), true)
  assert.equal(isSafeTreePath('b.txt'), true)
  for (const bad of ['', '/a.txt', '../a.txt', 'a/../b.txt', 'a/./b.txt', 'a//b.txt', 'a\\b.txt', 'a/', null, 42, 'a'.repeat(1025)]) {
    assert.equal(isSafeTreePath(bad), false, `expected unsafe: ${JSON.stringify(bad)}`)
  }

  // Branch lock releases, hands off to waiters, and times out stuck waiters.
  const release1 = await acquireBranchLock('repo/main', 200)
  await assert.rejects(
    () => acquireBranchLock('repo/main', 40),
    (err) => err.status === 409 && /still running/.test(err.message)
  )
  const waiting = acquireBranchLock('repo/main', 1000)
  setTimeout(() => release1(), 20)
  const release2 = await waiting
  const release3 = await acquireBranchLock('repo/other', 50)
  release2()
  release3()

  // Saving config tightens permissions even if the file already existed with loose mode.
  const cfgDir = path.join(fakeHome, '.gitdrop')
  fs.mkdirSync(cfgDir, { recursive: true })
  const cfgPath = path.join(cfgDir, 'config.json')
  fs.writeFileSync(cfgPath, '{}', { mode: 0o644 })
  fs.chmodSync(cfgPath, 0o644)
  writeConfig({ token: 'not-a-real-token' })
  assert.deepEqual(readConfig(), { token: 'not-a-real-token' })
  assert.equal(fs.statSync(cfgPath).mode & 0o777, 0o600)

  // The git token header is passed via environment, never in git's process arguments.
  const realGit = (process.env.PATH || '')
    .split(path.delimiter)
    .map((dir) => path.join(dir, 'git'))
    .find((candidate) => fs.existsSync(candidate))
  if (process.platform !== 'win32' && realGit) {
    const binDir = path.join(tmpRoot, 'fakebin')
    fs.mkdirSync(binDir)
    const argvLog = path.join(tmpRoot, 'git-argv.log')
    fs.writeFileSync(
      path.join(binDir, 'git'),
      `#!/bin/sh\nprintf '%s\\n' "$*" >> "$GITDROP_TEST_ARGV_LOG"\nif [ "$1" = push ]; then exit 0; fi\nexec "${realGit}" "$@"\n`,
      { mode: 0o755 }
    )
    const uploadFile = path.join(tmpRoot, 'upload.txt')
    fs.writeFileSync(uploadFile, 'hello')
    const fakeToken = 'tok-SECRET-ABC123'
    const basic = Buffer.from(`x-access-token:${fakeToken}`).toString('base64')
    const oldPath = process.env.PATH
    process.env.PATH = binDir + path.delimiter + oldPath
    process.env.GITDROP_TEST_ARGV_LOG = argvLog
    try {
      await pushBlobs({ owner: 'owner', repo: 'repo', token: fakeToken, files: [{ path: uploadFile }] })
      const argvText = fs.readFileSync(argvLog, 'utf8')
      assert.ok(argvText.includes('push'))
      assert.ok(!argvText.includes(fakeToken), 'token leaked into git argv')
      assert.ok(!argvText.includes(basic), 'base64 token leaked into git argv')
      assert.ok(!argvText.includes('extraheader'), 'auth header leaked into git argv')
    } finally {
      process.env.PATH = oldPath
      delete process.env.GITDROP_TEST_ARGV_LOG
    }
  }

  console.log('hardening checks passed: path rules, symlinks, walk, trees, routing, lock, config, git argv')
} finally {
  if (realHome === undefined) delete process.env.HOME
  else process.env.HOME = realHome
  fs.rmSync(tmpRoot, { recursive: true, force: true })
}
