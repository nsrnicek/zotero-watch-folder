"""Build the plugin, or write updates.json for a built package.

python build.py               build dist/watch-folder-<version>.xpi from src/
python build.py updates XPI   point updates.json at the GitHub release of XPI
"""
import hashlib
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
RELEASES = "https://github.com/nsrnicek/zotero-watch-folder/releases/download"


def build():
    version = json.loads((SRC / "manifest.json").read_text("utf-8"))["version"]
    out = ROOT / "dist" / f"watch-folder-{version}.xpi"
    out.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for path in sorted(p for p in SRC.rglob("*") if p.is_file()):
            # Fixed timestamp, so the same source always gives the same package
            info = zipfile.ZipInfo(path.relative_to(SRC).as_posix(), (2020, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, path.read_bytes())
    print(out.relative_to(ROOT).as_posix())


def updates(xpi):
    # Read the manifest from the package itself: it is what users will install
    with zipfile.ZipFile(xpi) as z:
        manifest = json.loads(z.read("manifest.json"))
    zotero = manifest["applications"]["zotero"]
    version = manifest["version"]
    entry = {
        "version": version,
        "update_link": f"{RELEASES}/v{version}/watch-folder-{version}.xpi",
        "update_hash": "sha256:" + hashlib.sha256(Path(xpi).read_bytes()).hexdigest(),
        "applications": {"zotero": {
            "strict_min_version": zotero["strict_min_version"],
            "strict_max_version": zotero["strict_max_version"],
        }},
    }
    data = {"addons": {zotero["id"]: {"updates": [entry]}}}
    (ROOT / "updates.json").write_text(
        json.dumps(data, indent="\t") + "\n", "utf-8", newline="\n")


if __name__ == "__main__":
    if sys.argv[1:2] == ["updates"]:
        updates(sys.argv[2])
    else:
        build()
