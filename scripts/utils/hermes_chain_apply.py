#!/usr/bin/env python3
"""Apply a Hermes model chain (main + fallback_providers) to a config.yaml.

Why a script: CLI `hermes config set fallback_providers '<json>'` stores a quoted
string and silently breaks the YAML list. Text surgery preserves comments/structure.

Usage:
  chain_apply.py --config /root/.hermes/config.yaml \
                 --main deepseek-v4-flash \
                 --fallbacks deepseek-v4-pro,glm-5.3-flash,doubao-seed-2-1-turbo-260628

Exit 0 = applied & verified. Exit 2 = verification failed (file left as backup-able).
"""
import argparse
import datetime
import os
import re
import shutil
import sys

import yaml

BASE_URL = "https://api.ygxpro.online/v1"

ITEM = """  - provider: custom
    model: {model}
    base_url: {base_url}
    key_env: NEWAPI_API_KEY
"""


def build_block(models):
    return "fallback_providers:\n" + "".join(ITEM.format(model=m, base_url=BASE_URL) for m in models)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", required=True)
    ap.add_argument("--main", required=True)
    ap.add_argument("--fallbacks", required=True, help="comma separated, in priority order")
    ap.add_argument("--no-backup", action="store_true")
    args = ap.parse_args()

    path = os.path.abspath(args.config)
    fallbacks = [m.strip() for m in args.fallbacks.split(",") if m.strip()]
    if not fallbacks:
        sys.exit("no fallbacks given")

    before = yaml.safe_load(open(path))
    old_main = (before.get("model") or {}).get("default")
    old_fb = [e.get("model") for e in (before.get("fallback_providers") or [])]

    if not args.no_backup:
        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        bak, i = f"{path}.bak-{stamp}", 2
        while os.path.exists(bak):  # same-second reruns must not clobber an older restore point
            bak, i = f"{path}.bak-{stamp}-{i}", i + 1
        shutil.copy2(path, bak)
        print(f"backup: {bak}")

    src = open(path).read()

    # 1) model.default — only the 2-space-indented key inside `model:`
    src, n1 = re.subn(r"(?m)^  default:[^\n]*$", f"  default: {args.main}", src, count=1)
    if n1 != 1:
        sys.exit(f"FATAL: model.default not found exactly once (matched {n1})")

    # 2) fallback_providers block — from key line to next top-level key
    m = re.search(r"(?ms)^fallback_providers:\n.*?(?=^[A-Za-z_])", src)
    new_block = build_block(fallbacks)
    if m:
        src = src[: m.start()] + new_block + src[m.end():]
    else:
        src = src.rstrip("\n") + "\n" + new_block

    open(path, "w").write(src)

    # 3) verify by re-parsing
    after = yaml.safe_load(open(path))
    got_main = (after.get("model") or {}).get("default")
    got_fb = [e.get("model") for e in (after.get("fallback_providers") or [])]
    ok = got_main == args.main and got_fb == fallbacks
    ctx = (after.get("model") or {}).get("context_length")

    print(f"main:      {old_main} -> {got_main}")
    print(f"fallbacks: {old_fb} -> {got_fb}")
    print(f"ctx:       {ctx}")
    print("VERIFY: " + ("OK" if ok else "FAILED"))
    if not ok:
        sys.exit(2)


if __name__ == "__main__":
    main()
