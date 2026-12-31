# netswitch-content

基于 `Tools\NetSwitchKit\` 这套工具的对外传播物料。**不要整体发布这个目录**——`05` 是内部对照表。

| 文件 | 用途 | 能不能发 |
|---|---|---|
| `01-小红书主帖.md` | 标题、封面文案、正文（约 1350 字）、配图分镜、标签、首评、评论应对 | 按 "正文" 小节复制粘贴 |
| `02-知乎长文.md` | 标题、长文、回答版短稿 | 直接发 |
| `03-配图\*.png`（7 张） | 1080×1440 成品图，可直接上传 | 可以 |
| `03-配图\*.svg` | 配图源文件，改文案后重新渲染 | 一般不用发 |
| `04-发布与承接SOP.md` | 发布节奏、评论区话术、私域路径、四条红线、指标 | 不发 |
| `05-脱敏对照表.md` | 真实值 → 示例值，发布前逐项核对 | **禁止发布** |
| `preview\*.html` | 本地预览两版排版（含配图），`node preview\build.js` 重新生成 | 不发 |

## 最短路径

1. 读 `05`，跑一遍里面的 grep 自检（应零命中）。
2. 上传 `03-配图` 里 7 张 PNG；发布顺序看 `01` 第四节的分镜，`07-topology.png` 发在第 2 张。
3. 标题选 `01` 里的第 1 条，正文直接粘贴。
4. 发布后立刻发首评（`01` 第六节）。
5. 按 `04` 的节奏做 Day 1 / Day 3 / Day 7。

## 重新生成配图

改完 `03-配图\*.svg` 后（Edge 默认安装路径）：

```bash
"/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" \
  --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
  --user-data-dir="C:/Users/<你>/AppData/Local/Temp/edgeprobe-cover" \
  --no-first-run --no-default-browser-check \
  --screenshot="D:/code/test/netswitch-content/03-配图/01-cover.png" \
  --window-size=1080,1440 \
  "file:///D:/code/test/netswitch-content/03-配图/cover.svg"
```

其余六张同理，改文件名与源文件对应关系即可：
`topology.svg`→`07-topology.png`、`problem.svg`→`02-why-drift.png`、
`roles.svg`→`03-two-roles.png`、`flow.svg`→`04-grace.png`、
`status.svg`→`05-status.png`、`cta.svg`→`06-pack.png`。

> 两个坑：①`--screenshot` 的目标路径要用**正斜杠**，写成 `D:\\...` 时不报错但什么也不写，
> PNG 时间戳还是旧的，很容易误以为"已经更新了"；②带上独立的 `--user-data-dir` 并用
> `--no-first-run`，否则可能拿到旧缓存渲染。判断是否真的写了：命令回显里有一行
> `NNNNN bytes written to file ...`，并且 `ls -l` 的时间戳变了。
