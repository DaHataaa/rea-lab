from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass(frozen=True)
class Reaction:
    """One reaction `react -> prod`, optionally guarded by `unless` thresholds.

    `limits[s] = 0` means no guard on species s; `limits[s] = k > 0` means the
    reaction is enabled only when `x s < k` (so `k = 1` is "species absent").
    """

    name: str
    react: tuple[int, ...]
    prod: tuple[int, ...]
    line: int = 0
    limits: tuple[int, ...] = ()
    guards: tuple[tuple[tuple[int, ...], int], ...] = ()
    rate: float = 1.0

    def pretty(self, species: list[str]) -> str:
        def side(vec: tuple[int, ...]) -> str:
            parts = []
            for name, k in zip(species, vec):
                if k == 1:
                    parts.append(name)
                elif k > 1:
                    parts.append(f"{k} {name}")
            return " + ".join(parts) if parts else "0"

        def lin(w: tuple[int, ...]) -> str:
            parts: list[str] = []
            for name, k in zip(species, w):
                if k == 0:
                    continue
                sign = "+" if k > 0 else "-"
                mag = abs(k)
                term = name if mag == 1 else f"{mag} {name}"
                if not parts:
                    parts.append(term if k > 0 else f"-{term}")
                else:
                    parts.append(f" {sign} {term}")
            return "".join(parts) if parts else "0"

        head = self.name + (f" [rate = {self.rate:g}]" if self.rate != 1.0 else "")
        text = f"{head}: {side(self.react)} -> {side(self.prod)}"
        if self.limits and any(self.limits):
            items = []
            for s, k in zip(species, self.limits):
                if k == 1:
                    items.append(s)
                elif k > 1:
                    items.append(f"{s} >= {k}")
            text += " unless " + ", ".join(items)
        if self.guards:
            text += " when " + ", ".join(f"{lin(w)} <= {rhs}" for w, rhs in self.guards)
        return text


def limits_of(rxn: Reaction, n: int) -> tuple[int, ...]:
    """Inhibitor threshold row of a reaction padded to length n (0 = no limit)."""
    if len(rxn.limits) == n:
        return rxn.limits
    return tuple(rxn.limits) + (0,) * max(0, n - len(rxn.limits))


@dataclass
class Claim:
    """A machine-checked statement about the network."""

    kind: str
    name: str
    line: int
    payload: Any = None


@dataclass
class Network:
    name: str
    species: list[str]
    init: list[int]
    reactions: list[Reaction]
    claims: list[Claim] = field(default_factory=list)
    source_path: str | None = None
    extra_inits: list[list[int]] = field(default_factory=list)
    candidates: list[Reaction] = field(default_factory=list)

    @property
    def scenarios(self) -> list[list[int]]:
        return [self.init] + [list(s) for s in self.extra_inits]

    @property
    def n(self) -> int:
        return len(self.species)

    @property
    def m(self) -> int:
        return len(self.reactions)

    def format_state(self, state: tuple[int, ...] | list[int], named: bool = True) -> str:
        if named:
            return ", ".join(f"{s}={v}" for s, v in zip(self.species, state))
        return "(" + ", ".join(str(v) for v in state) + ")"

    def format_linear(self, weights: tuple[int, ...] | list[int], const: int | None = None) -> str:
        parts: list[str] = []
        for name, w in zip(self.species, weights):
            if w == 0:
                continue
            sign = "+" if w > 0 else "-"
            mag = abs(w)
            term = name if mag == 1 else f"{mag} {name}"
            if not parts:
                parts.append(term if w > 0 else f"-{term}")
            else:
                parts.append(f" {sign} {term}")
        text = "".join(parts) if parts else "0"
        if const is not None:
            text += f" = {const}"
        return text


def format_affine(net: Network, weights: tuple[int, ...] | list[int], const: int) -> str:
    """Render `weights · x + const` in a compact user-facing form."""
    base = net.format_linear(weights)
    if const == 0:
        return base
    if base == "0":
        return str(const)
    return base + (f" + {const}" if const > 0 else f" - {abs(const)}")


# Formula AST:
#   ("cmp", op, (weightsL, constL), (weightsR, constR))
#   ("not", f) | ("and", f, g) | ("or", f, g) | ("imp", f, g) | ("const", bool)
def format_formula(net: Network, node) -> str:
    """Human-readable formula (used in messages and claim summaries)."""
    tag = node[0]
    if tag == "cmp":
        _, op, (wl, cl), (wr, cr) = node
        return f"{format_affine(net, wl, cl)} {op} {format_affine(net, wr, cr)}"
    if tag == "not":
        return f"not ({format_formula(net, node[1])})"
    if tag in ("and", "or", "imp"):
        sym = {"and": "and", "or": "or", "imp": "=>"}[tag]
        return f"({format_formula(net, node[1])} {sym} {format_formula(net, node[2])})"
    if tag == "const":
        return "true" if node[1] else "false"
    raise ValueError(f"unknown formula node: {tag}")


def claim_summary(net: Network, claim: Claim) -> str:
    """Human-readable one-line summary of a claim."""
    k = claim.kind
    if k == "invariant":
        return f"invariant {claim.name}: " + net.format_linear(claim.payload["weights"], claim.payload["const"])
    if k in ("siphon", "trap"):
        names = [net.species[i] for i, b in enumerate(claim.payload["mask"]) if b]
        return f"{k} {claim.name}: {{{', '.join(names)}}}"
    if k == "ranking":
        w = claim.payload["weights"]
        return f"ranking {claim.name}: " + (net.format_linear(w) if w is not None else "(auto)")
    if k == "converge":
        p = claim.payload
        if "target" in p:
            goal = net.format_state(p["target"], named=False)
        else:
            goal = format_formula(net, p["formula"])
        rk = net.format_linear(p["weights"]) if p["weights"] is not None else "auto"
        return f"converge {claim.name}: {rk} -> {goal}"
    if k == "bound":
        return f"bound {claim.name}: " + net.format_linear(claim.payload["weights"])
    if k == "lyapunov":
        return f"lyapunov {claim.name}: " + net.format_linear(claim.payload["weights"])
    if k in ("always", "ef", "eg"):
        return f"{k} {claim.name}: {format_formula(net, claim.payload['formula'])}"
    if k in ("reachable-if", "unreachable-if"):
        return f"{k} {claim.name}: {format_formula(net, claim.payload['formula'])}"
    if k in ("reachable", "unreachable", "unique-deadlock"):
        return f"{k} {claim.name}: {net.format_state(claim.payload['target'], named=False)}"
    if k == "inevitable":
        p = claim.payload
        rk = net.format_linear(p["weights"]) if p["weights"] is not None else "auto"
        return f"inevitable {claim.name}: {rk} -> {format_formula(net, p['formula'])}"
    if k in ("fair", "strong-fair"):
        p = claim.payload
        rk = p["reaction"] if p["reaction"] is not None else "auto"
        return f"{k} {claim.name}: {rk} -> {format_formula(net, p['formula'])}"
    if k in ("can-fire", "dead-reaction"):
        return f"{k} {claim.name}: {claim.payload['reaction']}"
    if k == "leads-to":
        p = claim.payload
        return (
            f"leads-to {claim.name}: {format_formula(net, p['from'])} -> "
            f"{format_formula(net, p['to'])}"
        )
    if k == "until":
        p = claim.payload
        return (
            f"until {claim.name}: {format_formula(net, p['stay'])} "
            f"until {format_formula(net, p['reach'])}"
        )
    if k == "release":
        p = claim.payload
        return (
            f"release {claim.name}: {format_formula(net, p['trigger'])} "
            f"release {format_formula(net, p['hold'])}"
        )
    return f"{k} {claim.name}"
