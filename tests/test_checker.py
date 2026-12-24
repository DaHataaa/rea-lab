import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

from rea_lang.checker import CheckError, verify_document
from rea_lang.cli import main
from rea_lang.export import certificate_document
from rea_lang.parser import parse_file

ROOT = Path(__file__).resolve().parent.parent


def load_doc(rel: str) -> dict:
    doc = certificate_document(parse_file(str(ROOT / rel)), cap=20000)
    return json.loads(json.dumps(doc, ensure_ascii=False))


class CheckerTests(unittest.TestCase):
    def test_all_project_documents(self) -> None:
        total = 0
        for folder in ("examples", "corpus", "solutions"):
            for path in sorted((ROOT / folder).glob("*.rea")):
                with self.subTest(network=str(path.relative_to(ROOT))):
                    doc = json.loads(
                        json.dumps(
                            certificate_document(parse_file(str(path)), cap=20000),
                            ensure_ascii=False,
                        )
                    )
                    report = verify_document(doc, cap=20000)
                    self.assertGreater(report.checked, 0)
                    total += report.checked + len(report.kernel_only)
                    if path.name == "unbounded.rea":
                        self.assertEqual(len(report.kernel_only), 3)
                    else:
                        self.assertEqual(report.kernel_only, [])
        self.assertEqual(total, 530)

    def test_unbounded_strict_mode(self) -> None:
        doc = load_doc("examples/unbounded.rea")
        with self.assertRaises(CheckError) as ctx:
            verify_document(doc, cap=20000, allow_kernel_only=False)
        self.assertIn("symbolic", str(ctx.exception))

    def test_tampering_detected(self) -> None:
        doc = load_doc("examples/switch.rea")
        inv = next(c for c in doc["modules"][0]["claims"] if c["kind"] == "invariant")
        inv["payload"]["const"] = 2
        with self.assertRaises(CheckError) as ctx:
            verify_document(doc)
        self.assertIn("invariant is false", str(ctx.exception))

        doc = load_doc("examples/switch.rea")
        reach = next(c for c in doc["modules"][0]["claims"] if c["kind"] == "reachable")
        reach["payload"]["target"] = [0, 0]
        with self.assertRaises(CheckError) as ctx2:
            verify_document(doc)
        self.assertIn("not reachable", str(ctx2.exception))

        doc = load_doc("examples/fair.rea")
        fair = next(c for c in doc["modules"][0]["claims"] if c["kind"] == "fair")
        fair["payload"]["reaction"] = "toB"
        fair["payload"]["index"] = 0
        with self.assertRaises(CheckError) as ctx3:
            verify_document(doc)
        self.assertIn("fair", str(ctx3.exception))

        doc = load_doc("examples/nand_all_inputs.rea")
        doc["modules"][0]["claims"][0]["lean"] = "theorem broken : True := by sorry"
        with self.assertRaises(CheckError) as ctx4:
            verify_document(doc)
        self.assertIn("theorem", str(ctx4.exception))

    def test_structural_errors(self) -> None:
        with self.assertRaises(CheckError):
            verify_document({"schema": "other/1"})
        doc = load_doc("examples/switch.rea")
        doc["schema"] = "rea-cert/2"
        with self.assertRaises(CheckError) as ctx:
            verify_document(doc)
        self.assertIn("schema", str(ctx.exception))
        doc = load_doc("examples/switch.rea")
        doc["modules"][0]["init"] = [9, 9]
        with self.assertRaises(CheckError) as ctx2:
            verify_document(doc)
        self.assertIn("scenarios", str(ctx2.exception))
        doc = load_doc("examples/switch.rea")
        inv = next(c for c in doc["modules"][0]["claims"] if c["kind"] == "invariant")
        del inv["payload"]["weights"]
        with self.assertRaises(CheckError) as ctx3:
            verify_document(doc)
        self.assertIn("malformed certificate", str(ctx3.exception))

    def test_cli_check_cert(self) -> None:
        doc = load_doc("examples/release.rea")
        with tempfile.TemporaryDirectory() as td:
            good = Path(td) / "good.json"
            good.write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")
            out = io.StringIO()
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
                rc = main(["check-cert", str(good)])
            self.assertEqual(rc, 0)
            self.assertIn("OK", out.getvalue())
            bad_doc = json.loads(json.dumps(doc, ensure_ascii=False))
            bad_claim = next(
                c for c in bad_doc["modules"][0]["claims"] if c["kind"] == "release"
            )
            bad_claim["payload"]["hold"] = [
                "cmp",
                "=",
                [[0, 1, 0], 0],
                [[0, 0, 0], 0],
            ]
            bad = Path(td) / "bad.json"
            bad.write_text(json.dumps(bad_doc, ensure_ascii=False), encoding="utf-8")
            err = io.StringIO()
            with contextlib.redirect_stdout(err), contextlib.redirect_stderr(err):
                rc2 = main(["check-cert", str(bad)])
            self.assertEqual(rc2, 1)
            self.assertIn("release", err.getvalue())


if __name__ == "__main__":
    unittest.main()
