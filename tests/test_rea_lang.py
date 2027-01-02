"""Unit tests for the untrusted Python side of Rea.

Run from rea-lab/:
    python -m unittest discover -s tests -v
"""

from __future__ import annotations

import os
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from rea_lang.analysis import (  # noqa: E402
    bfs,
    deadlocks,
    discover_rankings,
    discover_siphons,
    is_ranking,
    is_siphon,
    is_trap,
    nullspace_invariants,
    simulate,
)
from rea_lang.errors import ReaError  # noqa: E402
from rea_lang.lean_emit import emit_lean  # noqa: E402
from rea_lang.parser import parse_file, parse_text  # noqa: E402


AUTOCAT = """
network Autocat
species A, B, C
init A = 2, B = 0, C = 0
reaction r1: 2 A -> A + B
reaction r2: B -> C
check invariant total: A + B + C = 2
check ranking progress: 2 A + B
check reachable product: 1, 0, 1
check unreachable too_much: 0, 0, 3
check unique-deadlock finish: 1, 0, 1
"""


class ParserTests(unittest.TestCase):
    def test_basic_parse(self) -> None:
        net = parse_text(AUTOCAT, path="autocat.rea")
        self.assertEqual(net.name, "Autocat")
        self.assertEqual(net.species, ["A", "B", "C"])
        self.assertEqual(net.init, [2, 0, 0])
        self.assertEqual(net.m, 2)
        self.assertEqual(net.reactions[0].react, (2, 0, 0))
        self.assertEqual(net.reactions[0].prod, (1, 1, 0))
        self.assertEqual([c.kind for c in net.claims],
                         ["invariant", "ranking", "reachable", "unreachable", "unique-deadlock"])
        self.assertEqual(net.claims[0].payload, {"weights": (1, 1, 1), "const": 2})

    def test_auto_names_and_zero_sides(self) -> None:
        net = parse_text(
            """
            network T
            species A, B
            init A = 1
            reaction A -> 0
            reaction make: 0 -> B
            check unreachable: 0, 0
            """
        )
        self.assertEqual([r.name for r in net.reactions], ["r1", "make"])
        self.assertEqual(net.claims[0].name, "c1")

    def test_comments_and_blank_lines(self) -> None:
        net = parse_text(
            """
            # header comment
            network T   # inline comment

            species A, B
            init A = 3
            reaction r: A -> 2 B   # comment
            """
        )
        self.assertEqual(net.init, [3, 0])
        self.assertEqual(net.reactions[0].prod, (0, 2))

    def test_readability_syntax(self) -> None:
        net = parse_text(
            """
            // line comment
            network Readable
            species A B C   /* whitespace-separated species */
            init A = 2, B = 0, C = 0
            reaction r1 [rate = 0.5]: A → B
            reaction r2: B → C when A + B ≤ 2
            check always safe: ¬ (C ≥ 1) ∨ A ≤ 2
            check reachable: 0, 0, 2
            /* block comment
               spanning lines */
            check invariant total: A + B + C = 2
            """
        )
        self.assertEqual(net.species, ["A", "B", "C"])
        self.assertEqual(net.reactions[0].prod, (0, 1, 0))
        self.assertAlmostEqual(net.reactions[0].rate, 0.5)
        self.assertEqual(len(net.reactions[1].guards), 1)
        self.assertEqual([c.kind for c in net.claims], ["always", "reachable", "invariant"])
        with self.assertRaises(ReaError) as ctx:
            parse_text("network T\nspecies A\nreaction A -> A\n/* never closed\n")
        self.assertIn("незакрытый", ctx.exception.message)

    def test_compact_programming_syntax(self) -> None:
        """Compact Rea syntax: model/braces/semicolons, shorthand reactions, @rate, top-level claims."""
        net = parse_text(
            """
            // one compact block, no repeated `reaction`/`check` keywords
            model Switch {
              species A, B,;
              init: A = 1;
              toB: A -> B @ 0.5;
              toA: B -> A @ 0.5;
              invariant total: A + B = 1;
              always safe: A + B <= 1 && !(A > 1);
              deadlock-free;
              reachable other: B = 1;
              unreachable both: A = 1, B = 1;
              explore states;
            }
            """
        )
        self.assertEqual(net.name, "Switch")
        self.assertEqual(net.species, ["A", "B"])
        self.assertEqual(net.init, [1, 0])
        self.assertEqual([r.name for r in net.reactions], ["toB", "toA"])
        self.assertAlmostEqual(net.reactions[0].rate, 0.5)
        self.assertEqual(
            [c.kind for c in net.claims],
            ["invariant", "always", "deadlock-free", "reachable", "unreachable", "explore"],
        )
        self.assertEqual(net.claims[3].payload, {"target": (0, 1)})
        self.assertEqual(net.claims[4].payload, {"target": (1, 1)})

        # Entire model on one line, including `model`, braces and `;`.
        one_line = parse_text(
            "model One { species A, B; init A = 1; r: A -> B @ 2; "
            "s: B -> A @ 2; invariant total: A + B = 1; reachable other: B = 1; deadlock-free; }"
        )
        self.assertEqual(one_line.name, "One")
        self.assertEqual([r.name for r in one_line.reactions], ["r", "s"])
        self.assertEqual([r.rate for r in one_line.reactions], [2.0, 2.0])

    def test_compact_syntax_matches_classic_ast(self) -> None:
        classic = parse_text(
            """
            network Switch
            species A, B
            init A = 1, B = 0
            reaction toB [rate = 0.5]: A -> B
            reaction toA [rate = 0.5]: B -> A
            check invariant total: A + B = 1
            check always safe: A + B <= 1 and not (A > 1)
            check deadlock-free
            check reachable other: 0, 1
            check unreachable both: 1, 1
            check explore states
            """
        )
        compact = parse_text(
            """
            model Switch {
              species A, B;
              init A = 1;
              toB: A -> B @ 0.5;
              toA: B -> A @ 0.5;
              invariant total: A + B = 1;
              always safe: A + B <= 1 && !(A > 1);
              deadlock-free;
              reachable other: B = 1;
              unreachable both: A = 1, B = 1;
              explore states;
            }
            """
        )
        self.assertEqual(compact.name, classic.name)
        self.assertEqual(compact.species, classic.species)
        self.assertEqual(compact.init, classic.init)
        self.assertEqual(compact.extra_inits, classic.extra_inits)
        self.assertEqual(
            [(r.name, r.react, r.prod, r.limits, r.guards, r.rate) for r in compact.reactions],
            [(r.name, r.react, r.prod, r.limits, r.guards, r.rate) for r in classic.reactions],
        )
        self.assertEqual(
            [(c.kind, c.name, c.payload) for c in compact.claims],
            [(c.kind, c.name, c.payload) for c in classic.claims],
        )
        self.assertIn("Switch", emit_lean(compact).code)

    def test_line_continuation_and_programmer_boolean_ops(self) -> None:
        net = parse_text(
            """
            model Lines {
              species A, B;
              init A = 2;
              grow: A -> 2 B \\
                 when A + B <= 3;
              always bound: A + B <= 4 \\
                 && A >= 0;
              always not_over: !(B > 4) || A = 0;
              explore states;
            }
            """
        )
        self.assertEqual(net.reactions[0].name, "grow")
        self.assertEqual(len(net.reactions[0].guards), 1)
        self.assertEqual([c.name for c in net.claims], ["bound", "not_over", "states"])

    def test_scenario_sweep_step_and_trailing_commas(self) -> None:
        net = parse_text(
            """
            model Sweep {
              species A, B;
              scenario low: A = k, B = 0, for k in 1..5 step 2;
              init: A = 0, B = 0,;
              r: A -> B;
              always safe: A + B <= 5;
              explore states;
            }
            """
        )
        self.assertEqual(net.init, [1, 0])
        self.assertEqual(net.extra_inits, [[3, 0], [5, 0], [0, 0]])

        # Scenario without an explicit name and optional colon after init.
        named = parse_text(
            """
            model Named {
              species A, B;
              scenario high: A = 2, B = 1;
              init: A = 1;
              r: A -> B;
              explore states;
            }
            """
        )
        self.assertEqual(named.init, [2, 1])
        self.assertEqual(named.extra_inits, [[1, 0]])

        unnamed = parse_text(
            "model Unnamed { species A, B; scenario: A = 1; r: A -> B; explore states; }"
        )
        self.assertEqual(unnamed.init, [1, 0])

    def test_named_states_and_converge_disambiguation(self) -> None:
        net = parse_text(
            AUTOCAT
            + """
            check reachable product_named: A = 1, B = 0, C = 1;
            check unreachable too_much_named: C = 3;
            check unique-deadlock finish_named: A = 1, C = 1;
            check converge named_target: auto -> A = 1, C = 1;
            check converge formula_target: auto -> A = 1;
            """
        )
        by_name = {c.name: c for c in net.claims}
        self.assertEqual(by_name["product_named"].payload, {"target": (1, 0, 1)})
        self.assertEqual(by_name["too_much_named"].payload, {"target": (0, 0, 3)})
        self.assertEqual(by_name["finish_named"].payload, {"target": (1, 0, 1)})
        self.assertEqual(by_name["named_target"].payload["target"], (1, 0, 1))
        # A single bare `A = 1` in converge stays a formula target, not a state.
        self.assertIn("formula", by_name["formula_target"].payload)

        pair = parse_text(
            """
            model Pair {
              species A, B;
              init A = 1;
              r: A -> B;
              check converge paren_target: auto -> (B = 1);
            }
            """
        )
        # Explicit parentheses force a single assignment to be a named state.
        self.assertEqual(pair.claims[0].payload["target"], (0, 1))

    def test_compact_syntax_errors_are_clear(self) -> None:
        with self.assertRaises(ReaError) as ctx:
            parse_text("model T { species A; init A = 1; r: A -> A @ 0; }")
        self.assertIn("rate", ctx.exception.message)
        with self.assertRaises(ReaError) as ctx:
            parse_text("model T { species A; init A = 1; r [rate = 2]: A -> A @ 2; }")
        self.assertIn("дважды", ctx.exception.message)
        with self.assertRaises(ReaError) as ctx:
            parse_text(
                "model T { species A; init A = 1; r: A -> A; reachable bad: B = 1; }"
            )
        self.assertIn("не объявлен", ctx.exception.message)
        with self.assertRaises(ReaError):
            parse_text("model T { species A; scenario: ; }")

    def test_errors(self) -> None:
        cases = {
            "no network": "species A\nreaction A -> A\n",
            "unknown species": "network T\nspecies A\nreaction A -> B\n",
            "bad arrow": "network T\nspecies A\nreaction A => A\n",
            "zero reaction": "network T\nspecies A\nreaction 0 -> 0\n",
            "dup reaction": "network T\nspecies A\nreaction r: A -> A\nreaction r: A -> A\n",
            "bad invariant": "network T\nspecies A, B\ninit A = 1\nreaction A -> 2 A\ncheck invariant: A = 1\n",
            "invariant wrong init value": "network T\nspecies A, B\ninit A = 1\nreaction A -> B\ncheck invariant: A + B = 2\n",
            "siphon not empty": "network T\nspecies A, B\ninit A = 1\nreaction A -> B\nreaction B -> A\ncheck siphon: A\n",
            "not a siphon": "network T\nspecies A, B\ninit A = 1\nreaction A -> B\ncheck siphon: B\n",
            "not a trap": "network T\nspecies A, B\ninit A = 1\nreaction A -> B\ncheck trap: A\n",
            "not a ranking": "network T\nspecies A, B\ninit A = 1\nreaction A -> B\nreaction B -> A\ncheck ranking: A + B\n",
            "negative ranking": "network T\nspecies A, B\ninit A = 1\nreaction A -> B\ncheck ranking: A - B\n",
            "bad state length": "network T\nspecies A, B\ninit A = 1\nreaction A -> B\ncheck reachable: 1, 0, 0\n",
            "unknown check": "network T\nspecies A\ninit A = 1\nreaction A -> A\ncheck nonsense: A\n",
            "empty payload": "network T\nspecies A\ninit A = 1\nreaction A -> A\ncheck invariant:\n",
            "payload on explore": "network T\nspecies A\ninit A = 1\nreaction A -> A\ncheck explore: A\n",
            "bad always operator": "network T\nspecies A\ninit A = 1\nreaction A -> A\ncheck always: A + A\n",
            "bound not invariant": "network T\nspecies A, B\ninit A = 1\nreaction A -> 2 B\ncheck bound: A + B\n",
            "negative bound": "network T\nspecies A, B\ninit A = 1\nreaction A -> B\ncheck bound: A - B\n",
            "bad converge syntax": "network T\nspecies A, B\ninit A = 1\nreaction A -> B\ncheck converge: A + B\n",
            "converge not ranking": "network T\nspecies A, B\ninit A = 1\nreaction A -> B\nreaction B -> A\ncheck converge: A + B -> 1, 0\n",
            "reserved species": "network T\nspecies A, or\ninit A = 1\nreaction A -> A\n",
            "empty unless": "network T\nspecies A, B\ninit A = 1\nreaction A -> B unless\n",
            "double unless": "network T\nspecies A, B, C\ninit A = 1\nreaction A -> B unless B unless C\n",
            "bad formula": "network T\nspecies A\ninit A = 1\nreaction A -> A\ncheck always: A + 1\n",
            "unbalanced formula": "network T\nspecies A\ninit A = 1\nreaction A -> A\ncheck always: (A = 1\n",
            "zero threshold": "network T\nspecies A, C\ninit A = 1\nreaction A -> A unless C >= 0\n",
            "bad unless condition": "network T\nspecies A, C\ninit A = 1\nreaction A -> A unless C = 2\n",
            "bad inevitable syntax": "network T\nspecies A, B\ninit A = 1\nreaction A -> B\ncheck inevitable: A = 1\n",
            "unknown reaction": "network T\nspecies A, B\ninit A = 1\nreaction r1: A -> B\ncheck can-fire: r2\n",
            "bad reaction name": "network T\nspecies A, B\ninit A = 1\nreaction r1: A -> B\ncheck dead-reaction: 123\n",
            "bad leads-to syntax": "network T\nspecies A, B\ninit A = 1\nreaction A -> B\ncheck leads-to: A = 1\n",
            "bad when": "network T\nspecies A, B\ninit A = 1\nreaction A -> B when A + B\n",
            "when neq": "network T\nspecies A, B\ninit A = 1\nreaction A -> B when A != B\n",
            "double when": "network T\nspecies A, B\ninit A = 1\nreaction A -> B when A <= 1 when B <= 1\n",
            "empty when": "network T\nspecies A, B\ninit A = 1\nreaction A -> B when\n",
        }
        for label, text in cases.items():
            with self.subTest(label=label):
                with self.assertRaises(ReaError):
                    parse_text(text)

    def test_new_claim_kinds(self) -> None:
        net = parse_text(
            """
            network New
            species A, B, C
            init A = 1, B = 0, C = 0
            reaction r1: A -> B
            reaction r2: B -> C
            check ranking: auto
            check always at_most_one: A + B + C <= 1
            check always eq: A + B + C = 1
            check always off: 2 A >= 2 - 2 B - 2 C
            check bound total: A + B + C
            """
        )
        kinds = [c.kind for c in net.claims]
        self.assertEqual(kinds, ["ranking", "always", "always", "always", "bound"])
        self.assertEqual(net.claims[0].payload["weights"], (2, 1, 0))
        self.assertEqual(
            net.claims[1].payload["formula"],
            ("cmp", "<=", ((1, 1, 1), 0), ((0, 0, 0), 1)),
        )
        self.assertEqual(
            net.claims[2].payload["formula"],
            ("cmp", "=", ((1, 1, 1), 0), ((0, 0, 0), 1)),
        )
        self.assertEqual(
            net.claims[3].payload["formula"],
            ("cmp", ">=", ((2, 0, 0), 0), ((0, -2, -2), 2)),
        )
        em = emit_lean(net)
        self.assertIn("theorem always_at_most_one", em.code)
        self.assertIn("theorem always_eq", em.code)
        self.assertIn("theorem bound_total", em.code)

    def test_boolean_formulas(self) -> None:
        from rea_lang.analysis import eval_formula

        net = parse_text(
            """
            network F
            species A, B
            init A = 1, B = 0
            reaction r: A -> B
            check always f: (A = 0 or B = 0) and not (A > 0 and B > 0)
            check always g: A >= 1 => B = 0
            check always h: A + B = 1 and (B = 1 or A = 1)
            """
        )
        f, g, h = (c.payload["formula"] for c in net.claims)
        self.assertEqual(f[0], "and")
        self.assertEqual(g[0], "imp")
        self.assertTrue(eval_formula(f, (2, 0)))
        self.assertFalse(eval_formula(f, (1, 1)))
        self.assertTrue(eval_formula(g, (2, 0)))
        self.assertFalse(eval_formula(g, (1, 1)))
        self.assertFalse(eval_formula(h, (2, 0)))
        em = emit_lean(net)
        self.assertIn("∧", em.code)
        self.assertIn("∨", em.code)
        self.assertIn("¬", em.code)
        self.assertIn("→", em.code)

    def test_unless_parsing(self) -> None:
        from rea_lang.analysis import enabled

        net = parse_text(
            """
            network U
            species A, B, I
            init A = 1, B = 0, I = 0
            reaction go: A -> B unless I
            reaction make: A -> I
            """
        )
        self.assertEqual(net.reactions[0].limits, (0, 0, 1))
        self.assertEqual(net.reactions[1].limits, (0, 0, 0))
        self.assertTrue(enabled(net, 0, (1, 0, 0)))
        self.assertFalse(enabled(net, 0, (1, 0, 1)))
        self.assertTrue(enabled(net, 1, (1, 0, 1)))

    def test_threshold_guards(self) -> None:
        from rea_lang.analysis import enabled

        net = parse_text(
            """
            network Thr
            species A, B, C
            init A = 3, B = 0, C = 0
            reaction r: A -> B + C unless C >= 2
            reaction s: A -> B unless C > 1, B >= 3
            """
        )
        self.assertEqual(net.reactions[0].limits, (0, 0, 2))
        self.assertEqual(net.reactions[1].limits, (0, 3, 2))
        self.assertTrue(enabled(net, 0, (3, 0, 1)))
        self.assertFalse(enabled(net, 0, (3, 0, 2)))
        self.assertTrue(enabled(net, 1, (3, 2, 1)))
        self.assertFalse(enabled(net, 1, (3, 3, 1)))
        self.assertFalse(enabled(net, 1, (3, 2, 2)))

    def test_synthesis_threshold(self) -> None:
        import tempfile
        from rea_lang.cli import cmd_synthesize

        task = parse_file(str(ROOT / "synthesis" / "threshold.rea"))
        self.assertEqual(len(task.candidates), 4)
        self.assertEqual(len(task.reactions), 0)
        out = Path(tempfile.gettempdir()) / "rea_synth_threshold_test.rea"
        rc = cmd_synthesize(str(ROOT / "synthesis" / "threshold.rea"), str(out), 20000, None, False)
        self.assertEqual(rc, 0)
        text = out.read_text(encoding="utf-8")
        body = "\n".join(l for l in text.splitlines() if not l.lstrip().startswith("#"))
        self.assertIn("reaction c1: 2 A -> A + B", body)
        self.assertIn("reaction c2: B -> C", body)
        self.assertNotIn("candidate", body)
        self.assertNotIn("reaction c3", body)
        solved = parse_file(str(out))
        self.assertEqual([r.name for r in solved.reactions], ["c1", "c2"])

    def test_certificate_export(self) -> None:
        import json
        from rea_lang.export import certificate_document

        net = parse_file(str(ROOT / "examples" / "nand_all_inputs.rea"))
        doc = certificate_document(net)
        self.assertEqual(doc["schema"], "rea-cert/1")
        self.assertEqual(len(doc["scenarios"]), 4)
        self.assertEqual(len(doc["modules"]), 4)
        self.assertEqual(len(doc["modules"][0]["claims"]), 8)
        self.assertEqual(doc["modules"][0]["module"], "Rea.Generated.NandAll_s1")
        text = json.dumps(doc, ensure_ascii=False)
        self.assertIn("theorem converge_done", text)
        single = parse_file(str(ROOT / "examples" / "switch.rea"))
        doc2 = certificate_document(single)
        self.assertEqual(len(doc2["modules"]), 1)
        self.assertEqual(doc2["modules"][0]["init"], [1, 0])

    def test_init_parametric_sweep(self) -> None:
        from rea_lang.lean_emit import emit_all_lean

        net = parse_text(
            """
            network Sweep
            species A, B
            init A = k, B = 0 for k in 1..3
            reaction r: A -> B
            check always a_le_three: A <= 3
            check acyclic terminates
            check converge done: auto -> A = 0
            """
        )
        self.assertEqual(net.scenarios, [[1, 0], [2, 0], [3, 0]])
        ems = emit_all_lean(net)
        self.assertEqual([e.network.name for e in ems], ["Sweep_s1", "Sweep_s2", "Sweep_s3"])
        for em in ems:
            self.assertIn("theorem converge_done", em.code)
        with self.assertRaises(ReaError):
            parse_text("network T\nspecies A\ninit A = k for k in 3..1\nreaction A -> A\n")

    def test_multi_init_scenarios(self) -> None:
        from rea_lang.lean_emit import emit_all_lean

        net = parse_file(str(ROOT / "examples" / "nand_all_inputs.rea"))
        self.assertEqual(len(net.scenarios), 4)
        self.assertEqual(net.scenarios[0], [1, 0, 1, 0, 0, 0])
        self.assertEqual(net.scenarios[3], [0, 1, 0, 1, 0, 0])
        emitted = emit_all_lean(net)
        self.assertEqual([e.network.name for e in emitted],
                         ["NandAll_s1", "NandAll_s2", "NandAll_s3", "NandAll_s4"])
        self.assertEqual([e.module for e in emitted],
                         ["Rea.Generated.NandAll_s1", "Rea.Generated.NandAll_s2",
                          "Rea.Generated.NandAll_s3", "Rea.Generated.NandAll_s4"])
        for em in emitted:
            self.assertIn("theorem converge_done", em.code)
            self.assertIn("theorem exact_exact_states", em.code)
        # duplicate species within one init line is still an error
        with self.assertRaises(ReaError):
            parse_text("network T\nspecies A\ninit A = 1, A = 2\nreaction A -> A\n")

    def test_when_guards(self) -> None:
        from rea_lang.analysis import enabled

        net = parse_text(
            """
            network G
            species A, B
            init A = 2, B = 0
            reaction grow: A -> 2 B when A + B <= 3
            reaction stop: A -> B when B >= 2, A + B > 3
            """
        )
        self.assertEqual(net.reactions[0].guards, (((1, 1), 3),))
        # B >= 2 -> -B <= -2; A + B > 3 -> -(A+B) <= -4
        self.assertEqual(net.reactions[1].guards, (((0, -1), -2), ((-1, -1), -4)))
        self.assertTrue(enabled(net, 0, (2, 0)))
        self.assertTrue(enabled(net, 0, (1, 2)))
        self.assertFalse(enabled(net, 0, (0, 4)))
        self.assertFalse(enabled(net, 1, (0, 4)))
        self.assertTrue(enabled(net, 1, (1, 3)))
        g = parse_file(str(ROOT / "examples" / "guard.rea"))
        em = emit_lean(g)
        self.assertIn("guards := fun r => match r with", em.code)
        self.assertIn("when", (ROOT / "examples" / "guard.rea").read_text(encoding="utf-8"))
        self.assertIn("theorem exact_states_exact", em.code)

    def test_rates_parse(self) -> None:
        net = parse_text(
            """
            network R
            species A, B
            init A = 1, B = 0
            reaction make [rate = 2.5]: A -> B
            reaction [rate = 0.5]: B -> A
            """
        )
        self.assertEqual(net.reactions[0].name, "make")
        self.assertEqual(net.reactions[0].rate, 2.5)
        self.assertEqual(net.reactions[1].rate, 0.5)
        self.assertEqual(net.reactions[1].name, "r2")
        with self.assertRaises(ReaError):
            parse_text(
                "network R\nspecies A\nreaction r [rate = 0]: A -> A\n"
            )

    def test_predicate_claims_emit(self) -> None:
        net = parse_text(AUTOCAT + "check reachable-if has_c: C >= 1\n")
        em = emit_lean(net)
        self.assertIn("theorem reachable_if_has_c", em.code)
        self.assertIn("∃ x", em.code)
        net2 = parse_text(
            """
            network U2
            species A, B
            init A = 1, B = 0
            reaction r: A -> B
            check unreachable-if no_two: A >= 2
            """
        )
        em2 = emit_lean(net2)
        self.assertIn("theorem unreachable_if_no_two", em2.code)
        self.assertIn("¬ ∃ x", em2.code)

    def test_parse_all_examples(self) -> None:
        files = sorted((ROOT / "examples").glob("*.rea"))
        self.assertGreaterEqual(len(files), 5)
        for f in files:
            with self.subTest(file=f.name):
                net = parse_file(str(f))
                self.assertGreater(net.n, 0)
                self.assertGreater(net.m, 0)


class AnalysisTests(unittest.TestCase):
    def setUp(self) -> None:
        self.autocat = parse_text(AUTOCAT)
        self.mutex = parse_file(str(ROOT / "examples" / "mutex.rea"))
        self.majority = parse_file(str(ROOT / "examples" / "approximate_majority.rea"))

    def test_bfs_and_trace(self) -> None:
        res = bfs(self.autocat)
        self.assertTrue(res.exhausted)
        self.assertEqual(len(res.states), 3)
        self.assertEqual(deadlocks(self.autocat, res.states), [(1, 0, 1)])
        res2 = bfs(self.autocat, stop_at=(1, 0, 1))
        self.assertTrue(res2.found)

    def test_lyapunov(self) -> None:
        ly = parse_file(str(ROOT / "examples" / "lyapunov.rea"))
        em = emit_lean(ly)
        self.assertIn("theorem lyapunov_energy", em.code)
        self.assertIn("theorem lyapunov_reachable_energy", em.code)
        self.assertIn("theorem ode_drift_nonpos_energy", em.code)
        self.assertIn("N.lin_nonincreasing", em.code)
        with self.assertRaises(ReaError) as ctx:
            bad = parse_text(
                "network L\nspecies A, B\ninit A = 1, B = 0\n"
                "reaction grow: A -> 2 A\ncheck lyapunov bad: A\n"
            )
            emit_lean(bad)
        self.assertIn("Lyapunov", ctx.exception.message)

    def test_rate_drift_invariant(self) -> None:
        sw = parse_file(str(ROOT / "examples" / "switch.rea"))
        em = emit_lean(sw)
        self.assertIn("theorem ode_drift_total", em.code)
        self.assertIn("N.rateDrift_lin_zero", em.code)
        self.assertIn("RateLaw 2 2", em.code)

    def test_invariant_discovery(self) -> None:
        invs = nullspace_invariants(self.autocat)
        self.assertEqual(invs, [(1, 1, 1)])
        self.assertEqual(len(nullspace_invariants(self.mutex)), 3)

    def test_siphons_and_traps(self) -> None:
        net = parse_text(
            """
            network T
            species A, B, C
            init A = 2, B = 0, C = 0
            reaction r1: A -> B
            reaction r2: B + C -> 2 C
            """
        )
        mask_c = (False, False, True)
        self.assertTrue(is_siphon(net, mask_c))
        self.assertTrue(is_trap(net, mask_c))
        self.assertFalse(is_trap(net, (False, True, False)))
        siphons = discover_siphons(net, marked=False)
        self.assertIn(mask_c, siphons)
        self.assertTrue(is_trap(net, (True, True, True)))

    def test_ranking(self) -> None:
        self.assertTrue(is_ranking(self.autocat, (2, 1, 0), 1))
        self.assertFalse(is_ranking(self.autocat, (1, 1, 0), 1))
        self.assertIn((2, 1, 0), discover_rankings(self.autocat))

    def test_majority_state_space(self) -> None:
        res = bfs(self.majority)
        self.assertTrue(res.exhausted)
        self.assertEqual(len(res.states), 21)
        self.assertEqual(set(deadlocks(self.majority, res.states)),
                         {(0, 0, 5), (5, 0, 0), (0, 5, 0)})
        self.assertTrue(bfs(self.majority, stop_at=(5, 0, 0)).found)
        self.assertTrue(bfs(self.majority, stop_at=(0, 5, 0)).found)

    def test_simulation_deadlock(self) -> None:
        trace = simulate(self.autocat, steps=20, seed=1)
        self.assertEqual(trace[-1][1], (1, 0, 1))
        self.assertEqual(len(trace), 3)


class EmitTests(unittest.TestCase):
    def test_emit_autocat(self) -> None:
        net = parse_text(AUTOCAT, path="autocat.rea")
        em = emit_lean(net)
        code = em.code
        self.assertEqual(em.module, "Rea.Generated.Autocat")
        self.assertNotIn("sorry", code)
        for needle in [
            "theorem invariant_total",
            "theorem ranking_progress",
            "theorem reachable_product",
            "theorem unreachable_too_much",
            "theorem unique_deadlock_finish",
            "N.runTrace x0 trace_product = some (st [1, 0, 1])",
        ]:
            self.assertIn(needle, code)

    def test_unreachable_reports_reachable_target(self) -> None:
        text = AUTOCAT.replace("check unreachable too_much: 0, 0, 3",
                               "check unreachable too_much: 1, 0, 1")
        net = parse_text(text)
        with self.assertRaises(ReaError) as ctx:
            emit_lean(net)
        self.assertIn("ДОСТИЖИМА", ctx.exception.message)

    def test_reachable_reports_unreachable_target(self) -> None:
        text = AUTOCAT.replace("check reachable product: 1, 0, 1",
                               "check reachable product: 0, 0, 2")
        net = parse_text(text)
        with self.assertRaises(ReaError) as ctx:
            emit_lean(net)
        self.assertIn("недостижима", ctx.exception.message)

    def test_deadlock_free_reports_deadlock(self) -> None:
        text = AUTOCAT.replace("check unique-deadlock finish: 1, 0, 1", "check deadlock-free")
        net = parse_text(text)
        with self.assertRaises(ReaError) as ctx:
            emit_lean(net)
        self.assertIn("тупик", ctx.exception.message)

    def test_unique_deadlock_mismatch(self) -> None:
        text = AUTOCAT.replace("check unique-deadlock finish: 1, 0, 1",
                               "check unique-deadlock finish: 0, 0, 2")
        net = parse_text(text)
        with self.assertRaises(ReaError):
            emit_lean(net)

    def test_converge(self) -> None:
        net = parse_text(AUTOCAT + "check converge termination: 2 A + B -> 1, 0, 1\n")
        em = emit_lean(net)
        self.assertIn("theorem converge_termination", em.code)
        self.assertIn("N.no_infinite_run", em.code)
        self.assertIn("deadlock_unique_of_closed", em.code)

    def test_converge_wrong_target(self) -> None:
        net = parse_text(AUTOCAT + "check converge termination: 2 A + B -> 0, 0, 2\n")
        with self.assertRaises(ReaError):
            emit_lean(net)

    def test_converge_formula_target(self) -> None:
        net = parse_text(
            AUTOCAT + "check converge drying: 2 A + B -> A = 1 and B = 0 and C = 1\n"
        )
        em = emit_lean(net)
        self.assertIn("theorem converge_drying", em.code)
        self.assertIn("theorem terminal_drying", em.code)
        self.assertIn("∧", em.code)
        bad = parse_text(AUTOCAT + "check converge drying: 2 A + B -> C = 0\n")
        with self.assertRaises(ReaError) as ctx:
            emit_lean(bad)
        self.assertIn("не удовлетворяет", ctx.exception.message)

    def test_exact_and_reaction_claims(self) -> None:
        thr = parse_file(str(ROOT / "examples" / "threshold.rea"))
        em = emit_lean(thr)
        self.assertIn("theorem exact_states_exact", em.code)
        self.assertIn("def table_states_exact", em.code)
        self.assertIn("theorem table_states_exact_ok", em.code)
        self.assertIn("theorem can_fire_fire_r", em.code)
        siphon = parse_file(str(ROOT / "examples" / "siphon.rea"))
        em2 = emit_lean(siphon)
        self.assertIn("theorem dead_reaction_dead_r2", em2.code)
        self.assertIn("theorem can_fire_fire_r1", em2.code)
        # a fireable reaction cannot be proved dead
        bad = parse_text(
            AUTOCAT.replace("check reachable product: 1, 0, 1",
                            "check dead-reaction nope: r1")
        )
        with self.assertRaises(ReaError) as ctx:
            emit_lean(bad)
        self.assertIn("НЕ мёртвая", ctx.exception.message)
        # a dead reaction has no firing witness
        net_dead = parse_text(
            "network D\n"
            "species A, B, C\n"
            "init A = 1, B = 0, C = 0\n"
            "reaction r1: A -> B\n"
            "reaction r2: B + C -> 2 C\n"
            "check can-fire nope: r2\n"
        )
        with self.assertRaises(ReaError) as ctx2:
            emit_lean(net_dead)
        self.assertIn("никогда не может сработать", ctx2.exception.message)

    def test_reversible_and_edge_cases(self) -> None:
        sw = parse_file(str(ROOT / "examples" / "switch.rea"))
        em = emit_lean(sw)
        self.assertIn("theorem reversible_back_home", em.code)
        self.assertIn("def table_back_home", em.code)
        self.assertIn("table_back_home_ok", em.code)
        # autocat is not reversible: deadlock has no path back to x0
        ac = parse_file(str(ROOT / "examples" / "autocat.rea"))
        txt = (ROOT / "examples" / "autocat.rea").read_text(encoding="utf-8")
        bad = parse_text(txt + "check reversible nope\n")
        with self.assertRaises(ReaError) as ctx:
            emit_lean(bad)
        self.assertIn("не обратима", ctx.exception.message)
        # one-state self-loop: cycle, exact and reversible all work
        loop = parse_text(
            "network Loop\n"
            "species A\n"
            "init A = 1\n"
            "reaction r: A -> A\n"
            "check cycle self_loop\n"
            "check exact one_state\n"
            "check reversible back\n"
            "check can-fire fires: r\n"
            "check always taut: true\n"
        )
        em2 = emit_lean(loop)
        self.assertIn("theorem cycle_self_loop", em2.code)
        self.assertIn("theorem exact_one_state", em2.code)
        self.assertIn("theorem reversible_back", em2.code)
        self.assertIn("theorem can_fire_fires", em2.code)
        self.assertIn("theorem always_taut", em2.code)
        # acyclic on a self-loop must be rejected
        cyc = parse_text(
            "network Loop\nspecies A\ninit A = 1\nreaction r: A -> A\ncheck acyclic\n"
        )
        with self.assertRaises(ReaError):
            emit_lean(cyc)
        # vacuous leads-to: P is never true
        vac = parse_text(
            "network V\nspecies A, B\ninit A = 1, B = 0\nreaction r: A -> B\n"
            "check leads-to vac: A = 2 -> B = 1\n"
        )
        self.assertIn("theorem leads_to_vac", emit_lean(vac).code)
        # cap edge case
        from rea_lang.analysis import bfs, bfs_python

        with self.assertRaises(ValueError):
            bfs_python(sw, cap=0)
        with self.assertRaises(ValueError):
            bfs(sw, cap=0)

    def test_leads_to(self) -> None:
        net = parse_file(str(ROOT / "examples" / "switch.rea"))
        em = emit_lean(net)
        self.assertIn("theorem leads_to_from_b_to_a", em.code)
        self.assertIn("def table_from_b_to_a", em.code)
        self.assertIn("theorem table_from_b_to_a_ok", em.code)
        # Q is not reachable from a P-state
        bad = parse_text(
            "network Bad\n"
            "species A, B\n"
            "init A = 1, B = 0\n"
            "reaction r: A -> B\n"
            "check leads-to nope: A = 1 -> A = 2\n"
        )
        with self.assertRaises(ReaError) as ctx:
            emit_lean(bad)
        self.assertIn("недостижимо", ctx.exception.message)
        p = parse_text(
            "network P\n"
            "species A, B\n"
            "init A = 1, B = 0\n"
            "reaction r: A -> B\n"
            "check leads-to ok: A = 1 -> B = 1\n"
        )
        self.assertIn("theorem leads_to_ok", emit_lean(p).code)

    def test_symbolic_always_from_invariants(self) -> None:
        net = parse_file(str(ROOT / "examples" / "unbounded.rea"))
        em = emit_lean(net, cap=50)
        self.assertIn("theorem always_a_one", em.code)
        self.assertIn("hInv", em.code)
        self.assertIn("omega", em.code)
        # this `always` is proved symbolically, not by a closed set
        self.assertNotIn("closed_a_one", em.code)
        self.assertIn("theorem always_implication", em.code)

    def test_inevitable(self) -> None:
        net = parse_file(str(ROOT / "examples" / "switch.rea"))
        em = emit_lean(net)
        self.assertIn("theorem inevitable_visit_b", em.code)
        self.assertIn("theorem isInevitableRank_visit_b", em.code)
        self.assertIn("inevitable_of_rankingOutside", em.code)
        # deadlock that violates the goal
        bad = parse_text(
            "network Bad\n"
            "species A, B\n"
            "init A = 1, B = 0\n"
            "reaction r: A -> B\n"
            "check inevitable nope: A -> A = 1\n"
        )
        with self.assertRaises(ReaError) as ctx:
            emit_lean(bad)
        self.assertIn("тупик", ctx.exception.message)
        # non-goal cycle / non-decreasing potential
        bad2 = parse_text(
            "network Bad2\n"
            "species A, B\n"
            "init A = 1, B = 0\n"
            "reaction r1: A -> B\n"
            "reaction r2: B -> A\n"
            "check inevitable nope: A -> A = 0 and B = 0\n"
        )
        with self.assertRaises(ReaError) as ctx:
            emit_lean(bad2)
        self.assertIn("не уменьшает потенциал", ctx.exception.message)

    def test_acyclic(self) -> None:
        text = (
            "network Line\n"
            "species A, B, C\n"
            "init A = 2, B = 0, C = 0\n"
            "reaction r1: A -> B\n"
            "reaction r2: B -> C\n"
            "check acyclic terminates\n"
        )
        net = parse_text(text)
        em = emit_lean(net)
        self.assertIn("theorem acyclic_terminates", em.code)
        self.assertIn("N.ClosedRanked", em.code)
        self.assertIn("no_infinite_run_of_closedRanked", em.code)
        self.assertIn("ranked_terminates", em.code)
        cyc = parse_text(
            "network Cycle\n"
            "species A, B\n"
            "init A = 1, B = 0\n"
            "reaction r1: A -> B\n"
            "reaction r2: B -> A\n"
            "check acyclic\n"
        )
        with self.assertRaises(ReaError) as ctx:
            emit_lean(cyc)
        self.assertIn("цикл", ctx.exception.message)

    def test_auto_table_converge_and_inevitable(self) -> None:
        net = parse_file(str(ROOT / "examples" / "acyclic.rea"))
        em = emit_lean(net)
        self.assertIn("theorem converge_final", em.code)
        self.assertIn("theorem isRanked_final", em.code)
        self.assertIn("theorem inevitable_final_cond", em.code)
        self.assertIn("inevitable_of_tableOutside", em.code)
        self.assertIn("no_infinite_run_of_closedRanked", em.code)
        # `auto` on a cyclic network without a deadlock target must be rejected
        bad = parse_text(
            "network Cyc\nspecies A, B\ninit A = 1, B = 0\n"
            "reaction r1: A -> B\nreaction r2: B -> A\n"
            "check converge auto: auto -> 1, 0\n"
        )
        with self.assertRaises(ReaError):
            emit_lean(bad)

    def test_ef(self) -> None:
        sw = parse_file(str(ROOT / "examples" / "switch.rea"))
        em = emit_lean(sw)
        self.assertIn("theorem ef_reach_b", em.code)
        self.assertIn("def table_reach_b", em.code)
        bad = parse_text(
            "network B\nspecies A, B\ninit A = 1, B = 0\n"
            "reaction r: A -> B\ncheck ef nope: A = 2\n"
        )
        with self.assertRaises(ReaError) as ctx:
            emit_lean(bad)
        self.assertIn("недостижимо", ctx.exception.message)

    def test_release(self) -> None:
        rel = parse_file(str(ROOT / "examples" / "release.rea"))
        em = emit_lean(rel)
        self.assertIn("theorem release_hold_until_b", em.code)
        self.assertIn("theorem releaseClosed_hold_until_b", em.code)
        self.assertIn("theorem releaseHold_hold_until_b", em.code)
        bad = parse_text(
            "network R\nspecies A, B\ninit A = 1, B = 0\n"
            "reaction r: A -> B\ncheck release nope: B = 1 release A = 1\n"
        )
        with self.assertRaises(ReaError) as ctx:
            emit_lean(bad)
        self.assertIn("release нарушено", ctx.exception.message)
        # Trigger never occurs: Q must hold on every reachable state.
        forever = parse_text(
            "network R\nspecies A, B\ninit A = 1, B = 0\n"
            "reaction r: A -> B\ncheck release ok: A = 2 release A + B = 1\n"
        )
        em2 = emit_lean(forever)
        self.assertIn("theorem release_ok", em2.code)

    def test_eg(self) -> None:
        sw = parse_file(str(ROOT / "examples" / "switch.rea"))
        em = emit_lean(sw)
        self.assertIn("theorem eg_keep_in_p", em.code)
        self.assertIn("exists_infinite_run_of_trace_cycle_in", em.code)
        br = parse_file(str(ROOT / "examples" / "eg_branch.rea"))
        em2 = emit_lean(br)
        self.assertIn("theorem eg_loop_in_ab", em2.code)
        self.assertIn("theorem pre_loop_in_ab_in", em2.code)
        self.assertIn("theorem hcyc_in_loop_in_ab", em2.code)
        # Formula holds at x0, but no reachable P-cycle: A=1 loses A after r.
        bad = parse_text(
            "network T\nspecies A, B\ninit A = 1, B = 0\nreaction r: A -> B\n"
            "check eg nope: A = 1\n"
        )
        with self.assertRaises(ReaError) as ctx:
            emit_lean(bad)
        self.assertIn("цикл", ctx.exception.message)
        # Formula fails at x0: no run can start inside P.
        bad0 = parse_text(
            "network T\nspecies A, B\ninit A = 1, B = 0\nreaction r: A -> B\n"
            "check eg nope: A = 2\n"
        )
        with self.assertRaises(ReaError) as ctx0:
            emit_lean(bad0)
        self.assertIn("начальном состоянии", ctx0.exception.message)
        bad2 = parse_text(
            "network T\nspecies A, B\ninit A = 1, B = 0\nreaction r: A -> B\n"
            "check eg nope: A = 1 or B = 1\n"
        )
        with self.assertRaises(ReaError) as ctx2:
            emit_lean(bad2)
        self.assertIn("цикл", ctx2.exception.message)

    def test_until(self) -> None:
        sw = parse_file(str(ROOT / "examples" / "switch.rea"))
        em = emit_lean(sw)
        self.assertIn("theorem until_safe_until_b", em.code)
        self.assertIn("untilStep_safe_until_b", em.code)
        bad = parse_text(
            "network B\nspecies A, B\ninit A = 1, B = 0\nreaction r: A -> B\n"
            "check until nope: A = 0 until B = 1\n"
        )
        with self.assertRaises(ReaError) as ctx:
            emit_lean(bad)
        self.assertIn("until нарушено", ctx.exception.message)
        bad2 = parse_text(
            "network C\nspecies A, B\ninit A = 1, B = 0\n"
            "reaction r1: A -> B\nreaction r2: B -> A\n"
            "check until nope: A = 1 or B = 1 until A = 2\n"
        )
        with self.assertRaises(ReaError) as ctx2:
            emit_lean(bad2)
        self.assertIn("цикл", ctx2.exception.message)

    def test_fair(self) -> None:
        fair = parse_file(str(ROOT / "examples" / "fair.rea"))
        em = emit_lean(fair)
        self.assertIn("theorem fair_fair_exit", em.code)
        self.assertIn("theorem fairEnabled_fair_exit", em.code)
        self.assertIn("theorem fair_auto_exit", em.code)
        self.assertIn("theorem fairStep_auto_exit", em.code)
        self.assertIn("N.WeakFair", em.code)
        bad = parse_text(
            "network W\nspecies A, B\ninit A = 1, B = 0\n"
            "reaction toB: A -> B\nreaction toA: B -> A\n"
            "check fair bad: toB -> A = 1\n"
        )
        with self.assertRaises(ReaError) as ctx:
            emit_lean(bad)
        self.assertIn("не включена", ctx.exception.message)

    def test_strong_fair(self) -> None:
        sf = parse_file(str(ROOT / "examples" / "strong_fair.rea"))
        em = emit_lean(sf)
        self.assertIn("theorem strong_fair_sf_exit", em.code)
        self.assertIn("theorem strongFairAvoid_sf_exit", em.code)
        self.assertIn("theorem strongFairOther_sf_exit", em.code)
        self.assertIn("theorem strong_fair_sf_auto", em.code)
        self.assertIn("N.StrongFair", em.code)
        # Weak fairness cannot use exit here: it is disabled in state A.
        weak = parse_text(
            "network SF\nspecies A, B, C\ninit A = 1, B = 0, C = 0\n"
            "reaction toB: A -> B\nreaction back: B -> A\n"
            "reaction exit: B -> C\n"
            "check fair no: exit -> C = 1\n"
        )
        with self.assertRaises(ReaError) as ctx:
            emit_lean(weak)
        self.assertIn("не включена", ctx.exception.message)
        # Neither reaction can justify a loop outside C=1 under fairness.
        bad = parse_text(
            "network L\nspecies A, B, C\ninit A = 1, B = 0, C = 0\n"
            "reaction toB: A -> B\nreaction back: B -> A\n"
            "check strong-fair no: auto -> C = 1\n"
        )
        with self.assertRaises(ReaError) as ctx2:
            emit_lean(bad)
        self.assertIn("strong-fair", ctx2.exception.message)

    def test_cycle(self) -> None:
        net = parse_file(str(ROOT / "examples" / "switch.rea"))
        em = emit_lean(net)
        self.assertIn("theorem cycle_endless", em.code)
        self.assertIn("exists_infinite_run_of_trace_cycle", em.code)
        self.assertIn("def cyc_endless", em.code)
        # acyclic network has no cycle to certify
        line = parse_text(
            "network Line\n"
            "species A, B\n"
            "init A = 1, B = 0\n"
            "reaction r: A -> B\n"
            "check cycle\n"
        )
        with self.assertRaises(ReaError) as ctx:
            emit_lean(line)
        self.assertIn("ацикличен", ctx.exception.message)

    def test_acyclic_without_linear_ranking(self) -> None:
        net = parse_file(str(ROOT / "examples" / "acyclic.rea"))
        self.assertEqual(discover_rankings(net, max_weight=4, max_species=3, limit=1), [])
        em = emit_lean(net)
        self.assertIn("theorem acyclic_terminates", em.code)

    def test_reachable_if_reports_missing_witness(self) -> None:
        net = parse_text(AUTOCAT + "check reachable-if impossible: C >= 5\n")
        with self.assertRaises(ReaError) as ctx:
            emit_lean(net)
        self.assertIn("не удовлетворяет", ctx.exception.message)

    def test_unreachable_if_reports_witness(self) -> None:
        net = parse_text(AUTOCAT + "check unreachable-if false_claim: C >= 1\n")
        with self.assertRaises(ReaError) as ctx:
            emit_lean(net)
        self.assertIn("ВЫПОЛНИМО", ctx.exception.message)

    def test_always_reports_violation(self) -> None:
        text = AUTOCAT.replace("check always sum_le_two: A + B + C <= 2",
                               "check always sum_le_two: A + B + C <= 1")
        # AUTOCAT itself has no always claim in the base fixture; add a bad one instead
        text = AUTOCAT + "check always impossible: A >= 3\n"
        net = parse_text(text)
        with self.assertRaises(ReaError) as ctx:
            emit_lean(net)
        self.assertIn("нарушено", ctx.exception.message)

    def test_siphon_certificate_used_for_unreachable(self) -> None:
        net = parse_file(str(ROOT / "examples" / "siphon.rea"))
        em = emit_lean(net)
        self.assertIn("not_reachable_of_siphon", em.code)
        self.assertNotIn("not_reachable_of_lin_ne (coef [1, 1, 1]) x0 (st [1, 0, 1])", em.code)

    def test_closed_set_certificate_used_when_no_invariant(self) -> None:
        # full-rank stoichiometry: no non-trivial linear invariants at all
        net = parse_text(
            """
            network NoInv
            species A, B
            init A = 1, B = 0
            reaction r1: A -> B
            reaction r2: A -> 2 B
            check unreachable impossible: 1, 1
            """
        )
        em = emit_lean(net)
        self.assertIn("not_reachable_of_closed", em.code)


class CorpusTests(unittest.TestCase):
    def test_corpus_is_present_and_emits(self) -> None:
        files = sorted((ROOT / "corpus").glob("*.rea"))
        self.assertGreaterEqual(len(files), 24)
        total_claims = 0
        kinds: set[str] = set()
        for f in files:
            with self.subTest(file=f.name):
                net = parse_file(str(f))
                for c in net.claims:
                    kinds.add(c.kind)
                em = emit_lean(net)
                self.assertEqual(len(em.certificates), len(net.claims))
                total_claims += len(em.certificates)
        self.assertGreaterEqual(total_claims, 320)
        for k in ("invariant", "bound", "ranking", "siphon", "trap", "always",
                  "reachable", "unreachable", "deadlock-free", "unique-deadlock", "explore",
                  "acyclic", "cycle", "reachable-if", "exact", "can-fire", "dead-reaction"):
            self.assertIn(k, kinds)


@unittest.skipUnless(os.environ.get("REA_LEAN_TESTS") == "1", "set REA_LEAN_TESTS=1 to run lake build")
class LeanIntegrationTest(unittest.TestCase):
    def test_lake_build(self) -> None:
        files = [str(f) for f in sorted((ROOT / "examples").glob("*.rea"))]
        files += [str(f) for f in sorted((ROOT / "corpus").glob("*.rea"))]
        proc = subprocess.run(
            [sys.executable, "-m", "rea_lang", "build", *files],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=1800,
        )
        self.assertEqual(proc.returncode, 0, msg=proc.stdout + "\n" + proc.stderr)
        self.assertIn("Lean принял", proc.stdout)


if __name__ == "__main__":
    unittest.main()
