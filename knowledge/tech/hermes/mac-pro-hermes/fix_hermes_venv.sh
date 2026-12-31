#!/bin/zsh
# fix_hermes_venv.sh v4 — 修复 macOS v1.0.0 目录(代码已是 v1.1.1)的半残 venv
# v4: 处理 [tool.uv] 段内 environments 键重复——与上游原生键合并而非新增
# 期望终态: environments = ["sys_platform == 'darwin'", "python_version >= '3.14'"]
# 用法: zsh fix_hermes_venv.sh (bash 亦可)；失败即停；改坏自动还原
set -euo pipefail

SRC="$HOME/.hermes-versions/v1.0.0"
VENV="$SRC/.venv"
TS=$(date +%Y%m%d-%H%M%S)

echo "==> [0/6] 前置检查"
[ -d "$SRC" ] || { echo "FATAL: $SRC 不存在"; exit 1; }
command -v uv >/dev/null || [ -x "$HOME/.local/bin/uv" ] || { echo "FATAL: uv 不存在"; exit 1; }
[ -x "$VENV/bin/python" ] || { echo "FATAL: venv python 不存在"; exit 1; }
echo "OK"

echo "==> [1/6] pyproject.toml 体检"
"$VENV/bin/python" - "$SRC/pyproject.toml" <<'PYEOF'
import sys, re, tomllib, os
p = sys.argv[1]
raw = open(p).read()
try:
    data = tomllib.load(open(p, 'rb'))
    env = data.get('tool', {}).get('uv', {}).get('environments')
    n = len(re.findall(r'^[ \t]*\[tool\.uv\][^\n]*$', raw, re.M))
    pin = 'cryptography==48.0.1' in raw
    print(f"parse OK | headers={n} | environments={env} | pin={'OK' if pin else 'MISSING'}")
    if n == 1 and env == ["sys_platform == 'darwin' and python_full_version >= '3.14'"] and pin:
        print("VERDICT: ALREADY FIXED")
    else:
        print("VERDICT: NEEDS SURGERY (parse OK but environments not final)")
        open('/tmp/fix_venv_needs_surgery', 'w').write('yes')
except Exception as e:
    print(f"parse FAIL: {e} -> NEEDS SURGERY")
    open('/tmp/fix_venv_needs_surgery', 'w').write('yes')
PYEOF
if [ ! -f /tmp/fix_venv_needs_surgery ]; then echo "==> 跳过编辑"
else
  rm -f /tmp/fix_venv_needs_surgery
  echo "==> [2/6] 手术: 去重 environments 并合并 darwin 限定"
  BAK="$SRC/pyproject.toml.bak-$TS"; cp "$SRC/pyproject.toml" "$BAK"; echo "已备份: $BAK"
  "$VENV/bin/python" - "$SRC/pyproject.toml" <<'PYEOF'
import sys, re, tomllib
p = sys.argv[1]
s = open(p).read()

# 1) 定位 [tool.uv] 段范围
m = re.search(r'^[ \t]*\[tool\.uv\][^\n]*$', s, re.M)
if not m: print("FATAL: 无段头"); sys.exit(1)
seg_end = len(s)
for sm in re.finditer(r'^[ \t]*\[tool\.[^\]]+\][^\n]*$', s[m.end():], re.M):
    seg_end = m.end() + sm.start(); break
segment = s[m.end():seg_end]

# 2) find all environments keys in segment
env_matches = list(re.finditer(r'^[ \t]*environments[ \t]*=.*$', segment, re.M))
print("environments keys in segment:", len(env_matches))
if not env_matches:
    print("FATAL: no environments key found, unexpected state"); sys.exit(1)

MERGED = 'environments = ["sys_platform == \'darwin\' and python_full_version >= \'3.14\'"]'

# 3) rewrite first environments key to merged value, drop the rest
# process segment line by line
lines = segment.split('\n')
out, seen_env, in_array = [], False, False
for ln in lines:
    if not in_array and re.match(r'^[ \t]*environments[ \t]*=', ln):
        if seen_env:
            # duplicate key: drop line; if it opens a multiline array, swallow body
            if ln.rstrip().endswith('['):
                in_array = True
            print("dropped duplicate:", ln.strip()[:60])
        else:
            out.append(MERGED); seen_env = True
            print("rewrote first environments -> merged value")
            if not ln.rstrip().endswith(']') and '[' in ln:
                in_array = True
        continue
    if in_array:
        if ln.rstrip().endswith(']'):
            in_array = False
        continue
    out.append(ln)

new_segment = '\n'.join(out)
s = s[:m.end()] + new_segment + s[seg_end:]
open(p, 'w').write(s)

# 4) post-surgery validation; on failure, signal via flag file for shell rollback
try:
    data = tomllib.load(open(p, 'rb'))
    env = data.get('tool', {}).get('uv', {}).get('environments')
    assert env == ["sys_platform == 'darwin' and python_full_version >= '3.14'"], f"env mismatch: {env}"
    raw = open(p).read()
    assert 'cryptography==48.0.1' in raw, "pin lost!"
    assert len(re.findall(r'^[ \t]*\[tool\.uv\][^\n]*$', raw, re.M)) == 1, "dup header!"
    print("TOML parse OK | environments =", env, "| pin OK | single header OK")
except Exception as e:
    print("SURGERY VALIDATION FAILED:", e)
    open('/tmp/fix_venv_surgery_failed', 'w').write('yes')
PYEOF
if [ -f /tmp/fix_venv_surgery_failed ]; then
  echo "FATAL: 校验失败,还原备份"; cp "$BAK" "$SRC/pyproject.toml"; rm -f /tmp/fix_venv_surgery_failed; exit 1
fi
fi

echo "==> [3/6] uv sync（清华镜像 + 元数据豁免包）"
cd "$SRC"
UV_DEFAULT_INDEX=https://pypi.tuna.tsinghua.edu.cn/simple uv sync \
  --exclude-newer-package "defusedxml=false" \
  --exclude-newer-package "python-olm=false" \
  --exclude-newer-package "unpaddedbase64=false" \
  --exclude-newer-package "pilk=false"
echo "OK: uv sync 完成"

echo "==> [4/6] venv 完整性"
"$VENV/bin/python" -c "import ruamel.yaml; print('OK: ruamel.yaml importable')" \
  || { echo "FATAL: ruamel 仍缺失"; exit 1; }

echo "==> [5/6] hermes CLI"
"$VENV/bin/hermes" --version || { echo "FATAL: --version 失败"; exit 1; }

echo "==> [6/6] 人工收尾（脚本不代跑）"
echo "  1) hermes --tui    2) hermes doctor"
echo "  3) launchctl list | grep hermes"
echo "     launchctl kickstart -k gui/\$(id -u)/ai.hermes.gateway-1a116a85"
echo "  4) 飞书收发验证"
echo "ALL DONE ✓"
