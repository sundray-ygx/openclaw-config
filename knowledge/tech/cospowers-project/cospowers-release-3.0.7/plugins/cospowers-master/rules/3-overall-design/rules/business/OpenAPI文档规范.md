# OpenAPI 文档规范

总设产出的 `<project>-openapi.yaml` 必须满足以下要求，Execute 按总体设计插件提供的 OpenAPI 模板填写，机械校验（PRE-08）检查结构，编写时逐项对照。以下要求统一适用，不区分强制/建议。

> 本文件只承载 OpenAPI 文档规范（7.1/7.2/7.4 + 接口语义扩展）。RESTful 接口设计规则见 [API开发规范.md](./API开发规范.md)，Plan 设计端点时对照；本文件是 Execute 写 OpenAPI 时的唯一规范依据，也是机械校验 PRE-08 的结构依据。

## 7.1 机器可读 API Schema

- 使用 OpenAPI Spec V3 yaml 格式描述 API。
- **资源唯一标识（ID）**：默认给每个资源一个 `id` 属性作为唯一标识；使用自增非唯一 ID 序列号时，在序列号前加唯一前缀共同作为资源 ID；ID 类型禁止使用非 ascii 字符。
- **参数类型**：属性类型统一采用 OpenAPI 数据类型 `integer`、`number`、`string`、`boolean`、`object`、`array`；返回结构中 object 类型的详细定义要具体给出；布尔类型命名使用判断句式（`isEnabled`/`hasNextPage`/`isSSLEnabled`）；日期时间类属性采用 ISO-8601 字符串格式并统一 UTC 时区；取值空间确定的属性用枚举类型限定，枚举值大驼峰命名；对特殊数据类型使用 `format` 或 `pattern` 属性限定。
- **扩展类型**：uuid 类型值保留中间连字符。
- **一般扩展机制**：OpenAPI 扩展属性使用 `x-{org}-` 前缀（如 `x-sf-`），禁止裸 `x-`。
- **信服云扩展**：内部未公开 API 用 `x-sf-internal: true` 标记。

## 7.2 人类可读文档

- 每个 operation 必须提供 `summary` 与 `description`；description 必要时使用 markdown 语法。
- `info.description` 提供 API 摘要：验证授权（获取及使用 tokens）、API 稳定性及版本控制、一般请求和响应头信息、错误信息序列格式、不同语言客户端使用 API 的例子。
- 使用 `tags` 对 API 分组，并在文件顶部 top-level `tags` 元素中描述。
- 提供可执行的示例（curl），让客户端可以直接照抄调用。

## 7.4 接口变更

- 稳定版本 API 不做不兼容变更（删除字段、变更字段类型、改变语义）；需要不兼容变更时创建新版本，并在文档标注兼容性影响（新增/变更/废弃）。

## 接口语义扩展（x-sf-）

- `x-sf-field-constraints`：描述接口内/跨接口 key/value 的条件约束。例：当 a 取值为 a1 时，必须存在字段 b，且 c 不能取值 c1。
- `x-sf-api-dependencies`：描述调用当前接口前必须先调用哪些 API 完成数据构造并取得返回值。例：调用删除用户接口前，需先调用获取用户 ID 的接口；获取用户前，需先通过创建接口创建用户。
- `x-sf-data-mapping`：描述接口字段值与其他 API/数据库/配置文件的映射关系。同一内容应尽量在各处保持一致；无法一致的须提供映射表（可多对多，映射关系可用纯文字表达）。
- 适用则填写，不适用写"不适用：原因"，不得留空。
