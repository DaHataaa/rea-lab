from __future__ import annotations


class ReaError(Exception):
    """An error in a Rea source file or while producing a certificate."""

    def __init__(self, message: str, line: int | None = None, path: str | None = None):
        self.message = message
        self.line = line
        self.path = path
        super().__init__(self.format())

    def format(self) -> str:
        loc = ""
        if self.path:
            loc = self.path
        if self.line is not None:
            loc += (":" if loc else "") + str(self.line)
        return f"{loc}: {self.message}" if loc else self.message
