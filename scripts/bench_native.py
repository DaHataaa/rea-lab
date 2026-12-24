#!/usr/bin/env python3
"""Benchmark: Python reference BFS vs native C/assembly core.

Builds a reversible token-walk network on 4 species with `total` molecules
(state space C(total+3, 3)), runs both engines and checks they agree exactly.
Requires native/rea_core.dll (run scripts/build_native.py first).
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from rea_lang import native  # noqa: E402
from rea_lang.analysis import bfs, bfs_python  # noqa: E402
from rea_lang.ast import Network, Reaction  # noqa: E402


def walk_net(total: int) -> Network:
    n = 4
    species = ["A", "B", "C", "D"]
    reactions = []
    for i in range(n):
        for j in range(n):
            if i != j:
                a = [0] * n
                b = [0] * n
                a[i] = 1
                b[j] = 1
                reactions.append(Reaction(f"m{i}{j}", tuple(a), tuple(b)))
    init = [total, 0, 0, 0]
    return Network("Walk", species, init, reactions, [])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--total", type=int, default=100)
    args = ap.parse_args()

    if not native.available():
        print("Native core is not available; build it with scripts/build_native.py.", file=sys.stderr)
        return 1
    net = walk_net(args.total)
    cap = 10_000_000

    t0 = time.perf_counter()
    py = bfs_python(net, cap=cap)
    t_py = time.perf_counter() - t0

    t0 = time.perf_counter()
    nat = bfs(net, cap=cap)
    t_nat = time.perf_counter() - t0

    same = (
        py.states == nat.states
        and py.exhausted == nat.exhausted
        and py.found == nat.found
        and py.parent == nat.parent
    )
    print(f"native core: {native.info()}")
    print(f"network: 4-species token walk, total={args.total}")
    print(f"reachable states: {len(py.states)} (exhausted={py.exhausted})")
    print(f"python BFS: {t_py:.3f} s")
    print(f"native BFS: {t_nat:.3f} s (includes Python ctypes conversion)")
    print(f"speedup: {t_py / t_nat:.1f}x")
    print(f"results identical: {same}")
    return 0 if same and py.exhausted else 1


if __name__ == "__main__":
    raise SystemExit(main())
