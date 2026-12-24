"""Stable JSON export of Rea certificates (`rea certify`).

The document contains the network, every initial-state scenario, and every
generated certificate with its explicit Lean text.  The format is versioned
(`rea-cert/1`) and is intended as the input for independent checkers.
"""

from __future__ import annotations

from .ast import Network, Reaction
from .lean_emit import emit_all_lean

SCHEMA = "rea-cert/1"


def _reaction_json(rxn: Reaction) -> dict:
    return {
        "name": rxn.name,
        "react": list(rxn.react),
        "prod": list(rxn.prod),
        "limits": list(rxn.limits),
        "guards": [[list(w), rhs] for w, rhs in rxn.guards],
        "rate": rxn.rate,
    }


def certificate_document(net: Network, cap: int = 20000) -> dict:
    emitted = emit_all_lean(net, cap=cap)
    modules = []
    for em in emitted:
        mnet = em.network
        modules.append(
            {
                "name": mnet.name,
                "module": em.module,
                "init": list(mnet.init),
                "claims": [
                    {
                        "kind": cert.claim.kind,
                        "name": cert.claim.name,
                        "theorem": cert.theorem,
                        "description": cert.description,
                        "payload": cert.claim.payload,
                        "lean": cert.code,
                    }
                    for cert in em.certificates
                ],
            }
        )
    return {
        "schema": SCHEMA,
        "network": net.name,
        "species": list(net.species),
        "reactions": [_reaction_json(r) for r in net.reactions],
        "scenarios": [list(s) for s in net.scenarios],
        "modules": modules,
    }
