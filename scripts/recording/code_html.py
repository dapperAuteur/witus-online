"""Render a slice of a source file as highlighted HTML for a code shot.

Usage: python3 code_html.py <filename-for-lexer> <first-line> <last-line> [hl-first-hl-last ...] < file
Reads the whole file on stdin (use `git show <sha>:<path>` so the shot matches a pinned commit),
keeps lines first..last, numbers them with their real line numbers, and marks the hl ranges.
Prints one JSON object: {"html": ..., "css": ...}. Needs Pygments (python3 -c "import pygments").
"""

import json
import sys

from pygments import highlight
from pygments.formatters import HtmlFormatter
from pygments.lexers import TextLexer, get_lexer_for_filename

name, first, last = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
ranges = []
for r in sys.argv[4:]:
    a, _, b = r.partition("-")
    ranges.append((int(a), int(b or a)))

lines = sys.stdin.read().splitlines()
last = min(last, len(lines))
chunk = "\n".join(lines[first - 1 : last]) + "\n"
hl = [n - first + 1 for a, b in ranges for n in range(a, b + 1) if first <= n <= last]
try:
    lexer = get_lexer_for_filename(name, stripnl=False)
except Exception:
    lexer = TextLexer(stripnl=False)
fmt = HtmlFormatter(linenos="table", linenostart=first, hl_lines=hl, style="default", cssclass="src")
print(json.dumps({"html": highlight(chunk, lexer, fmt), "css": fmt.get_style_defs(".src")}))
