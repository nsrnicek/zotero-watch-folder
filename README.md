# Watch Folder for Zotero

Watches a folder for new PDFs, imports them into a chosen Zotero collection, retrieves
their metadata, and moves the originals into an `imported` subfolder.

**Install:** download the `.xpi` from the
[latest release](https://github.com/nsrnicek/zotero-watch-folder/releases/latest), then in
Zotero choose Tools → Plugins → gear icon → Install Plugin From File. Later versions are
picked up by Zotero's plugin updates.

## Making changes

This repository's `main` branch is the source of truth. The plugin's code is in `src/`.

1. `git pull` before editing.
2. Edit `src/`. Run `python build.py` for a test package in `dist/`.
3. To release, raise `version` in `src/manifest.json`.
4. Commit and push to `main`.

When the version is new, GitHub Actions builds the package, publishes the release and
updates `updates.json`. Pushes without a new version are saved but not released.
