import fs from 'fs'
import path from 'path'

// Recursively walks a folder and returns every file inside it,
// each with its path relative to the folder root (so nested structure
// can be recreated on GitHub).
export function walkFolder(rootPath) {
  const results = []

  function walk(currentPath, relativePrefix) {
    let entries
    try {
      entries = fs.readdirSync(currentPath, { withFileTypes: true })
    } catch (err) {
      if (!relativePrefix) throw err // unreadable root folder is a real error
      return // skip unreadable subfolder instead of failing the whole walk
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue // skip dotfiles, matches your fs browser

      const fullPath = path.join(currentPath, entry.name)
      const relativePath = relativePrefix ? `${relativePrefix}/${entry.name}` : entry.name

      if (entry.isDirectory()) {
        walk(fullPath, relativePath)
        continue
      }

      try {
        // lstat does not follow symlinks: skip links so they can't loop or escape the folder.
        const stat = fs.lstatSync(fullPath)
        if (!stat.isFile()) continue
        results.push({ path: fullPath, relativePath, name: entry.name, size: stat.size })
      } catch {
        // entry vanished or can't be read — skip it
      }
    }
  }

  walk(rootPath, '')
  return results
}
