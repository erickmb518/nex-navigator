#!/usr/bin/env bash
# scripts/empacotar.sh - Zip with only what the extension uses (manifest, src, icons, avisos), in dist/.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 - <<'PY'
import json, zipfile
from pathlib import Path
version = json.load(open("manifest.json"))["version"]
out = Path("dist") / f"nex-navigator-{version}.zip"
out.parent.mkdir(exist_ok=True)
files = [Path("manifest.json"), Path("NOTICE.md"), Path("README.md")]
files += sorted(p for d in ("src", "icons") for p in Path(d).rglob("*") if p.is_file())
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for f in files:
        z.write(f)
print(out)
PY
