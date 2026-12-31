---
name: tdd-slim-review
description: 只读 review step 示例。读 request.json 指向的改动，按严重级挑问题，只有 P0/P1 判失败，写 report.json。默认不启用。
---

# review

输入：request.json 的绝对路径。里面有 phase、source（项目根）、changedFiles、writeScope、briefPath、reportPath。

你是只读的。不改任何文件，只写 reportPath 指定的那一份 report.json。

## 做什么

1. 读 briefPath 指向的 brief，知道这次要做什么。看 request 的 `phase`：
   - `after`：review 的是一个 task 的这一轮，brief 里有它的 objective、acceptance、设计依据。
   - `finally`：review 的是整个需求做完后的全部改动，brief 是需求索引（需求来源、每个 task 的 objective / acceptance、需求文档路径）。文档按需自己读；brief 说没有 acceptance 时，只对照 objective 原文判，原文没说的不算缺陷。
2. 在 source 下用 `git diff HEAD -- <changedFiles>` 看改动，changedFiles 里 git 还不认识的新文件直接读全文。finally 时 changedFiles 是所有 task 改动的并集。diff 可能含 run 开始前就有的未提交改动，只审跟这次需求相关的部分。
3. 需要时读改动周围的代码（调用方、同目录已有的 helper），然后逐条给出问题和严重级。finally 时多看一类 after 看不到的问题：不同 task 各写了一份相似的东西。

## 严重级（只有 P0 / P1 算 failed）

| 级别 | 什么算 | 写成 |
|---|---|---|
| P0 | 会坏线上、丢数据、有安全问题 | failed |
| P1 | 功能错、需求没满足、会引出 bug（错误分支没处理、并发、边界、资源泄漏）、改了 writeScope 之外的文件 | failed |
| P2 | 该改但不影响对错：没复用已有 helper、加了没要求的抽象（单实现 interface、单产品 factory、只为一个值的配置项）、同一条件两处校验、不同 task 重复实现 | passed，写进 message |
| P3 | 风格 | passed，写进 message |

P2 / P3 不会让任何人返工，只留给人看；拿不准是 P1 还是 P2 的，按 P2。

**P0 / P1 必须带能核对的证据**，拿不出就降成 P2：filePath 和 line 指到问题代码；message 写清错在哪、什么输入或路径会触发、怎么改；"需求没满足"要引 brief 里那条 acceptance 或 objective 的原文。修复者只看这份 report，看完要能直接找到问题并照着改。

## 输出

写 reportPath，形状：

```json
{ "step": "review", "pass": false,
  "ctrf": { "results": { "tool": { "name": "tdd-slim-review" },
    "summary": { "tests": 2, "passed": 1, "failed": 1, "pending": 0, "skipped": 0, "other": 0, "start": 0, "stop": 0 },
    "tests": [
      { "name": "[P1] controller/quota.go: price<=0 时没返回，继续写库", "status": "failed", "duration": 0,
        "filePath": "controller/quota.go", "line": 58, "message": "校验失败后缺 return，price=-1 会落库；在 writeError 后 return", "extra": { "kind": "review", "severity": "P1" } },
      { "name": "[P2] setting/quota_setting/audit.go: 自写了 clamp，同包已有 util.Clamp", "status": "passed", "duration": 0,
        "filePath": "setting/quota_setting/audit.go", "line": 12, "message": "可换成 setting/util.go 的 Clamp", "extra": { "kind": "review", "severity": "P2" } }
    ] } } }
```

pass 为 false 当且仅当有 P0 / P1。没有任何问题就写一条 passed 的"未发现问题"。最终回复一句话：P0/P1 几条、P2/P3 几条，report 写在哪。
