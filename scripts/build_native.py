#!/usr/bin/env python3
"""Build native/rea_core.dll from rea_core.c + rea_kernel.S (GAS assembly).

Usage:
    python scripts/build_native.py [--gcc PATH\\gcc.exe]

GCC is searched in PATH, REA_GCC, and common MinGW/w64devkit locations.
The resulting DLL is optional for correctness: Rea falls back to pure Python
if it is missing, and every certificate is still verified by Lean.
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NATIVE = ROOT / "native"


def find_gcc(explicit: str | None) -> str | None:
    if explicit:
        return explicit if Path(explicit).exists() else shutil.which(explicit)
    env = os.environ.get("REA_GCC")
    if env and Path(env).exists():
        return env
    exe = shutil.which("gcc")
    if exe:
        return exe
    candidates = [
        Path(r"C:\msys64\mingw64\bin\gcc.exe"),
        Path(r"C:\msys64\ucrt64\bin\gcc.exe"),
        Path(r"C:\mingw64\bin\gcc.exe"),
        Path(r"C:\TDM-GCC-64\bin\gcc.exe"),
    ]
    tmp = Path(os.environ.get("TEMP", "")) / "opencode" / "w64devkit" / "w64devkit" / "bin" / "gcc.exe"
    candidates.append(tmp)
    for c in candidates:
        if c.exists():
            return str(c)
    return None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--gcc", default=None)
    ap.add_argument("--debug", action="store_true", help="build with -O0 -g")
    args = ap.parse_args()

    gcc = find_gcc(args.gcc)
    if gcc is None:
        print(
            "GCC не найден. Установите w64devkit/MinGW (или передайте --gcc путь\\к\\gcc.exe).",
            file=sys.stderr,
        )
        return 127

    out = NATIVE / "rea_core.dll"
    src_c = NATIVE / "rea_core.c"
    src_asm = NATIVE / "rea_kernel.S"
    opt = ["-O0", "-g"] if args.debug else ["-O3", "-fno-ident"]
    cmd = [
        gcc,
        *opt,
        "-std=c99",
        "-Wall",
        "-Wextra",
        "-shared",
        "-o",
        str(out),
        str(src_c),
        str(src_asm),
    ]
    print(" ".join(cmd))
    env = os.environ.copy()
    env["PATH"] = str(Path(gcc).parent) + os.pathsep + env.get("PATH", "")
    proc = subprocess.run(cmd, cwd=str(ROOT), env=env, text=True, capture_output=True)
    if proc.stdout:
        print(proc.stdout.rstrip())
    if proc.stderr:
        print(proc.stderr.rstrip(), file=sys.stderr)
    if proc.returncode != 0:
        return proc.returncode
    print(f"OK: {out} ({out.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
