import { posix } from 'path'

export const PER_PART = 900
const PART_RE = /^part-(\d{3})$/

// Repository paths from the client must stay relative and simple.
export function isSafeTreePath(filePath) {
  if (typeof filePath !== 'string' || !filePath || filePath.length > 1024) return false
  if (filePath.includes('\0') || filePath.includes('\\')) return false
  if (filePath.startsWith('/') || filePath.endsWith('/')) return false
  return filePath.split('/').every((part) => part && part !== '.' && part !== '..')
}

// Assigns commit-path files to flat paths or part-NNN folders.
// listFolder(dirPath) must return a Map of name -> remote entry ({ name, path, type, sha }).
// Files already on GitHub are never moved; new files only go to parts when the
// destination would overflow PER_PART entries or it already has part folders.
export async function assignLocations(files, folderPath, listFolder) {
  const direct = await listFolder(folderPath)
  const flatNames = new Set()
  const parts = []
  for (const entry of direct.values()) {
    if (entry.type === 'file') flatNames.add(entry.name)
    else if (entry.type === 'dir' && PART_RE.test(entry.name)) parts.push(entry)
  }
  parts.sort((a, b) => a.name.localeCompare(b.name))

  const partNames = []
  const partFiles = new Map()
  for (const part of parts) {
    partFiles.set(part.name, await listFolder(part.path))
    partNames.push(part.name)
  }

  const assignedDir = new Map() // file -> part folder name ('' means flat/unchanged)
  const pending = []

  // Reuse the existing location for files that are already on GitHub.
  for (const file of files) {
    const name = posix.basename(file.targetPath)
    if (flatNames.has(name)) {
      assignedDir.set(file, '')
      continue
    }
    const part = partNames.find((p) => partFiles.get(p).has(name))
    if (part) {
      assignedDir.set(file, part)
      continue
    }
    pending.push(file)
  }

  // A folder that still fits stays flat. Count every direct entry (files and
  // subfolders, not just part-NNN), because GitHub truncates the whole directory.
  const useParts =
    partNames.length > 0 ||
    direct.size + pending.length > PER_PART

  if (!useParts) {
    for (const file of pending) assignedDir.set(file, '')
  } else {
    pending.sort((a, b) =>
      posix.basename(a.targetPath).localeCompare(posix.basename(b.targetPath))
    )
    const free = new Map(partNames.map((p) => [p, Math.max(0, PER_PART - partFiles.get(p).size)]))
    let i = 0
    for (const p of partNames) {
      while (i < pending.length && free.get(p) > 0) {
        assignedDir.set(pending[i++], p)
        free.set(p, free.get(p) - 1)
      }
    }
    let next = partNames.length
      ? Math.max(...partNames.map((p) => Number(PART_RE.exec(p)[1]))) + 1
      : 1
    while (i < pending.length) {
      const part = `part-${String(next).padStart(3, '0')}`
      for (let n = 0; n < PER_PART && i < pending.length; n++) {
        assignedDir.set(pending[i++], part)
      }
      next++
    }
  }

  return files.map((file) => {
    const dir = assignedDir.get(file)
    if (!dir) return file
    const name = posix.basename(file.targetPath)
    return {
      ...file,
      targetPath: folderPath ? `${folderPath}/${dir}/${name}` : `${dir}/${name}`,
    }
  })
}
