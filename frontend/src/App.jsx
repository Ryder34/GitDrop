import { cloneElement, useEffect, useId, useRef, useState } from 'react'
import './App.css'
import arrowUpIcon from './assets/icons/arrow-up.svg'
import circleAlertIcon from './assets/icons/circle-alert.svg'
import circleCheckIcon from './assets/icons/circle-check.svg'
import downloadIcon from './assets/icons/download.svg'
import fileTextIcon from './assets/icons/file-text.svg'
import filmIcon from './assets/icons/film.svg'
import folderIcon from './assets/icons/folder.svg'
import gitBranchIcon from './assets/icons/git-branch.svg'
import hardDriveIcon from './assets/icons/hard-drive.svg'
import inboxIcon from './assets/icons/inbox.svg'
import mapPinIcon from './assets/icons/map-pin.svg'
import monitorIcon from './assets/icons/monitor.svg'
import musicIcon from './assets/icons/music.svg'
import packageIcon from './assets/icons/package.svg'
import plusIcon from './assets/icons/plus.svg'
import refreshIcon from './assets/icons/refresh-cw.svg'
import searchIcon from './assets/icons/search.svg'
import searchXIcon from './assets/icons/search-x.svg'
import trashIcon from './assets/icons/trash-2.svg'
import uploadCloudIcon from './assets/icons/upload-cloud.svg'

const icons = {
  'arrow-up': arrowUpIcon,
  'circle-alert': circleAlertIcon,
  'circle-check': circleCheckIcon,
  download: downloadIcon,
  file: fileTextIcon,
  film: filmIcon,
  folder: folderIcon,
  'git-branch': gitBranchIcon,
  'hard-drive': hardDriveIcon,
  inbox: inboxIcon,
  'map-pin': mapPinIcon,
  monitor: monitorIcon,
  music: musicIcon,
  package: packageIcon,
  plus: plusIcon,
  refresh: refreshIcon,
  search: searchIcon,
  'search-x': searchXIcon,
  trash: trashIcon,
  upload: uploadCloudIcon,
}

// Icons are local SVGs used as CSS masks, so they inherit the current text color.
function Icon({ name, size = 16, className = '' }) {
  const src = icons[name]
  if (!src) return null
  return (
    <span
      className={`icon icon-${name}${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size, '--icon-src': `url("${src}")` }}
      aria-hidden="true"
    />
  )
}

// Keep these lists in sync with backend/utils/preview.js. Other files get matching icons.
const IMAGE_FORMATS = new Set(['avif', 'bmp', 'gif', 'ico', 'jpeg', 'jpg', 'png', 'svg', 'webp'])
const VIDEO_FORMATS = new Set(['m4v', 'mov', 'mp4', 'ogv', 'webm'])
const OTHER_VIDEO_FORMATS = new Set(['3gp', 'avi', 'flv', 'm2ts', 'mkv', 'mpeg', 'mpg', 'ts', 'wmv'])
const AUDIO_FORMATS = new Set(['aac', 'flac', 'm4a', 'mid', 'midi', 'mp3', 'oga', 'ogg', 'opus', 'wav', 'wma'])

function mediaInfo(name) {
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
  if (IMAGE_FORMATS.has(ext)) return { kind: 'image', previewable: true, icon: 'file' }
  if (VIDEO_FORMATS.has(ext)) return { kind: 'video', previewable: true, icon: 'film' }
  if (OTHER_VIDEO_FORMATS.has(ext)) return { kind: 'video', previewable: false, icon: 'film' }
  if (AUDIO_FORMATS.has(ext)) return { kind: 'audio', previewable: false, icon: 'music' }
  return { kind: 'file', previewable: false, icon: 'file' }
}

function repoPreviewUrl(owner, repo, filePath, branch) {
  const params = new URLSearchParams({ path: filePath, branch })
  return `/api/browse/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/preview?${params}`
}

function releasePreviewUrl(owner, repo, assetId) {
  return `/api/release/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/asset/${assetId}/preview`
}

function localPreviewUrl(filePath) {
  return `/api/fs/preview?path=${encodeURIComponent(filePath)}`
}

// Cycle through previewable files, wrapping around at both ends.
function shiftPreview(prev, step) {
  if (!prev || prev.items.length < 2) return prev
  return { ...prev, index: (prev.index + step + prev.items.length) % prev.items.length }
}

// Thumbnail for grid tiles; falls back to the file-type icon if media fails to load.
function Thumb({ kind, src, icon = 'file', iconSize = 34 }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed || (kind !== 'image' && kind !== 'video')) {
    return <Icon name={icon} size={iconSize} />
  }
  if (kind === 'video') {
    return (
      <video
        className="thumb-media"
        src={`${src}#t=0.1`}
        preload="metadata"
        muted
        playsInline
        tabIndex={-1}
        aria-hidden="true"
        onError={() => setFailed(true)}
      />
    )
  }
  return (
    <img
      className="thumb-media"
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  )
}

// Full-size preview; falls back to the file-type icon if the media fails.
function PreviewMedia({ item }) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <div className="preview-fallback">
        <Icon name={mediaInfo(item.name).icon} size={44} />
        <span>Preview could not be loaded.</span>
      </div>
    )
  }
  if (item.kind === 'video') {
    return <video src={item.src} controls playsInline onError={() => setFailed(true)} />
  }
  return <img src={item.src} alt={item.name} onError={() => setFailed(true)} />
}

// One consistent error row with an optional retry action.
function ErrorState({ message, onRetry, retryDisabled = false, className = '' }) {
  return (
    <div className={`state-box state-error${className ? ` ${className}` : ''}`} role="alert">
      <span><Icon name="circle-alert" size={16} /> {message}</span>
      {onRetry && (
        <button onClick={onRetry} disabled={retryDisabled}>
          <Icon name="refresh" size={14} /> Retry
        </button>
      )}
    </div>
  )
}

const backdropGlyphs = [
  ['git-branch', 'glyph-1', 150],
  ['folder', 'glyph-2', 92],
  ['package', 'glyph-3', 118],
  ['hard-drive', 'glyph-4', 82],
  ['upload', 'glyph-5', 108],
  ['film', 'glyph-6', 70],
]

// Faint product glyphs drifting behind the app, built from the same icon set.
function AppBackdrop() {
  return (
    <div className="app-backdrop" aria-hidden="true">
      {backdropGlyphs.map(([name, className, size]) => (
        <span key={className} className={`glyph ${className}`}>
          <Icon name={name} size={size} />
        </span>
      ))}
    </div>
  )
}

// A styled dropdown that matches the app's cards. The trigger keeps focus:
// arrow keys move a highlight over the list, Enter/Space chooses, Escape closes.
function Select({ id, value, options, onChange, placeholder = '', disabled = false, align = 'left' }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(-1)
  const rootRef = useRef(null)
  const inputRef = useRef(null)
  const menuId = useId()
  const selectedIndex = options.findIndex((option) => option.value === value)
  const selected = selectedIndex >= 0 ? options[selectedIndex] : null
  const normalizedQuery = query.trim().toLowerCase()
  const filtered = normalizedQuery
    ? options.filter((option) => option.label.toLowerCase().includes(normalizedQuery))
    : options
  const activeOption = filtered[activeIndex]

  // Close on any click outside the dropdown, or on Escape.
  useEffect(() => {
    if (!open) return
    function handlePointerDown(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false)
    }
    function handleKeyDown(event) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  function openMenu() {
    setQuery('')
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0)
    setOpen(true)
  }

  function choose(option) {
    if (!option) return
    onChange(option.value)
    setOpen(false)
    inputRef.current?.blur()
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape') {
      setOpen(false)
      inputRef.current?.blur()
      return
    }
    if (!open) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        openMenu()
      }
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((index) => Math.min(filtered.length - 1, Math.max(0, index + step)))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      choose(activeOption)
    } else if (event.key === 'Tab') {
      setOpen(false)
    }
  }

  function handleSearch(event) {
    setQuery(event.target.value)
    setActiveIndex(0)
  }

  return (
    <div ref={rootRef} className={`custom-select${open ? ' is-open' : ''}${align === 'right' ? ' align-right' : ''}`}>
      <div
        className="custom-select-trigger custom-select-trigger-input"
        onClick={() => inputRef.current?.focus()}
      >
        <Icon name="search" size={13} />
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          value={open ? query : (selected ? selected.label : '')}
          placeholder={selected ? selected.label : placeholder}
          readOnly={!open}
          disabled={disabled}
          onChange={handleSearch}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (!open) openMenu()
          }}
          onClick={() => {
            if (!open) openMenu()
          }}
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          aria-activedescendant={open && activeOption ? `${menuId}-${activeIndex}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
        />
        <Icon name="arrow-up" size={12} className="custom-select-chevron" />
      </div>
      {open && (
        <div className="custom-select-menu">
          <ul id={menuId} className="custom-select-options" role="listbox">
            {filtered.map((option, index) => (
              <li
                key={option.value}
                id={`${menuId}-${index}`}
                role="option"
                aria-selected={option.value === value}
                className={`custom-select-option${index === activeIndex ? ' is-active' : ''}`}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(option)}
              >
                <span>{option.label}</span>
                {option.value === value && <Icon name="circle-check" size={13} />}
              </li>
            ))}
            {filtered.length === 0 && (
              <li className="custom-select-empty" role="presentation">No matches</li>
            )}
          </ul>
        </div>
      )}
    </div>
  )
}

// Reveals a loading placeholder only after `delay` ms, then keeps it visible
// for at least `minVisible` ms so fast local requests don't flash a skeleton.
function useDelayedFlag(active, delay = 150, minVisible = 300) {
  const [shown, setShown] = useState(false)
  const shownAtRef = useRef(0)

  useEffect(() => {
    if (active) {
      if (shown) return
      const timer = setTimeout(() => {
        shownAtRef.current = Date.now()
        setShown(true)
      }, delay)
      return () => clearTimeout(timer)
    }
    if (!shown) return
    const remaining = Math.max(0, minVisible - (Date.now() - shownAtRef.current))
    const timer = setTimeout(() => setShown(false), remaining)
    return () => clearTimeout(timer)
  }, [active, shown, delay, minVisible])

  return shown
}

// Keeps a conditionally rendered element mounted briefly after `when` turns
// false, adding `is-closing` so CSS can play an exit animation.
function Presence({ when, children, duration = 170 }) {
  const [phase, setPhase] = useState(when ? 'open' : 'closed')
  const lastChildren = useRef(children)

  useEffect(() => {
    if (when && phase === 'open') lastChildren.current = children
  })

  let currentPhase = phase
  if (when && phase !== 'open') {
    setPhase('open')
    currentPhase = 'open'
  } else if (!when && phase === 'open') {
    setPhase('closing')
    currentPhase = 'closing'
  }

  useEffect(() => {
    if (phase !== 'closing') return
    const timer = setTimeout(() => setPhase('closed'), duration)
    return () => clearTimeout(timer)
  }, [phase, duration])

  if (currentPhase === 'closed') return null
  // Reading the saved render only while closing is intentional and safe.
  /* eslint-disable react-hooks/refs */
  const child = when ? children : lastChildren.current
  if (!child) return null
  return cloneElement(child, {
    className: `${child.props.className || ''}${currentPhase === 'closing' ? ' is-closing' : ''}`.trim(),
  })
  /* eslint-enable react-hooks/refs */
}

// One reusable placeholder. Row rows match .file-list li dimensions.
function Skeleton({ variant = 'text', rows = 1, width }) {
  if (variant === 'row' || variant === 'folder-row') {
    const simple = variant === 'folder-row'
    return Array.from({ length: rows }, (_, i) => (
      <li key={i} className="skeleton-row" aria-hidden="true">
        <span className="skeleton-row-left">
          <span className="skeleton skeleton-block" />
          <span className="skeleton skeleton-bar" style={{ width: `${45 + ((i * 11) % 25)}%` }} />
          {!simple && <span className="skeleton skeleton-size" />}
        </span>
        {!simple && <span className="skeleton skeleton-button" />}
      </li>
    ))
  }
  if (variant === 'select') {
    return <span className="skeleton skeleton-select" style={width ? { width } : undefined} aria-hidden="true" />
  }
  return <span className="skeleton skeleton-line" style={width ? { width } : undefined} aria-hidden="true" />
}

function App() {
  const [connected, setConnected] = useState(false)
  const [authLoading, setAuthLoading] = useState(true)
  const [username, setUsername] = useState('')
  const [token, setToken] = useState('')
  const [error, setError] = useState('')
  const [connecting, setConnecting] = useState(false)
  const [repos, setRepos] = useState([])
  const [reposLoading, setReposLoading] = useState(true)
  const [reposError, setReposError] = useState('')
  const [reposReload, setReposReload] = useState(0)
  const [selectedRepo, setSelectedRepo] = useState('')
  const [newFolderName, setNewFolderName] = useState('')

  const [currentPath, setCurrentPath] = useState('')   // '' means repo root
  const [folders, setFolders] = useState([])
  const [foldersLoading, setFoldersLoading] = useState(false)
  const [foldersError, setFoldersError] = useState('')
  const [foldersReload, setFoldersReload] = useState(0)
  const [branch, setBranch] = useState('')

  const [browsing, setBrowsing] = useState(false)
  const [browsePath, setBrowsePath] = useState('')
  const [browseItems, setBrowseItems] = useState([])
  const [browseLoading, setBrowseLoading] = useState(false)
  const [browseError, setBrowseError] = useState('')
  const [browseRetryPath, setBrowseRetryPath] = useState('')
  const [selectedFiles, setSelectedFiles] = useState([])
  const [walkingFolderPath, setWalkingFolderPath] = useState(null)
  const [walkError, setWalkError] = useState(null) // { item, message }

  const [uploading, setUploading] = useState(false)
  const [uploadResult, setUploadResult] = useState(null)
  const [uploadProgress, setUploadProgress] = useState('')

  const [checking, setChecking] = useState(false)
  const [conflicts, setConflicts] = useState(null) // null = not checked yet
  const [decisions, setDecisions] = useState({}) // { fileName: 'overwrite' | 'skip' | 'keep-both' }

  const [showNewRepoForm, setShowNewRepoForm] = useState(false)
  const [newRepoName, setNewRepoName] = useState('')
  const [newRepoDescription, setNewRepoDescription] = useState('')
  const [newRepoPrivate, setNewRepoPrivate] = useState(true)
  const [creatingRepo, setCreatingRepo] = useState(false)
  const [newRepoError, setNewRepoError] = useState('')
  const [branches, setBranches] = useState([])
  const [branchesLoading, setBranchesLoading] = useState(false)
  const [branchesError, setBranchesError] = useState('')
  const [branchesReload, setBranchesReload] = useState(0)

  const [releaseId, setReleaseId] = useState(null)
  const [releaseAssets, setReleaseAssets] = useState([])
  const [releaseLoading, setReleaseLoading] = useState(false)
  const [releaseError, setReleaseError] = useState('')

  const [activeTab, setActiveTab] = useState('upload') // 'upload' | 'browse'
  const [remotePath, setRemotePath] = useState('')
  const [remoteEntries, setRemoteEntries] = useState([])
  const [remoteLoading, setRemoteLoading] = useState(false)
  const [remoteLoaded, setRemoteLoaded] = useState(false)
  const [remoteError, setRemoteError] = useState('')
  const [remoteRetryPath, setRemoteRetryPath] = useState('')
  const [remoteAction, setRemoteAction] = useState(null) // { key, label } while a download/delete runs
  const [downloadTarget, setDownloadTarget] = useState('')
  const [downloadStatus, setDownloadStatus] = useState(null) // { ok, message }

  const [pickingFolder, setPickingFolder] = useState(false)
  const [pickerPath, setPickerPath] = useState('')
  const [pickerItems, setPickerItems] = useState([])
  const [pickerLoading, setPickerLoading] = useState(false)
  const [pickerError, setPickerError] = useState('')
  const [pickerRetryPath, setPickerRetryPath] = useState('')

  const [releaseUploadProgress, setReleaseUploadProgress] = useState(null) // { fileName, percent, sent, total }
  const [uploadedCount, setUploadedCount] = useState(0)
  const [totalToUpload, setTotalToUpload] = useState(0)

  const [browseSearchTerm, setBrowseSearchTerm] = useState('') // local file browser (Upload tab)
  const [remoteSearchTerm, setRemoteSearchTerm] = useState('') // remote repo browser (Browse tab)

  const [selectedRemoteFiles, setSelectedRemoteFiles] = useState([]) // { path, name, type: 'repo' | 'release', asset? }

  const [confirmDialog, setConfirmDialog] = useState(null) // { message, onConfirm } | null
  const [preview, setPreview] = useState(null) // { items: [{ key, name, kind, src }], index } | null

  const [toast, setToast] = useState(null) // { message, type: 'success' | 'error' }

  const [showNewBranchForm, setShowNewBranchForm] = useState(false)
  const [newBranchName, setNewBranchName] = useState('')
  const [creatingBranch, setCreatingBranch] = useState(false)

  const remoteReqRef = useRef(0)
  const releaseReqRef = useRef(0)
  const toastTimerRef = useRef(null)
  const toastIdRef = useRef(0)
  const modalRef = useRef(null)
  const modalReturnFocusRef = useRef(null)
  const [dragActive, setDragActive] = useState(false)
  const [dropBusy, setDropBusy] = useState(false)
  const dragDepthRef = useRef(0)
  const dropBatchRef = useRef(null)
  const [accountOpen, setAccountOpen] = useState(false)
  const [changingAccount, setChangingAccount] = useState(false)
  const accountRef = useRef(null)

  const previewOpen = Boolean(preview)
  const authShown = useDelayedFlag(authLoading)
  const reposShown = useDelayedFlag(connected && reposLoading)
  const branchesShown = useDelayedFlag(!!selectedRepo && branchesLoading)
  const foldersShown = useDelayedFlag(!!selectedRepo && (branchesLoading || foldersLoading))
  const browseShown = useDelayedFlag(browsing && browseLoading)
  const pickerShown = useDelayedFlag(pickingFolder && pickerLoading)
  const remotePending = remoteLoading || (activeTab === 'browse' && !!selectedRepo && branchesLoading)
  const releasePending = releaseLoading || (activeTab === 'browse' && !!selectedRepo && branchesLoading)
  const remoteShown = useDelayedFlag(remotePending)
  const releaseShown = useDelayedFlag(releasePending)
  const checkShown = useDelayedFlag(checking)

  useEffect(() => {
    fetch('/api/auth/status')
      .then((res) => res.json())
      .then((data) => {
        setConnected(Boolean(data.connected))
        if (data.username) setUsername(data.username)
      })
      .catch(() => setConnected(false))
      .finally(() => setAuthLoading(false))
  }, [])

  // Focus the open dialog, trap Tab inside it, close on Escape, and restore focus.
  useEffect(() => {
    if (!confirmDialog && !previewOpen) return
    const box = modalRef.current
    if (!box) return
    modalReturnFocusRef.current = document.activeElement
    const getFocusable = () =>
      [...box.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(
        (el) => !el.disabled
      )
    getFocusable()[0]?.focus()

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (confirmDialog) setConfirmDialog(null)
        else setPreview(null)
        return
      }
      if (!confirmDialog && previewOpen && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        if (event.target?.tagName === 'VIDEO') return
        event.preventDefault()
        const step = event.key === 'ArrowLeft' ? -1 : 1
        setPreview((prev) => shiftPreview(prev, step))
        return
      }
      if (event.key !== 'Tab') return
      const items = getFocusable()
      if (items.length === 0) {
        event.preventDefault()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      modalReturnFocusRef.current?.focus?.()
    }
  }, [confirmDialog, previewOpen])

  // Close the account menu on outside click or Escape.
  useEffect(() => {
    if (!accountOpen) return
    function handlePointerDown(event) {
      if (!accountRef.current?.contains(event.target)) {
        setAccountOpen(false)
        setChangingAccount(false)
      }
    }
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setAccountOpen(false)
        setChangingAccount(false)
      }
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [accountOpen])

  useEffect(() => {
    if (!connected) return
    let cancelled = false
    async function load() {
      setReposLoading(true)
      setReposError('')
      try {
        const res = await fetch('/api/repos')
        const data = await res.json()
        if (cancelled) return
        if (!res.ok || !Array.isArray(data)) {
          setRepos([])
          setReposError(data.error || 'Could not load repositories')
        } else {
          setRepos(data)
        }
      } catch {
        if (!cancelled) {
          setRepos([])
          setReposError('Could not reach the server')
        }
      } finally {
        if (!cancelled) setReposLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [connected, reposReload])

  // Whenever the selected repo, path, or branch changes, fetch that folder level
  useEffect(() => {
    if (!selectedRepo || !branch) return
    let cancelled = false
    async function load() {
      setFoldersLoading(true)
      setFoldersError('')
      try {
        const [owner, repo] = selectedRepo.split('/')
        const params = new URLSearchParams({ path: currentPath, branch })
        const res = await fetch(`/api/tree/${owner}/${repo}?${params}`)
        const data = await res.json()
        if (cancelled) return
        if (!res.ok || !Array.isArray(data.folders)) {
          setFolders([])
          setFoldersError(data.error || 'Could not load folders')
        } else {
          setFolders(data.folders)
        }
      } catch {
        if (!cancelled) {
          setFolders([])
          setFoldersError('Could not reach the server')
        }
      } finally {
        if (!cancelled) setFoldersLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [selectedRepo, currentPath, branch, foldersReload])

  // Whenever the selected repo changes, fetch its branch list
  useEffect(() => {
    if (!selectedRepo) return
    let cancelled = false
    async function load() {
      setBranchesLoading(true)
      setBranchesError('')
      try {
        const [owner, repo] = selectedRepo.split('/')
        const res = await fetch(`/api/repos/${owner}/${repo}/branches`)
        const data = await res.json()
        if (cancelled) return
        if (!res.ok || !Array.isArray(data.branches)) {
          setBranches([])
          setBranch('')
          setFoldersLoading(false)
          setBranchesError(data.error || 'Could not load branches')
          return
        }
        const nextBranch = data.defaultBranch || ''
        setBranches(data.branches)
        setFoldersLoading(Boolean(nextBranch))
        setBranch(nextBranch)
      } catch {
        if (!cancelled) {
          setBranches([])
          setBranch('')
          setFoldersLoading(false)
          setBranchesError('Could not reach the server')
        }
      } finally {
        if (!cancelled) setBranchesLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [selectedRepo, branchesReload])

  useEffect(() => {
    if (activeTab === 'browse' && selectedRepo && branch) {
      loadRemotePath('')
      loadReleaseAssets()
    }
    // Reload only when the tab, repo, or branch changes; the functions read current state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, selectedRepo, branch])

  // Pre-fill the download target with the Downloads folder on load
  useEffect(() => {
    fetch('/api/fs/defaults')
      .then((res) => res.json())
      .then((data) => setDownloadTarget(data.downloads))
  }, [])

  function showToast(message, type = 'success') {
    clearTimeout(toastTimerRef.current)
    setToast({ id: ++toastIdRef.current, message, type })
    toastTimerRef.current = setTimeout(() => setToast(null), 3000)
  }

  function openPreviewList(items, key) {
    const index = items.findIndex((item) => item.key === key)
    if (index >= 0) setPreview({ items, index })
  }

  function cleanupDropBatch() {
    const batch = dropBatchRef.current
    if (!batch) return
    dropBatchRef.current = null
    fetch(`/api/fs/drop/${batch}`, { method: 'DELETE' }).catch(() => {})
  }
  
  async function handleConnect(e) {
    e.preventDefault()
    setError('')
    setConnecting(true)
    const switchingAccount = connected
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      })
      const data = await res.json()
      if (res.ok) {
        setConnected(true)
        setUsername(data.username)
        setToken('')
        setAccountOpen(false)
        setChangingAccount(false)
        if (switchingAccount) {
          // A new account means every repo/branch/queue state is stale.
          window.location.reload()
          return
        }
        showToast(`Connected as ${data.username}`)
      } else {
        setError(data.error)
      }
    } catch {
      setError('Could not reach the server')
    } finally {
      setConnecting(false)
    }
  }

  async function handleCheckAndUpload() {
    if (!selectedRepo || selectedFiles.length === 0) return

    setChecking(true)
    setUploadResult(null)
    setConflicts(null)

    const [owner, repo] = selectedRepo.split('/')

    try {
      const planRes = await fetch('/api/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner,
          repo,
          branch,
          files: buildTargetPaths(selectedFiles, currentPath),
        }),
      })
      const planData = await planRes.json()

      if (!planRes.ok) {
        if (planRes.status === 404) {
          setRepos((prev) => prev.filter((r) => r.fullName !== selectedRepo))
          setSelectedRepo('')
          setBranchesLoading(false)
          setFoldersLoading(false)
        }
        setUploadResult({ success: false, error: planData.error || 'Failed to check for conflicts' })
        return
      }

      const releasePendingFiles = planData.results.filter((r) => r.status === 'release-pending')
      let releaseResults = []
      let newReleaseId = null

      if (releasePendingFiles.length > 0) {
        const releaseRes = await fetch('/api/release/check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            owner,
            repo,
            files: releasePendingFiles.map((f) => ({ name: f.name })),
          }),
        })
        const releaseData = await releaseRes.json()

        if (!releaseRes.ok) {
          setUploadResult({ success: false, error: releaseData.error || 'Failed to check release assets' })
          return
        }

        newReleaseId = releaseData.releaseId
        // Release checks return results in the same order as the files sent.
        releaseResults = releasePendingFiles.map((f, i) => ({
          ...f,
          status: releaseData.results?.[i]?.status,
        }))
      }

      const nonReleaseResults = planData.results.filter((r) => r.status !== 'release-pending')
      const combined = [...nonReleaseResults, ...releaseResults]

      setReleaseId(newReleaseId)

      const blockedFiles = combined.filter((r) => r.status === 'blocked')
      const hasConflicts = combined.some((r) => r.status === 'conflict' || r.status === 'name-clash-folder')

      if (blockedFiles.length > 0 || hasConflicts) {
        setConflicts(combined)
      } else {
        const filesToUpload = combined.filter((r) => r.status === 'new')
        runUpload(filesToUpload, newReleaseId)
      }
    } catch {
      setUploadResult({ success: false, error: 'Could not reach the server' })
    } finally {
      setChecking(false)
    }
  }

  async function runUpload(filesToUpload, releaseIdOverride) {
    if (filesToUpload.length === 0) {
      setUploadResult({ success: true, url: null, skipped: true })
      setConflicts(null)
      setSelectedFiles([])
      cleanupDropBatch()
      return
    }

    setUploading(true)
    setUploadProgress('Preparing...')

    const [owner, repo] = selectedRepo.split('/')
    const commitFiles = filesToUpload.filter((f) => f.method === 'commit')
    const releaseFiles = filesToUpload.filter((f) => f.method === 'release')

    setUploadedCount(0)
    setTotalToUpload(filesToUpload.length)

    const results = { commitUrl: null, releaseUrl: null, errors: [] }

    try {
      if (commitFiles.length > 0) {
        setUploadProgress(`Committing ${commitFiles.length} file(s)...`)
        const res = await fetch('/api/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            owner,
            repo,
            branch,
            files: commitFiles.map((f) => ({ path: f.path, targetPath: f.targetPath })),
          }),
        })
        const data = await res.json()
        if (res.ok) {
          results.commitUrl = data.commitUrl
          setUploadedCount((prev) => prev + commitFiles.length)
        } else {
          results.errors.push(`Commit failed: ${data.error}`)
        }
      }

      if (releaseFiles.length > 0) {
        for (let i = 0; i < releaseFiles.length; i++) {
          const file = releaseFiles[i]
          setUploadProgress(`Uploading ${file.name} (${i + 1}/${releaseFiles.length})...`)
          setReleaseUploadProgress({ fileName: file.name, percent: 0, sent: 0, total: file.size })

          const jobId = generateJobId()

          // Connect to the progress stream before starting the upload, so we don't miss early events
          const eventSource = new EventSource(`/api/progress/${jobId}`)
          try {
            eventSource.onmessage = (event) => {
              const data = JSON.parse(event.data)
              if (data.done) {
                eventSource.close()
                return
              }
              setReleaseUploadProgress(data)
            }
            eventSource.onerror = () => {
              eventSource.close()
            }

            const res = await fetch('/api/release/upload', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                owner,
                repo,
                releaseId: releaseIdOverride ?? releaseId,
                files: [{ path: file.path, name: file.name, forceRename: file.forceRename }],
                jobId,
              }),
            })
            const data = await res.json()

            if (res.ok) {
              results.releaseUrl = data.releaseUrl
              setUploadedCount((prev) => prev + 1)
            } else {
              results.errors.push(`${file.name} failed: ${data.error}`)
            }
          } finally {
            eventSource.close() // close even when the request throws
          }
        }
      }
    } catch {
      results.errors.push('Could not reach the server')
    } finally {
      setReleaseUploadProgress(null)
      setUploading(false)
      setUploadProgress('')
      setConflicts(null)
      setDecisions({})
      setUploadedCount(0)
      setTotalToUpload(0)
    }

    if (results.errors.length > 0) {
      setUploadResult({ success: false, error: results.errors.join('; ') })
      showToast('Some files failed to upload', 'error')
    } else {
      setUploadResult({ success: true, commitUrl: results.commitUrl, releaseUrl: results.releaseUrl })
      showToast(`Uploaded ${filesToUpload.length} file(s) successfully`)
      setSelectedFiles([])
      cleanupDropBatch()
    }
  }

  function resolveConflictsAndUpload() {
    const filesToUpload = []

    for (const result of conflicts) {
      if (result.status === 'blocked') continue
      if (result.status === 'new') {
        filesToUpload.push(result)
        continue
      }
      if (result.status === 'identical') continue

      const decision = decisions[result.targetPath] || 'skip'
      if (decision === 'overwrite') {
        filesToUpload.push(result)
      } else if (decision === 'keep-both') {
        if (result.method === 'release') {
          // Let the backend find the next free name (e.g. (1), (2)...) instead of guessing
          filesToUpload.push({ ...result, forceRename: true })
        } else {
          // Commit path: still need a concrete renamed path upfront for the tree
          const dotIndex = result.name.lastIndexOf('.')
          const renamed =
            dotIndex > 0
              ? `${result.name.slice(0, dotIndex)} (1)${result.name.slice(dotIndex)}`
              : `${result.name} (1)`
          const folder = result.targetPath.includes('/')
            ? result.targetPath.slice(0, result.targetPath.lastIndexOf('/'))
            : ''
          const renamedTargetPath = folder ? `${folder}/${renamed}` : renamed
          filesToUpload.push({ ...result, name: renamed, targetPath: renamedTargetPath })
        }
      }
    }

    runUpload(filesToUpload)
  }

  function handleRepoChange(fullName) {
    setSelectedRepo(fullName)
    setCurrentPath('')
    setBranch('')
    setFolders([])
    setFoldersError('')
    setBranches([])
    setBranchesError('')
    setBranchesLoading(Boolean(fullName))
    setFoldersLoading(Boolean(fullName))
    remoteReqRef.current += 1
    releaseReqRef.current += 1
    setRemoteLoading(false)
    setReleaseLoading(false)
    setRemotePath('')
    setRemoteEntries([])
    setRemoteLoaded(false)
    setRemoteError('')
    setReleaseAssets([])
    setReleaseError('')
    setSelectedRemoteFiles([])
    setDownloadStatus(null)
    // A queued upload and its conflict choices belong to the previous repo.
    setSelectedFiles([])
    setConflicts(null)
    setDecisions({})
    setUploadResult(null)
    cleanupDropBatch()
  }

  async function handleCreateRepo(e) {
    e.preventDefault()
    setCreatingRepo(true)
    setNewRepoError('')

    const res = await fetch('/api/repos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: newRepoName,
        description: newRepoDescription,
        isPrivate: newRepoPrivate,
      }),
    })
    const data = await res.json()
    setCreatingRepo(false)

    if (res.ok) {
      setRepos((prev) => [data, ...prev])
      handleRepoChange(data.fullName)
      setShowNewRepoForm(false)
      setNewRepoName('')
      setNewRepoDescription('')
      showToast(`Repository "${data.name}" created`)
    } else {
      setNewRepoError(data.error)
    }
  }

  async function handleCreateBranch(e) {
    e.preventDefault()
    setCreatingBranch(true)

    const [owner, repo] = selectedRepo.split('/')
    const res = await fetch(`/api/repos/${owner}/${repo}/branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newBranchName, fromBranch: branch }),
    })
    const data = await res.json()
    setCreatingBranch(false)

    if (res.ok) {
      setBranches((prev) => [...prev, data.name])
      setFoldersLoading(true)
      setBranch(data.name)
      setConflicts(null)
      setDecisions({})
      setUploadResult(null)
      setShowNewBranchForm(false)
      setNewBranchName('')
      showToast(`Branch "${data.name}" created`)
    } else {
      showToast(`Failed to create branch: ${data.error}`, 'error')
    }
  }

  function goUp() {
    const parts = currentPath.split('/').filter(Boolean)
    parts.pop()
    setFoldersLoading(true)
    setCurrentPath(parts.join('/'))
  }

  function openBrowser() {
    setWalkError(null)
    setBrowsing(true)
    loadBrowsePath('')
  }

  async function loadBrowsePath(targetPath) {
    setBrowseLoading(true)
    setBrowseError('')
    setWalkError(null)
    setBrowseRetryPath(targetPath)
    try {
      const params = new URLSearchParams()
      if (targetPath) params.set('path', targetPath)
      const res = await fetch(`/api/fs/list?${params}`)
      const data = await res.json()
      if (!res.ok || !Array.isArray(data.items)) {
        setBrowsePath(targetPath)
        setBrowseItems([])
        setBrowseError(data.error || 'Cannot browse that location')
        return
      }
      setBrowsePath(data.path)
      setBrowseItems(data.items)
      setBrowseSearchTerm('')
    } catch {
      setBrowsePath(targetPath)
      setBrowseItems([])
      setBrowseError('Could not reach the server')
    } finally {
      setBrowseLoading(false)
    }
  }

  function browseUp() {
    const parts = browsePath.split('/').filter(Boolean)
    parts.pop()
    loadBrowsePath('/' + parts.join('/'))
  }

  function toggleFileSelect(item) {
    setUploadResult(null)
    const wasQueued = selectedFiles.some((f) => f.path === item.path)
    setSelectedFiles((prev) => {
      // Check the latest queue inside the updater so fast repeated clicks can't add duplicates.
      const exists = prev.some((f) => f.path === item.path)
      return exists ? prev.filter((f) => f.path !== item.path) : [...prev, item]
    })
    if (wasQueued) {
      showToast(`Removed "${item.name}" from queue`)
    }
  }

  function hasDraggedFiles(event) {
    return Array.from(event.dataTransfer?.types || []).includes('Files')
  }

  function handleDragEnter(event) {
    if (!canDrop || !hasDraggedFiles(event)) return
    event.preventDefault()
    dragDepthRef.current += 1
    setDragActive(true)
  }

  function handleDragOver(event) {
    if (!canDrop || !hasDraggedFiles(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  function handleDragLeave() {
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0 || !canDrop) {
      dragDepthRef.current = 0
      setDragActive(false)
    }
  }

  async function handleDrop(event) {
    event.preventDefault()
    dragDepthRef.current = 0
    setDragActive(false)

    if (activeTab !== 'upload') return
    if (!selectedRepo || !branch) {
      showToast('Select a repository and branch first', 'error')
      return
    }
    if (uploadBusy) {
      showToast('Wait for the current upload to finish', 'error')
      return
    }
    if (conflicts) {
      showToast('Resolve the pending conflicts first', 'error')
      return
    }

    // Browsers expose dropped folders as one placeholder File entry; reject those clearly.
    const droppedItems = [...(event.dataTransfer?.items || [])]
    if (droppedItems.some((item) => item.kind === 'file' && item.webkitGetAsEntry?.()?.isDirectory)) {
      showToast('Folders cannot be dropped yet — use Browse files to add a folder', 'error')
      return
    }

    const dropped = [...(event.dataTransfer?.files || [])]
    if (dropped.length === 0) {
      showToast('Only files can be dropped here', 'error')
      return
    }

    const batch = crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
    dropBatchRef.current = batch
    setDropBusy(true)
    const saved = []
    try {
      for (const file of dropped) {
        const res = await fetch('/api/fs/drop', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'x-drop-batch': batch,
            'x-drop-rel': encodeURIComponent(file.name),
          },
          body: file,
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || `Could not save "${file.name}"`)
        saved.push({ path: data.path, name: data.name, size: data.size })
      }
    } catch (err) {
      cleanupDropBatch()
      showToast(err.message, 'error')
      return
    } finally {
      setDropBusy(false)
    }

    const existing = new Set(selectedFiles.map((f) => f.path))
    const newOnes = saved.filter((f) => !existing.has(f.path))
    const combined = [...selectedFiles, ...newOnes]
    setSelectedFiles(combined)
    setUploadResult(null)
    const names = newOnes.map((f) => f.name)
    const label = names.length <= 3 ? names.map((n) => `"${n}"`).join(', ') : `${names.length} files`
    showToast(`Dropped ${label} - added to queue`)
  }

  async function loadRemotePath(path) {
    if (!selectedRepo || !branch) return
    const [owner, repo] = selectedRepo.split('/')
    const params = new URLSearchParams({ path, branch })
    const reqId = ++remoteReqRef.current

    setRemoteLoading(true)
    setRemoteLoaded(false)
    setRemoteError('')
    setRemoteRetryPath(path)
    try {
      const res = await fetch(`/api/browse/${owner}/${repo}?${params}`)
      const data = await res.json()
      if (reqId !== remoteReqRef.current) return
      setRemotePath(path)
      if (!res.ok || !Array.isArray(data.entries)) {
        setRemoteEntries([])
        setRemoteError(data.error || 'Could not load this folder')
        return
      }
      setRemoteEntries(data.entries)
      setRemoteSearchTerm('')
    } catch {
      if (reqId === remoteReqRef.current) {
        setRemotePath(path)
        setRemoteEntries([])
        setRemoteError('Could not reach the server')
      }
    } finally {
      if (reqId === remoteReqRef.current) {
        setRemoteLoaded(true)
        setRemoteLoading(false)
      }
    }
  }

  function remoteUp() {
    const parts = remotePath.split('/').filter(Boolean)
    parts.pop()
    loadRemotePath(parts.join('/'))
  }

  async function downloadRemoteFile(entry) {
    const [owner, repo] = selectedRepo.split('/')
    const params = new URLSearchParams({
      path: entry.path,
      branch,
      saveTo: downloadTarget,
    })

    try {
      const res = await fetch(`/api/browse/${owner}/${repo}/download?${params}`)
      const data = await res.json()
      if (!res.ok) return { ok: false, error: data.error || 'Download failed' }
      return { ok: true, savedTo: data.savedTo }
    } catch {
      return { ok: false, error: 'Could not reach the server' }
    }
  }

  async function handleDownload(entry) {
    setRemoteAction({ key: `download:${entry.path}`, label: `Downloading "${entry.name}"...` })
    setDownloadStatus(null)
    const result = await downloadRemoteFile(entry)
    if (result.ok) {
      setDownloadStatus({ ok: true, message: `Saved to ${result.savedTo}` })
      showToast(`Downloaded "${entry.name}"`)
    } else {
      setDownloadStatus({ ok: false, message: `Failed: ${result.error}` })
      showToast(`Download failed: ${result.error}`, 'error')
    }
    setRemoteAction(null)
  }

  async function openFolderPicker() {
    setPickingFolder(true)
    setPickerLoading(true)
    setPickerError('')
    try {
      const res = await fetch('/api/fs/defaults')
      const data = await res.json()
      await loadPickerPath(data.downloads || '')
    } catch {
      setPickerRetryPath('')
      setPickerError('Could not reach the server')
      setPickerLoading(false)
    }
  }

  function generateJobId() {
    return `job-${Date.now()}-${Math.random().toString(36).slice(2)}`
  }

  async function loadReleaseAssets() {
    if (!selectedRepo) return
    const [owner, repo] = selectedRepo.split('/')
    const reqId = ++releaseReqRef.current

    setReleaseLoading(true)
    setReleaseError('')
    try {
      const res = await fetch(`/api/release/${owner}/${repo}`)
      const data = await res.json()
      if (reqId !== releaseReqRef.current) return
      if (!res.ok || !Array.isArray(data.assets)) {
        setReleaseAssets([])
        setReleaseError(data.error || 'Could not load release files')
        return
      }
      setReleaseAssets(data.assets)
    } catch {
      if (reqId === releaseReqRef.current) {
        setReleaseAssets([])
        setReleaseError('Could not reach the server')
      }
    } finally {
      if (reqId === releaseReqRef.current) setReleaseLoading(false)
    }
  }

  async function selectFolder(item) {
    setWalkingFolderPath(item.path)
    setWalkError(null)
    setUploadResult(null)
    try {
      const params = new URLSearchParams({ path: item.path })
      const res = await fetch(`/api/fs/walk?${params}`)
      const data = await res.json()

      if (!res.ok) {
        setWalkError({ item, message: data.error || 'Failed to read folder' })
        return
      }

      // Add every file in the folder to the queue, tagged with which folder it came from
      // so we know to preserve the nested structure when uploading
      const folderFiles = data.files.map((f) => ({
        path: f.path,
        name: f.name,
        size: f.size,
        relativePath: f.relativePath,
        folderRoot: data.rootName,
      }))

      const existingPaths = new Set(selectedFiles.map((f) => f.path))
      const newOnes = folderFiles.filter((f) => !existingPaths.has(f.path))
      setSelectedFiles((prev) => {
        const prevPaths = new Set(prev.map((f) => f.path))
        return [...prev, ...newOnes.filter((f) => !prevPaths.has(f.path))]
      })

      const addedCount = newOnes.length
      if (addedCount === 0) {
        showToast(`All files from "${data.rootName}" are unchanged`)
      } else {
        showToast(`Added ${addedCount} file(s) from "${data.rootName}"`)
      }
    } catch {
      setWalkError({ item, message: 'Could not reach the server' })
    } finally {
      setWalkingFolderPath(null)
    }
  }

  async function loadPickerPath(targetPath) {
    setPickerLoading(true)
    setPickerError('')
    setPickerRetryPath(targetPath)
    try {
      const params = new URLSearchParams()
      if (targetPath) params.set('path', targetPath)
      const res = await fetch(`/api/fs/list?${params}`)
      const data = await res.json()
      if (!res.ok || !Array.isArray(data.items)) {
        setPickerItems([])
        setPickerError(data.error || 'Cannot open that folder')
        return
      }
      setPickerPath(data.path)
      setPickerItems(data.items.filter((i) => i.isDir))
    } catch {
      setPickerItems([])
      setPickerError('Could not reach the server')
    } finally {
      setPickerLoading(false)
    }
  }

  function pickerUp() {
    const parts = pickerPath.split('/').filter(Boolean)
    parts.pop()
    loadPickerPath('/' + parts.join('/'))
  }

  function selectDownloadFolder() {
    setDownloadTarget(pickerPath)
    setPickingFolder(false)
    showToast(`Downloads will save to ${pickerPath}`)
  }

  function askToDelete(message, onConfirm) {
    setConfirmDialog({ message, onConfirm })
  }

  async function removeRepoFile(entry) {
    const [owner, repo] = selectedRepo.split('/')
    const params = new URLSearchParams({ path: entry.path, branch })

    try {
      const res = await fetch(`/api/browse/${owner}/${repo}?${params}`, { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok) return { ok: false, error: data.error || 'Delete failed' }
      return { ok: true }
    } catch {
      return { ok: false, error: 'Could not reach the server' }
    }
  }

  async function removeReleaseAsset(asset) {
    const [owner, repo] = selectedRepo.split('/')

    try {
      const res = await fetch(`/api/release/${owner}/${repo}/asset/${asset.id}`, { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok) return { ok: false, error: data.error || 'Delete failed' }
      return { ok: true }
    } catch {
      return { ok: false, error: 'Could not reach the server' }
    }
  }

  async function deleteRepoFile(entry) {
    setRemoteAction({ key: `delete:${entry.path}`, label: `Deleting "${entry.name}"...` })
    const result = await removeRepoFile(entry)
    if (result.ok) {
      showToast(`Deleted "${entry.name}"`)
      await loadRemotePath(remotePath) // refresh the current folder listing
    } else {
      showToast(`Failed to delete "${entry.name}": ${result.error}`, 'error')
    }
    setRemoteAction(null)
  }

  async function deleteReleaseAsset(asset) {
    setRemoteAction({ key: `delete-release:${asset.id}`, label: `Deleting "${asset.name}"...` })
    const result = await removeReleaseAsset(asset)
    if (result.ok) {
      showToast(`Deleted "${asset.name}"`)
      await loadReleaseAssets() // refresh the release list
    } else {
      showToast(`Failed to delete "${asset.name}": ${result.error}`, 'error')
    }
    setRemoteAction(null)
  }

  function clearQueue() {
    askToDelete(`Clear all ${selectedFiles.length} file(s) from the queue?`, () => {
      setSelectedFiles([])
      setUploadResult(null)
      setConflicts(null)
      cleanupDropBatch()
      showToast('Queue cleared')
    })
  }

  function toggleRemoteSelect(item) {
    setSelectedRemoteFiles((prev) => {
      const exists = prev.find((f) => f.path === item.path && f.type === item.type)
      return exists
        ? prev.filter((f) => !(f.path === item.path && f.type === item.type))
        : [...prev, item]
    })
  }

  async function deleteSelected() {
    const items = selectedRemoteFiles
    if (items.length === 0) return

    setRemoteAction({ key: 'bulk-delete', label: `Deleting ${items.length} selected item(s)...` })
    const failed = []
    let touchedRepo = false
    let touchedRelease = false

    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      setRemoteAction({
        key: 'bulk-delete',
        label: `Deleting ${i + 1} of ${items.length}: "${item.name}"...`,
      })
      const result =
        item.type === 'release' ? await removeReleaseAsset(item.asset) : await removeRepoFile(item)
      if (result.ok) {
        if (item.type === 'release') touchedRelease = true
        else touchedRepo = true
      } else {
        failed.push({ item, error: result.error })
      }
    }

    setSelectedRemoteFiles(failed.map((f) => f.item))
    if (failed.length === 0) {
      showToast(`Deleted ${items.length} item(s)`)
    } else {
      showToast(`${failed.length} of ${items.length} delete(s) failed: ${failed[0].error}`, 'error')
    }
    if (touchedRepo) await loadRemotePath(remotePath)
    if (touchedRelease) await loadReleaseAssets()
    setRemoteAction(null)
  }

  async function downloadSelected() {
    const items = selectedRemoteFiles
    if (items.length === 0) return
    const repoItems = items.filter((item) => item.type === 'repo')

    if (repoItems.length === 0) {
      setSelectedRemoteFiles([])
      return
    }

    setRemoteAction({ key: 'bulk-download', label: `Downloading ${repoItems.length} selected file(s)...` })
    setDownloadStatus(null)
    const failed = []
    let lastSavedTo = ''

    for (let i = 0; i < repoItems.length; i++) {
      const item = repoItems[i]
      setRemoteAction({
        key: 'bulk-download',
        label: `Downloading ${i + 1} of ${repoItems.length}: "${item.name}"...`,
      })
      const result = await downloadRemoteFile(item)
      if (result.ok) {
        lastSavedTo = result.savedTo
      } else {
        failed.push({ item, error: result.error })
      }
    }

    setSelectedRemoteFiles(failed.map((f) => f.item))
    const okCount = repoItems.length - failed.length
    if (failed.length === 0) {
      setDownloadStatus({ ok: true, message: `Saved ${okCount} file(s) to ${lastSavedTo}` })
      showToast(`Downloaded ${okCount} file(s)`)
    } else {
      setDownloadStatus({
        ok: false,
        message: `Downloaded ${okCount} of ${repoItems.length}; failed: ${failed[0].error}`,
      })
      showToast(`Download failed: ${failed[0].error}`, 'error')
    }
    setRemoteAction(null)
  }


  // Keep the local folder structure; the backend decides flat vs part-NNN.
  function buildTargetPaths(files, basePath) {
    return files.map((f) => {
      const rel = f.folderRoot ? `${f.folderRoot}/${f.relativePath}` : f.name
      return {
        path: f.path,
        name: f.name,
        targetPath: basePath ? `${basePath}/${rel}` : rel,
      }
    })
  }

  if (authLoading || authShown) {
    return (
      <div className="app-shell" aria-busy={authLoading}>
        <AppBackdrop />
        <header className="app-header">
          <h1><span className="brand-mark"><Icon name="git-branch" size={28} /></span> GitDrop</h1>
        </header>
        <span className="sr-only" role="status">{authLoading ? 'Checking connection...' : ''}</span>
        <div className={`workspace loading-workspace${authShown ? '' : ' skeleton-idle'}`} aria-hidden="true">
          <div className="card loading-card">
            <Skeleton variant="text" width="35%" />
            <Skeleton variant="select" width="100%" />
            <Skeleton variant="select" width="100%" />
            <Skeleton variant="text" width="70%" />
          </div>
          <div className="card loading-card">
            <Skeleton variant="text" width="28%" />
            <Skeleton variant="select" width="45%" />
            <ul className="file-list">
              <Skeleton variant="row" rows={4} />
            </ul>
          </div>
        </div>
      </div>
    )
  }

  if (!connected) {
    return (
      <div className="app-shell auth-shell">
        <AppBackdrop />
        <header className="app-header">
          <h1><span className="brand-mark"><Icon name="git-branch" size={28} /></span> GitDrop</h1>
          <p className="header-chip"><Icon name="hard-drive" size={13} /> Runs locally</p>
        </header>

        <main className="auth-layout">
          <section className="auth-hero">
            <h2>Your GitHub repo, as a local drive.</h2>
            <p className="auth-sub">
              Upload files and folders, browse what is stored, and keep large assets in Releases.
              Everything runs from this machine.
            </p>
            <ul className="auth-features">
              <li>
                <span className="auth-feature-icon"><Icon name="upload" size={16} /></span>
                <span><strong>Upload anything</strong> Files, folders and videos, routed by size.</span>
              </li>
              <li>
                <span className="auth-feature-icon"><Icon name="inbox" size={16} /></span>
                <span><strong>Browse remote storage</strong> Open folders, download or delete files.</span>
              </li>
              <li>
                <span className="auth-feature-icon"><Icon name="film" size={16} /></span>
                <span><strong>Big files welcome</strong> Large assets go to Releases instead of the repo.</span>
              </li>
            </ul>
          </section>

          <div className="card auth-card" aria-busy={connecting}>
            <div className="auth-card-head">
              <span className="auth-card-icon"><Icon name="git-branch" size={18} /></span>
              <div>
                <h3>Connect GitHub</h3>
                <p>A personal access token with repo scope is all GitDrop needs.</p>
              </div>
            </div>
            <form className="connect-form" onSubmit={handleConnect}>
              <label className="field-label" htmlFor="github-token">Personal access token</label>
              <input
                id="github-token"
                type="password"
                placeholder="Paste your token"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
              <button type="submit" className="primary btn-block" disabled={connecting}>
                {connecting ? <><span className="spinner" /> Connecting...</> : 'Connect GitHub'}
              </button>
            </form>
            <p className="auth-note"><Icon name="monitor" size={13} /> Your token stays on this machine.</p>
            {error && (
              <ErrorState className="auth-error" message={error} />
            )}
          </div>
        </main>
      </div>
    )
  }

  const remoteBusy = Boolean(remoteAction)
  const uploadBusy = checking || uploading || Boolean(walkingFolderPath) || dropBusy
  const canDrop = activeTab === 'upload' && Boolean(selectedRepo) && Boolean(branch) && !uploadBusy
  const remoteActionKey = remoteAction?.key
  const [repoOwner = '', repoName = ''] = selectedRepo.split('/')
  const filteredBrowseItems = browseItems.filter((item) =>
    item.name.toLowerCase().includes(browseSearchTerm.toLowerCase())
  )
  const filteredRemoteEntries = remoteEntries.filter((entry) =>
    entry.name.toLowerCase().includes(remoteSearchTerm.toLowerCase())
  )
  const filteredReleaseAssets = releaseAssets.filter((asset) =>
    asset.name.toLowerCase().includes(remoteSearchTerm.toLowerCase())
  )
  const remotePreviewItems = filteredRemoteEntries.flatMap((entry) => {
    if (entry.type === 'dir') return []
    const info = mediaInfo(entry.name)
    return info.previewable
      ? [{
          key: entry.path,
          name: entry.name,
          kind: info.kind,
          src: repoPreviewUrl(repoOwner, repoName, entry.path, branch),
        }]
      : []
  })
  const releasePreviewItems = filteredReleaseAssets.flatMap((asset) => {
    const info = mediaInfo(asset.name)
    return info.previewable
      ? [{
          key: asset.id,
          name: asset.name,
          kind: info.kind,
          src: releasePreviewUrl(repoOwner, repoName, asset.id),
        }]
      : []
  })
  const localBrowsePreviewItems = filteredBrowseItems.flatMap((item) => {
    if (item.isDir) return []
    const info = mediaInfo(item.name)
    return info.previewable
      ? [{ key: item.path, name: item.name, kind: info.kind, src: localPreviewUrl(item.path) }]
      : []
  })
  const queuePreviewItems = selectedFiles.flatMap((file) => {
    const info = mediaInfo(file.name)
    return info.previewable
      ? [{ key: file.path, name: file.name, kind: info.kind, src: localPreviewUrl(file.path) }]
      : []
  })
  const previewItem = preview ? preview.items[preview.index] || null : null
  const liveStatus =
    [
      [reposLoading, 'Loading repositories...'],
      [branchesLoading, 'Loading branches...'],
      [foldersLoading, 'Loading folders...'],
      [browseLoading, 'Loading local files...'],
      [pickerLoading, 'Loading folders...'],
      [remoteLoading, 'Loading remote folder...'],
      [releaseLoading, 'Loading release files...'],
      [checking, 'Checking for conflicts...'],
      [uploading, uploadProgress || 'Uploading files...'],
      [Boolean(walkingFolderPath), 'Adding folder files...'],
      [remoteBusy, remoteAction?.label],
    ].find(([active]) => active)?.[1] || ''

  return (
    <div className="app-shell">
      <AppBackdrop />
      <header className="app-header">
        <h1><span className="brand-mark"><Icon name="git-branch" size={28} /></span> GitDrop</h1>
        <div className="account-menu" ref={accountRef}>
          <button
            type="button"
            className="connected-line account-trigger"
            aria-haspopup="true"
            aria-expanded={accountOpen}
            onClick={() => {
              setError('')
              setChangingAccount(false)
              setAccountOpen((open) => !open)
            }}
          >
            Connected as <strong>{username}</strong>
            <Icon name="arrow-up" size={11} className="account-chevron" />
          </button>
          {accountOpen && (
            <div className="account-popover">
              {changingAccount ? (
                <form className="account-form" onSubmit={handleConnect}>
                  <label className="field-label" htmlFor="switch-token">Personal access token</label>
                  <input
                    id="switch-token"
                    type="password"
                    placeholder="Paste your token"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    autoFocus
                  />
                  <div className="account-form-actions">
                    <button type="submit" className="primary" disabled={connecting}>
                      {connecting ? <><span className="spinner" /> Connecting...</> : 'Connect'}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => {
                        setChangingAccount(false)
                        setToken('')
                        setError('')
                      }}
                      disabled={connecting}
                    >
                      Cancel
                    </button>
                  </div>
                  {error && <p className="status-error account-error" role="alert">{error}</p>}
                </form>
              ) : (
                <>
                  <p className="account-popover-head">Signed in as <strong>{username}</strong></p>
                  <button
                    type="button"
                    className="account-action"
                    onClick={() => {
                      setToken('')
                      setError('')
                      setChangingAccount(true)
                    }}
                  >
                    <Icon name="refresh" size={14} /> Change account
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </header>
      <span className="sr-only" role="status">{liveStatus}</span>

      <div className="workspace">
        <aside className="card sidebar">
          <div className="sidebar-section" aria-busy={reposLoading}>
            <label className="field-label" htmlFor="repo-select">Repository</label>
            {reposShown ? (
              <Skeleton variant="select" width="100%" />
            ) : reposLoading ? (
              <span className="skeleton-hold" aria-hidden="true" />
            ) : reposError ? (
              <ErrorState message={reposError} onRetry={() => setReposReload((n) => n + 1)} />
            ) : (
              <Select
                id="repo-select"
                value={selectedRepo}
                placeholder="Select a repository..."
                disabled={remoteBusy || uploadBusy}
                options={[
                  { value: '__new__', label: '+ New repository' },
                  ...repos.map((repo) => ({
                    value: repo.fullName,
                    label: `${repo.fullName}${repo.private ? ' (private)' : ''}`,
                  })),
                ]}
                onChange={(value) => {
                  if (value === '__new__') {
                    setShowNewRepoForm(true)
                  } else {
                    handleRepoChange(value)
                  }
                }}
              />
            )}

        <Presence when={showNewRepoForm}>
          <div className="form-panel">
            <div className="form-head">
              <span className="form-title"><Icon name="plus" size={14} /> New repository</span>
            </div>
            <form onSubmit={handleCreateRepo}>
              <div className="form-field">
                <label className="field-label" htmlFor="new-repo-name">Repository name</label>
                <input
                  id="new-repo-name"
                  type="text"
                  placeholder="my-repo"
                  value={newRepoName}
                  onChange={(e) => setNewRepoName(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label className="field-label" htmlFor="new-repo-desc">
                  Description <span className="field-optional">optional</span>
                </label>
                <input
                  id="new-repo-desc"
                  type="text"
                  placeholder="Short description"
                  value={newRepoDescription}
                  onChange={(e) => setNewRepoDescription(e.target.value)}
                />
              </div>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={newRepoPrivate}
                  onChange={(e) => setNewRepoPrivate(e.target.checked)}
                />
                Private repository
              </label>
              {newRepoError && <p className="status-error form-error">{newRepoError}</p>}
              <div className="form-actions">
                <button type="submit" className="primary btn-block" disabled={creatingRepo || uploadBusy}>
                  {creatingRepo ? 'Creating...' : 'Create repository'}
                </button>
                <button
                  type="button"
                  className="btn-ghost btn-block"
                  onClick={() => setShowNewRepoForm(false)}
                  disabled={uploadBusy}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </Presence>

        {selectedRepo && (branchesLoading || branchesShown) && (
          <div className="sidebar-block" aria-busy={branchesLoading}>
            <span className="field-label">Branch</span>
            {branchesShown ? (
              <Skeleton variant="select" width="100%" />
            ) : (
              <span className="skeleton-hold" aria-hidden="true" />
            )}
          </div>
        )}

        {selectedRepo && !branchesLoading && !branchesShown && branchesError && (
          <div className="sidebar-block">
            <span className="field-label">Branch</span>
            <ErrorState message={branchesError} onRetry={() => setBranchesReload((n) => n + 1)} />
          </div>
        )}

        {selectedRepo && !branchesLoading && !branchesShown && !branchesError && branches.length > 0 && (
          <div className="sidebar-block">
            <label className="field-label" htmlFor="branch-select">Branch</label>
            <Select
              id="branch-select"
              value={branch}
              disabled={remoteBusy || uploadBusy}
              options={branches.map((b) => ({ value: b, label: b }))}
              onChange={(value) => {
                remoteReqRef.current += 1
                releaseReqRef.current += 1
                setFoldersLoading(true)
                setBranch(value)
                setSelectedRemoteFiles([])
                setConflicts(null)
                setDecisions({})
                setUploadResult(null)
                if (activeTab === 'browse') {
                  setRemoteLoading(true)
                  setReleaseLoading(true)
                }
              }}
            />
            <button
              className="btn-block sidebar-new-branch"
              onClick={() => setShowNewBranchForm(true)}
              disabled={uploadBusy}
            >
              <Icon name="plus" size={14} /> New branch
            </button>

            <Presence when={showNewBranchForm}>
              <div className="form-panel">
                <div className="form-head">
                  <span className="form-title"><Icon name="git-branch" size={14} /> New branch</span>
                </div>
                <p className="form-hint">
                  Created from <strong>{branch}</strong>
                </p>
                <form onSubmit={handleCreateBranch}>
                  <div className="form-field">
                    <label className="field-label" htmlFor="new-branch-name">Branch name</label>
                    <input
                      id="new-branch-name"
                      type="text"
                      placeholder="feature-branch"
                      value={newBranchName}
                      onChange={(e) => setNewBranchName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-actions">
                    <button type="submit" className="primary btn-block" disabled={creatingBranch || uploadBusy}>
                      {creatingBranch ? 'Creating...' : 'Create branch'}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost btn-block"
                      onClick={() => setShowNewBranchForm(false)}
                      disabled={uploadBusy}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              </div>
            </Presence>
          </div>
        )}
          </div>

          {selectedRepo && (
            <nav className="tabs" aria-label="Sections">
              <button
                className={activeTab === 'upload' ? 'active' : ''}
                onClick={() => setActiveTab('upload')}
                disabled={uploadBusy}
              >
                <Icon name="upload" size={15} /> Upload
              </button>
              <button
                className={activeTab === 'browse' ? 'active' : ''}
                onClick={() => {
                  if (activeTab === 'browse') return
                  remoteReqRef.current += 1
                  releaseReqRef.current += 1
                  setActiveTab('browse')
                  if (selectedRepo && branch) {
                    setRemoteLoading(true)
                    setReleaseLoading(true)
                  }
                }}
                disabled={uploadBusy}
              >
                <Icon name="inbox" size={15} /> Browse remote
              </button>
            </nav>
          )}
        </aside>

        <main
          className={`card content-card${dragActive ? ' is-drop-target' : ''}`}
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {dragActive && (
            <div className="drop-overlay" aria-hidden="true">
              <span className="drop-overlay-icon"><Icon name="upload" size={26} /></span>
              <strong>Drop to upload</strong>
              <span>Files are queued and sent to {branch}.</span>
            </div>
          )}
          {!selectedRepo && (
            <div className="empty-state">
              <span className="empty-icon"><Icon name="inbox" size={30} /></span>
              <h2>Pick a repository</h2>
              <p>Choose a repository in the left card, or create a new one, to start uploading files or browsing remote storage.</p>
            </div>
          )}

          {selectedRepo && (
            <>
              <h2 className="card-title">{activeTab === 'upload' ? 'Upload files' : 'Browse remote'}</h2>
              <p className="card-subtitle">
                {activeTab === 'upload'
                  ? 'Queue files, check conflicts, then push them to the branch.'
                  : 'Open folders, download files, or delete what is stored.'}
              </p>
            </>
          )}

          {activeTab === 'upload' && selectedRepo && (
            <div className="tab-content" aria-busy={branchesLoading || foldersLoading || uploadBusy}>
            <div className="drop-hint">
              {dropBusy ? <span className="spinner" /> : <Icon name="upload" size={14} />}
              <span>{dropBusy ? 'Adding dropped files...' : 'Drag and drop files anywhere on this card to upload'}</span>
            </div>
          <div className="path-row">
            <Icon name="map-pin" size={15} /> /{currentPath}
            {currentPath && (
              <button onClick={goUp} disabled={foldersLoading || uploadBusy}>
                <Icon name="arrow-up" size={13} /> up
              </button>
            )}
          </div>

          {foldersShown ? (
            <ul className="file-list" aria-hidden="true">
              <Skeleton variant="folder-row" rows={6} />
            </ul>
          ) : (
            <>
              {folders.length > 0 && (
                <ul className="media-grid">
                  {folders.map((folder) => (
                    <li key={folder.path} className="media-tile media-tile-folder">
                      <button
                        className="media-open"
                        onClick={() => {
                          setFoldersLoading(true)
                          setCurrentPath(folder.path)
                        }}
                        disabled={foldersLoading || uploadBusy}
                        title={`Open folder ${folder.name}`}
                      >
                        <span className="media-thumb"><Icon name="folder" size={34} /></span>
                        <span className="media-meta">
                          <span className="media-name" title={folder.name}>{folder.name}</span>
                          <span className="file-size">Folder</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {folders.length === 0 && branch && !branchesLoading && !foldersLoading && !foldersError && (
                <p>No subfolders here.</p>
              )}
            </>
          )}

          {!foldersShown && !foldersLoading && foldersError && (
            <ErrorState message={foldersError} onRetry={() => setFoldersReload((n) => n + 1)} />
          )}

          <div className="inline-form">
            <input
              type="text"
              placeholder="New folder name"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              disabled={uploadBusy}
            />
            <button
              onClick={() => {
                if (!newFolderName) return
                const newPath = currentPath ? `${currentPath}/${newFolderName}` : newFolderName
                setFoldersLoading(true)
                setCurrentPath(newPath)
                setNewFolderName('')
              }}
              disabled={uploadBusy || !newFolderName}
            >
              Use this new folder
            </button>
          </div>

          <div className="browse-section">
            <button onClick={openBrowser} disabled={uploadBusy}>Browse files...</button>

            <Presence when={browsing}>
              <div className="panel" aria-busy={browseLoading || uploadBusy}>
                <div className="path-row">
                  <Icon name="monitor" size={15} /> {browsePath || '/'}
                  <button onClick={browseUp} disabled={browseLoading || uploadBusy}><Icon name="arrow-up" size={13} /> up</button>
                  <button onClick={() => setBrowsing(false)} disabled={uploadBusy}>Close</button>
                </div>

                {walkError && (
                  <ErrorState
                    className="list-state"
                    message={walkError.message}
                    onRetry={() => selectFolder(walkError.item)}
                    retryDisabled={Boolean(walkingFolderPath)}
                  />
                )}

                <div className="search-field">
                  <Icon name="search" size={14} />
                  <input
                    className="search-input"
                    type="text"
                    placeholder="Search files in this folder..."
                    value={browseSearchTerm}
                    onChange={(e) => setBrowseSearchTerm(e.target.value)}
                    disabled={browseLoading || uploadBusy}
                  />
                </div>

                {browseShown && (
                  <ul className="file-list" aria-hidden="true">
                    <Skeleton variant="row" rows={6} />
                  </ul>
                )}

                {!browseShown && !browseLoading && browseError && (
                  <ErrorState message={browseError} onRetry={() => loadBrowsePath(browseRetryPath)} />
                )}

                {!browseShown && !browseLoading && !browseError && filteredBrowseItems.length === 0 && (
                  <div className="state-box">
                    <Icon name="search-x" size={16} />
                    <span>
                      {browseSearchTerm ? `No files match "${browseSearchTerm}"` : 'This folder is empty.'}
                    </span>
                  </div>
                )}

                {!browseShown && !browseError && filteredBrowseItems.length > 0 && (
                  <ul className="media-grid">
                    {filteredBrowseItems.map((item) => {
                      const info = item.isDir ? null : mediaInfo(item.name)
                      const localPreviewItem = info?.previewable
                        ? localBrowsePreviewItems.find((p) => p.key === item.path)
                        : null
                      const previewUrl = localPreviewItem?.src || ''
                      const selected = !!selectedFiles.find((f) => f.path === item.path)
                      const tileBody = (
                        <>
                          <span className="media-thumb">
                            {item.isDir ? (
                              <Icon name="folder" size={34} />
                            ) : (
                              <Thumb key={item.path} kind={info.kind} src={previewUrl} icon={info.icon} />
                            )}
                            {info?.previewable && info.kind === 'video' && <span className="media-play" />}
                          </span>
                          <span className="media-meta">
                            <span className="media-name" title={item.name}>{item.name}</span>
                            <span className="file-size">
                              {item.isDir ? 'Folder' : `(${(item.size / 1024).toFixed(1)} KB)`}
                            </span>
                          </span>
                        </>
                      )
                      return (
                        <li key={item.path} className={`media-tile${item.isDir ? ' media-tile-folder' : ''}`}>
                          {!item.isDir && (
                            <label className="media-check">
                              <input
                                type="checkbox"
                                checked={selected}
                                onChange={() => toggleFileSelect(item)}
                                disabled={uploadBusy}
                                aria-label={`Select ${item.name}`}
                              />
                            </label>
                          )}
                          {item.isDir ? (
                            <button
                              className="media-open"
                              onClick={() => loadBrowsePath(item.path)}
                              disabled={browseLoading || uploadBusy}
                              title={`Open folder ${item.name}`}
                            >
                              {tileBody}
                            </button>
                          ) : info.previewable ? (
                            <button
                              className="media-open"
                              onClick={() => openPreviewList(localBrowsePreviewItems, item.path)}
                              disabled={uploadBusy}
                              title={`Preview ${item.name}`}
                            >
                              {tileBody}
                            </button>
                          ) : (
                            <div className="media-open media-open-static">{tileBody}</div>
                          )}
                          {item.isDir && (
                            <div className="media-actions">
                              <button
                                onClick={() => selectFolder(item)}
                                disabled={Boolean(walkingFolderPath) || uploadBusy}
                              >
                                {walkingFolderPath === item.path ? (
                                  <><span className="spinner" /> Adding...</>
                                ) : (
                                  'Select whole folder'
                                )}
                              </button>
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            </Presence>

            {(selectedFiles.length > 0 || uploadResult) && (
              <div className="section-gap upload-queue" aria-busy={uploadBusy}>
                {selectedFiles.length > 0 && (
                  <>
                    <div className="section-head">
                      <p>Queue ({selectedFiles.length} files):</p>
                      <button className="danger-text" onClick={clearQueue} disabled={uploadBusy}>
                        Clear queue
                      </button>
                    </div>
                    <ul className="media-grid">
                      {selectedFiles.map((f) => {
                        const info = mediaInfo(f.name)
                        const queuePreviewItem = info.previewable
                          ? queuePreviewItems.find((p) => p.key === f.path)
                          : null
                        const previewUrl = queuePreviewItem?.src || ''
                        const displayName = f.folderRoot
                          ? `${f.folderRoot}/${f.relativePath}`
                          : f.name
                        const tileBody = (
                          <>
                            <span className="media-thumb">
                              <Thumb key={f.path} kind={info.kind} src={previewUrl} icon={info.icon} />
                              {info.previewable && info.kind === 'video' && <span className="media-play" />}
                            </span>
                            <span className="media-meta">
                              <span className="media-name" title={displayName}>{displayName}</span>
                              <span className="file-size">({(f.size / 1024).toFixed(1)} KB)</span>
                            </span>
                          </>
                        )
                        return (
                          <li key={f.path} className="media-tile">
                            {info.previewable ? (
                              <button
                                className="media-open"
                                onClick={() => openPreviewList(queuePreviewItems, f.path)}
                                disabled={uploadBusy}
                                title={`Preview ${displayName}`}
                              >
                                {tileBody}
                              </button>
                            ) : (
                              <div className="media-open media-open-static">{tileBody}</div>
                            )}
                            <div className="media-actions">
                              <button
                                className="danger-text"
                                onClick={() => toggleFileSelect(f)}
                                disabled={uploadBusy}
                              >
                                remove
                              </button>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                    <button className="primary" onClick={handleCheckAndUpload} disabled={uploadBusy}>
                      {checking ? (
                        <><span className="spinner" /> Checking...</>
                      ) : uploading ? (
                        <><span className="spinner" /> Uploading...</>
                      ) : (
                        <><Icon name="upload" size={14} /> Upload {selectedFiles.length} file(s)</>
                      )}
                    </button>
                  </>
                )}

                {checkShown && !uploading && (
                  <ul className="file-list upload-check-list" aria-hidden="true">
                    <Skeleton variant="row" rows={3} />
                  </ul>
                )}

                <Presence when={uploading}>
                  <div className="panel upload-progress">
                    <div className="upload-progress-head">
                      <span className="spinner" />
                      <span>{uploadProgress}</span>
                    </div>
                    {totalToUpload > 0 && (
                      <p className="upload-count">
                        {uploadedCount} / {totalToUpload} files uploaded
                      </p>
                    )}
                    {releaseUploadProgress && (
                      <div className="upload-file-progress">
                        <div
                          className="progress-bar-track"
                          role="progressbar"
                          aria-label={`Uploading ${releaseUploadProgress.fileName}`}
                          aria-valuemin="0"
                          aria-valuemax="100"
                          aria-valuenow={releaseUploadProgress.percent}
                        >
                          <div
                            className="progress-bar-fill"
                            style={{ transform: `scaleX(${Math.min(100, Math.max(0, releaseUploadProgress.percent)) / 100})` }}
                          />
                        </div>
                        <p className="upload-count">
                          {releaseUploadProgress.fileName}: {releaseUploadProgress.percent}%
                          {' '}({(releaseUploadProgress.sent / 1024 / 1024).toFixed(1)} MB / {(releaseUploadProgress.total / 1024 / 1024).toFixed(1)} MB)
                        </p>
                      </div>
                    )}
                  </div>
                </Presence>

                {!checkShown && uploadResult && uploadResult.success && (
                  <p className="status-success upload-result" role="status">
                    {uploadResult.skipped ? (
                      'Nothing to upload — all files already up to date.'
                    ) : (
                      <>
                        Uploaded!{' '}
                        {uploadResult.commitUrl && (
                          <a href={uploadResult.commitUrl} target="_blank" rel="noreferrer">View commit</a>
                        )}
                        {uploadResult.commitUrl && uploadResult.releaseUrl && ' | '}
                        {uploadResult.releaseUrl && (
                          <a href={uploadResult.releaseUrl} target="_blank" rel="noreferrer">View release</a>
                        )}
                      </>
                    )}
                  </p>
                )}

                {!checkShown && uploadResult && !uploadResult.success && (
                  <ErrorState
                    className="list-state upload-error"
                    message={uploadResult.error}
                    onRetry={selectedFiles.length > 0 ? handleCheckAndUpload : undefined}
                    retryDisabled={uploadBusy}
                  />
                )}

                <Presence when={!checkShown && Boolean(conflicts)}>
                  {!checkShown && conflicts && (
                    <div className="panel panel-warning" aria-busy={uploading}>
                    <p>Review before uploading:</p>
                    <ul className="file-list conflict-list">
                      {conflicts
                        .filter((c) => c.status !== 'new' && c.status !== 'identical')
                        .map((c) => (
                          <li key={c.targetPath}>
                            <span className="file-row-left">
                              {c.targetPath}
                              <span className="file-size">({c.method})</span>
                            </span>
                            {c.status === 'blocked' && (
                              <span className="status-error">too large (over 2GB), skipped</span>
                            )}
                            {c.status === 'name-clash-folder' && (
                              <span className="status-warning">folder exists with this name, skipped</span>
                            )}
                            {c.status === 'conflict' && (
                              <Select
                                value={decisions[c.targetPath] || 'skip'}
                                align="right"
                                disabled={uploadBusy}
                                options={[
                                  { value: 'skip', label: 'Skip' },
                                  { value: 'overwrite', label: 'Overwrite' },
                                  { value: 'keep-both', label: 'Keep both' },
                                ]}
                                onChange={(value) =>
                                  setDecisions((prev) => ({ ...prev, [c.targetPath]: value }))
                                }
                              />
                            )}
                          </li>
                        ))}
                    </ul>
                    <button className="primary" onClick={resolveConflictsAndUpload} disabled={uploadBusy}>
                      {uploading ? (
                        <><span className="spinner" /> Uploading...</>
                      ) : (
                        'Confirm and upload'
                      )}
                    </button>{' '}
                    <button onClick={() => setConflicts(null)} disabled={uploadBusy}>Cancel</button>
                  </div>
                  )}
                </Presence>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'browse' && selectedRepo && (
        <div className="tab-content" aria-busy={remoteLoading || releaseLoading || remoteBusy || branchesLoading}>
          <div className="path-row">
            <Icon name="map-pin" size={15} /> /{remotePath}
            {remotePath && (
              <button onClick={remoteUp} disabled={remoteLoading || remoteShown || remoteBusy}>
                <Icon name="arrow-up" size={13} /> up
              </button>
            )}
          </div>

          <div className="setting-row">
            <div className="setting-text">
              <span className="setting-label">Save downloads to</span>
              <span className="setting-value">{downloadTarget || '(home folder)'}</span>
            </div>
            <button onClick={openFolderPicker} disabled={remoteBusy}>Choose folder...</button>
          </div>

            <Presence when={pickingFolder}>
              <div className="panel" aria-busy={pickerLoading}>
                <div className="path-row">
                  <Icon name="monitor" size={15} /> {pickerPath || '/'}
                  <button onClick={pickerUp} disabled={pickerLoading}><Icon name="arrow-up" size={13} /> up</button>
                  <button onClick={() => setPickingFolder(false)}>Close</button>
                </div>

                {pickerShown && (
                  <ul className="file-list" aria-hidden="true">
                    <Skeleton variant="folder-row" rows={6} />
                  </ul>
                )}

                {!pickerShown && !pickerLoading && pickerError && (
                  <ErrorState
                    className="list-state"
                    message={pickerError}
                    onRetry={() => loadPickerPath(pickerRetryPath)}
                  />
                )}

                {!pickerShown && !pickerLoading && !pickerError && pickerItems.length === 0 && (
                  <div className="state-box list-state">
                    <Icon name="folder" size={16} />
                    <span>No subfolders here.</span>
                  </div>
                )}

                {!pickerShown && !pickerError && pickerItems.length > 0 && (
                  <ul className="file-list">
                    {pickerItems.map((item) => (
                      <li key={item.path}>
                        <button
                          className="row-button"
                          onClick={() => loadPickerPath(item.path)}
                          disabled={pickerLoading}
                        >
                          <Icon name="folder" size={15} /> {item.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <button
                  className="primary btn-block"
                  onClick={selectDownloadFolder}
                  disabled={pickerLoading || Boolean(pickerError)}
                >
                  Select this folder ({pickerPath || '/'})
                </button>
              </div>
            </Presence>

          <div className="list-toolbar">
            <div className="search-field">
              <Icon name="search" size={14} />
              <input
                className="search-input"
                type="text"
                placeholder="Search this folder..."
                value={remoteSearchTerm}
                onChange={(e) => setRemoteSearchTerm(e.target.value)}
                disabled={remoteLoading || remoteShown}
              />
            </div>
            <button
              onClick={() => {
                const repoItems = remoteEntries
                  .filter((e) => e.type !== 'dir')
                  .map((e) => ({ ...e, type: 'repo' }))
                setSelectedRemoteFiles((prev) => {
                  const releaseOnly = prev.filter((f) => f.type === 'release')
                  return [...releaseOnly, ...repoItems]
                })
              }}
              disabled={remoteBusy || remoteLoading || remoteShown || remoteEntries.every((e) => e.type === 'dir')}
            >
              Select all files
            </button>
          </div>

          {selectedRemoteFiles.length > 0 && (
            <div className="selection-bar" aria-busy={remoteBusy}>
              <span className="selection-meta">
                {selectedRemoteFiles.length} selected
              </span>
              <button onClick={downloadSelected} disabled={remoteBusy}>
                {remoteActionKey === 'bulk-download' ? (
                  <><span className="spinner" /> Downloading...</>
                ) : (
                  <><Icon name="download" size={14} /> Download selected</>
                )}
              </button>
              <button
                className="danger-text"
                disabled={remoteBusy}
                onClick={() =>
                  askToDelete(
                    `Delete ${selectedRemoteFiles.length} selected item(s)? This cannot be undone.`,
                    deleteSelected
                  )
                }
              >
                {remoteActionKey === 'bulk-delete' ? (
                  <><span className="spinner" /> Deleting...</>
                ) : (
                  <><Icon name="trash" size={14} /> Delete selected</>
                )}
              </button>
              <button
                onClick={() => setSelectedRemoteFiles([])}
                disabled={remoteBusy}
              >
                Clear selection
              </button>
            </div>
          )}

          {remoteShown && (
            <ul className="file-list" aria-hidden="true">
              <Skeleton variant="row" rows={6} />
            </ul>
          )}

          {!remoteShown && !remoteLoading && remoteError && (
            <ErrorState
              className="list-state"
              message={remoteError}
              onRetry={() => loadRemotePath(remoteRetryPath)}
            />
          )}

          {!remoteShown && !remoteLoading && !remoteError && remoteLoaded && remoteEntries.length === 0 && (
            <div className="state-box list-state">
              <Icon name="inbox" size={16} />
              <span>This folder is empty.</span>
            </div>
          )}

          {!remoteShown && !remoteLoading && !remoteError && remoteLoaded && remoteEntries.length > 0 && filteredRemoteEntries.length === 0 && (
            <div className="state-box list-state">
              <Icon name="search-x" size={16} />
              <span>No files match "{remoteSearchTerm}"</span>
            </div>
          )}

          {!remoteShown && !remoteLoading && !remoteError && filteredRemoteEntries.length > 0 && (
            <ul className="media-grid">
              {filteredRemoteEntries.map((entry) => {
                const isFolder = entry.type === 'dir'
                const info = isFolder ? null : mediaInfo(entry.name)
                const previewUrl = info?.previewable
                  ? repoPreviewUrl(repoOwner, repoName, entry.path, branch)
                  : ''
                const selected = !!selectedRemoteFiles.find(
                  (f) => f.type === 'repo' && f.path === entry.path
                )
                const tileBody = (
                  <>
                    <span className="media-thumb">
                      {isFolder ? (
                        <Icon name="folder" size={34} />
                      ) : (
                        <Thumb key={entry.path} kind={info.kind} src={previewUrl} icon={info.icon} />
                      )}
                      {info?.previewable && info.kind === 'video' && <span className="media-play" />}
                    </span>
                    <span className="media-meta">
                      <span className="media-name" title={entry.name}>{entry.name}</span>
                      <span className="file-size">
                        {isFolder ? 'Folder' : `(${(entry.size / 1024).toFixed(1)} KB)`}
                      </span>
                    </span>
                  </>
                )
                return (
                  <li key={entry.path} className={`media-tile${isFolder ? ' media-tile-folder' : ''}`}>
                    {!isFolder && (
                      <label className="media-check">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleRemoteSelect({ ...entry, type: 'repo' })}
                          disabled={remoteBusy || remoteLoading}
                          aria-label={`Select ${entry.name}`}
                        />
                      </label>
                    )}
                    {isFolder ? (
                      <button
                        className="media-open"
                        onClick={() => loadRemotePath(entry.path)}
                        disabled={remoteBusy || remoteLoading}
                        title={`Open folder ${entry.name}`}
                      >
                        {tileBody}
                      </button>
                    ) : info.previewable ? (
                      <button
                        className="media-open"
                        onClick={() => openPreviewList(remotePreviewItems, entry.path)}
                        disabled={remoteBusy || remoteLoading}
                        title={`Preview ${entry.name}`}
                      >
                        {tileBody}
                      </button>
                    ) : (
                      <div className="media-open media-open-static">{tileBody}</div>
                    )}
                    {!isFolder && (
                      <div className="media-actions">
                        <button
                          onClick={() => handleDownload(entry)}
                          disabled={remoteBusy || remoteLoading}
                        >
                          {remoteActionKey === `download:${entry.path}` ? (
                            <><span className="spinner" /> Downloading...</>
                          ) : (
                            <><Icon name="download" size={13} /> Download</>
                          )}
                        </button>
                        <button
                          className="danger-text"
                          disabled={remoteBusy || remoteLoading}
                          onClick={() =>
                            askToDelete(`Delete "${entry.name}" from this repository? This cannot be undone.`, () =>
                              deleteRepoFile(entry)
                            )
                          }
                        >
                          {remoteActionKey === `delete:${entry.path}` ? (
                            <><span className="spinner" /> Deleting...</>
                          ) : (
                            <><Icon name="trash" size={13} /> Delete</>
                          )}
                        </button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}

          {(releaseShown || releaseError || releaseAssets.length > 0) && (
            <div className="section-gap" aria-busy={releaseLoading}>
              <div className="section-head">
                <p>Release files (videos &amp; large files):</p>
                {!releaseShown && !releaseError && (
                  <button
                    onClick={() => {
                      const releaseItems = releaseAssets.map((a) => ({
                        path: a.name,
                        name: a.name,
                        type: 'release',
                        asset: a,
                      }))
                      setSelectedRemoteFiles((prev) => {
                        const repoOnly = prev.filter((f) => f.type === 'repo')
                        return [...repoOnly, ...releaseItems]
                      })
                    }}
                    disabled={remoteBusy || releaseLoading}
                  >
                    Select all releases
                  </button>
                )}
              </div>

              {releaseShown ? (
                <ul className="file-list" aria-hidden="true">
                  <Skeleton variant="row" rows={3} />
                </ul>
              ) : !releaseLoading && releaseError ? (
                <ErrorState
                  className="list-state"
                  message={releaseError}
                  onRetry={() => loadReleaseAssets()}
                />
              ) : !releaseLoading && filteredReleaseAssets.length === 0 ? (
                <div className="state-box list-state">
                  <Icon name="search-x" size={16} />
                  <span>No release files match "{remoteSearchTerm}"</span>
                </div>
              ) : (
                <ul className="media-grid">
                  {filteredReleaseAssets.map((asset) => {
                    const info = mediaInfo(asset.name)
                    const previewUrl = info.previewable
                      ? releasePreviewUrl(repoOwner, repoName, asset.id)
                      : ''
                    const selected = !!selectedRemoteFiles.find(
                      (f) => f.type === 'release' && f.path === asset.name
                    )
                    const tileBody = (
                      <>
                        <span className="media-thumb">
                          <Thumb key={asset.id} kind={info.kind} src={previewUrl} icon={info.icon} />
                          {info.previewable && info.kind === 'video' && <span className="media-play" />}
                        </span>
                        <span className="media-meta">
                          <span className="media-name" title={asset.name}>{asset.name}</span>
                          <span className="file-size">
                            ({(asset.size / 1024 / 1024).toFixed(1)} MB)
                          </span>
                        </span>
                      </>
                    )
                    return (
                      <li key={asset.id} className="media-tile">
                        <label className="media-check">
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() =>
                              toggleRemoteSelect({
                                path: asset.name,
                                name: asset.name,
                                type: 'release',
                                asset,
                              })
                            }
                            disabled={remoteBusy || releaseLoading}
                            aria-label={`Select ${asset.name}`}
                          />
                        </label>
                        {info.previewable ? (
                          <button
                            className="media-open"
                            onClick={() => openPreviewList(releasePreviewItems, asset.id)}
                            disabled={remoteBusy || releaseLoading}
                            title={`Preview ${asset.name}`}
                          >
                            {tileBody}
                          </button>
                        ) : (
                          <div className="media-open media-open-static">{tileBody}</div>
                        )}
                        <div className="media-actions">
                          <a className="button-link" href={asset.url} target="_blank" rel="noreferrer">
                            <Icon name="download" size={13} /> Download
                          </a>
                          <button
                            className="danger-text"
                            disabled={remoteBusy || releaseLoading}
                            onClick={() =>
                              askToDelete(`Delete "${asset.name}" from the release? This cannot be undone.`, () =>
                                deleteReleaseAsset(asset)
                              )
                            }
                          >
                            {remoteActionKey === `delete-release:${asset.id}` ? (
                              <><span className="spinner" /> Deleting...</>
                            ) : (
                              <><Icon name="trash" size={13} /> Delete</>
                            )}
                          </button>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )}

          {downloadStatus && (
            <p
              className={downloadStatus.ok ? 'status-success flash-success' : 'status-error flash-error'}
              role={downloadStatus.ok ? 'status' : 'alert'}
            >
              {downloadStatus.message}
            </p>
          )}
        </div>
      )}
        </main>
      </div>

      <Presence when={Boolean(preview)}>
        {preview && previewItem && (
          <div
            className="modal-overlay"
            onClick={(event) => {
              if (event.target === event.currentTarget) setPreview(null)
            }}
          >
            <div
              className="modal-box preview-box"
              ref={modalRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="preview-title"
            >
              <div className="preview-head">
                <p id="preview-title" className="preview-title">{previewItem.name}</p>
                {preview.items.length > 1 && (
                  <span className="preview-count">{preview.index + 1} / {preview.items.length}</span>
                )}
                <button onClick={() => setPreview(null)}>Close</button>
              </div>
              <div className="preview-media">
                <PreviewMedia key={previewItem.src} item={previewItem} />
                {preview.items.length > 1 && (
                  <>
                    <button
                      type="button"
                      className="preview-arrow preview-arrow-prev"
                      onClick={() => setPreview((prev) => shiftPreview(prev, -1))}
                      aria-label="Previous image or video"
                      title="Previous"
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      className="preview-arrow preview-arrow-next"
                      onClick={() => setPreview((prev) => shiftPreview(prev, 1))}
                      aria-label="Next image or video"
                      title="Next"
                    >
                      →
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </Presence>

      <Presence when={Boolean(confirmDialog)}>
        {confirmDialog && (
          <div className="modal-overlay">
            <div
              className="modal-box"
              ref={modalRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="confirm-message"
            >
              <p id="confirm-message" className="modal-message"><Icon name="circle-alert" size={16} /> {confirmDialog.message}</p>
              <div style={{ marginTop: '12px', display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                <button onClick={() => setConfirmDialog(null)}>Cancel</button>
                <button
                  className="danger-solid"
                  onClick={() => {
                    confirmDialog.onConfirm()
                    setConfirmDialog(null)
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        )}
      </Presence>

      <Presence when={Boolean(toast)}>
        {toast && (
          <div key={toast.id} className={`toast ${toast.type === 'error' ? 'toast-error' : 'toast-success'}`} role="status">
            <Icon name={toast.type === 'error' ? 'circle-alert' : 'circle-check'} size={15} />
            {toast.message}
          </div>
        )}
      </Presence>

    </div>
  )
}

export default App