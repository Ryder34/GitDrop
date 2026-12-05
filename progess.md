# GitDrop progress notes

Last updated: 2026-12-05

Read this file first, then inspect the repo. Some changes below were written in a chat session and the author applied them by hand, so the code on disk may differ from what is described here. Check each item before relying on it.

## What this project is

GitDrop is a personal, locally run web app that stores files in a GitHub repository using the GitHub API. The goal is to offload data from a local disk to GitHub with no local clones. It has a GitHub-styled UI: connect with a token, pick or create a repo, pick or create a branch and folder, select local files or whole folders, check for conflicts, upload, and browse, download or delete what is stored.

Stack: Node.js + Express backend (ESM, `"type": "module"`), React + Vite frontend (single `App.jsx`, plain CSS). Developed on Linux Mint. Backend logs showed Node 26 recently, earlier 20.

## How to run

```bash
cd backend && node --watch server.js     # http://127.0.0.1:3001
cd frontend && npm run dev               # http://localhost:5173, proxies /api to the backend
```

The GitHub personal access token (classic, `repo` scope) is stored in plain text at `~/.gitdrop/config.json` (mode 600). Never print it or put it in the repo. After many quick edits Vite sometimes serves a stale bundle: hard refresh with Ctrl+Shift+R before assuming code was lost.

Test repo: `Ryder34/storage-mobile-1` (private), branch `main`.

## Code layout

```
backend/
  server.js            express.json({ limit: '10mb' }); mounts all routes below
  config.js            read/write ~/.gitdrop/config.json
  limits.js            COMMIT_MAX_BYTES, RELEASE_ASSET_MAX_BYTES (2GB), isVideoFile, routeFile
  split-folder.js      one-off script, see "Current task"
  routes/
    auth.js            GET /status, POST /  (validate and save token)
    repos.js           GET / (list), POST / (create), GET and POST /:owner/:repo/branches
    tree.js            GET /:owner/:repo   folders only, one level (folder dropdown)
    browse.js          GET list (files and folders), GET /download, DELETE a file
    fs.js              local filesystem: /list, /defaults, /walk (recursive); allowedRoots = home, /media, /mnt, /run/media
    plan.js            POST /  routing + conflict check (new / identical / conflict / name-clash-folder / blocked / release-pending)
    upload.js          POST /  commit path (see "Upload design")
    release.js         POST /check, POST /upload, GET /:owner/:repo (list assets), DELETE asset
    progress.js        GET /:jobId  SSE for release upload byte progress
  utils/
    blobHash.js        streaming git-style SHA-1 of a local file
    walkFolder.js      recursive walk, skips dotfiles
    progressTracker.js getOrCreateJob (EventEmitter per job), createTrackedStream (PassThrough)
    listDir.js         listDirectory(): lists a folder with the Git Trees API (no 1,000 cap)
    layout.js          assignLocations(): splits big folders into part-NNN subfolders
    gitPush.js         pushBlobs(): pushes file contents with git from a throwaway bare repo
frontend/src/
  App.jsx              all state and UI; tabs Upload and Browse remote; confirm modal; toasts
  App.css              GitHub-style dark theme
README.md              formal README (no emojis; copyright line says "me")
```

## Status

### Confirmed working by the author

- Token connect and validation, repo list and create, branch list and create.
- Folder dropdown (lazy, one level), local file browser, whole-folder select (recursive, keeps structure).
- Conflict detection for the commit path (hash compare) and release path (name compare), with overwrite / keep both / skip.
- Release uploads with byte-level progress over SSE, per-file counter, spinner.
- Browse remote with search, bulk select, bulk delete with confirmation, download with a folder picker defaulting to ~/Downloads; release assets listed and deletable.
- Toast notifications, queue clear with confirmation.
- Browse remote showing all 1,604 files in `Photos-3-001` after switching the listing to the Trees API.
- A standalone test of `pushBlobs` with a ~44MB file succeeded.

### Written in chat, state on disk unknown (verify each)

- `listDir.js` used by `browse.js`, `tree.js` and the conflict check in `plan.js`. The rest of `plan.js` may still call the Contents API.
- `gitPush.js` and the git-based `upload.js` (batches, temp branches, tree chunks of 100, commit per batch, branch moved once at the end, temp branches deleted in `finally`). The end-to-end upload through this route has not been confirmed. An earlier 400MB batch failed with HTTP 408. Recommended: `MAX_BATCH_BYTES` = 100MB and a retry wrapper (`pushBlobsWithRetry`) around `pushBlobs`.
- `limits.js`: `COMMIT_MAX_BYTES` was meant to be about 95MB. Videos always go to Releases regardless of size.
- `layout.js` plus the `assignLocations` call in `plan.js`, and removal of the old frontend `buildTargetPaths` helper (the helper must be gone, or splitting happens twice). Never tested.
- `progress.js` and `progressTracker.js` fixes for the `ERR_STREAM_WRITE_AFTER_END` crash (ignore writes after the response ended, destroy the source stream when the tracked stream closes).
- Frontend guard in `loadBrowsePath` so a failed fetch shows a toast instead of crashing.
- `process.getuid()` GVFS path in `fs.js` allowedRoots for mounted phones; not confirmed.
- Cleanup: delete `backend/test-gitpush.js`, and delete leftover `gitdrop-tmp-*` branches on the test repo.

### Not built

- Zip / compress toggle (zip, ffmpeg presets).
- "Remove local copies after verified upload" (move to trash).
- Upload history log.
- Byte progress for the git-push commit path (UI only says "Committing...").
- Retry on 5xx and timeout errors inside `upload.js` (see below).
- CSS polish: replace emojis with icons.

## Key decisions and why

- No clone and no local repo. Everything goes through the GitHub API, except file contents of larger commit-path files, which go through a short-lived bare repo in the temp folder that is deleted after each batch.
- Routing: files up to the commit limit go in the repo, videos and anything over the limit go to a single release tagged `gitdrop-storage`, anything over 2GB is blocked.
- The blob REST endpoint rejected a ~44MB file (422 "input too large", base64 body of about 58 million characters) although the docs mention 100MB. That is why larger commit-path files are pushed with git instead.
- Release asset names are sanitized by GitHub (non-alphanumeric characters become dots, repeated dots collapse). `release.js` has `sanitizeAssetName` and `findAvailableName` to match this. "Keep both" on releases sends `forceRename`.
- Overwriting a release asset means delete, then poll until it is gone, then upload.
- The Contents API only returns 1,000 entries per directory, so all directory listings use the Git Trees API through `listDirectory`.
- Folder splitting rules in `layout.js`: capacity 900 entries per directory; files already on GitHub never move (flat or inside a `part-NNN` folder, so re-uploads still skip identical files); new files stay flat if the folder is not split and fits; otherwise they go into part folders, filling existing ones first, then the next number; once a folder has part folders, new files keep going into them.

## GitHub limits (checked against docs)

- 100 MiB per file hard block in Git, warning at 50 MiB; browser upload 25 MiB.
- 2 GB per push.
- Repo size recommended under 1 GB, strongly under 5 GB.
- Contents API: 1,000 files per directory. Web UI also truncates directories at 1,000.
- Release assets up to 2 GB each.
- Git LFS free plan: 2 GB per file, about 1 GB storage and 1 GB bandwidth per month.
- REST rate limit 5,000 requests per hour; secondary limits on bursts of writes.

## Current task: split `Photos-3-001` into part folders

`Photos-3-001` on the test repo holds 1,604 files flat, which GitHub's web page truncates at 1,000. `backend/split-folder.js` moves them into `part-001` (900 files) and `part-002` (704 files) in one commit, reusing existing blob SHAs (no file data re-uploaded). Usage:

```bash
node split-folder.js Ryder34 storage-mobile-1 main Photos-3-001            # dry run
node split-folder.js Ryder34 storage-mobile-1 main Photos-3-001 --apply
```

How it works: lists the folder with the Trees API, builds one tree per part (in chunks, each chunk adding to the last via `base_tree`), builds the new folder tree, replaces the folder in the root tree with one `createTree` entry, verifies that the folder SHA was replaced and that the set of blob SHAs is identical before and after, creates the commit, then moves the branch (no force). It prints the previous commit SHA for rollback.

Errors so far, both on `POST /git/trees` while building a part tree. Nothing was ever written to the branch.

1. HTTP 502 `{"message":"Server Error"}` with 200 entries per chunk.
2. HTTP 422 "Sorry, your request timed out... Consider building the tree incrementally" with 100 entries per chunk. The retry only covered 5xx and network errors, so this 422 was not retried.

The fix being applied: chunk size 50, retry on 5xx, network errors and the "timed out" 422 (up to 5 attempts, growing delay), and a 300ms pause between chunks. If it still fails, options in order of preference:

1. Build the new trees in the throwaway bare repo with git instead: fetch the branch tip with `--depth=1 --filter=blob:none`, build trees from the existing blob SHAs (for example `git mktree --missing` or `git update-index --index-info` with a temporary index), `git commit-tree`, push. Needs a test on a throwaway repo first, because it is not confirmed that pushing a tree that references blobs missing locally works.
2. Move files in many small commits (for example 100 files per commit) instead of one big tree.
3. Leave the existing folder flat. The app lists it fine through the Trees API; only GitHub's own web page stays truncated. New uploads still split through `layout.js`.

Unverified suspicion: `createTree` timeouts may depend on the size of the repo's tree rather than only on the request size, since an earlier upload run timed out the same way with only 15 entries.

## Other open issues

- `upload.js` makes the same `createTree`, `createCommit` and `getRef` calls and has no retry. Add a retry for 5xx, network errors and the "timed out" 422 (re-sending identical tree requests is safe).
- A 774MB video upload to Releases failed with ECONNRESET after about 3 hours (very slow or dropped link; a release upload is a single request with no resume). Ideas: ffmpeg compression, split into parts, retry on a better connection. The author's upload speed has not been measured.
- Earlier unexplained 401 and 400 responses on `POST /git/blobs` for large bodies, before the git push approach.
- The 12-month old browser upload cap and GitHub's own web UI truncation cannot be fixed from the app.

## How to work with the author

- The author is new to React and is learning as the project goes. Explain changes briefly and plainly.
- Give small, targeted changes with the exact place to apply them. Do not rewrite or dump whole files unless asked. One piece at a time.
- Do not add emojis to the README or other formal documents. The UI currently uses emojis; replacing them with icons is a planned later task.
- Never print or log the token. Never force-push. Do not run `--apply` on the split script without saying so first.
- Be honest about what is untested. If something cannot be verified from here, say so.

## Test checklist after the split script succeeds

1. GitHub shows `part-001` and `part-002` inside `Photos-3-001`.
2. Browse remote lists both part folders and all 1,604 files between them.
3. In the Upload tab, select the original local `Photos-3-001` folder again and upload: it should report nothing to upload (everything found inside the part folders and identical).
4. Upload a few new files into `Photos-3-001`: they should land in `part-002` (room for 196 more).
5. Upload a mix of small photos, a 40 to 90MB file, and a video: commit path uses git push, video goes to the release.
6. Delete `test-gitpush.js` and any leftover `gitdrop-tmp-*` branches.