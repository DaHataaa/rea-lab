#!/usr/bin/env python3
"""Deterministic generator of the verification corpus (`corpus/*.rea`).

Every generated network gets only claims that are *actually true* and that the
compiler can resolve into a certificate.  After generation, run:

    python -m rea_lang build corpus/*.rea

and Lean's kernel re-checks every single claim.

Families:
  * CorpusGate*  -- dual-rail molecular logic gates (AND, OR, XOR, NOT);
  * CorpusRev*   -- reversible token-walk networks (deadlock-free, cyclic);
  * CorpusMass*  -- random mass-preserving (total-molecule-conserving) CRNs;
  * CorpusRand*  -- unrestricted small random CRNs with finite reachable sets.
"""

from __future__ import annotations

import itertools
import random
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from rea_lang import native  # noqa: E402
from rea_lang.analysis import (  # noqa: E402
    acyclic_ranks,
    bfs,
    deadlocks,
    discover_rankings,
    discover_siphons,
    enabled,
    find_cycle,
    nullspace_invariants,
)
from rea_lang.ast import Network, Reaction  # noqa: E402
from rea_lang.errors import ReaError  # noqa: E402
from rea_lang.lean_emit import emit_lean  # noqa: E402
from rea_lang.parser import parse_text  # noqa: E402

CORPUS = ROOT / "corpus"
MAX_CORPUS_STATES = 80


def _side(vec, species):
    parts = []
    for name, k in zip(species, vec):
        if k == 1:
            parts.append(name)
        elif k > 1:
            parts.append(f"{k} {name}")
    return " + ".join(parts) if parts else "0"


def _mask_names(mask, species):
    return ", ".join(s for s, b in zip(species, mask) if b)


def build_claims(net: Network) -> list[str] | None:
    """Derive a rich set of true, certifiable claims for a small finite net."""
    res = bfs(net, cap=2000)
    if not res.exhausted:
        return None
    states = res.states
    if not (2 <= len(states) <= MAX_CORPUS_STATES):
        return None
    if not _enabled_any(net, tuple(net.init)):
        return None
    init = tuple(net.init)
    if init not in res.parent:
        return None

    lines: list[str] = []

    # --- P-invariants and bounds
    invs = nullspace_invariants(net)
    for i, y in enumerate(invs[:2], start=1):
        c = sum(a * b for a, b in zip(y, net.init))
        lines.append(f"check invariant inv{i}: {net.format_linear(y, c)}")
        if all(v >= 0 for v in y) and any(v > 0 for v in y):
            lines.append(f"check bound bound{i}: {net.format_linear(y)}")

    # --- linear ranking (if one exists)
    ranks = discover_rankings(net, limit=1)
    if ranks:
        lines.append(f"check ranking rank1: {net.format_linear(ranks[0])}")

    # --- termination / nontermination: acyclic table ranking or explicit cycle
    if acyclic_ranks(net, states) is not None:
        lines.append("check acyclic acyclic1")
    else:
        _, cyc_states, _, _ = find_cycle(net, cap=2000)
        if cyc_states:
            lines.append("check cycle cyc1")

    # --- siphons / traps
    for i, m in enumerate(discover_siphons(net, marked=False, limit=2), start=1):
        if not any(net.init[j] > 0 for j, b in enumerate(m) if b):
            lines.append(f"check siphon siphon{i}: {_mask_names(m, net.species)}")
    for i, m in enumerate(discover_siphons(net, marked=True, limit=2), start=1):
        if any(net.init[j] > 0 for j, b in enumerate(m) if b):
            lines.append(f"check trap trap{i}: {_mask_names(m, net.species)}")

    # --- universal linear property: species max bound over all reachable states
    best_sp = max(range(net.n), key=lambda j: max(x[j] for x in states))
    best_max = max(x[best_sp] for x in states)
    if best_max > 0:
        lines.append(f"check always always1: {net.species[best_sp]} <= {best_max}")
        lines.append(
            f"check always always2: not ({net.species[best_sp]} > {best_max})"
        )
        lines.append(
            f"check reachable-if reachif1: {net.species[best_sp]} >= {best_max}"
        )

    # --- reachability witness: a deepest state of BFS
    target = states[-1]
    if target != init:
        lines.append("check reachable reach1: " + ", ".join(str(v) for v in target))

    # --- unreachability witness: a state outside the reachable set
    maxima = [max(x[j] for x in states) + 1 for j in range(net.n)]
    reached = set(states)
    found_bad = None
    for cand in itertools.product(*(range(m + 1) for m in maxima)):
        if cand not in reached:
            found_bad = cand
            break
    if found_bad is not None:
        lines.append("check unreachable unreach1: " + ", ".join(str(v) for v in found_bad))

    # --- deadlock properties
    dls = deadlocks(net, states)
    if not dls:
        lines.append("check deadlock-free dlfree")
    elif len(dls) == 1:
        lines.append("check unique-deadlock uniq: " + ", ".join(str(v) for v in dls[0]))

    # --- reaction-level properties: dead transitions and fireable transitions
    for ri, rxn in enumerate(net.reactions):
        if not any(enabled(net, ri, x) for x in states):
            lines.append(f"check dead-reaction deadreact1: {rxn.name}")
            break
    for ri, rxn in enumerate(net.reactions):
        if any(enabled(net, ri, x) for x in states):
            lines.append(f"check can-fire canfire1: {rxn.name}")
            break

    # --- explicit reachable set (and, for small sets, its exact characterization)
    lines.append("check explore explore")
    if len(states) <= 8:
        lines.append("check exact exact1")
    return lines


def _enabled_any(net: Network, x) -> bool:
    from rea_lang.analysis import enabled_reactions

    return bool(enabled_reactions(net, tuple(x)))


def net_to_text(net: Network, claims: list[str], comment: str) -> str:
    out: list[str] = []
    out.append(comment)
    out.append(f"network {net.name}")
    out.append("")
    out.append("species " + ", ".join(net.species))
    out.append("init " + ", ".join(f"{s} = {v}" for s, v in zip(net.species, net.init)))
    out.append("")
    for rxn in net.reactions:
        rtxt = f"reaction {rxn.name}: {_side(rxn.react, net.species)} -> {_side(rxn.prod, net.species)}"
        if rxn.limits and any(rxn.limits):
            items = []
            for s, k in zip(net.species, rxn.limits):
                if k == 1:
                    items.append(s)
                elif k > 1:
                    items.append(f"{s} >= {k}")
            rtxt += " unless " + ", ".join(items)
        out.append(rtxt)
    out.append("")
    out.extend(claims)
    out.append("")
    return "\n".join(out)


def emit_corpus_file(net: Network, comment: str) -> str | None:
    claims = build_claims(net)
    if not claims:
        return None
    text = net_to_text(net, claims, comment)
    try:
        parsed = parse_text(text, path=f"{net.name}.rea")
        emit_lean(parsed, cap=20000)
    except ReaError as e:
        print(f"skip {net.name}: {e}", file=sys.stderr)
        return None
    return text


# --------------------------------------------------------------------- gates
def gate_net(name: str, kind: str) -> Network:
    if kind == "not":
        species = ["xT", "xF", "zT", "zF"]
        reactions = [
            Reaction("not_t", (1, 0, 0, 0), (0, 0, 0, 1)),
            Reaction("not_f", (0, 1, 0, 0), (0, 0, 1, 0)),
        ]
        return Network(name, species, [1, 0, 0, 0], reactions)
    species = ["xT", "xF", "yT", "yF", "zT", "zF"]
    if kind == "and":
        truth = {(0, 0): 0, (0, 1): 0, (1, 0): 0, (1, 1): 1}
    elif kind == "or":
        truth = {(0, 0): 0, (0, 1): 1, (1, 0): 1, (1, 1): 1}
    elif kind == "xor":
        truth = {(0, 0): 0, (0, 1): 1, (1, 0): 1, (1, 1): 0}
    else:
        raise ValueError(kind)
    rx = []
    # xs: 1 = xT, 0 = xF ; ys: 1 = yT, 0 = yF ; out 1 = zT, 0 = zF
    for (xs, ys), out in truth.items():
        react = [0, 0, 0, 0, 0, 0]
        react[0 if xs == 1 else 1] = 1
        react[2 if ys == 1 else 3] = 1
        prod = [0, 0, 0, 0, 0, 0]
        prod[4 if out == 1 else 5] = 1
        rx.append(Reaction(f"gate_{xs}{ys}", tuple(react), tuple(prod)))
    init = [1, 0, 1, 0, 0, 0]
    return Network(name, species, init, rx)


# ------------------------------------------------------------- random families
def reversible_net(rng: random.Random, name: str, idx: int) -> Network:
    n = rng.choice([4, 5])
    k_total = rng.randint(3, 5 if n == 4 else 4)
    species = [f"S{i}" for i in range(n)]
    edges = set()
    # a bidirectional cycle makes the graph strongly connected
    for i in range(n):
        a, b = i, (i + 1) % n
        edges.add((a, b))
        edges.add((b, a))
    for _ in range(rng.randint(1, 3)):
        a, b = rng.sample(range(n), 2)
        edges.add((a, b))
    reactions = []
    for j, (a, b) in enumerate(sorted(edges)):
        react = [0] * n
        prod = [0] * n
        react[a] = 1
        prod[b] = 1
        reactions.append(Reaction(f"move{j}", tuple(react), tuple(prod)))
    init = [0] * n
    init[0] = k_total
    return Network(name, species, init, reactions)


def _random_composition(rng: random.Random, total: int, n: int) -> tuple[int, ...]:
    # stars and bars: choose n-1 cut positions among total+n-1 slots
    cuts = sorted(rng.sample(range(total + n - 1), n - 1))
    parts = []
    prev = -1
    for c in cuts + [total + n - 1]:
        parts.append(c - prev - 1)
        prev = c
    return tuple(parts)


def mass_net(rng: random.Random, name: str) -> Network:
    n = rng.choice([3, 4])
    k_total = rng.randint(3, 5)
    species = [f"S{i}" for i in range(n)]
    init = [0] * n
    init[0] = k_total
    m = rng.randint(2, 4)
    reactions: list[Reaction] = []
    seen = set()
    attempts = 0
    while len(reactions) < m and attempts < 200:
        attempts += 1
        order = rng.choice([1, 1, 2, 2])
        if order > k_total:
            continue
        react = _random_composition(rng, order, n)
        prod = _random_composition(rng, order, n)
        if react == prod:
            continue
        if (react, prod) in seen:
            continue
        seen.add((react, prod))
        limits = [0] * n
        if rng.random() < 0.3:
            candidates = [i for i in range(n) if react[i] == 0]
            if candidates:
                limits[rng.choice(candidates)] = rng.choice([1, 1, 2])
        reactions.append(
            Reaction(
                f"r{len(reactions) + 1}",
                react,
                prod,
                limits=tuple(limits) if any(limits) else (),
            )
        )
    return Network(name, species, init, reactions)


def rand_net(rng: random.Random, name: str) -> Network:
    n = rng.choice([2, 3])
    species = [f"S{i}" for i in range(n)]
    init = [rng.randint(1, 2)] + [rng.randint(0, 2) for _ in range(n - 1)]
    m = rng.randint(2, 3)
    reactions: list[Reaction] = []
    for i in range(m):
        while True:
            react = tuple(rng.randint(0, 2) for _ in range(n))
            prod = tuple(rng.randint(0, 2) for _ in range(n))
            if any(react) and any(prod) and react != prod:
                break
        reactions.append(Reaction(f"r{i + 1}", react, prod))
    return Network(name, species, init, reactions)


def main() -> int:
    CORPUS.mkdir(exist_ok=True)
    for old in CORPUS.glob("Corpus*.rea"):
        old.unlink()

    rng = random.Random(20261224)
    files: dict[str, str] = {}

    # gates
    for kind, cap_name in (("and", "And"), ("or", "Or"), ("xor", "Xor"), ("not", "Not")):
        name = f"CorpusGate{cap_name}"
        net = gate_net(name, kind)
        text = emit_corpus_file(
            net,
            f"# Corpus: dual-rail molecular gate {kind.upper()} (auto-generated).\n"
            f"# Generated by scripts/gen_corpus.py; every claim is checked by Lean.",
        )
        if text:
            files[name] = text

    # reversible token walks
    rev_count = 0
    tries = 0
    while rev_count < 5 and tries < 50:
        tries += 1
        name = f"CorpusRev{rev_count + 1:02d}"
        net = reversible_net(rng, name, rev_count)
        text = emit_corpus_file(
            net,
            "# Corpus: reversible token-walk CRN (mass-conserving, cyclic, deadlock-free).\n"
            "# Generated by scripts/gen_corpus.py.",
        )
        if text:
            files[name] = text
            rev_count += 1

    # mass-preserving random CRNs
    mass_count = 0
    tries = 0
    while mass_count < 10 and tries < 500:
        tries += 1
        name = f"CorpusMass{mass_count + 1:02d}"
        net = mass_net(rng, name)
        text = emit_corpus_file(
            net,
            "# Corpus: random mass-preserving CRN (total molecule count is an invariant).\n"
            "# Generated by scripts/gen_corpus.py.",
        )
        if text:
            files[name] = text
            mass_count += 1

    # arbitrary small random CRNs with finite reachable sets
    rand_count = 0
    tries = 0
    while rand_count < 5 and tries < 2000:
        tries += 1
        name = f"CorpusRand{rand_count + 1:02d}"
        net = rand_net(rng, name)
        text = emit_corpus_file(
            net,
            "# Corpus: random small CRN with a finite reachable set.\n"
            "# Generated by scripts/gen_corpus.py.",
        )
        if text:
            files[name] = text
            rand_count += 1

    for name, text in files.items():
        (CORPUS / f"{name}.rea").write_text(text, encoding="utf-8", newline="\n")

    # summary
    total_claims = 0
    for name, text in files.items():
        nc = sum(1 for ln in text.splitlines() if ln.strip().startswith("check "))
        total_claims += nc
    print(
        f"Generated {len(files)} corpus networks, {total_claims} claims "
        f"(native BFS: {native.available()})."
    )
    if len(files) < 20:
        print("WARNING: fewer networks than expected; see skip messages above.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
