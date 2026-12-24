"""Command line interface of the Rea workbench."""

from __future__ import annotations

import argparse
import copy
import glob
import itertools
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

from . import __version__
from .analysis import (
    acyclic_ranks,
    bfs,
    deadlocks,
    discover_rankings,
    discover_siphons,
    find_cycle,
    nullspace_invariants,
    simulate,
    validate_network,
)
from .ast import Network
from .checker import CheckError, verify_document
from .errors import ReaError
from .export import certificate_document
from .lean_emit import emit_all_lean, emit_lean
from .parser import parse_file

ROOT = Path(__file__).resolve().parent.parent
GENERATED = ROOT / "Rea" / "Generated"


def _utf8_stdio() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[attr-defined]
        except Exception:
            pass


def _elan_homes() -> list[Path]:
    homes = []
    env_home = os.environ.get("ELAN_HOME")
    if env_home:
        homes.append(Path(env_home))
    homes.append(Path.home() / ".elan")
    return homes


def _find_lake() -> str | None:
    exe = shutil.which("lake")
    if exe:
        return exe
    for home in _elan_homes():
        for cand in (home / "bin" / "lake.exe", home / "bin" / "lake"):
            if cand.exists():
                return str(cand)
    return None


def _run_lake_capture(args: list[str]) -> tuple[int, str]:
    lake = _find_lake()
    if lake is None:
        return 127, (
            "Lean/lake не найден. Установите elan: https://github.com/leanprover/elan "
            "и выполните `lake build` в папке rea-lab."
        )
    env = os.environ.copy()
    lake_dir = Path(lake).parent
    env["PATH"] = str(lake_dir) + os.pathsep + env.get("PATH", "")
    if not env.get("ELAN_HOME") and (lake_dir.parent / "toolchains").exists():
        env["ELAN_HOME"] = str(lake_dir.parent)
    proc = subprocess.run(
        [lake, *args],
        cwd=str(ROOT),
        env=env,
        text=True,
        capture_output=True,
        encoding="utf-8",
        errors="replace",
    )
    out = (proc.stdout or "") + (proc.stderr or "")
    return proc.returncode, out


def _verify_lean(mods: list[str]) -> int:
    """Build Lean modules one by one to bound memory use, then the root target.

    A single `lake build` over 30+ generated modules starts one Lean process per
    module in parallel, which can exhaust RAM on an ordinary PC.  Sequential
    per-module builds give the same kernel-checked result without the spike.
    """
    total = len(mods)
    print(f"\nПроверка в ядре Lean (lake build, модулей {total}, последовательно)...")
    rc, out = _run_lake_capture(["build", "Rea.Semantics"])
    if rc != 0:
        if out.strip():
            print(out.rstrip())
        return rc
    for i, m in enumerate(mods, start=1):
        rc, out = _run_lake_capture(["build", f"Rea.Generated.{m}"])
        if rc != 0:
            print(f"\nLean НЕ принял Rea.Generated.{m}:")
            if out.strip():
                print(out.rstrip())
            return rc
        print(f"  [{i}/{total}] Rea.Generated.{m}: ok")
    rc, out = _run_lake_capture(["build"])
    if rc != 0:
        if out.strip():
            print(out.rstrip())
        return rc
    if out.strip():
        print(out.rstrip())
    return 0


# ------------------------------------------------------------------ discover
def cmd_discover(net: Network, cap: int) -> int:
    print(f"Сеть {net.name}: видов {net.n}, реакций {net.m}")
    print(f"Начальное состояние: {net.format_state(tuple(net.init))}")
    print("Реакции:")
    for rxn in net.reactions:
        print("  " + rxn.pretty(net.species))
    print()

    res = bfs(net, cap=cap)
    if res.exhausted:
        print(f"Достижимые состояния: {len(res.states)} (перебор полный)")
    else:
        print(f"Достижимые состояния: > {cap} (перебор остановлен по пределу)")
    if res.exhausted:
        dls = deadlocks(net, res.states)
        if dls:
            print("Тупики:")
            for x in dls[:8]:
                print("  " + net.format_state(x))
            if len(dls) > 8:
                print(f"  ... ещё {len(dls) - 8}")
        else:
            print("Тупиков нет")
        ranks = acyclic_ranks(net, res.states)
        if ranks is not None:
            print(f"Граф переходов ацикличен (табличное ранжирование, макс. ранг {max(ranks)}): check acyclic")
        else:
            _, cyc_states, _, _ = find_cycle(net, cap=cap)
            if cyc_states:
                print(f"Есть достижимый цикл длины {len(cyc_states)}: check cycle")
            else:
                print("В графе переходов есть цикл (в пределах предела не найден): check cycle")
    print()

    invs = nullspace_invariants(net)
    if invs:
        print("P-инварианты (целочисленный базис; готовые строки для DSL):")
        for y in invs:
            c = sum(a * b for a, b in zip(y, net.init))
            print(f"  check invariant: {net.format_linear(y, c)}")
    else:
        print("P-инвариантов нет (столбцы стехиометрии линейно независимы)")
    print()

    ranks = discover_rankings(net)
    if ranks:
        print("Кандидаты в линейные ранжирования (потенциал убывает на 1):")
        for w in ranks:
            print(f"  check ranking: {net.format_linear(w)}")
    else:
        print("Линейное ранжирование с весами 0..2 не найдено")
    print()

    siphons = discover_siphons(net, marked=False)
    if siphons:
        print("Минимальные сифоны, пустые в начале (не могут появиться):")
        for m in siphons:
            names = ", ".join(net.species[i] for i, b in enumerate(m) if b)
            print(f"  check siphon: {names}    # {{{names}}}")
    else:
        print("Минимальных пустых сифонов нет")
    print()

    traps = discover_siphons(net, marked=True)
    if traps:
        print("Минимальные ловушки, отмеченные в начале (всегда содержат молекулу):")
        for m in traps:
            names = ", ".join(net.species[i] for i, b in enumerate(m) if b)
            print(f"  check trap: {names}    # {{{names}}}")
    return 0


# ----------------------------------------------------------------------- sim
def cmd_sim(net: Network, steps: int, seed: int | None) -> int:
    trace = simulate(net, steps=steps, seed=seed)
    r0, x0 = trace[0]
    print(f"0: {net.format_state(x0)}")
    for i, (r, x) in enumerate(trace[1:], start=1):
        assert r is not None
        rxn = net.reactions[r]
        print(f"{i}: {rxn.pretty(net.species)}  =>  {net.format_state(x)}")
    if len(trace) == 1:
        print("Сеть уже в начальном состоянии не имеет включённых реакций.")
    elif len(trace) - 1 < steps:
        print(f"Тупик: за {len(trace) - 1} шагов(а) включённых реакций не осталось.")
    return 0


# --------------------------------------------------------------------- build
def cmd_build(files: list[str], cap: int, verify: bool) -> int:
    expanded: list[str] = []
    seen_paths: set[str] = set()
    for pat in files:
        matches = sorted(glob.glob(pat)) if any(ch in pat for ch in "*?[") else [pat]
        for m in matches or [pat]:
            if m not in seen_paths:
                seen_paths.add(m)
                expanded.append(m)
    files = expanded

    emitted = []
    errors = 0
    seen_names: dict[str, str] = {}
    for path in files:
        try:
            net = parse_file(path)
            if net.name in seen_names:
                raise ReaError(
                    f"имя сети '{net.name}' уже использовано в {seen_names[net.name]}; "
                    f"имена сетей должны быть уникальны (они задают имена Lean-модулей)"
                )
            seen_names[net.name] = path
            emitted.extend(emit_all_lean(net, cap=cap))
        except ReaError as e:
            print(f"ОШИБКА: {e}", file=sys.stderr)
            errors += 1
    if errors:
        print(f"\nОшибок: {errors}. Lean-файлы не записаны.", file=sys.stderr)
        return 1

    GENERATED.mkdir(parents=True, exist_ok=True)
    for em in emitted:
        target = ROOT / em.filename
        target.write_text(em.code, encoding="utf-8", newline="\n")
        print(f"[{em.network.name}] {em.filename}: утверждений {len(em.certificates)}")
        for cert in em.certificates:
            print(f"  {cert.theorem}: {cert.description}")
    all_lean = GENERATED / "All.lean"
    # `All.lean` imports every generated module present in the directory, so
    # building a single file never drops the other already-generated proofs
    # from `lake build`.
    mods = sorted(p.stem for p in GENERATED.glob("*.lean") if p.name != "All.lean")
    imports = "\n".join(f"import Rea.Generated.{m}" for m in mods)
    all_lean.write_text(
        "-- Generated by `python -m rea_lang build`. Do not edit by hand.\n" + imports + "\n",
        encoding="utf-8",
        newline="\n",
    )

    total = sum(len(em.certificates) for em in emitted)
    print(f"\nЗаписано файлов: {len(emitted)}, утверждений: {total}")
    if not verify:
        return 0

    rc = _verify_lean(mods)
    if rc != 0:
        print("\nLean НЕ принял доказательства (см. сообщения выше).", file=sys.stderr)
        return rc
    print(
        f"\nГотово: Lean принял доказательства "
        f"(в этой сборке: сетей {len(emitted)}, утверждений {total}; всего модулей в Rea.Generated: {len(mods)})."
    )
    return 0


# ---------------------------------------------------------------- synthesize
def _write_solved_source(
    source_text: str, selected: list[int], candidate_lines: list[str], out_path: Path
) -> None:
    out_lines: list[str] = []
    inserted = False
    for raw in source_text.splitlines():
        stripped = raw.split("#", 1)[0].strip()
        if re.match(r"^candidate\b", stripped):
            if not inserted:
                for idx in selected:
                    line = re.sub(r"^(\s*)candidate\b", r"\1reaction", candidate_lines[idx], count=1)
                    out_lines.append(line)
                inserted = True
            continue
        out_lines.append(raw)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text("\n".join(out_lines) + "\n", encoding="utf-8", newline="\n")


def cmd_synthesize(
    path: str, output: str | None, cap: int, max_size: int | None, verify: bool
) -> int:
    net = parse_file(path)
    if not net.candidates:
        print("ОШИБКА: в файле нет ни одной строки 'candidate ...'", file=sys.stderr)
        return 1
    source_text = Path(path).read_text(encoding="utf-8-sig")
    candidate_lines = [
        raw
        for raw in source_text.splitlines()
        if re.match(r"^candidate\b", raw.split("#", 1)[0].strip())
    ]
    if len(candidate_lines) != len(net.candidates):
        print("ОШИБКА: не удалось сопоставить candidate-строки", file=sys.stderr)
        return 1
    fixed = list(net.reactions)
    candidates = list(net.candidates)
    limit = len(candidates) if max_size is None else min(max_size, len(candidates))
    found = None
    attempts = 0
    for size in range(0, limit + 1):
        for combo in itertools.combinations(range(len(candidates)), size):
            if not fixed and not combo:
                continue
            attempts += 1
            chosen = fixed + [candidates[i] for i in combo]
            clone = Network(
                name=net.name,
                species=list(net.species),
                init=list(net.init),
                reactions=chosen,
                claims=copy.deepcopy(net.claims),
                source_path=net.source_path,
                extra_inits=[list(s) for s in net.extra_inits],
            )
            try:
                for scenario in clone.scenarios:
                    probe = Network(
                        name=clone.name,
                        species=clone.species,
                        init=list(scenario),
                        reactions=clone.reactions,
                        claims=clone.claims,
                        source_path=clone.source_path,
                    )
                    validate_network(probe)
                ems = emit_all_lean(clone, cap=cap)
            except ReaError:
                continue
            found = (combo, ems)
            break
        if found is not None:
            break
    if found is None:
        print(
            f"ОШИБКА: проверено {attempts} подмножеств candidate-реакций, "
            f"ни одно не удовлетворяет всем утверждениям",
            file=sys.stderr,
        )
        return 1
    combo, ems = found
    if output:
        out_path = Path(output)
    else:
        out_path = Path(path).with_name(Path(path).stem + ".solved.rea")
    _write_solved_source(source_text, list(combo), candidate_lines, out_path)
    names = ", ".join(candidates[i].name for i in combo)
    certs = sum(len(e.certificates) for e in ems)
    print(
        f"Найдено решение: candidate {{{names}}} "
        f"(реакций {len(fixed) + len(combo)}, сценариев {len(ems)}, утверждений {certs}); "
        f"все сертификаты построены."
    )
    print(f"Записано: {out_path}")
    if verify:
        return cmd_build([str(out_path)], cap, True)
    print(f"Проверить в Lean: python -m rea_lang build {out_path}")
    return 0


# ---------------------------------------------------------------------- main
def build_arg_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="rea",
        description="Rea: язык химических реакционных сетей с доказательствами в Lean 4",
    )
    p.add_argument("--version", action="version", version=f"rea {__version__}")
    sub = p.add_subparsers(dest="cmd", required=True)

    d = sub.add_parser("discover", help="найти кандидаты: инварианты, сифоны, ранжирования, тупики")
    d.add_argument("file")
    d.add_argument("--cap", type=int, default=20000)

    s = sub.add_parser("sim", help="стохастически промоделировать сеть (Gillespie)")
    s.add_argument("file")
    s.add_argument("--steps", type=int, default=15)
    s.add_argument("--seed", type=int, default=None)

    c = sub.add_parser("certify", help="экспортировать сертификаты в JSON (rea-cert/1)")
    c.add_argument("file")
    c.add_argument("-o", "--output", default=None, help="файл JSON (по умолчанию stdout)")
    c.add_argument("--cap", type=int, default=20000)

    cc = sub.add_parser("check-cert", help="независимо проверить JSON сертификата (rea-cert/1)")
    cc.add_argument("file")
    cc.add_argument("--cap", type=int, default=20000)
    cc.add_argument(
        "--strict",
        action="store_true",
        help="считать символические утверждения, не проверяемые перебором, ошибкой",
    )

    syn = sub.add_parser("synthesize", help="CEGIS-синтез: подобрать реакции из candidate-пула под утверждения")
    syn.add_argument("file")
    syn.add_argument("-o", "--output", default=None, help="куда записать решённую .rea")
    syn.add_argument("--cap", type=int, default=20000)
    syn.add_argument("--max-size", type=int, default=None, help="максимум candidate-реакций в решении")
    syn.add_argument("--verify", action="store_true", help="сразу проверить решение через Lean")

    b = sub.add_parser("build", help="сгенерировать Lean-доказательства и проверить их через lake build")
    b.add_argument("files", nargs="+", help="файлы .rea или шаблоны вроде examples/*.rea")
    b.add_argument("--cap", type=int, default=20000)
    b.add_argument("--no-verify", action="store_true", help="только сгенерировать .lean, не запускать lake")

    return p


def main(argv: list[str] | None = None) -> int:
    _utf8_stdio()
    parser = build_arg_parser()
    args = parser.parse_args(argv)
    if getattr(args, "cap", 1) < 1:
        print("ОШИБКА: --cap должен быть >= 1", file=sys.stderr)
        return 2
    try:
        if args.cmd == "discover":
            net = parse_file(args.file)
            return cmd_discover(net, args.cap)
        if args.cmd == "sim":
            net = parse_file(args.file)
            return cmd_sim(net, args.steps, args.seed)
        if args.cmd == "certify":
            net = parse_file(args.file)
            doc = certificate_document(net, cap=args.cap)
            text = json.dumps(doc, ensure_ascii=False, indent=2)
            if args.output:
                with open(args.output, "w", encoding="utf-8", newline="\n") as f:
                    f.write(text + "\n")
                print(f"Записано: {args.output} (схема {doc['schema']}, модулей {len(doc['modules'])})")
            else:
                print(text)
            return 0
        if args.cmd == "check-cert":
            with open(args.file, "r", encoding="utf-8") as f:
                try:
                    doc = json.load(f)
                except json.JSONDecodeError as exc:
                    raise CheckError(f"некорректный JSON: {exc}") from None
            report = verify_document(
                doc, cap=args.cap, allow_kernel_only=not args.strict
            )
            msg = f"OK: независимо проверено утверждений: {report.checked}"
            if report.kernel_only:
                msg += (
                    f"; только ядром Lean (символьно, вне перебора): "
                    f"{len(report.kernel_only)}"
                )
            print(msg)
            return 0
        if args.cmd == "build":
            return cmd_build(args.files, args.cap, not args.no_verify)
        if args.cmd == "synthesize":
            return cmd_synthesize(args.file, args.output, args.cap, args.max_size, args.verify)
    except (ReaError, CheckError) as e:
        print(f"ОШИБКА: {e}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("Прервано.", file=sys.stderr)
        return 130
    parser.print_help()
    return 2
