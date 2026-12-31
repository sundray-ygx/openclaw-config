'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// 根仓的 git 只把 submodule 记成一行 gitlink（ls-files -s 里 mode 160000），子仓里的文件它看不见，要进子仓单独查。
// 不靠 git diff / status 找子仓：子仓里只有新文件时根仓 diff 为空，.gitmodules 设 ignore=dirty|all 时 status 也不报。
// initialized 为 false（目录里没有 .git，克隆后没 submodule update）的调用方必须跳过：对空目录跑 git -C 会落回外层仓库。
function listSubrepos(root) {
  const listed = spawnSync('git', ['-C', root, 'ls-files', '-s', '-z'], { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
  if (listed.error) throw new Error(`git ls-files -s unavailable: ${listed.error.message}`);
  if (listed.status !== 0) throw new Error(`git ls-files -s failed: ${(listed.stderr || Buffer.alloc(0)).toString('utf8').trim()}`);
  const paths = new Set(listed.stdout.toString('utf8').split('\0')
    .filter((entry) => entry.startsWith('160000 '))
    .map((entry) => entry.slice(entry.indexOf('\t') + 1)));
  return [...paths].sort().map((relative) => {
    const dir = path.join(root, ...relative.split('/'));
    // submodule 里的 .git 是指向真实 gitdir 的文本文件，不是目录
    if (!fs.existsSync(path.join(dir, '.git'))) return { path: relative, initialized: false };
    // .git 是 git 不认的目录（空的、残缺的）时 git 会继续往上找、落到外层仓库，再进去就无限递归；
    // show-prefix 非空说明没落在子仓自己身上。不比 show-toplevel，免得处理 Windows 盘符大小写和分隔符
    const probe = spawnSync('git', ['-C', dir, 'rev-parse', '--show-prefix'], { encoding: 'utf8' });
    if (probe.error || probe.status !== 0 || probe.stdout.trim() !== '') throw new Error(`submodule is not a readable Git worktree: ${relative}`);
    return { path: relative, initialized: true };
  });
}

module.exports = { listSubrepos };
