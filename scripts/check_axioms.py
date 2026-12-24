#!/usr/bin/env python3
"""Check with the Lean kernel that every generated theorem is axiom-clean.

Runs `lake env lean` on a file containing `#print axioms` for every theorem in
`Rea/Generated/*.lean` and reports the axiom sets.  A proof using `sorry` would
show `sorryAx` here and make the script fail.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GENERATED = ROOT / "Rea" / "Generated"


def find_lake() -> str | None:
    exe = shutil.which("lake")
    if exe:
        return exe
    homes = []
    env_home = os.environ.get("ELAN_HOME")
    if env_home:
        homes.append(Path(env_home))
    homes.append(Path.home() / ".elan")
    for home in homes:
        for cand in (home / "bin" / "lake.exe", home / "bin" / "lake"):
            if cand.exists():
                return str(cand)
    return None


def main() -> int:
    names: list[str] = []
    for f in sorted(GENERATED.glob("*.lean")):
        if f.name == "All.lean":
            continue
        text = f.read_text(encoding="utf-8")
        for m in re.finditer(r"^theorem\s+([A-Za-z_][A-Za-z0-9_]*)", text, re.M):
            names.append(f"Rea.Generated.{f.stem}.{m.group(1)}")
    if not names:
        print("В Rea/Generated нет теорем. Сначала выполните: python -m rea_lang build examples/*.rea")
        return 1

    lake = find_lake()
    if lake is None:
        print("lake не найден; установите elan и Lean 4.", file=sys.stderr)
        return 127
    env = os.environ.copy()
    lake_dir = Path(lake).parent
    env["PATH"] = str(lake_dir) + os.pathsep + env.get("PATH", "")
    if not env.get("ELAN_HOME") and (lake_dir.parent / "toolchains").exists():
        env["ELAN_HOME"] = str(lake_dir.parent)

    lines = ["import Rea", ""] + [f"#print axioms {n}" for n in names]
    with tempfile.NamedTemporaryFile("w", suffix=".lean", delete=False, encoding="utf-8") as tf:
        tf.write("\n".join(lines) + "\n")
        tmp_path = tf.name
    try:
        proc = subprocess.run(
            [lake, "env", "lean", tmp_path],
            cwd=str(ROOT),
            env=env,
            text=True,
            capture_output=True,
            encoding="utf-8",
            errors="replace",
        )
    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass

    out = (proc.stdout or "") + (proc.stderr or "")
    bad = [ln for ln in out.splitlines() if "sorryAx" in ln or "error" in ln.lower()]
    sets = set(re.findall(r"depends on axioms: \[([^\]]*)\]", out))
    checked = len(re.findall(r"depends on axioms:", out))
    print(f"Проверено теорем: {checked} из {len(names)}")
    for s in sorted(sets):
        print(f"  набор аксиом: [{s}]")
    if bad or proc.returncode != 0 or checked != len(names):
        print("\nПРОБЛЕМА: найдены sorryAx/ошибки или не все теоремы проверены:")
        print(out)
        return 1
    print("OK: ни одна теорема не зависит от sorryAx.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
