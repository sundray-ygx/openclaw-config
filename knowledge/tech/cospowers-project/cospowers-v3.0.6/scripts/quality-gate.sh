#!/bin/sh
# 质量门禁（千流CI 流水线 353675 的任务脚本）
#
# 本仓库不注册 GitLab Runner，这道流水线就是门禁本体，任务里跑的就是本脚本。
# 平台注入两个变量，脚本据此决定验什么：
#
#   CI_COMMIT_BRANCH   当前（源）分支 —— 这次改动所在的分支，只用于日志与一致性校验
#   TARGET_BRANCH      目标分支      —— MR 要合进哪儿，决定版本门禁用哪种模式
#
# **直接跑流水线**（手动 / 定时触发，不是 MR 门禁）时平台两个变量都可能不给：
#   · TARGET_BRANCH 缺席 → 没有「要合进哪儿」，也就无从判断该 freeze 还是 bump，
#     此时**跳过版本门禁、只跑单元测试**，并在日志里写明（不把「缺变量」当门禁失败）；
#   · CI_COMMIT_BRANCH 缺席 → 退回本地 `git rev-parse --abbrev-ref HEAD`，仍读不到也继续。
#
# 两项都跑，任一不过整体不过：
#
#   1. 版本门禁   node scripts/check-plugin-versions.mjs --base <merge-base(目标分支, HEAD)>
#                   TARGET_BRANCH=develop → --mode freeze   日常集成：不许动版本号
#                   TARGET_BRANCH=v3      → --mode bump     发版批次：改动的插件必须升版
#   2. 单元测试   node --test tests/*.test.mjs（要连插件测试一起跑就用 GATE_TEST_CMD 换）
#
# ⚠️ 这里不能调 scripts/quality-gate.mjs —— 那个脚本是「从外面触发本流水线并等结果」的，
#    在流水线内部调它等于自己触发自己。两者分工：.mjs 触发+等结论，本脚本是结论本身。
#
# 本地复现（与线上同一条路径）：
#   CI_COMMIT_BRANCH=$(git rev-parse --abbrev-ref HEAD) TARGET_BRANCH=develop sh scripts/quality-gate.sh
#
# 退出码：0 通过 / 1 门禁未过 / 2 用法或环境错误（缺 git / node、取不到基线等）

set -eu

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
cd "${SCRIPT_DIR}/.."   # 仓库根：后面 git / node 都按仓库根找

err() {
  echo "错误：$1"
  exit 2
}

# ---------- 取分支变量 ----------
SOURCE_BRANCH="${CI_COMMIT_BRANCH:-}"
TARGET_RAW="${TARGET_BRANCH:-}"

# 直接跑流水线（手动 / 定时触发，不是 MR 门禁）时平台不给 TARGET_BRANCH。缺它就没有「要合进
# 哪儿」，无从判断该 freeze 还是 bump —— 跳过版本门禁、只跑单元测试（见文件头）。
SKIP_VERSION_GATE=0

if [ -z "${SOURCE_BRANCH}" ]; then
  SOURCE_BRANCH=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo '')
  [ -n "${SOURCE_BRANCH}" ] || SOURCE_BRANCH='(未知)'
  echo "  提示：未设置 CI_COMMIT_BRANCH，用本地 HEAD 当当前分支：${SOURCE_BRANCH}"
fi

if [ -z "${TARGET_RAW}" ]; then
  # 跳过的原因不在这里喊 —— 到「版本门禁」那一节统一说明，同一件事日志里只说一遍
  SKIP_VERSION_GATE=1
  TARGET=''
else
  # 平台给的分支名可能带 refs/heads/ 或 origin/ 前缀，统一剥掉
  TARGET=$(printf '%s' "${TARGET_RAW}" | sed -e 's#^refs/heads/##' -e 's#^origin/##')
fi

# ---------- 目标分支决定版本门禁模式 ----------
# 只认这两条：develop 日常集成不许动版本号，v3 发版批次必须升版。
# 其它目标分支（hotfix / release 之类）按 freeze 走 —— 它只拦「擅自改版本号」，
# 不会像 bump 那样要求每个改动插件都升版，误伤面小；模式要改就往这里加规则。
MODE=freeze
if [ "${SKIP_VERSION_GATE}" -eq 0 ]; then
  case "${TARGET}" in
    develop) MODE=freeze ;;
    v3)      MODE=bump ;;
    *)       echo "  提示：目标分支 ${TARGET} 不在规则表里（develop=freeze / v3=bump），按 freeze 校验" ;;
  esac
fi

# ---------- 环境自检 ----------
command -v git >/dev/null 2>&1 || err "环境里没有 git（取版本门禁基线要用）"
command -v node >/dev/null 2>&1 || err "环境里没有 node（check-plugin-versions.mjs 要用）——请把流水线镜像换成带 node 的（如 node:20）"

SCOPE="${SOURCE_BRANCH} → ${TARGET}"
if [ "${SKIP_VERSION_GATE}" -eq 1 ]; then
  # 横幅只报当前分支；「为什么跳过」由下面的版本门禁小节说，不在这句总结里重复
  SCOPE="${SOURCE_BRANCH}"
fi

echo "===== 质量门禁：${SCOPE} ====="
echo "  提交    ：$(git rev-parse --short HEAD 2>/dev/null || echo '(取不到)')"
if [ "${SKIP_VERSION_GATE}" -eq 0 ]; then
  echo "  版本门禁：mode=${MODE}"
fi

HEAD_BRANCH=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo '')
if [ -n "${HEAD_BRANCH}" ] && [ "${HEAD_BRANCH}" != "HEAD" ] && [ "${HEAD_BRANCH}" != "${SOURCE_BRANCH}" ]; then
  echo "  [警告] 工作区在 ${HEAD_BRANCH}，与 CI_COMMIT_BRANCH=${SOURCE_BRANCH} 不一致 —— 下面验的是工作区里的代码"
fi

# ---------- 取基线：merge-base(origin/目标分支, HEAD) ----------
# 只在真要跑版本门禁时取（跳过的场景不碰 origin，省掉一次 fetch）
TARGET_REF=''
if [ "${SKIP_VERSION_GATE}" -eq 0 ]; then
  TARGET_REF="origin/${TARGET}"

  if [ -f .git/shallow ]; then
    echo "  浅克隆，先拉全历史（merge-base 要用完整历史）"
    git fetch --unshallow --no-tags origin || err "拉全历史失败（git fetch --unshallow origin）"
  fi

  if ! git rev-parse --verify --quiet "${TARGET_REF}" >/dev/null; then
    echo "  本地没有 ${TARGET_REF}，fetch 一次"
    git fetch --no-tags origin "${TARGET}" || err "拉取 ${TARGET_REF} 失败，检查流水线的仓库凭据"
  fi

  if ! BASE=$(git merge-base "${TARGET_REF}" HEAD); then
    err "取不到 ${TARGET_REF} 与 HEAD 的 merge-base（历史不全？）"
  fi
fi

# ---------- 1. 版本门禁 ----------
VERSION_RC=0
if [ "${SKIP_VERSION_GATE}" -eq 1 ]; then
  echo
  echo "===== 版本门禁：跳过（未提供 TARGET_BRANCH，不是 MR 门禁） ====="
else
  echo
  echo "===== 版本门禁：mode=${MODE}，基线 ${BASE}（merge-base(${TARGET_REF}, HEAD)） ====="
  set +e   # 允许失败后继续跑下一项，最后统一判
  node "${SCRIPT_DIR}/check-plugin-versions.mjs" --mode "${MODE}" --base "${BASE}"
  VERSION_RC=$?
  set -e

  if [ "${VERSION_RC}" -eq 0 ]; then
    echo "  [通过] 版本门禁"
  else
    echo "  [失败] 版本门禁（退出码 ${VERSION_RC}）"
  fi
fi

# ---------- 2. 单元测试 ----------
# 默认只跑仓库根套件 tests/*.test.mjs（快、不碰网络，适合当门禁）。
# 不直接跑 npm test —— 它会把各插件自带的测试一起收进来（几百例、几分钟、要 git/网络，
# 其中 cospowers-master/tests/sync-template.test.mjs 实测会挂住不返回），那是插件各自
# 仓库的事。想一起跑：GATE_TEST_CMD="npm test" sh scripts/quality-gate.sh
TEST_CMD="${GATE_TEST_CMD:-node --test tests/*.test.mjs}"

echo
echo "===== 单元测试：${TEST_CMD} ====="
set +e
# shellcheck disable=SC2086  # TEST_CMD 允许带参数，这里就要按空格拆开
${TEST_CMD}
TEST_RC=$?
set -e

if [ "${TEST_RC}" -eq 0 ]; then
  echo "  [通过] 单元测试"
else
  echo "  [失败] 单元测试（退出码 ${TEST_RC}）"
fi

# ---------- 结论 ----------
echo
if [ "${TEST_RC}" -eq 0 ] && [ "${VERSION_RC}" -eq 0 ]; then
  echo "===== 质量门禁通过：${SCOPE} ====="
  exit 0
fi

echo "===== 质量门禁失败：${SCOPE} ====="
if [ "${VERSION_RC}" -ne 0 ]; then
  HINT=""
  if [ "${MODE}" = "freeze" ]; then HINT=" --mode freeze"; fi
  echo "  · 版本门禁未过：本地跑 node scripts/check-plugin-versions.mjs --base origin/${TARGET}${HINT} 复现"
  echo "    规则见 docs/release/README.md「一、节奏与版本号」"
fi
if [ "${TEST_RC}" -ne 0 ]; then
  echo "  · 单元测试未过：本地跑 ${TEST_CMD} 复现"
fi
exit 1
