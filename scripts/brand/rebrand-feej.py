#!/usr/bin/env python3
"""Rebrand user-visible "Rakazo" strings to "FeeJ".

Replaces only what a person reads: UI strings, titles, product names, permission prompts,
notification bodies and translated catalogs. Leaves identifiers (env vars, package names,
DB roles, cookie/schema names, URLs, emails, reserved ids) untouched.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
NEW = "FeeJ"

# Never rewrite these literal tokens (case-sensitive), even inside prose.
PROTECTED = [
    "@rakazo/", "rakazo_app", "rakazo_bot", "rakazo-", "rakazo.", "/rakazo", "rakazo_",
    "RAKAZO_", "RakazoDesktop", "RakazoBot", "RakazoWidget",
]
# Vendor domain / project references inside prose: the name around them changes, these do not.
KEEP_TOKENS = ["support@rakazo.com", "rakazo.com", "github.com/elie222/rakazo"]


def should_skip_line(line: str) -> bool:
    return any(tok in line for tok in PROTECTED)


def replace_in_text(text: str, *, po: bool = False) -> tuple[str, int]:
    count = 0
    out = []
    # Vendor domain / support address stay; only the word "Rakazo" around them changes.
    # rakazo-shared is a reserved id, keep it too.
    SENTINELS = {i: tok for i, tok in enumerate(KEEP_TOKENS + ["rakazo-shared"])}
    for line in text.splitlines(keepends=True):
        if should_skip_line(line):
            out.append(line)
            continue
        masked = line
        for i, tok in SENTINELS.items():
            masked = masked.replace(tok, f"\x00{i}\x00")
        new_line, n = re.subn(r"\bRakazo\b", NEW, masked)
        # Possessive "Rakazo's" → "FeeJ's" (word boundary already covers it).
        count += n
        for i, tok in SENTINELS.items():
            new_line = new_line.replace(f"\x00{i}\x00", tok)
        out.append(new_line)
    return "".join(out), count


def process_po(path: Path) -> int:
    text = path.read_text(encoding="utf-8")
    # In .po, msgid is the lookup key and msgstr the display. Both must change together
    # or runtime lookup misses. Protected tokens are line-based.
    new_text, n = replace_in_text(text, po=True)
    if n:
        path.write_text(new_text, encoding="utf-8")
    return n


def process_json(path: Path) -> int:
    text = path.read_text(encoding="utf-8")
    new_text, n = replace_in_text(text)
    if n:
        json.loads(new_text)  # must stay valid
        path.write_text(new_text, encoding="utf-8")
    return n


def process_plain(path: Path) -> int:
    text = path.read_text(encoding="utf-8")
    new_text, n = replace_in_text(text)
    if n:
        path.write_text(new_text, encoding="utf-8")
    return n


def main() -> int:
    targets: list[tuple[Path, str]] = []
    for pat, kind in [
        ("packages/i18n/locales/*/messages.po", "po"),
        ("apps/mobile/locales/*.json", "json"),
        ("apps/desktop/src/main/locales/*.ts", "plain"),
        ("packages/auth/src/locales/*.ts", "plain"),
        ("packages/auth/src/*.ts", "plain"),
        # Sign-in, verification and plugin-submission emails are what the reader sees.
        ("packages/auth/src/**/*.tsx", "plain"),
        ("apps/web/index.html", "plain"),
        ("apps/web/public/*.webmanifest", "plain"),
        ("apps/web/public/site.webmanifest", "plain"),
        # The installed PWA takes its name from the generated manifest.
        ("apps/web/server/**/*.ts", "plain"),
        # Bot instructions, model and provider descriptions are the product's own voice.
        ("packages/adapters/src/**/*.ts", "plain"),
        ("apps/web/src/**/*.tsx", "plain"),
        ("apps/web/src/**/*.ts", "plain"),
        ("apps/desktop/src/main/*.ts", "plain"),
        ("apps/desktop/src/main/**/*.ts", "plain"),
        ("apps/desktop/src/setup-renderer/**/*.tsx", "plain"),
        ("apps/desktop/src/setup-renderer/**/*.ts", "plain"),
        ("packages/ui-web/src/**/*.tsx", "plain"),
        ("packages/chat-ui/src/**/*.tsx", "plain"),
        ("packages/contracts/src/**/*.ts", "plain"),
        ("packages/core/src/**/*.ts", "plain"),
        ("apps/api/src/**/*.ts", "plain"),
        ("apps/worker/src/**/*.ts", "plain"),
        ("apps/cli/src/**/*.ts", "plain"),
    ]:
        for p in ROOT.glob(pat):
            if any(seg in p.parts for seg in ("node_modules", "dist", "__pycache__")):
                continue
            if p.name.endswith((".test.ts", ".test.tsx", ".test.mjs")) or "/test/" in str(p) or "/__tests__/" in str(p):
                continue
            targets.append((p, kind))

    # package.json / app.json product names are handled explicitly, not by blanket replace.
    total = 0
    files = 0
    per_root: dict[str, int] = {}
    for p, kind in sorted(set(targets)):
        try:
            if kind == "po":
                n = process_po(p)
            elif kind == "json":
                n = process_json(p)
            else:
                n = process_plain(p)
        except Exception as e:  # noqa: BLE001
            print(f"skip {p.relative_to(ROOT)}: {e}", file=sys.stderr)
            continue
        if n:
            total += n
            files += 1
            key = "/".join(p.relative_to(ROOT).parts[:3])
            per_root[key] = per_root.get(key, 0) + n

    print(f"Replaced {total} occurrences in {files} files")
    for k in sorted(per_root):
        print(f"  {per_root[k]:4d}  {k}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
