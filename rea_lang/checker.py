"""Independent reference checker for the `rea-cert/1` JSON format.

This module deliberately imports nothing from the generator (`parser`,
`analysis`, `lean_emit`, `export`).  It re-implements the transition semantics
and checks each certificate payload directly from the JSON document.  The Lean
kernel remains the formal trust anchor; this checker is a second, independent
implementation used for regression testing, CI and external auditing.

Claims whose proof relies on symbolic reasoning over an infinite state space
(currently `always` after the BFS cap is exceeded) are reported as
`kernel-only` rather than silently accepted.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

SCHEMA = "rea-cert/1"


class CheckError(Exception):
    """A certificate failed independent verification."""


@dataclass
class CheckReport:
    checked: int
    kernel_only: list[str]


def _require(cond: bool, message: str) -> None:
    if not cond:
        raise CheckError(message)


def _cmp(op: str, a: int, b: int) -> bool:
    if op == "<=":
        return a <= b
    if op == ">=":
        return a >= b
    if op == "<":
        return a < b
    if op == ">":
        return a > b
    if op == "=":
        return a == b
    if op == "!=":
        return a != b
    raise CheckError(f"unknown comparison operator {op!r}")


def _lin(weights: list[int], x: tuple[int, ...], const: int = 0) -> int:
    _require(len(weights) == len(x), "linear expression has wrong number of species")
    return sum(a * b for a, b in zip(weights, x)) + const


def eval_formula(node: Any, x: tuple[int, ...]) -> bool:
    _require(isinstance(node, list) and node, "malformed formula AST")
    tag = node[0]
    if tag == "cmp":
        _require(len(node) == 4 and isinstance(node[1], str), "malformed comparison")
        op = node[1]
        left, right = node[2], node[3]
        _require(isinstance(left, list) and len(left) == 2, "malformed left affine form")
        _require(isinstance(right, list) and len(right) == 2, "malformed right affine form")
        return _cmp(op, _lin(left[0], x, left[1]), _lin(right[0], x, right[1]))
    if tag == "not":
        _require(len(node) == 2, "malformed not")
        return not eval_formula(node[1], x)
    if tag == "and":
        _require(len(node) == 3, "malformed and")
        return eval_formula(node[1], x) and eval_formula(node[2], x)
    if tag == "or":
        _require(len(node) == 3, "malformed or")
        return eval_formula(node[1], x) or eval_formula(node[2], x)
    if tag == "imp":
        _require(len(node) == 3, "malformed implication")
        return (not eval_formula(node[1], x)) or eval_formula(node[2], x)
    if tag == "const":
        _require(len(node) == 2 and isinstance(node[1], bool), "malformed const")
        return node[1]
    raise CheckError(f"unknown formula node {tag!r}")


def enabled(rxn: dict, x: tuple[int, ...]) -> bool:
    react = rxn["react"]
    prod = rxn.get("prod", [0] * len(react))
    limits = rxn.get("limits", [0] * len(react))
    _require(len(prod) == len(react) == len(limits), "reaction vector length mismatch")
    for i, need in enumerate(react):
        if need > x[i]:
            return False
        lim = limits[i]
        if lim and x[i] >= lim:
            return False
    for guard in rxn.get("guards", []):
        _require(isinstance(guard, list) and len(guard) == 2, "malformed guard")
        weights, rhs = guard
        if _lin(weights, x) > rhs:
            return False
    return True


def fire(rxn: dict, x: tuple[int, ...]) -> tuple[int, ...]:
    react = rxn["react"]
    prod = rxn["prod"]
    _require(len(react) == len(x) == len(prod), "reaction/state dimension mismatch")
    return tuple(x[i] - react[i] + prod[i] for i in range(len(x)))


def _enabled_reactions(net: dict, x: tuple[int, ...]) -> list[int]:
    return [r for r, rxn in enumerate(net["reactions"]) if enabled(rxn, x)]


@dataclass
class Graph:
    states: list[tuple[int, ...]]
    adj: list[list[tuple[int, int]]]
    index: dict[tuple[int, ...], int]
    exhausted: bool


def build_graph(
    net: dict,
    init: tuple[int, ...],
    cap: int,
    allowed=None,
    stop_expand=None,
) -> Graph:
    """BFS from `init`; both restrictions are optional.  `exhausted` is false
    if the cap was exceeded while new states were still discovered."""
    states = [init]
    index = {init: 0}
    adj: list[list[tuple[int, int]]] = [[]]
    head = 0
    truncated = False
    while head < len(states):
        x = states[head]
        i = head
        head += 1
        if stop_expand is not None and stop_expand(x):
            continue
        for ridx, rxn in enumerate(net["reactions"]):
            if not enabled(rxn, x):
                continue
            y = fire(rxn, x)
            if allowed is not None and not allowed(y):
                continue
            if y not in index:
                if len(states) >= cap:
                    truncated = True
                    continue
                index[y] = len(states)
                states.append(y)
                adj.append([])
            adj[i].append((ridx, index[y]))
    return Graph(states, adj, index, not truncated)


def _require_finite(g: Graph, what: str) -> None:
    _require(
        g.exhausted,
        f"{what}: BFS exceeded the cap; exhaustive finite check is required",
    )


def _has_cycle(adj: list[list[tuple[int, int]]], active: set[int] | None = None) -> bool:
    if active is None:
        active = set(range(len(adj)))
    indeg = {i: 0 for i in active}
    for i in active:
        for _r, j in adj[i]:
            if j in active:
                indeg[j] += 1
    queue = [i for i in active if indeg[i] == 0]
    seen = 0
    while queue:
        i = queue.pop()
        seen += 1
        for _r, j in adj[i]:
            if j in active:
                indeg[j] -= 1
                if indeg[j] == 0:
                    queue.append(j)
    return seen != len(active)


def _reachable_in(
    adj: list[list[tuple[int, int]]],
    start: int,
    target: int,
    active: set[int],
) -> bool:
    if start == target:
        return True
    seen = {start}
    stack = [start]
    while stack:
        i = stack.pop()
        for _r, j in adj[i]:
            if j in active and j not in seen:
                if j == target:
                    return True
                seen.add(j)
                stack.append(j)
    return False


def _cycle_with_reaction(
    adj: list[list[tuple[int, int]]], active: set[int], ridx: int
) -> bool:
    for i in active:
        for r, j in adj[i]:
            if r == ridx and j in active and _reachable_in(adj, j, i, active):
                return True
    return False


def _reaction_indices(net: dict, payload: dict) -> list[int]:
    idx = payload.get("index")
    if isinstance(idx, int):
        _require(0 <= idx < len(net["reactions"]), "reaction index out of range")
        return [idx]
    rname = payload.get("reaction")
    if isinstance(rname, str) and rname:
        for i, rxn in enumerate(net["reactions"]):
            if rxn.get("name") == rname:
                return [i]
        raise CheckError(f"reaction {rname!r} not found in network")
    return list(range(len(net["reactions"])))


# --------------------------------------------------------------- static checks
def _check_invariant(net: dict, init: tuple[int, ...], p: dict) -> None:
    w = p["weights"]
    _require(len(w) == len(init), "invariant weights dimension mismatch")
    _require(_lin(w, init) == p["const"], "invariant is false in initial state")
    for rxn in net["reactions"]:
        delta = sum(a * (pr - re) for a, re, pr in zip(w, rxn["react"], rxn["prod"]))
        _require(delta == 0, f"reaction {rxn.get('name')} changes invariant by {delta:+d}")


def _check_bound(net: dict, init: tuple[int, ...], p: dict) -> None:
    w = p["weights"]
    _require(len(w) == len(init), "bound weights dimension mismatch")
    _require(all(a >= 0 for a in w), "bound weights must be non-negative")
    for rxn in net["reactions"]:
        delta = sum(a * (pr - re) for a, re, pr in zip(w, rxn["react"], rxn["prod"]))
        _require(delta == 0, f"reaction {rxn.get('name')} changes bound linear form by {delta:+d}")


def _check_siphon(net: dict, init: tuple[int, ...], p: dict) -> None:
    mask = p["mask"]
    _require(len(mask) == len(init), "siphon mask dimension mismatch")
    _require(all(isinstance(b, bool) for b in mask), "siphon mask must be boolean")
    _require(
        all(init[i] == 0 for i in range(len(mask)) if mask[i]),
        "siphon is not empty in the initial state",
    )
    for rxn in net["reactions"]:
        if any(mask[i] and rxn["prod"][i] > 0 for i in range(len(mask))):
            _require(
                any(mask[i] and rxn["react"][i] > 0 for i in range(len(mask))),
                f"reaction {rxn.get('name')} violates siphon closure",
            )


def _check_trap(net: dict, init: tuple[int, ...], p: dict) -> None:
    mask = p["mask"]
    _require(len(mask) == len(init), "trap mask dimension mismatch")
    _require(all(isinstance(b, bool) for b in mask), "trap mask must be boolean")
    _require(
        any(mask[i] and init[i] > 0 for i in range(len(mask))),
        "trap is not marked in the initial state",
    )
    for rxn in net["reactions"]:
        if any(mask[i] and rxn["react"][i] > 0 for i in range(len(mask))):
            _require(
                any(mask[i] and rxn["prod"][i] > 0 for i in range(len(mask))),
                f"reaction {rxn.get('name')} violates trap closure",
            )


def _check_lyapunov(net: dict, init: tuple[int, ...], p: dict) -> None:
    w = p["weights"]
    _require(isinstance(w, list) and len(w) == len(init), "lyapunov weights dimension mismatch")
    for rxn in net["reactions"]:
        delta = sum(a * (pr - re) for a, re, pr in zip(w, rxn["react"], rxn["prod"]))
        _require(
            delta <= 0,
            f"reaction {rxn.get('name')} increases Lyapunov function by {delta:+d}",
        )


def _check_ranking(net: dict, init: tuple[int, ...], p: dict) -> None:
    w = p["weights"]
    _require(isinstance(w, list) and len(w) == len(init), "ranking weights dimension mismatch")
    _require(all(a >= 0 for a in w), "ranking weights must be non-negative")
    for rxn in net["reactions"]:
        react = sum(a * b for a, b in zip(w, rxn["react"]))
        prod = sum(a * b for a, b in zip(w, rxn["prod"]))
        _require(
            prod + 1 <= react,
            f"potential does not decrease on reaction {rxn.get('name')}: {react} -> {prod}",
        )


# ----------------------------------------------------------- temporal checks
def _deadlock_indices(g: Graph) -> list[int]:
    return [i for i, edges in enumerate(g.adj) if not edges]


def _check_converge(net: dict, g: Graph, p: dict) -> None:
    _require_finite(g, "converge")
    _require(not _has_cycle(g.adj), "reachable transition graph contains a cycle")
    dls = _deadlock_indices(g)
    if "target" in p:
        target = tuple(p["target"])
        for i in dls:
            _require(g.states[i] == target, f"deadlock {g.states[i]} differs from target {target}")
    else:
        formula = p["formula"]
        for i in dls:
            _require(
                eval_formula(formula, g.states[i]),
                f"deadlock {g.states[i]} does not satisfy target formula",
            )


def _check_inevitable(net: dict, g: Graph, p: dict) -> None:
    _require_finite(g, "inevitable")
    formula = p["formula"]
    for i in _deadlock_indices(g):
        _require(
            eval_formula(formula, g.states[i]),
            f"deadlock {g.states[i]} does not satisfy inevitable formula",
        )
    active = {i for i, x in enumerate(g.states) if not eval_formula(formula, x)}
    _require(
        not _has_cycle(g.adj, active),
        "outside the target formula there is a reachable cycle",
    )


def _check_always(net: dict, g: Graph, p: dict) -> str:
    formula = p["formula"]
    for i, x in enumerate(g.states):
        _require(eval_formula(formula, x), f"formula fails in reachable state {x}")
    if not g.exhausted:
        return "kernel-only"
    return "ok"


def _check_ef(g: Graph, p: dict) -> None:
    _require_finite(g, "ef")
    formula = p["formula"]
    rev: list[list[int]] = [[] for _ in g.states]
    for i, edges in enumerate(g.adj):
        for _r, j in edges:
            rev[j].append(i)
    good = {i for i, x in enumerate(g.states) if eval_formula(formula, x)}
    stack = list(good)
    while stack:
        j = stack.pop()
        for i in rev[j]:
            if i not in good:
                good.add(i)
                stack.append(i)
    _require(
        len(good) == len(g.states),
        "some reachable state cannot reach the EF target formula",
    )


def _check_eg(net: dict, init: tuple[int, ...], p: dict, cap: int) -> None:
    formula = p["formula"]
    _require(eval_formula(formula, init), "EG formula is false in the initial state")
    g = build_graph(net, init, cap, allowed=lambda x: eval_formula(formula, x))
    if _has_cycle(g.adj):
        return
    _require_finite(g, "eg")
    raise CheckError("no reachable cycle inside the EG formula")


def _check_until(net: dict, g: Graph, p: dict) -> None:
    _require_finite(g, "until")
    stay, reach = p["stay"], p["reach"]
    for i, x in enumerate(g.states):
        _require(
            eval_formula(stay, x) or eval_formula(reach, x),
            f"until violated in reachable state {x}",
        )
    for i in _deadlock_indices(g):
        _require(
            eval_formula(reach, g.states[i]),
            f"reachable deadlock {g.states[i]} does not satisfy until target",
        )
    active = {i for i, x in enumerate(g.states) if not eval_formula(reach, x)}
    _require(
        not _has_cycle(g.adj, active),
        "outside the until target there is a reachable cycle",
    )


def _check_release(net: dict, init: tuple[int, ...], p: dict, cap: int) -> None:
    trigger, hold = p["trigger"], p["hold"]
    g = build_graph(net, init, cap, stop_expand=lambda x: eval_formula(trigger, x))
    _require_finite(g, "release")
    for x in g.states:
        _require(eval_formula(hold, x), f"release hold fails before/at first trigger in {x}")


def _check_fair(net: dict, g: Graph, p: dict, strong: bool) -> None:
    _require_finite(g, "strong-fair" if strong else "fair")
    formula = p["formula"]
    for i in _deadlock_indices(g):
        _require(
            eval_formula(formula, g.states[i]),
            f"reachable deadlock {g.states[i]} does not satisfy target formula",
        )
    nonp = {i for i, x in enumerate(g.states) if not eval_formula(formula, x)}
    for ridx in _reaction_indices(net, p):
        rxn = net["reactions"][ridx]
        if not strong and not all(enabled(rxn, g.states[i]) for i in nonp):
            continue
        if _cycle_with_reaction(g.adj, nonp, ridx):
            continue
        if strong:
            disabled = {i for i in nonp if not enabled(rxn, g.states[i])}
            if _has_cycle(g.adj, disabled):
                continue
        return
    label = "strong-fair" if strong else "fair"
    raise CheckError(f"no reaction satisfies the {label} certificate conditions")


# ------------------------------------------------------------------ claims
def check_claim(net: dict, init: tuple[int, ...], claim: dict, cap: int) -> str:
    kind = claim.get("kind")
    p = claim.get("payload")
    n = len(init)
    reactions = net["reactions"]
    if kind in ("invariant", "bound", "siphon", "trap", "ranking", "lyapunov"):
        _require(isinstance(p, dict), f"{kind}: payload missing")
        if kind == "invariant":
            _check_invariant(net, init, p)
        elif kind == "bound":
            _check_bound(net, init, p)
        elif kind == "siphon":
            _check_siphon(net, init, p)
        elif kind == "trap":
            _check_trap(net, init, p)
        elif kind == "lyapunov":
            _check_lyapunov(net, init, p)
        else:
            _check_ranking(net, init, p)
        return "ok"

    # Many graph claims need a full finite BFS; reachability witnesses may
    # succeed before the cap, so build lazily below where appropriate.
    if kind == "reachable-if":
        _require(isinstance(p, dict), "reachable-if: payload missing")
        g = build_graph(net, init, cap)
        formula = p["formula"]
        for x in g.states:
            if eval_formula(formula, x):
                return "ok"
        if not g.exhausted:
            raise CheckError("reachable-if: witness not found within cap")
        raise CheckError("reachable-if: no reachable state satisfies formula")

    if kind == "reachable":
        _require(isinstance(p, dict), "reachable: payload missing")
        g = build_graph(net, init, cap)
        target = tuple(p["target"])
        _require(len(target) == n, "reachable: target dimension mismatch")
        if target in g.index:
            return "ok"
        if not g.exhausted:
            raise CheckError("reachable: witness not found within cap")
        raise CheckError("reachable: target is not reachable")

    if kind in ("can-fire", "dead-reaction"):
        _require(isinstance(p, dict), "payload missing")
        ridx = _reaction_indices(net, p)[0]
        g = build_graph(net, init, cap)
        found = any(enabled(reactions[ridx], x) for x in g.states)
        if kind == "can-fire":
            if found:
                return "ok"
            if not g.exhausted:
                raise CheckError("can-fire: witness not found within cap")
            raise CheckError("can-fire: reaction is never enabled")
        _require_finite(g, "dead-reaction")
        _require(not found, "dead-reaction: reaction is enabled in a reachable state")
        return "ok"

    g = build_graph(net, init, cap)

    if kind == "always":
        _require(isinstance(p, dict), "always: payload missing")
        return _check_always(net, g, p)

    if kind == "unreachable-if":
        _require(isinstance(p, dict), "unreachable-if: payload missing")
        _require_finite(g, "unreachable-if")
        formula = p["formula"]
        for x in g.states:
            _require(not eval_formula(formula, x), f"formula is satisfiable in reachable state {x}")
        return "ok"

    if kind == "unreachable":
        _require(isinstance(p, dict), "unreachable: payload missing")
        _require_finite(g, "unreachable")
        target = tuple(p["target"])
        _require(len(target) == n, "unreachable: target dimension mismatch")
        _require(target not in g.index, "target is reachable")
        return "ok"

    if kind == "deadlock-free":
        _require_finite(g, "deadlock-free")
        _require(not _deadlock_indices(g), "reachable deadlock exists")
        return "ok"

    if kind == "unique-deadlock":
        _require(isinstance(p, dict), "unique-deadlock: payload missing")
        _require_finite(g, "unique-deadlock")
        target = tuple(p["target"])
        dls = {g.states[i] for i in _deadlock_indices(g)}
        _require(dls == {target}, f"deadlocks {sorted(dls)} != unique target {target}")
        return "ok"

    if kind == "converge":
        _require(isinstance(p, dict), "converge: payload missing")
        _check_converge(net, g, p)
        return "ok"

    if kind == "inevitable":
        _require(isinstance(p, dict), "inevitable: payload missing")
        _check_inevitable(net, g, p)
        return "ok"

    if kind == "acyclic":
        _require_finite(g, "acyclic")
        _require(not _has_cycle(g.adj), "reachable transition graph contains a cycle")
        return "ok"

    if kind == "cycle":
        if _has_cycle(g.adj):
            return "ok"
        _require_finite(g, "cycle")
        raise CheckError("no reachable cycle found")

    if kind == "exact" or kind == "explore":
        _require_finite(g, kind)
        return "ok"

    if kind == "reversible":
        _require_finite(g, "reversible")
        rev: list[list[int]] = [[] for _ in g.states]
        for i, edges in enumerate(g.adj):
            for _r, j in edges:
                rev[j].append(i)
        seen = {0}
        stack = [0]
        while stack:
            j = stack.pop()
            for i in rev[j]:
                if i not in seen:
                    seen.add(i)
                    stack.append(i)
        _require(len(seen) == len(g.states), "not every reachable state can return to x0")
        return "ok"

    if kind == "leads-to":
        _require(isinstance(p, dict), "leads-to: payload missing")
        _require_finite(g, "leads-to")
        frm, to = p["from"], p["to"]
        for i, x in enumerate(g.states):
            if not eval_formula(frm, x):
                continue
            found = False
            seen = {i}
            stack = [i]
            while stack and not found:
                u = stack.pop()
                if eval_formula(to, g.states[u]):
                    found = True
                    break
                for _r, j in g.adj[u]:
                    if j not in seen:
                        seen.add(j)
                        stack.append(j)
            _require(found, f"from state {x} no state satisfying leads-to target is reachable")
        return "ok"

    if kind == "ef":
        _require(isinstance(p, dict), "ef: payload missing")
        _check_ef(g, p)
        return "ok"

    if kind == "eg":
        _require(isinstance(p, dict), "eg: payload missing")
        _check_eg(net, init, p, cap)
        return "ok"

    if kind == "until":
        _require(isinstance(p, dict), "until: payload missing")
        _check_until(net, g, p)
        return "ok"

    if kind == "release":
        _require(isinstance(p, dict), "release: payload missing")
        _check_release(net, init, p, cap)
        return "ok"

    if kind == "fair":
        _require(isinstance(p, dict), "fair: payload missing")
        _check_fair(net, g, p, strong=False)
        return "ok"

    if kind == "strong-fair":
        _require(isinstance(p, dict), "strong-fair: payload missing")
        _check_fair(net, g, p, strong=True)
        return "ok"

    raise CheckError(f"unsupported claim kind {kind!r}")


def _validate_network(doc: dict) -> dict:
    species = doc.get("species")
    reactions = doc.get("reactions")
    _require(isinstance(species, list), "species must be a list")
    _require(isinstance(reactions, list), "reactions must be a list")
    n = len(species)
    for r, rxn in enumerate(reactions):
        _require(isinstance(rxn, dict), f"reaction {r} must be an object")
        react = rxn.get("react")
        prod = rxn.get("prod")
        _require(isinstance(react, list) and len(react) == n, f"reaction {r}: bad react")
        _require(isinstance(prod, list) and len(prod) == n, f"reaction {r}: bad prod")
        _require(
            all(isinstance(a, int) and a >= 0 for a in react + prod),
            f"reaction {r}: stoichiometry must be non-negative integers",
        )
        limits = rxn.get("limits", [0] * n)
        _require(
            isinstance(limits, list) and len(limits) == n and all(isinstance(a, int) and a >= 0 for a in limits),
            f"reaction {r}: bad limits",
        )
        guards = rxn.get("guards", [])
        _require(isinstance(guards, list), f"reaction {r}: guards must be a list")
        for g, guard in enumerate(guards):
            _require(
                isinstance(guard, list)
                and len(guard) == 2
                and isinstance(guard[0], list)
                and len(guard[0]) == n
                and all(isinstance(a, int) for a in guard[0])
                and isinstance(guard[1], int),
                f"reaction {r} guard {g}: malformed",
            )
    return {"species": species, "reactions": reactions}


def verify_document(
    doc: Any,
    cap: int = 20000,
    allow_kernel_only: bool = True,
) -> CheckReport:
    """Independently verify a decoded `rea-cert/1` document."""
    _require(isinstance(doc, dict), "certificate document must be a JSON object")
    _require(doc.get("schema") == SCHEMA, f"unsupported schema {doc.get('schema')!r}")
    net = _validate_network(doc)
    n = len(net["species"])
    scenarios = doc.get("scenarios")
    _require(isinstance(scenarios, list), "scenarios must be a list")
    scenario_set = set()
    for s in scenarios:
        _require(isinstance(s, list) and len(s) == n, "scenario dimension mismatch")
        _require(all(isinstance(a, int) and a >= 0 for a in s), "scenario must be non-negative")
        scenario_set.add(tuple(s))
    modules = doc.get("modules")
    _require(isinstance(modules, list), "modules must be a list")
    _require(bool(modules), "document contains no modules")
    checked = 0
    kernel_only: list[str] = []
    for mod in modules:
        _require(isinstance(mod, dict), "module must be an object")
        mname = mod.get("name", "?")
        init = mod.get("init")
        _require(isinstance(init, list) and len(init) == n, f"module {mname}: bad init")
        _require(
            all(isinstance(a, int) and a >= 0 for a in init),
            f"module {mname}: init must be non-negative integers",
        )
        _require(
            tuple(init) in scenario_set,
            f"module {mname}: init is not one of the declared scenarios",
        )
        claims = mod.get("claims")
        _require(isinstance(claims, list), f"module {mname}: claims must be a list")
        seen_names: set[str] = set()
        for claim in claims:
            _require(isinstance(claim, dict), f"module {mname}: claim must be an object")
            cname = claim.get("name")
            _require(isinstance(cname, str) and cname, f"module {mname}: claim without name")
            _require(cname not in seen_names, f"module {mname}: duplicate claim {cname}")
            seen_names.add(cname)
            theorem = claim.get("theorem")
            lean = claim.get("lean", "")
            _require(isinstance(theorem, str) and theorem, f"module {mname}/{cname}: no theorem name")
            _require(
                isinstance(lean, str) and f"theorem {theorem}" in lean,
                f"module {mname}/{cname}: theorem {theorem} missing from Lean text",
            )
            _require("sorry" not in lean, f"module {mname}/{cname}: Lean text contains sorry")
            ctx = f"{mname}/{cname} ({claim.get('kind')})"
            try:
                status = check_claim(net, tuple(init), claim, cap)
            except CheckError as exc:
                raise CheckError(f"{ctx}: {exc}") from None
            except (KeyError, TypeError, IndexError, ValueError) as exc:
                raise CheckError(f"{ctx}: malformed certificate ({exc})") from None
            if status == "kernel-only":
                kernel_only.append(ctx)
                if not allow_kernel_only:
                    raise CheckError(
                        f"{ctx}: symbolic claim cannot be checked independently (requires Lean kernel)"
                    )
            else:
                checked += 1
    return CheckReport(checked=checked, kernel_only=kernel_only)
