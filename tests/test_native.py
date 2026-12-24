"""Cross-validation of the native C/assembly core against the Python reference."""

from __future__ import annotations

import random
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from rea_lang import native  # noqa: E402
from rea_lang.analysis import bfs, bfs_python, fire, trace_to  # noqa: E402
from rea_lang.ast import Network, Reaction  # noqa: E402
from rea_lang.parser import parse_file  # noqa: E402


def _apply_trace(net: Network, trace: list[int]):
    x = tuple(net.init)
    for r in trace:
        rxn = net.reactions[r]
        if not all(a <= b for a, b in zip(rxn.react, x)):
            return None
        x = fire(net, r, x)
    return x


def _random_net(rng: random.Random, idx: int) -> Network:
    n = rng.randint(1, 4)
    m = rng.randint(1, 4)
    species = [f"S{i}" for i in range(n)]
    init = [rng.randint(0, 3) for _ in range(n)]
    reactions = []
    for r in range(m):
        while True:
            react = tuple(rng.randint(0, 2) for _ in range(n))
            prod = tuple(rng.randint(0, 2) for _ in range(n))
            if any(react) or any(prod):
                break
        limits = ()
        if rng.random() < 0.35:
            limits = tuple(rng.choice([0, 0, 1, 2]) for _ in range(n))
        reactions.append(Reaction(f"r{r}", react, prod, limits=limits))
    return Network(f"Rand{idx}", species, init, reactions, [])


@unittest.skipUnless(native.available() and native.core_selftest(), "native core unavailable")
class NativeCoreTests(unittest.TestCase):
    def assert_same_bfs(self, net: Network, stop_at=None, cap: int = 200) -> None:
        py = bfs_python(net, stop_at=stop_at, cap=cap)
        nat = bfs(net, stop_at=stop_at, cap=cap)
        self.assertEqual(nat.states, py.states)
        self.assertEqual(nat.parent, py.parent)
        self.assertEqual(nat.exhausted, py.exhausted)
        self.assertEqual(nat.found, py.found)
        # native run_trace agrees with Python trace execution
        guarded = any(r.guards for r in net.reactions)
        if nat.found and stop_at is not None:
            tr = trace_to(nat, stop_at)
            self.assertEqual(_apply_trace(net, tr), stop_at)
            if guarded:
                self.assertIsNone(native.run_trace(net, tr))  # native core falls back
            else:
                self.assertEqual(native.run_trace(net, tr), stop_at)
        if nat.exhausted and len(nat.states) <= 300:
            if guarded:
                self.assertIsNone(native.check_closed(net, nat.states))
            else:
                self.assertTrue(native.check_closed(net, nat.states))

    def test_examples_match_python(self) -> None:
        for f in sorted((ROOT / "examples").glob("*.rea")):
            net = parse_file(str(f))
            with self.subTest(file=f.name):
                self.assert_same_bfs(net, cap=5000)
                for target in list(bfs_python(net, cap=5000).states)[:8]:
                    self.assert_same_bfs(net, stop_at=target, cap=5000)
                self.assert_same_bfs(net, stop_at=tuple(v + 1 for v in net.init), cap=5000)

    def test_random_nets_match_python(self) -> None:
        rng = random.Random(20261224)
        for i in range(120):
            net = _random_net(rng, i)
            with self.subTest(net=i):
                for cap in (1, 5, 25, 200):
                    self.assert_same_bfs(net, cap=cap)
                py = bfs_python(net, cap=25)
                if py.found or py.states:
                    target = py.states[-1]
                    self.assert_same_bfs(net, stop_at=target, cap=25)

    def test_closed_set_checker(self) -> None:
        net = Network("T", ["A", "B"], [1, 0], [Reaction("r", (1, 0), (0, 1))], [])
        self.assertTrue(native.check_closed(net, [(1, 0), (0, 1)]))
        self.assertFalse(native.check_closed(net, [(1, 0)]))
        self.assertTrue(native.check_closed(net, []))  # vacuously closed

    def test_blocked_reactions_match_python(self) -> None:
        net = Network(
            "Inhibit",
            ["A", "B", "I"],
            [2, 0, 0],
            [
                Reaction("go", (1, 0, 0), (0, 1, 0), limits=(0, 0, 1)),
                Reaction("makeI", (1, 0, 0), (0, 0, 1)),
            ],
            [],
        )
        self.assert_same_bfs(net, cap=100)
        for target in [(0, 2, 0), (0, 1, 1), (0, 0, 2), (2, 0, 0)]:
            self.assert_same_bfs(net, stop_at=target, cap=100)
        self.assertEqual(len(bfs_python(net, cap=100).states), 6)
        self.assertEqual(native.run_trace(net, [0, 1]), (0, 1, 1))
        self.assertIsNone(native.run_trace(net, [1, 0]))  # go is blocked after makeI
        self.assertTrue(native.check_closed(net, bfs_python(net, cap=100).states))
        self.assertFalse(native.check_closed(net, [(2, 0, 0), (1, 1, 0)]))
        # numeric threshold: reaction blocked when B >= 2
        thr = Network(
            "Threshold",
            ["A", "B"],
            [3, 0],
            [Reaction("r", (1, 0), (0, 1), limits=(0, 2))],
            [],
        )
        self.assert_same_bfs(thr, cap=50)
        self.assertEqual(len(bfs_python(thr, cap=50).states), 3)
        self.assertEqual(native.run_trace(thr, [0, 0]), (1, 2))
        self.assertIsNone(native.run_trace(thr, [0, 0, 0]))

    def test_trace_with_disabled_reaction(self) -> None:
        net = Network(
            "T",
            ["A", "B"],
            [1, 0],
            [Reaction("r", (1, 0), (0, 1)), Reaction("s", (1, 0), (0, 2))],
            [],
        )
        self.assertEqual(native.run_trace(net, [0]), (0, 1))
        self.assertIsNone(native.run_trace(net, [0, 1]))  # second reaction disabled
        self.assertIsNone(native.run_trace(net, [1, 1]))
        self.assertEqual(native.run_trace(net, [1]), (0, 2))

    def test_native_used_by_default(self) -> None:
        # `bfs` returns native result when available; compare on a non-trivial net
        net = parse_file(str(ROOT / "examples" / "approximate_majority.rea"))
        res = bfs(net)
        self.assertEqual(len(res.states), 21)
        self.assertTrue(res.exhausted)


if __name__ == "__main__":
    unittest.main()
