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
#                   TARGET_BRANCH=develop   → --mode freeze   日常集成：不许动版本号
#                   TARGET_BRANCH=v3        → --mode bump     发版批次：改动的插件必须升版
#                   TARGET_BRANCH=release/* → --mode bump     发版准备分支：升版是预期动作
#                 基线：develop 取 merge-base(develop, HEAD)；release/* 取 merge-base(origin/v3, HEAD)
#                 —— 发版准备分支的版本基线是上一次发布，不是分支自己的 tip；否则 prep MR 把版本
#                 升到位后，再往 release/* 同步 develop 改动会被要求二次升版。
#                 freeze 有一个例外：**与发布分支 v3 一致的升版放行** —— 发完版把 v3 合回 develop
#                 时版本号是随合回过来的，不该被拦（发版手册「五、发完这几步才算发完」）。
#                 判据在 check 脚本里，这里负责把 origin/v3 拉到手（下面补一次 fetch）。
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
# develop 日常集成不许动版本号；v3 与 release/* 都是发版批次，改动的插件必须升版。
# 发版准备分支（release/*）本来就要把本批版本号一次升到位，按 freeze 校验会把升版全判成
# 「擅自改版本号」。其它目标分支（hotfix 之类）仍按 freeze 走；模式要改就往这里加规则。
MODE=freeze
if [ "${SKIP_VERSION_GATE}" -eq 0 ]; then
  case "${TARGET}" in
    develop)   MODE=freeze ;;
    v3)        MODE=bump ;;
    release/*) MODE=bump ;;
    *)         echo "  提示：目标分支 ${TARGET} 不在规则表里（develop=freeze / v3=release/*=bump），按 freeze 校验" ;;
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

# ---------- 取基线：merge-base(版本基线, HEAD) ----------
# develop / v3 用目标分支本身；release/* 用上一次发布 origin/v3 —— 发版准备分支的版本
# 已经由 prep MR 升过，拿分支 tip 当基线会把后续同步的改动误判成「没升版」。
# 只在真要跑版本门禁时取（跳过的场景不碰 origin，省掉一次 fetch）
TARGET_REF=''
BASE_REF=''
if [ "${SKIP_VERSION_GATE}" -eq 0 ]; then
  TARGET_REF="origin/${TARGET}"
  BASE_REF="${TARGET_REF}"
  case "${TARGET}" in
    release/*) BASE_REF='origin/v3' ;;
  esac

  if [ -f .git/shallow ]; then
    echo "  浅克隆，先拉全历史（merge-base 要用完整历史）"
    git fetch --unshallow --no-tags origin || err "拉全历史失败（git fetch --unshallow origin）"
  fi

  if ! git rev-parse --verify --quiet "${TARGET_REF}" >/dev/null; then
    echo "  本地没有 ${TARGET_REF}，fetch 一次"
    git fetch --no-tags origin "${TARGET}" || err "拉取 ${TARGET_REF} 失败，检查流水线的仓库凭据"
  fi

  if [ "${BASE_REF}" != "${TARGET_REF}" ] && ! git rev-parse --verify --quiet "${BASE_REF}" >/dev/null; then
    echo "  本地没有 ${BASE_REF}，fetch 一次"
    git fetch --no-tags origin v3 || err "拉取 ${BASE_REF} 失败，检查流水线的仓库凭据"
  fi

  if ! BASE=$(git merge-base "${BASE_REF}" HEAD); then
    err "取不到 ${BASE_REF} 与 HEAD 的 merge-base（历史不全？）"
  fi
fi

# ---------- freeze 的合回豁免要拿发布分支比对，先把 origin/v3 拉到手 ----------
# 上面只 fetch 了目标分支（如 develop），发版分支可能不在本地。拉不到不报错：不豁免而已，
# check 脚本会打印「发布分支：未找到」并把话说清楚（宁可拦错，也不放行来历不明的升版）。
RELEASE_ARG=''
if [ "${SKIP_VERSION_GATE}" -eq 0 ] && [ "${MODE}" = "freeze" ]; then
  RELEASE_REF='origin/v3'
  if ! git rev-parse --verify --quiet "${RELEASE_REF}" >/dev/null; then
    git fetch --no-tags origin v3 >/dev/null 2>&1 \
      || echo "  提示：拉不到 ${RELEASE_REF}，本次不做合回豁免（有版本改动会照常拦）"
  fi
  RELEASE_ARG="--release ${RELEASE_REF}"
fi

# ---------- 1. 版本门禁 ----------
VERSION_RC=0
if [ "${SKIP_VERSION_GATE}" -eq 1 ]; then
  echo
  echo "===== 版本门禁：跳过（未提供 TARGET_BRANCH，不是 MR 门禁） ====="
else
  echo
  echo "===== 版本门禁：mode=${MODE}，基线 ${BASE}（merge-base(${BASE_REF}, HEAD)） ====="
  set +e   # 允许失败后继续跑下一项，最后统一判
  # shellcheck disable=SC2086  # RELEASE_ARG 为空时就是不加参数，这里就要按空格拆开
  node "${SCRIPT_DIR}/check-plugin-versions.mjs" --mode "${MODE}" --base "${BASE}" ${RELEASE_ARG}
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
  echo "  · 版本门禁未过：本地跑 node scripts/check-plugin-versions.mjs --base ${BASE_REF}${HINT} 复现"
  echo "    规则见 docs/release/README.md「一、节奏与版本号」"
fi
if [ "${TEST_RC}" -ne 0 ]; then
  echo "  · 单元测试未过：本地跑 ${TEST_CMD} 复现"
fi
exit 1
