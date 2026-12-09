#!/usr/bin/env python3
"""
Generator Patch Ringan Linux cPanel (POSIX Forward-Slash + Unix Mode 0644)
Contoh pakai:
  python scripts/build_cpanel_patch.py v2.4 app/Http/Controllers/OpsHubController.php public/assets/app.js
Atau otomatis dari file yang berubah di Git:
  python scripts/build_cpanel_patch.py v2.4 --git
"""

import sys
import time
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RELEASES = ROOT / "releases"


def get_git_changed_files() -> list[str]:
    out = subprocess.check_output(["git", "status", "--porcelain", "-uall"], cwd=str(ROOT), text=True)
    files = []
    for line in out.splitlines():
        if not line.strip():
            continue
        rel = line[3:].strip().strip('"').replace("\\", "/")
        if (ROOT / rel).is_file() and not rel.startswith((".runtime/", "releases/", "storage/")):
            files.append(rel)
    return files


def main() -> None:
    if len(sys.argv) < 3:
        print("Gunakan: python scripts/build_cpanel_patch.py <versi> [--git | file1 file2 ...]")
        sys.exit(1)

    version = sys.argv[1]
    targets = get_git_changed_files() if sys.argv[2] == "--git" else sys.argv[2:]
    if not targets:
        print("Tidak ada file yang dipilih untuk dikemas.")
        sys.exit(1)

    RELEASES.mkdir(parents=True, exist_ok=True)
    out_zip = RELEASES / f"opshub-patch-{version}.zip"
    now_tuple = time.localtime()[:6]

    with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for rel in targets:
            rel_posix = rel.replace("\\", "/")
            fp = ROOT / rel_posix
            if not fp.is_file():
                raise FileNotFoundError(f"File tidak ditemukan: {fp}")
            zi = zipfile.ZipInfo(filename=rel_posix, date_time=now_tuple)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.create_system = 3
            zi.external_attr = (0o100644 << 16)
            zf.writestr(zi, fp.read_bytes())
            print(f"  + {rel_posix}")

    print(f"\nSUKSES: {out_zip} ({out_zip.stat().st_size / 1024:.1f} KB, Unix mode 0644)")


if __name__ == "__main__":
    main()
