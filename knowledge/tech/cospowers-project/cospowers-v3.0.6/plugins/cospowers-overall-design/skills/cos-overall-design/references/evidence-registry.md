# Evidence Registry 合同

`internal/evidence-registry.json` 只保存总体设计实际引用的仓库现状事实。它是跨阶段事实交接缓存，不是项目知识库、需求账本或设计权威。

## 登记规则

只有一条登记规则：**TRD 或正式设计使用影响设计内容的仓库现状行为时，主流程调用 Explore 核实，再登记或复用 `EV-NNN`。没有被设计使用的事实不登记。**正式产物可以显示该 ID，也可以只写设计内容；显示与否不改变设计语义。

以下内容属于需要登记的仓库现状事实：当前能力边界、模块职责或数据归属、跨模块流程、复用机制、集成行为、当前限制以及正式设计实际陈述的其他已有行为。仅作为项目地图或写作规划导航的路径、目录、文件名、符号名、测试文件名和源码定位不是独立设计事实，不因出现在 Plan 中自动登记；如果设计进一步断言该位置承载某项当前行为，则登记证明该行为的最小事实。用户决定、TRD 目标方案、模板、规则、输出章节位置和未被采用的 Discovery 导航不登记。

Discovery 不批量写 Registry。TRD 真正采用 Discovery 线索时，先回查真实项目来源，再登记或复用 EV。相同事实和来源复用已有 ID，不创建同义副本。

主流程是 Registry 条目的唯一写者。Explore 返回已核实事实条目，不返回待主流程重新加工的候选。只核实当前设计问题及其前置条件；先复用已有 EV，细节按 ID 定向读取，剩余缺口每批最多并发 5 个前台 Explore。每批按目标原样登记，本次全部目标处理完后统一校验。

## Explore 返回格式

每个任务附上下文、关联 REQ、risk、可读范围和停止条件，并要求只返回以下 JSON；无事实或缺口时使用空列表：

```json
{
  "facts": [
    {
      "claim": "<一两句已核实事实>",
      "source": {
        "path": "<相对 projectRoot 的路径>",
        "locator": "<符号或章节>",
        "excerpt": "<逐字复制的最小连续原文>"
      },
      "affectedReqs": ["REQ-001"],
      "risk": "L3"
    }
  ],
  "unverified": [
    {
      "question": "<尚未证实的问题>",
      "reason": "<相关已查位置及无法证实的原因>"
    }
  ]
}
```

Explore 负责事实完整性与来源支持：先选连续 excerpt，再写它支持的 claim；每个断言都须有本条原文依据。返回前确认 excerpt 在源文件中原样存在，保留 Tab、空格、换行、注释和标点。不要返回 id、digest、verifiedPhase、excerptVerified 或 splitReason。

只返回回答当前问题所需的事实，任务内去重，不按函数或字段机械拆条。同一原文能证明的同一行为写成一条；必要且来源不同的事实分别返回，不为凑条数硬合并。默认 map 只摘本次 key，调用点只取必要代表，不附报告、重复摘要或额外函数清单。字段不完整或无法证实的内容放入 unverified，不把“未找到”写成“不存在”。

## 登记、校验与恢复

主流程收到 facts 后，只决定是否用于当前设计、是否与 Registry 中已有事实和来源明确重复。去重范围包含已落盘的 pending 条目；重复时复用原 ID，必要时合并 affectedReqs，不改已有事实与来源。不采用的条目不登记。其余条目只补唯一 id、verifiedPhase: trd 和 source.digest: pending，claim、path、locator、excerpt、affectedReqs、risk 原样写入 entries。每个目标处理完即落盘，不积压全部批次，不重新改写或合并不同事实与摘录，不要求拆分理由或固定条目数量。

发现明显矛盾、缺字段或返回截断时，先保存其他可用条目，再按目标集中补查，每个目标最多补调一次、最多并发 5 个前台 Explore。携带原条目和具体问题，要求按上述格式返回修正后的完整事实；主流程不自行重写。仍无法证实的内容留在矩阵待澄清，不登记为否定事实。

本次需要核实的全部目标处理并落盘后，统一对新增或修改的 ID 执行 --refresh-ids，再读取 Registry 的全部 ID，以 --require-ids 校验全部已登记条目，不逐批校验。已有有效条目不重复刷新。校验通过前，pending 条目不能用于关闭设计决定；后续新增事实另执行同样流程。脚本只检查结构、摘录与 digest，不判断 claim 的语义。登记字段错误由主流程修正；事实字段或摘录错误交 Explore。校验器固定为 `${CLAUDE_PLUGIN_ROOT}/skills/cos-overall-design/scripts/validate-evidence-registry.mjs`，不搜索替代路径或推断候选追加接口，不建立事实交接或进度文件。

摘录校验失败时一次返回全部 `invalidIds`。主流程只为这些 ID 补做一次定向 Explore，最多并发 5 个前台调用，原样提供 `code`、`message`、`invalidIds` 和每个失败 ID 的完整当前条目。只修复来源定位和逐字 excerpt，不重新调查 claim：重读 `source.path`，保留全部 Tab、空格、换行、注释和标点，不摘要、省略或拼接非连续内容，返回前确认原样存在。主流程只替换失败条目的来源定位和 excerpt，再刷新仍需刷新的 ID，并重新校验全部已登记 ID；第二次仍失败返回技术性 `blocked`。若来源变化已使 claim 不成立，返回事实缺口，不用修改 claim 的方式掩盖摘录错误。主流程不得从源码、历史 tool result 或会话日志自行重摘；来源核实始终由 Explore 完成。

命令失败后检查实际落盘条目，不假设文件未变化。恢复时用原 ID 继续：完整 pending 条目纳入本次统一刷新；stale 条目定向核实；结构有效且 fresh、语义仍能回答目标的 EV 直接复用。默认校验的 `valid` 允许存在未引用 stale 项，不能代替 `--require-ids` 对全部已登记 ID 的检查；`freshIds` 也不能代替对 `issues` 和事实语义的检查。未登记条目丢失时，只补查对应目标；不重跑全部证据链路。

后续用户决定或 PEV 修订产生事实缺口时，主流程只对去重后的新增目标调用 Explore。Plan 和 Execute 均只读；缺少事实时仍按 PEV 修订合同返回 `revision_required + owner: main`。设计语义及是否重新确认、重跑 Plan 均由主流程处理。

## 固定结构

```json
{
  "schemaVersion": 1,
  "entries": [
    {
      "id": "EV-001",
      "claim": "当前配额计算由 QuotaService.calculate 统一承载",
      "source": {
        "path": "src/quota/service.ts",
        "locator": "QuotaService.calculate",
        "excerpt": "export class QuotaService {",
        "digest": "sha256:<64 位小写十六进制>"
      },
      "verifiedPhase": "trd",
      "affectedReqs": ["REQ-004"],
      "risk": "L2"
    }
  ]
}
```

- `claim` 写一个可由同一连续来源范围证明、会被设计整体复用的机制事实，不写方案、评价或推荐；强耦合的签名、字段和步骤不机械拆条。
- `source.path` 使用相对 `projectRoot` 的路径，不能指向本阶段 `input/`、`internal/`、`output/` 或插件模板/规则。
- `source.locator` 写符号、章节或其他可复现定位。
- `source.excerpt` 是证明 claim 所需的最小连续原文；校验器要求它仍存在于来源文件。
- `source.digest` 是规范化换行后 excerpt 的 SHA-256。新条目可暂写 `pending`，本次全部目标落盘后对新建或修正 ID 执行 `--refresh-ids`；恢复完整 pending 条目时沿用原 ID 刷新。
- `verifiedPhase` 使用 `trd`；保留 `plan` 仅兼容已有 Registry。Plan 和 Execute 均只读，不登记或刷新事实。
- `affectedReqs` 至少包含一个本次 `REQ-XXX`。
- `risk` 使用相关设计对象的 `L1 | L2 | L3`，只控制复核强度，不控制是否登记。

本阶段不缓存“全库未找到”之类的负面搜索结论；没有稳定正向来源时，后续阶段按具体问题重新核实，不用空证据关闭设计。

## 使用与复核

- 主流程需要事实细节时，按已知 EV ID 读取完整条目，不通读 Registry，当前上下文已有内容直接复用。只对条目未覆盖的缺口调用 Explore，不因摘要省略细节而重查已有事实。矩阵保留 EV ID、必要事实和未解决问题，不复制完整事实条目或摘录。
- TRD 和正式设计可以在事实陈述后写 `[EV-NNN]`，用于后续直接复用该事实凭证。
- Plan 不建立 Evidence 输入副本。只按本轮使用的 TRD 正文实际引用 ID 定向读取 Registry；固定 `Evidence ID` 列只列 Execute 为陈述当前仓库行为所需的 `EV-NNN`。纯正式产物锚点、源码导航或测试位置不要求 EV，不需要仓库行为事实时写 `-`，全部规划项均为 `-` 也合法。
- Execute 只读取 Plan 引用的 EV；若在正式设计中陈述当前事实，保留对应 `[EV-NNN]`。
- 有明确 `[EV-NNN]` 且条目有效时，下游直接以该条目的 claim 和 excerpt 为实际事实，不因风险等级重复回查来源。
- 没有明确 EV、但下游判断确实依赖仓库现状时，以真实仓库为准；不在 Registry 中猜测匹配条目。
- 来源片段变化或消失时，该 EV 为 stale，不得继续作为事实使用；主流程调用 Explore 重新核实并更新或登记。

## 机械命令

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/cos-overall-design/scripts/validate-evidence-registry.mjs" --init
node "${CLAUDE_PLUGIN_ROOT}/skills/cos-overall-design/scripts/validate-evidence-registry.mjs" --refresh-ids EV-001,EV-002
node "${CLAUDE_PLUGIN_ROOT}/skills/cos-overall-design/scripts/validate-evidence-registry.mjs" --require-ids EV-001,EV-002
node "${CLAUDE_PLUGIN_ROOT}/skills/cos-overall-design/scripts/validate-evidence-registry.mjs" --refs-dir <TRD目录>
```

命令在绑定的 `projectRoot` 下执行，执行前确认固定 Registry 路径与输入一致。`--init` 只在文件不存在时创建空 Registry。`--refresh-ids` 只计算指定条目的 digest，不替换 excerpt 或 claim；任一摘录无法逐字命中时，本次不写入任何 digest 更新，并返回全部失败条目的 `invalidIds`。这是写入前的整批检查，不保证写文件时的崩溃原子性；后续结构校验失败也可能发生在写入之后。普通校验允许未被引用的旧条目 stale；`--require-ids` 或 `--refs-dir` 引用的条目必须存在且新鲜。ID 参数必须非空，无目标时跳过该命令。
