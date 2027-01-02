# Watch Folder (Zotero plugin)

GitHub `main` is the source of truth for the code and the latest version.

- Run `git pull` before editing. The release workflow also commits to `main`, so local copies fall behind.
- Edit only `src/`. Never edit an `.xpi` or the copy installed in the Zotero profile.
- Commit and push finished changes to `main`; do not leave them only on this machine.
- To release, raise `version` in `src/manifest.json` and push. Pushes without a new version are not released.
- Do not edit `updates.json` or create releases by hand; `.github/workflows/release.yml` does both.
- Do not move or rename `updates.json`: installed copies check its address on `main`.
- `python build.py` makes a test package in `dist/` (not committed).
