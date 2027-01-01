"""Line-oriented parser for the Rea DSL.

The language is intentionally tiny and readable:

    network Autocat
    species A, B, C
    init A = 2, B = 0, C = 0
    reaction r1: 2 A -> A + B
    reaction r2: B -> C
    check invariant total: A + B + C = 2
    check reachable product: 0, 0, 2
    check unreachable stuck: 0, 1, 1

Every statement occupies one line.  Comments start with `#` or `//` and
run to end of line; `/* ... */` is a non-nested block comment.  Unicode
readability aliases (`→ ≤ ≥ ≠ ∧ ∨ ¬ ⇒ × ·`) are normalized to the canonical
ASCII syntax before parsing, while ASCII remains the portable form.
"""

from __future__ import annotations

import re
from typing import Any

from .ast import Claim, Network, Reaction
from .errors import ReaError

IDENT = r"[A-Za-z_][A-Za-z0-9_]*"
_IDENT_FULL = re.compile(rf"^{IDENT}$")
_IDENT_START = re.compile(IDENT)
_NETWORK_RE = re.compile(rf"^(?:network|model)\s+({IDENT})$")
_SPECIES_RE = re.compile(r"^species\s+(.+)$")
_INIT_RE = re.compile(r"^init\s*:?\s*(.+)$")
_INIT_ITEM_RE = re.compile(rf"^({IDENT})\s*=\s*(\d+)$")
_REACTION_RE = re.compile(rf"^reaction\s+(?:(?P<name>{IDENT})\s*:\s*)?(?P<rest>.*)$")
_SIDE_TERM_RE = re.compile(rf"^(?:(\d+)\s*\*?\s*)?({IDENT})$")
_CHECK_RE = re.compile(r"^check\s+([a-z][a-z-]*)(.*)$")

CLAIM_KINDS = (
    "invariant",
    "siphon",
    "trap",
    "ranking",
    "lyapunov",
    "converge",
    "inevitable",
    "fair",
    "strong-fair",
    "acyclic",
    "cycle",
    "exact",
    "reversible",
    "can-fire",
    "dead-reaction",
    "leads-to",
    "until",
    "release",
    "bound",
    "always",
    "ef",
    "eg",
    "reachable-if",
    "unreachable-if",
    "reachable",
    "unreachable",
    "deadlock-free",
    "unique-deadlock",
    "explore",
)

_RESERVED_SPECIES = {"and", "or", "not", "true", "false", "unless", "when"}
_FORMULA_TOKEN_RE = re.compile(
    r"\s*(?:(<=|>=|!=|=>|[()<>=])|([A-Za-z_][A-Za-z0-9_]*)|(\d+)|([+\-*]))"
)
_FORMULA_KEYWORDS = {"and", "or", "not", "true", "false"}
_FORMULA_CMP_OPS = {"<=", ">=", "<", ">", "=", "!="}
_INEQ_RE = re.compile(r"(<=|>=|!=|=|<|>)")
_UNICODE_ALIASES = (
    ("→", " -> "),
    ("⟶", " -> "),
    ("⇒", " => "),
    ("⟹", " => "),
    ("≤", "<="),
    ("≥", ">="),
    ("≠", "!="),
    ("∧", " and "),
    ("∨", " or "),
    ("¬", " not "),
    ("×", " * "),
    ("·", " * "),
)


def _normalize_readability(text: str) -> str:
    """Map optional Unicode/programmer math aliases to canonical ASCII tokens."""
    for src, dst in _UNICODE_ALIASES:
        if src in text:
            text = text.replace(src, dst)
    # Programmer-style boolean operators: &&, || and prefix ! (but keep !=).
    text = text.replace("&&", " and ").replace("||", " or ")
    text = re.sub(r"!(?!=)", " not ", text)
    return text


def _strip_keyword(content: str, keyword: str) -> str | None:
    """Return the rest after `keyword` when it is a whole word, else None."""
    if content == keyword:
        return ""
    if content.startswith(keyword) and len(content) > len(keyword):
        if content[len(keyword)].isspace():
            return content[len(keyword):].lstrip()
    return None


def _starts_keyword(content: str, keyword: str) -> bool:
    """True when `content` starts with a whole-word keyword (or keyword:)."""
    if content == keyword:
        return True
    if not content.startswith(keyword) or len(content) == len(keyword):
        return False
    nxt = content[len(keyword)]
    return nxt.isspace() or nxt == ":"


def _split_csv(text: str) -> list[str]:
    """Split a comma list and tolerate a single trailing comma."""
    parts = [p.strip() for p in text.split(",")]
    if len(parts) > 1 and parts[-1] == "":
        parts.pop()
    return parts


class _Parser:
    def __init__(self, text: str, path: str | None = None):
        self.lines = text.splitlines()
        self.path = path

        self.net_name: str | None = None
        self.species: list[str] = []
        self.species_index: dict[str, int] = {}
        self.init: list[int] | None = None
        self.inits: list[list[int]] = []
        self.seen_species = False

        self.reactions: list[Reaction] = []
        self.candidate_reactions: list[Reaction] = []
        self.reaction_names: set[str] = set()

        self.claims: list[Claim] = []
        self.claim_names: set[str] = set()
        self.auto_counter: int = 0

    # ------------------------------------------------------------------ utils
    def err(self, lineno: int, message: str) -> ReaError:
        return ReaError(message, line=lineno, path=self.path)

    def species_id(self, name: str, lineno: int) -> int:
        if name not in self.species_index:
            raise self.err(
                lineno,
                f"вид '{name}' не объявлен (объявлены: {', '.join(self.species)})",
            )
        return self.species_index[name]

    def unique_claim_name(self, kind: str, explicit: str | None, lineno: int) -> str:
        if explicit is not None:
            if explicit in self.claim_names:
                raise self.err(lineno, f"имя утверждения '{explicit}' уже используется")
            self.claim_names.add(explicit)
            return explicit
        while True:
            self.auto_counter += 1
            candidate = f"c{self.auto_counter}"
            if candidate not in self.claim_names:
                self.claim_names.add(candidate)
                return candidate

    # -------------------------------------------------------------- fragments
    def parse_side(self, text: str, lineno: int) -> list[int]:
        text = text.strip()
        coeffs = [0] * len(self.species)
        if text in ("", "0"):
            return coeffs
        for part in text.split("+"):
            part = part.strip()
            if not part:
                raise self.err(lineno, "пустое слагаемое в реакции (лишний '+')")
            m = _SIDE_TERM_RE.match(part)
            if not m:
                raise self.err(
                    lineno,
                    f"не понимаю слагаемое '{part}'; ожидается вида '2 A' или 'A'",
                )
            coef = int(m.group(1)) if m.group(1) is not None else 1
            idx = self.species_id(m.group(2), lineno)
            coeffs[idx] += coef
        return coeffs

    def parse_linear(self, text: str, lineno: int, what: str) -> list[int]:
        s = re.sub(r"\s+", "", text)
        if not s:
            raise self.err(lineno, f"пустое линейное выражение в {what}")
        weights = [0] * len(self.species)
        i = 0
        n = len(s)
        first = True
        while i < n:
            sign = 1
            if s[i] in "+-":
                sign = -1 if s[i] == "-" else 1
                i += 1
            elif not first:
                raise self.err(lineno, f"в выражении {what} пропущен '+' или '-' перед позицией {i + 1}")
            j = i
            while j < n and s[j].isdigit():
                j += 1
            num = int(s[i:j]) if j > i else 1
            i = j
            if i < n and s[i] == "*":
                i += 1
            m = _IDENT_START.match(s, i)
            if not m:
                raise self.err(
                    lineno,
                    f"в выражении {what} ожидается имя вида (например, A или 2 A), осталось '{s[i:]}'",
                )
            name = m.group(0)
            i = m.end()
            idx = self.species_id(name, lineno)
            weights[idx] += sign * num
            first = False
        if all(w == 0 for w in weights):
            raise self.err(lineno, f"нулевое линейное выражение в {what}")
        return weights

    def parse_affine(self, text: str, lineno: int, what: str) -> tuple[list[int], int]:
        """Signed linear expression with an optional constant term."""
        s = re.sub(r"\s+", "", text)
        if not s:
            raise self.err(lineno, f"пустое выражение в {what}")
        weights = [0] * len(self.species)
        const = 0
        i = 0
        n = len(s)
        first = True
        while i < n:
            sign = 1
            if s[i] in "+-":
                sign = -1 if s[i] == "-" else 1
                i += 1
            elif not first:
                raise self.err(lineno, f"в выражении {what} пропущен '+' или '-' перед позицией {i + 1}")
            j = i
            while j < n and s[j].isdigit():
                j += 1
            if j > i:
                num = int(s[i:j])
                i = j
                if i < n and s[i] == "*":
                    i += 1
                m = _IDENT_START.match(s, i)
                if m:
                    idx = self.species_id(m.group(0), lineno)
                    i = m.end()
                    weights[idx] += sign * num
                else:
                    const += sign * num
            else:
                m = _IDENT_START.match(s, i)
                if not m:
                    raise self.err(
                        lineno,
                        f"в выражении {what} ожидается вид или число, осталось '{s[i:]}'",
                    )
                idx = self.species_id(m.group(0), lineno)
                i = m.end()
                weights[idx] += sign
            first = False
        return weights, const

    def _tokenize_formula(self, text: str, lineno: int, what: str):
        s = text.strip()
        if not s:
            raise self.err(lineno, f"пустая формула в {what}")
        tokens = []
        i = 0
        while i < len(s):
            m = _FORMULA_TOKEN_RE.match(s, i)
            if not m or m.end() == i:
                raise self.err(lineno, f"не понимаю символ '{s[i]}' в формуле {what} (позиция {i + 1})")
            i = m.end()
            if m.group(1) is not None:
                tokens.append(("op", m.group(1)))
            elif m.group(2) is not None:
                tokens.append(("id", m.group(2)))
            elif m.group(3) is not None:
                tokens.append(("num", int(m.group(3))))
            else:
                tokens.append(("sym", m.group(4)))
        return tokens

    def parse_formula(self, text: str, lineno: int, what: str):
        """Boolean combination of linear comparisons.

        Grammar (lowest to highest precedence):
            formula := or ("=>" formula)?
            or      := and ("or" and)*
            and     := not ("and" not)*
            not     := "not" not | "(" formula ")" | "true" | "false" | atom
            atom    := affine (<=|>=|<|>|=|!=) affine
        Affine expressions allow +, -, integer coefficients and constants.
        """
        tokens = self._tokenize_formula(text, lineno, what)
        pos = 0

        def peek():
            return tokens[pos] if pos < len(tokens) else None

        def take():
            nonlocal pos
            tok = tokens[pos]
            pos += 1
            return tok

        def at_op(op: str) -> bool:
            tok = peek()
            return tok is not None and tok[0] == "op" and tok[1] == op

        def at_kw(word: str) -> bool:
            tok = peek()
            return tok is not None and tok[0] == "id" and tok[1] == word

        def at_sym(sym: str) -> bool:
            tok = peek()
            return tok is not None and tok[0] == "sym" and tok[1] == sym

        def parse_affine_tokens():
            weights = [0] * len(self.species)
            const = 0
            parsed = False
            while True:
                if at_sym("+") or at_sym("-"):
                    sign = -1 if peek()[1] == "-" else 1
                    take()
                elif parsed:
                    break
                else:
                    sign = 1
                tok = peek()
                if tok is None:
                    raise self.err(lineno, f"в формуле {what} ожидается вид или число")
                if tok[0] == "num":
                    take()
                    num = tok[1]
                    if at_sym("*"):
                        take()
                    nxt = peek()
                    if nxt is not None and nxt[0] == "id" and nxt[1] not in _FORMULA_KEYWORDS:
                        take()
                        idx = self.species_id(nxt[1], lineno)
                        weights[idx] += sign * num
                    else:
                        const += sign * num
                elif tok[0] == "id" and tok[1] not in _FORMULA_KEYWORDS:
                    take()
                    idx = self.species_id(tok[1], lineno)
                    weights[idx] += sign
                else:
                    raise self.err(
                        lineno, f"в формуле {what} ожидается вид или число, получено '{tok[1]}'"
                    )
                parsed = True
                if not (at_sym("+") or at_sym("-")):
                    break
            return (tuple(weights), const)

        def parse_atom():
            left = parse_affine_tokens()
            tok = peek()
            if tok is None or tok[0] != "op" or tok[1] not in _FORMULA_CMP_OPS:
                got = "конец формулы" if tok is None else f"'{tok[1]}'"
                raise self.err(
                    lineno,
                    f"в формуле {what} ожидается сравнение (<=, >=, <, >, =, !=), получено {got}",
                )
            op = take()[1]
            right = parse_affine_tokens()
            return ("cmp", op, left, right)

        def parse_not():
            if at_kw("not"):
                take()
                return ("not", parse_not())
            if at_op("("):
                take()
                node = parse_implies()
                if not at_op(")"):
                    raise self.err(lineno, f"в формуле {what} не хватает закрывающей ')'")
                take()
                return node
            if at_kw("true"):
                take()
                return ("const", True)
            if at_kw("false"):
                take()
                return ("const", False)
            return parse_atom()

        def parse_and():
            node = parse_not()
            while at_kw("and"):
                take()
                node = ("and", node, parse_not())
            return node

        def parse_or():
            node = parse_and()
            while at_kw("or"):
                take()
                node = ("or", node, parse_and())
            return node

        def parse_implies():
            node = parse_or()
            if at_op("=>"):
                take()
                node = ("imp", node, parse_implies())
            return node

        result = parse_implies()
        if pos != len(tokens):
            tok = tokens[pos]
            raise self.err(lineno, f"лишний фрагмент '{tok[1]}' в формуле {what}")
        return result

    def parse_mask(self, text: str, lineno: int, what: str) -> list[bool]:
        mask = [False] * len(self.species)
        items = _split_csv(text)
        if not items or any(not p for p in items):
            raise self.err(lineno, f"пустой список видов в {what}")
        seen: set[str] = set()
        for name in items:
            if not _IDENT_FULL.match(name):
                raise self.err(lineno, f"некорректное имя вида '{name}' в {what}")
            if name in seen:
                raise self.err(lineno, f"вид '{name}' указан в {what} дважды")
            seen.add(name)
            mask[self.species_id(name, lineno)] = True
        return mask

    def parse_limits(self, text: str, lineno: int, what: str) -> list[int]:
        """Parse `unless` items: `C` (C < 1), `C >= k` (C < k) or `C > k` (C < k+1)."""
        limits = [0] * len(self.species)
        items = _split_csv(text)
        if not items or any(not p for p in items):
            raise self.err(lineno, f"пустой список ингибиторов в {what}")
        seen: set[str] = set()
        for item in items:
            m = re.fullmatch(rf"({IDENT})(?:\s*(>=|>)\s*(\d+))?", item)
            if not m:
                raise self.err(
                    lineno,
                    f"не понимаю условие '{item}' в unless; ожидается 'C', 'C >= k' или 'C > k'",
                )
            name, op, num_s = m.group(1), m.group(2), m.group(3)
            if name in seen:
                raise self.err(lineno, f"вид '{name}' указан в {what} дважды")
            seen.add(name)
            idx = self.species_id(name, lineno)
            if op is None:
                limits[idx] = 1
            else:
                k = int(num_s)
                if op == ">":
                    limits[idx] = k + 1
                else:
                    if k < 1:
                        raise self.err(
                            lineno,
                            f"порог в 'unless {name} >= 0' делает реакцию никогда не включённой; "
                            f"укажите порог >= 1",
                        )
                    limits[idx] = k
        return limits

    def parse_state(self, text: str, lineno: int, what: str) -> list[int]:
        t = text.strip()
        if t.startswith("(") and t.endswith(")"):
            t = t[1:-1].strip()
        # Named-state literal: `A = 0, B = 1` (order-independent, omitted species = 0).
        if "=" in t:
            out = [0] * len(self.species)
            seen: set[str] = set()
            parts = _split_csv(t)
            if not parts or any(not p for p in parts):
                raise self.err(lineno, f"пустое состояние в {what}")
            for p in parts:
                m = re.fullmatch(rf"({IDENT})\s*=\s*(\d+)", p)
                if not m:
                    raise self.err(
                        lineno,
                        f"в состоянии {what} ожидается 'Вид = число', получено '{p}'",
                    )
                name, value = m.group(1), int(m.group(2))
                if name in seen:
                    raise self.err(lineno, f"вид '{name}' указан в состоянии {what} дважды")
                seen.add(name)
                out[self.species_id(name, lineno)] = value
            return out
        parts = _split_csv(t) if t else []
        if len(parts) != len(self.species):
            raise self.err(
                lineno,
                f"состояние в {what} должно содержать {len(self.species)} чисел "
                f"(по одному на вид в порядке {', '.join(self.species)}), получено {len(parts)}",
            )
        out: list[int] = []
        for p in parts:
            if not re.fullmatch(r"\d+", p):
                raise self.err(lineno, f"неотрицательное целое ожидалось в {what}, получено '{p}'")
            out.append(int(p))
        return out

    # -------------------------------------------------------------- statements
    def statement_network(self, content: str, lineno: int) -> None:
        if self.net_name is not None:
            raise self.err(lineno, "network уже объявлена ранее")
        if self.species or self.reactions or self.claims or self.seen_species:
            raise self.err(lineno, "network должна быть первой строкой файла")
        m = _NETWORK_RE.match(content)
        if not m:
            raise self.err(
                lineno,
                "ожидается 'network Имя' или 'model Имя' (имя латиницей, например model Autocat)",
            )
        self.net_name = m.group(1)

    def statement_species(self, content: str, lineno: int) -> None:
        if self.seen_species:
            raise self.err(lineno, "species можно объявить только один раз")
        m = _SPECIES_RE.match(content)
        if not m:
            raise self.err(lineno, "ожидается 'species A, B, C'")
        body = m.group(1)
        raw_names = _split_csv(body) if "," in body else body.split()
        names = raw_names
        if not names or any(not n for n in names):
            raise self.err(lineno, "пустой или некорректный список видов")
        for name in names:
            if not _IDENT_FULL.match(name):
                raise self.err(lineno, f"некорректное имя вида '{name}' (латиница, цифры, '_')")
            if name in _RESERVED_SPECIES:
                raise self.err(lineno, f"имя вида '{name}' зарезервировано языком")
            if name in self.species_index:
                raise self.err(lineno, f"вид '{name}' объявлен дважды")
            self.species_index[name] = len(self.species)
            self.species.append(name)
        self.init = [0] * len(self.species)
        self.seen_species = True

    def statement_init(self, content: str, lineno: int) -> None:
        """Each `init` line defines one scenario (a complete initial state)."""
        m = _INIT_RE.match(content)
        if not m:
            raise self.err(lineno, "ожидается 'init A = 2, B = 0'")
        scenario = [0] * len(self.species)
        assigned: set[str] = set()
        for part in _split_csv(m.group(1)):
            part = part.strip()
            im = _INIT_ITEM_RE.match(part)
            if not im:
                raise self.err(lineno, f"не понимаю присваивание '{part}'; ожидается 'A = 2'")
            name, value = im.group(1), int(im.group(2))
            if name in assigned:
                raise self.err(lineno, f"начальное значение вида '{name}' уже задано в этом init")
            assigned.add(name)
            scenario[self.species_id(name, lineno)] = value
        self.inits.append(scenario)

    def parse_when_guards(self, text: str, lineno: int, what: str) -> list[tuple[tuple[int, ...], int]]:
        """Parse `when` clauses: comma-separated linear comparisons, all must hold.

        Each comparison is normalized to `weights · x <= rhs` over integers.
        `!=` is not supported in conjunctive guards.
        """
        guards: list[tuple[tuple[int, ...], int]] = []
        items = _split_csv(text)
        if not items or any(not p for p in items):
            raise self.err(lineno, f"пустой список условий в {what}")
        for item in items:
            m = _INEQ_RE.search(item)
            if not m:
                raise self.err(
                    lineno,
                    f"в {what} ожидается сравнение (<=, >=, <, >, =), получено '{item}'",
                )
            op = m.group(1)
            if op == "!=":
                raise self.err(lineno, f"оператор '!=' не поддержан в {what}")
            left_s = item[: m.start()].strip()
            right_s = item[m.end() :].strip()
            if not left_s or not right_s:
                raise self.err(lineno, f"в {what} нужны выражения с обеих сторон сравнения")
            wl, cl = self.parse_affine(left_s, lineno, what)
            wr, cr = self.parse_affine(right_s, lineno, what)
            if op in ("<=", "<"):
                w = tuple(a - b for a, b in zip(wl, wr))
                rhs = cr - cl - (1 if op == "<" else 0)
                guards.append((w, rhs))
            elif op in (">=", ">"):
                w = tuple(b - a for a, b in zip(wl, wr))
                rhs = cl - cr - (1 if op == ">" else 0)
                guards.append((w, rhs))
            else:  # equality: two inequalities
                guards.append((tuple(a - b for a, b in zip(wl, wr)), cr - cl))
                guards.append((tuple(b - a for a, b in zip(wl, wr)), cl - cr))
        return guards

    def statement_reaction(self, content: str, lineno: int, candidate: bool = False) -> None:
        keyword = "candidate" if candidate else "reaction"
        if not re.match(rf"^{keyword}\b", content):
            raise self.err(lineno, f"ожидается '{keyword} [имя:] 2 A + B -> C'")
        after = content[len(keyword):].lstrip()
        colon = after.find(":")
        arrow = after.find("->")
        header_name: str | None = None
        header_rate: float | None = None
        rate = 1.0
        if colon != -1 and (arrow == -1 or colon < arrow):
            head = after[:colon].strip()
            rest = after[colon + 1:]
            hm = re.fullmatch(
                rf"(?:(?P<name>{IDENT})\s*)?(?:\[\s*rate\s*=\s*(?P<rate>\d+(?:\.\d+)?)\s*\])?",
                head,
            )
            if hm is None:
                raise self.err(
                    lineno,
                    f"не понимаю заголовок реакции '{head}'; ожидается 'имя [rate = k]:'",
                )
            header_name = hm.group("name")
            if hm.group("rate") is not None:
                header_rate = float(hm.group("rate"))
                rate = header_rate
        else:
            rest = after
        if rate <= 0:
            raise self.err(lineno, "rate реакции должен быть положительным числом")
        limits = [0] * len(self.species)
        guards: list[tuple[tuple[int, ...], int]] = []
        parts = re.split(r"\b(unless|when)\b", rest)
        core = parts[0]
        seen_kw: set[str] = set()
        for idx in range(1, len(parts), 2):
            kw = parts[idx]
            body = parts[idx + 1].strip()
            if kw in seen_kw:
                raise self.err(lineno, f"'{kw}' можно указать в реакции только один раз")
            seen_kw.add(kw)
            if not body:
                raise self.err(lineno, f"после '{kw}' нужен список условий")
            if kw == "unless":
                limits = self.parse_limits(body, lineno, "unless")
            else:
                guards = self.parse_when_guards(body, lineno, "when")
        # Compact rate suffix: `A -> B @ 2.5` (also allowed with guards).
        if "@" in core:
            core, rate_text = core.rsplit("@", 1)
            rate_text = rate_text.strip()
            if not re.fullmatch(r"\d+(?:\.\d+)?", rate_text):
                raise self.err(
                    lineno,
                    f"после '@' ожидается положительный rate, получено '{rate_text}'",
                )
            parsed_rate = float(rate_text)
            if parsed_rate <= 0:
                raise self.err(lineno, "rate реакции должен быть положительным числом")
            if header_rate is not None:
                raise self.err(lineno, "rate указан дважды: в заголовке и после '@'")
            rate = parsed_rate
        core = core.strip()
        if core.count("->") != 1:
            raise self.err(lineno, "в реакции должен быть ровно один '->'")
        lhs, rhs = core.split("->")
        react = self.parse_side(lhs, lineno)
        prod = self.parse_side(rhs, lineno)
        if all(c == 0 for c in react) and all(c == 0 for c in prod):
            raise self.err(lineno, "реакция 0 -> 0 ничего не делает; уберите её")
        if header_name is not None:
            name = header_name
            if name in self.reaction_names:
                raise self.err(lineno, f"имя реакции '{name}' уже используется")
        else:
            k = len(self.reactions) + len(self.candidate_reactions) + 1
            while f"r{k}" in self.reaction_names:
                k += 1
            name = f"r{k}"
        self.reaction_names.add(name)
        rxn = Reaction(
            name,
            tuple(react),
            tuple(prod),
            lineno,
            limits=tuple(limits),
            guards=tuple(guards),
            rate=rate,
        )
        if candidate:
            self.candidate_reactions.append(rxn)
        else:
            self.reactions.append(rxn)

    def statement_check(self, content: str, lineno: int) -> None:
        m = _CHECK_RE.match(content)
        if not m:
            raise self.err(lineno, "ожидается 'check <вид> [имя]: ...'")
        kind = m.group(1)
        tail = m.group(2)
        if kind not in CLAIM_KINDS:
            raise self.err(
                lineno,
                f"неизвестный вид проверки '{kind}'; допустимы: {', '.join(CLAIM_KINDS)}",
            )

        if ":" in tail:
            head, payload = tail.split(":", 1)
            head = head.strip()
            payload = payload.strip()
            if payload == "":
                raise self.err(lineno, f"пустое содержимое после ':' в check {kind}")
        else:
            head = tail.strip()
            payload = None
        if head == "":
            explicit = None
        elif _IDENT_FULL.match(head):
            explicit = head
        else:
            raise self.err(lineno, f"некорректное имя утверждения '{head}'")

        name = self.unique_claim_name(kind, explicit, lineno)

        needs_payload = kind in {
            "invariant",
            "siphon",
            "trap",
            "ranking",
            "lyapunov",
            "converge",
            "inevitable",
            "fair",
            "strong-fair",
            "can-fire",
            "dead-reaction",
            "leads-to",
            "until",
            "release",
            "bound",
            "always",
            "ef",
            "eg",
            "reachable-if",
            "unreachable-if",
            "reachable",
            "unreachable",
            "unique-deadlock",
        }
        if needs_payload and payload is None:
            raise self.err(lineno, f"для check {kind} нужны данные после ':'")
        if not needs_payload and payload is not None:
            raise self.err(lineno, f"check {kind} не принимает данные после ':'")

        data: Any
        if kind == "invariant":
            assert payload is not None
            if payload.count("=") != 1:
                raise self.err(lineno, "инвариант записывается как '2 A + B = const'")
            lhs, rhs = payload.split("=")
            weights = self.parse_linear(lhs, lineno, "инварианте")
            rhs_s = rhs.strip()
            if not re.fullmatch(r"[+-]?\d+", rhs_s):
                raise self.err(lineno, f"константа инварианта должна быть целым числом, получено '{rhs_s}'")
            data = {"weights": tuple(weights), "const": int(rhs_s)}
        elif kind in ("siphon", "trap"):
            assert payload is not None
            data = {"mask": tuple(self.parse_mask(payload, lineno, f"check {kind}"))}
        elif kind == "ranking":
            assert payload is not None
            if payload.strip().lower() == "auto":
                data = {"weights": None}
            else:
                weights = self.parse_linear(payload, lineno, "ранжировании")
                if any(w < 0 for w in weights):
                    raise self.err(lineno, "веса ранжирования должны быть неотрицательными")
                data = {"weights": tuple(weights)}
        elif kind == "lyapunov":
            assert payload is not None
            weights = self.parse_linear(payload, lineno, "lyapunov-функции")
            data = {"weights": tuple(weights)}
        elif kind == "converge":
            assert payload is not None
            if payload.count("->") != 1:
                raise self.err(
                    lineno,
                    "converge записывается как '<ранжирование> -> <состояние-цель>'",
                )
            rank_s, target_s = payload.split("->")
            if rank_s.strip().lower() == "auto":
                weights = None
            else:
                weights = self.parse_linear(rank_s, lineno, "ранжировании converge")
                if any(w < 0 for w in weights):
                    raise self.err(lineno, "веса ранжирования должны быть неотрицательными")
            wtuple = tuple(weights) if weights is not None else None
            t = target_s.strip()
            inner = t[1:-1].strip() if t.startswith("(") and t.endswith(")") else t
            explicit_parens = t.startswith("(") and t.endswith(")")
            positional_state = re.fullmatch(r"\d+(?:\s*,\s*\d+)*", inner) is not None
            named_parts = _split_csv(inner) if inner else []
            named_state = (
                bool(named_parts)
                and all(re.fullmatch(rf"{IDENT}\s*=\s*\d+", p) for p in named_parts)
                # A single bare `A = 1` stays a formula target; use `(A = 1)` or
                # comma-separated assignments to request a named state literal.
                and (explicit_parens or "," in inner)
            )
            if positional_state or named_state:
                data = {"weights": wtuple, "target": tuple(self.parse_state(t, lineno, "check converge"))}
            else:
                data = {"weights": wtuple, "formula": self.parse_formula(t, lineno, "цели converge")}
        elif kind == "inevitable":
            assert payload is not None
            if payload.count("->") != 1:
                raise self.err(
                    lineno,
                    "inevitable записывается как '<ранжирование вне цели> -> <формула-цель>'",
                )
            rank_s, formula_s = payload.split("->")
            if rank_s.strip().lower() == "auto":
                weights = None
            else:
                weights = self.parse_linear(rank_s, lineno, "ранжировании inevitable")
                if any(w < 0 for w in weights):
                    raise self.err(lineno, "веса ранжирования должны быть неотрицательными")
            formula = self.parse_formula(formula_s, lineno, "цели inevitable")
            data = {"weights": tuple(weights) if weights is not None else None, "formula": formula}
        elif kind in ("fair", "strong-fair"):
            assert payload is not None
            if payload.count("->") != 1:
                raise self.err(
                    lineno,
                    f"{kind} записывается как '<реакция или auto> -> <формула-цель>'",
                )
            reaction_s, formula_s = payload.split("->")
            reaction_s = reaction_s.strip()
            if reaction_s.lower() == "auto":
                reaction = None
            else:
                if not _IDENT_FULL.match(reaction_s):
                    raise self.err(
                        lineno,
                        f"для check {kind} укажите имя реакции или auto, получено '{reaction_s}'",
                    )
                reaction = reaction_s
            formula = self.parse_formula(formula_s, lineno, f"цели {kind}")
            data = {"reaction": reaction, "formula": formula}
        elif kind == "until":
            assert payload is not None
            parts = re.split(r"\s+until\s+", payload, maxsplit=1)
            if len(parts) != 2 or not parts[0].strip() or not parts[1].strip():
                raise self.err(lineno, "until записывается как '<формула P> until <формула Q>'")
            p_formula = self.parse_formula(parts[0], lineno, "левой части until")
            q_formula = self.parse_formula(parts[1], lineno, "правой части until")
            data = {"stay": p_formula, "reach": q_formula}
        elif kind == "release":
            assert payload is not None
            parts = re.split(r"\s+release\s+", payload, maxsplit=1)
            if len(parts) != 2 or not parts[0].strip() or not parts[1].strip():
                raise self.err(
                    lineno,
                    "release записывается как '<формула P> release <формула Q>'",
                )
            trigger = self.parse_formula(parts[0], lineno, "левой части release")
            hold = self.parse_formula(parts[1], lineno, "правой части release")
            data = {"trigger": trigger, "hold": hold}
        elif kind == "leads-to":
            assert payload is not None
            if payload.count("->") != 1:
                raise self.err(
                    lineno,
                    "leads-to записывается как '<формула P> -> <формула Q>'",
                )
            from_s, to_s = payload.split("->")
            frm = self.parse_formula(from_s, lineno, "исходного условия leads-to")
            to = self.parse_formula(to_s, lineno, "целевого условия leads-to")
            data = {"from": frm, "to": to}
        elif kind in ("can-fire", "dead-reaction"):
            assert payload is not None
            rname = payload.strip()
            if not _IDENT_FULL.match(rname):
                raise self.err(
                    lineno,
                    f"для check {kind} укажите имя реакции (латиница/цифры/'_'), получено '{rname}'",
                )
            data = {"reaction": rname}
        elif kind == "bound":
            assert payload is not None
            weights = self.parse_linear(payload, lineno, "границе")
            if any(w < 0 for w in weights):
                raise self.err(lineno, "веса границы должны быть неотрицательными")
            data = {"weights": tuple(weights)}
        elif kind in ("always", "ef", "eg", "reachable-if", "unreachable-if"):
            assert payload is not None
            data = {"formula": self.parse_formula(payload, lineno, f"check {kind}")}
        elif kind in ("reachable", "unreachable", "unique-deadlock"):
            assert payload is not None
            data = {"target": tuple(self.parse_state(payload, lineno, f"check {kind}"))}
        else:
            data = None

        self.claims.append(Claim(kind=kind, name=name, line=lineno, payload=data))

    # ------------------------------------------------------------------- main
    def _strip_comments(self) -> list[str]:
        """Remove `#`/`//` line comments and `/* ... */` block comments,
        preserving one output line per input line so diagnostics keep line
        numbers unchanged."""
        out: list[str] = []
        in_block = False
        block_start = 0
        for lineno, raw in enumerate(self.lines, start=1):
            chars: list[str] = []
            i = 0
            while i < len(raw):
                if in_block:
                    j = raw.find("*/", i)
                    if j == -1:
                        i = len(raw)
                    else:
                        in_block = False
                        chars.append(" ")
                        i = j + 2
                else:
                    if raw.startswith("/*", i):
                        in_block = True
                        block_start = lineno
                        chars.append(" ")
                        i += 2
                    elif raw[i] == "#" or raw.startswith("//", i):
                        break
                    else:
                        chars.append(raw[i])
                        i += 1
            out.append("".join(chars))
        if in_block:
            raise ReaError(
                "незакрытый блочный комментарий /* ... */",
                line=block_start,
                path=self.path,
            )
        return out

    def _logical_statements(self) -> list[tuple[int, str]]:
        """Build a statement stream from physical lines.

        Supports backslash line continuation, `;` separators and optional
        `{ ... }` model blocks.  Every statement keeps the first physical line
        number for diagnostics.
        """
        cleaned = self._strip_comments()
        logical: list[tuple[int, str]] = []
        parts: list[str] = []
        start = 0
        for lineno, raw in enumerate(cleaned, start=1):
            text = _normalize_readability(raw).rstrip()
            continued = text.endswith("\\")
            if continued:
                text = text[:-1]
            piece = text.strip()
            if not parts:
                start = lineno
            if piece:
                parts.append(piece)
            if not continued:
                if parts:
                    logical.append((start, " ".join(parts)))
                parts = []
        if parts:
            logical.append((start, " ".join(parts)))
        out: list[tuple[int, str]] = []
        for lineno, line in logical:
            for raw_stmt in re.split(r"[;{}]", line):
                stmt = raw_stmt.strip()
                if stmt:
                    out.append((lineno, stmt))
        return out

    def _scenario_body(self, rest: str, lineno: int) -> str:
        body = rest.strip()
        if body.startswith(":"):
            body = body[1:].lstrip()
        else:
            m = re.match(rf"({IDENT})\s*:\s*(.*)$", body)
            if m:
                body = m.group(2).strip()
        if not body:
            raise self.err(
                lineno,
                "после scenario ожидается 'имя: A = 1, ...' или 'A = 1, ...'",
            )
        return body

    def _claim_shorthand_kind(self, content: str) -> str | None:
        m = re.match(r"^([a-z][a-z-]*)(?=$|[\s:])", content)
        if m and m.group(1) in CLAIM_KINDS:
            return m.group(1)
        return None

    def _expanded_lines(self) -> list[tuple[int, str]]:
        """Preprocess statements and expand `init/scenario ... for k in a..b
        [step s]` sweeps into concrete scenarios."""
        out: list[tuple[int, str]] = []
        for lineno, content in self._logical_statements():
            if _starts_keyword(content, "scenario"):
                rest = content[len("scenario"):]
                content = "init " + self._scenario_body(rest, lineno)
            m = re.fullmatch(
                rf"init\s*:?\s*(.+?)\s+for\s+({IDENT})\s+in\s+(\d+)\s*\.\.\s*(\d+)(?:\s+step\s+(\d+))?",
                content,
            )
            if m:
                body = m.group(1).strip()
                var = m.group(2)
                lo, hi = int(m.group(3)), int(m.group(4))
                step = int(m.group(5)) if m.group(5) is not None else 1
                if step <= 0:
                    raise self.err(lineno, f"шаг sweep должен быть положительным, получено {step}")
                if hi < lo:
                    raise self.err(lineno, f"пустой диапазон {lo}..{hi} в init ... for")
                count = (hi - lo) // step + 1
                if count > 1001:
                    raise self.err(
                        lineno,
                        "диапазон init ... for слишком большой (максимум 1001 сценарий)",
                    )
                for value in range(lo, hi + 1, step):
                    expanded = re.sub(rf"\b{re.escape(var)}\b", str(value), body)
                    out.append((lineno, f"init {expanded}"))
            else:
                out.append((lineno, content))
        return out

    def parse(self) -> Network:
        for lineno, content in self._expanded_lines():
            if _strip_keyword(content, "network") is not None or _strip_keyword(content, "model") is not None:
                self.statement_network(content, lineno)
                continue
            if self.net_name is None:
                raise self.err(
                    lineno,
                    "файл должен начинаться со строки 'network Имя' или 'model Имя'",
                )
            if _starts_keyword(content, "species"):
                self.statement_species(content, lineno)
            elif _starts_keyword(content, "init"):
                if not self.seen_species:
                    raise self.err(lineno, "сначала объявите виды: species A, B, ...")
                self.statement_init(content, lineno)
            elif _starts_keyword(content, "reaction"):
                if not self.seen_species:
                    raise self.err(lineno, "сначала объявите виды: species A, B, ...")
                self.statement_reaction(content, lineno)
            elif _starts_keyword(content, "candidate"):
                if not self.seen_species:
                    raise self.err(lineno, "сначала объявите виды: species A, B, ...")
                self.statement_reaction(content, lineno, candidate=True)
            elif _starts_keyword(content, "check"):
                if not self.seen_species:
                    raise self.err(lineno, "сначала объявите виды: species A, B, ...")
                self.statement_check(content, lineno)
            elif self._claim_shorthand_kind(content) is not None:
                if not self.seen_species:
                    raise self.err(lineno, "сначала объявите виды: species A, B, ...")
                self.statement_check("check " + content, lineno)
            elif "->" in content:
                if not self.seen_species:
                    raise self.err(lineno, "сначала объявите виды: species A, B, ...")
                self.statement_reaction("reaction " + content, lineno)
            else:
                raise self.err(
                    lineno,
                    "неизвестный оператор; ожидается network/model, species, init/scenario, reaction, "
                    "candidate, check или сокращённое утверждение/реакция",
                )

        if self.net_name is None:
            raise ReaError("в файле нет строки 'network Имя'", path=self.path)
        if not self.seen_species:
            raise ReaError("в файле нет строки 'species ...'", path=self.path)
        if not self.reactions and not self.candidate_reactions:
            raise ReaError(
                "в сети должна быть хотя бы одна реакция 'reaction ...' или 'candidate ...'",
                path=self.path,
            )
        scenarios = self.inits if self.inits else [[0] * len(self.species)]
        net = Network(
            name=self.net_name,
            species=list(self.species),
            init=list(scenarios[0]),
            reactions=list(self.reactions),
            claims=list(self.claims),
            source_path=self.path,
            extra_inits=[list(s) for s in scenarios[1:]],
            candidates=list(self.candidate_reactions),
        )

        # In synthesis tasks (with `candidate` lines) claims are validated
        # later, for each concrete subset of candidates chosen by the synthesizer.
        if self.candidate_reactions:
            return net

        # Semantic validation runs independently for every initial-state scenario.
        from .analysis import validate_network

        for scenario in scenarios:
            copy = Network(
                name=net.name,
                species=net.species,
                init=list(scenario),
                reactions=net.reactions,
                claims=net.claims,
                source_path=net.source_path,
            )
            validate_network(copy)
        return net


def parse_text(text: str, path: str | None = None) -> Network:
    return _Parser(text, path).parse()


def parse_file(path: str) -> Network:
    try:
        with open(path, "r", encoding="utf-8-sig") as f:
            text = f.read()
    except OSError as e:
        raise ReaError(f"не удалось прочитать файл: {e}", path=path) from e
    return parse_text(text, path=path)
