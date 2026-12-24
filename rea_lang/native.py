"""ctypes bridge to the optional native core (`native/rea_core.dll`).

The native core (C99 + x86-64 GAS assembly) accelerates BFS, trace execution
and closed-set checks.  It is an *untrusted accelerator*: every candidate
certificate it helps to build is still verified by Lean's kernel.  If the DLL
is absent or `REA_DISABLE_NATIVE=1` is set, everything falls back to Python.
"""

from __future__ import annotations

import array
import ctypes
import os
from pathlib import Path

from .ast import Network

ROOT = Path(__file__).resolve().parent.parent
_MAX_NATIVE_VALUE = (1 << 31) - 1


class _ReaGuards(ctypes.Structure):
    _fields_ = [
        ("off", ctypes.POINTER(ctypes.c_uint32)),
        ("w", ctypes.POINTER(ctypes.c_int64)),
        ("rhs", ctypes.POINTER(ctypes.c_int64)),
        ("total", ctypes.c_uint32),
    ]


class _ReaBFSResult(ctypes.Structure):
    _fields_ = [
        ("count", ctypes.c_uint64),
        ("cap", ctypes.c_uint64),
        ("states", ctypes.POINTER(ctypes.c_uint64)),
        ("parent_idx", ctypes.POINTER(ctypes.c_int64)),
        ("parent_r", ctypes.POINTER(ctypes.c_int32)),
        ("exhausted", ctypes.c_int32),
        ("found", ctypes.c_int32),
        ("found_idx", ctypes.c_int64),
        ("error", ctypes.c_int32),
    ]


def _candidate_paths() -> list[Path]:
    paths: list[Path] = []
    env = os.environ.get("REA_CORE_DLL")
    if env:
        paths.append(Path(env))
    for name in ("rea_core.dll", "rea_core.so", "rea_core.dylib"):
        paths.append(ROOT / "native" / name)
    return paths


def _load() -> ctypes.CDLL | None:
    if os.environ.get("REA_DISABLE_NATIVE") == "1":
        return None
    for path in _candidate_paths():
        if not path.exists():
            continue
        try:
            lib = ctypes.CDLL(str(path))
            lib.rea_bfs.argtypes = [
                ctypes.c_uint32,
                ctypes.c_uint32,
                ctypes.POINTER(ctypes.c_uint64),
                ctypes.POINTER(ctypes.c_uint64),
                ctypes.POINTER(ctypes.c_uint64),
                ctypes.POINTER(ctypes.c_uint64),
                ctypes.POINTER(_ReaGuards),
                ctypes.POINTER(ctypes.c_uint64),
                ctypes.c_uint64,
            ]
            lib.rea_bfs.restype = ctypes.POINTER(_ReaBFSResult)
            lib.rea_free_bfs.argtypes = [ctypes.POINTER(_ReaBFSResult)]
            lib.rea_free_bfs.restype = None
            lib.rea_run_trace.argtypes = [
                ctypes.c_uint32,
                ctypes.c_uint32,
                ctypes.POINTER(ctypes.c_uint64),
                ctypes.POINTER(ctypes.c_uint64),
                ctypes.POINTER(ctypes.c_uint64),
                ctypes.POINTER(ctypes.c_uint64),
                ctypes.POINTER(_ReaGuards),
                ctypes.POINTER(ctypes.c_uint32),
                ctypes.c_uint32,
                ctypes.POINTER(ctypes.c_uint64),
            ]
            lib.rea_run_trace.restype = ctypes.c_int
            lib.rea_check_closed.argtypes = [
                ctypes.c_uint32,
                ctypes.c_uint32,
                ctypes.POINTER(ctypes.c_uint64),
                ctypes.POINTER(ctypes.c_uint64),
                ctypes.POINTER(ctypes.c_uint64),
                ctypes.POINTER(_ReaGuards),
                ctypes.POINTER(ctypes.c_uint64),
                ctypes.c_uint64,
            ]
            lib.rea_check_closed.restype = ctypes.c_int
            lib.rea_core_info.argtypes = []
            lib.rea_core_info.restype = ctypes.c_char_p
            # sanity call
            info = lib.rea_core_info()
            # Require the exact ABI version: a stale DLL with the old signature
            # must not be loaded (Python fallback is used instead).
            if not info or b"rea-core 0.5" not in info:
                continue
            return lib
        except Exception:
            continue
    return None


_LIB = _load()


def available() -> bool:
    return _LIB is not None


def info() -> str:
    if _LIB is None:
        return "native core unavailable (pure Python fallback)"
    try:
        return _LIB.rea_core_info().decode("utf-8", errors="replace")  # type: ignore[union-attr]
    except Exception:
        return "native core loaded"


def _u64_array(values) -> ctypes.Array:
    return (ctypes.c_uint64 * len(values))(*values)


def _u32_array(values) -> ctypes.Array:
    return (ctypes.c_uint32 * len(values))(*values)


def _i64_array(values) -> ctypes.Array:
    return (ctypes.c_int64 * len(values))(*values)


def _make_guards(net: Network):
    """Build ReaGuards ctypes structure + keepalive arrays; None if no guards."""
    total = sum(len(r.guards) for r in net.reactions)
    if total == 0:
        return None, []
    off = [0]
    w: list[int] = []
    rhs: list[int] = []
    for rxn in net.reactions:
        for weights, bound in rxn.guards:
            w.extend(int(v) for v in weights)
            rhs.append(int(bound))
        off.append(len(rhs))
    off_arr = (ctypes.c_uint32 * len(off))(*off)
    w_arr = (ctypes.c_int64 * len(w))(*w)
    rhs_arr = (ctypes.c_int64 * len(rhs))(*rhs)
    g = _ReaGuards(off_arr, w_arr, rhs_arr, total)
    return g, [off_arr, w_arr, rhs_arr]


def _net_arrays(net: Network):
    n, m = net.n, net.m
    react_flat = [int(c) for rxn in net.reactions for c in rxn.react]
    prod_flat = [int(c) for rxn in net.reactions for c in rxn.prod]
    limit_flat = [
        int(rxn.limits[i]) if (i < len(rxn.limits) and rxn.limits[i]) else 0
        for rxn in net.reactions
        for i in range(n)
    ]
    init = [int(v) for v in net.init]
    if any(v < 0 or v > _MAX_NATIVE_VALUE for v in init + react_flat + prod_flat + limit_flat):
        return None
    return (
        n,
        m,
        _u64_array(init),
        _u64_array(react_flat),
        _u64_array(prod_flat),
        _u64_array(limit_flat),
    )


def bfs_raw(
    net: Network, stop_at: tuple[int, ...] | None = None, cap: int = 20000
) -> tuple[list[tuple[int, ...]], list[int], list[int], bool, bool, int] | None:
    """Run native BFS.  Returns None if native core is unavailable/unsuitable."""
    if _LIB is None:
        return None
    if int(cap) < 1:
        raise ValueError("--cap must be >= 1")
    arr = _net_arrays(net)
    if arr is None:
        return None
    if stop_at is not None:
        if len(stop_at) != net.n or any(v < 0 or v > _MAX_NATIVE_VALUE for v in stop_at):
            return None
    n, m, init, react, prod, limit = arr
    stop = _u64_array(stop_at) if stop_at is not None else None
    guards_obj, _keep = _make_guards(net)
    guards_ptr = ctypes.byref(guards_obj) if guards_obj is not None else None
    try:
        ptr = _LIB.rea_bfs(n, m, init, react, prod, limit, guards_ptr, stop, int(cap))
    except Exception:
        return None
    if not ptr:
        return None
    try:
        res = ptr.contents
        if res.error or res.count == 0:
            return None
        count = int(res.count)
        flat_bytes = ctypes.string_at(res.states, count * n * 8)
        flat = array.array("Q")
        flat.frombytes(flat_bytes)
        states = [tuple(int(v) for v in flat[i * n : (i + 1) * n]) for i in range(count)]
        pidx_arr = array.array("q")
        pidx_arr.frombytes(ctypes.string_at(res.parent_idx, count * 8))
        pr_arr = array.array("i")
        pr_arr.frombytes(ctypes.string_at(res.parent_r, count * 4))
        return (
            states,
            list(pidx_arr),
            list(pr_arr),
            bool(res.exhausted),
            bool(res.found),
            int(res.found_idx),
        )
    except Exception:
        return None
    finally:
        _LIB.rea_free_bfs(ptr)


def run_trace(net: Network, trace: list[int]) -> tuple[int, ...] | None:
    """Execute a reaction trace natively; None on disabled reaction/unavailable."""
    if _LIB is None:
        return None
    arr = _net_arrays(net)
    if arr is None:
        return None
    n, m, init, react, prod, limit = arr
    tr = (ctypes.c_uint32 * len(trace))(*[int(r) for r in trace]) if trace else (ctypes.c_uint32 * 0)()
    out = (ctypes.c_uint64 * n)()
    guards_obj, _keep = _make_guards(net)
    guards_ptr = ctypes.byref(guards_obj) if guards_obj is not None else None
    try:
        ok = _LIB.rea_run_trace(n, m, init, react, prod, limit, guards_ptr, tr, len(trace), out)
    except Exception:
        return None
    if not ok:
        return None
    return tuple(int(out[i]) for i in range(n))


def check_closed(net: Network, states: list[tuple[int, ...]]) -> bool | None:
    """Native closed-set check; None if unavailable/unsuitable."""
    if _LIB is None:
        return None
    arr = _net_arrays(net)
    if arr is None:
        return None
    n, m, _init, react, prod, limit = arr
    if not states:
        return True
    if any(v < 0 or v > _MAX_NATIVE_VALUE for st in states for v in st):
        return None
    flat = _u64_array([int(v) for st in states for v in st])
    guards_obj, _keep = _make_guards(net)
    guards_ptr = ctypes.byref(guards_obj) if guards_obj is not None else None
    try:
        return bool(_LIB.rea_check_closed(n, m, react, prod, limit, guards_ptr, flat, len(states)))
    except Exception:
        return None


def core_selftest() -> bool:
    """Small sanity test of the native assembly path."""
    if _LIB is None:
        return False
    try:
        # x = [2, 0, 3], react = [1, 0, 2], prod = [0, 1, 4] -> [1, 1, 5]
        n, m = 3, 1
        init = _u64_array([2, 0, 3])
        react = _u64_array([1, 0, 2])
        prod = _u64_array([0, 1, 4])
        nlim = _u64_array([0, 0, 0])
        tr = (ctypes.c_uint32 * 1)(0)
        out = (ctypes.c_uint64 * 3)()
        ok = _LIB.rea_run_trace(n, m, init, react, prod, nlim, None, tr, 1, out)
        if not ok or list(out) != [1, 1, 5]:
            return False
        # disabled: x = [0], react = [1]
        init2 = _u64_array([0])
        react2 = _u64_array([1])
        prod2 = _u64_array([1])
        lim2 = _u64_array([0])
        if _LIB.rea_run_trace(1, 1, init2, react2, prod2, lim2, None, tr, 1, None) != 0:
            return False
        # threshold: x[1] < 2 is required; x[1] = 2 blocks, x[1] = 1 enables
        init3 = _u64_array([1, 2])
        react3 = _u64_array([1, 0])
        prod3 = _u64_array([0, 1])
        lim3 = _u64_array([0, 2])
        out3 = (ctypes.c_uint64 * 2)()
        if _LIB.rea_run_trace(2, 1, init3, react3, prod3, lim3, None, tr, 1, out3) != 0:
            return False
        init4 = _u64_array([1, 1])
        if _LIB.rea_run_trace(2, 1, init4, react3, prod3, lim3, None, tr, 1, out3) != 1:
            return False
        if list(out3) != [0, 2]:
            return False
        # general guard: A + B <= 1 with reaction A -> B
        goff = _u32_array([0, 1])
        gw = _i64_array([1, 1])
        grhs = _i64_array([1])
        gg = _ReaGuards(goff, gw, grhs, 1)
        greact = _u64_array([1, 0])
        gprod = _u64_array([0, 1])
        glim = _u64_array([0, 0])
        outg = (ctypes.c_uint64 * 2)()
        gin1 = _u64_array([1, 0])
        if _LIB.rea_run_trace(2, 1, gin1, greact, gprod, glim, ctypes.byref(gg), tr, 1, outg) != 1:
            return False
        if list(outg) != [0, 1]:
            return False
        gin2 = _u64_array([1, 1])
        if _LIB.rea_run_trace(2, 1, gin2, greact, gprod, glim, ctypes.byref(gg), tr, 1, outg) != 0:
            return False
        return True
    except Exception:
        return False
