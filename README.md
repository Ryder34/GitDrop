# GitDrop

GitDrop is a locally run web application that turns a GitHub repository into personal file storage. It offloads files from your local disk directly to GitHub without cloning repositories, keeping local storage usage close to zero.

## What it does

**Uploading** — Select or create a repository and destination folder, then upload individual files or entire folders recursively while preserving their structure. Smaller files are committed directly, while large files and videos are uploaded as release assets. Conflicts are detected beforehand, with options to overwrite, keep both, or skip. Unchanged files are skipped automatically, and upload progress is shown in real time. Files can also be dragged and dropped onto the upload card; they are added to the upload queue.

**Browsing and retrieval** — Browse repository contents and release assets with search, bulk download, and bulk delete with confirmation.

**Branches** — Browse existing branches or upload to them, and create new branches directly from the interface.

**Account** — Click the connected account pill in the header to switch to another GitHub account with a new personal access token.

## Using GitDrop

Connect a personal access token with the `repo` scope, pick a repository and branch, then upload files (or drag them onto the card) or open **Browse remote** to manage what is stored.

## Who this is for

GitDrop is intended for individual developers and students who want a simple, self-hosted way to store personal files and media on GitHub without a third-party sync service. Familiarity with GitHub and personal access tokens is assumed. It is not a replacement for proper backups of irreplaceable data.

## Reporting issues

Please open an issue with what you tried, what you expected, and what happened. Screenshots or browser/server error messages are helpful.

## License and usage

For personal and educational use only, provided as-is without warranty. Redistribution, modification, or commercial use beyond personal, non-commercial purposes requires permission.

Copyright © 2026 me. All rights reserved.

---

## Project structure

```
gitdrop/
├── backend/   Express API for GitHub auth, planning, uploads, releases, browsing and local files
└── frontend/  React + Vite interface
```

## Setup

### Requirements

- Node.js 20 or later
- A GitHub personal access token (classic), with the `repo` scope

### 1. Clone or download the project

```bash
git clone https://github.com/Ryder34/GitDrop.git
cd gitdrop
```

### 2. Install dependencies

From the project root:

```bash
npm run setup
```

### 3. Run the app

```bash
npm run dev
```

This starts the backend at `http://127.0.0.1:7317` and the frontend at `http://localhost:5173`. You can also run them separately with `npm run dev` inside `backend/` and `frontend/`.

### 4. Connect a GitHub account

On first load, generate a personal access token from GitHub under **Settings → Developer settings → Personal access tokens → Tokens (classic)**, with the `repo` scope checked. Paste this token into the connect screen to begin using the application.

The token is stored locally in a configuration file outside the project directory and is never sent anywhere other than directly to GitHub's API.

## Windows setup

This code base was written for Linux-based systems, but no code changes are required on other platforms — paths are handled with Node's cross-platform path module throughout. Use PowerShell or Command Prompt in place of bash for the setup commands above.