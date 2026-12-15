# 自建 Huly 部署兼容性与定制说明（中文）

本文档记录本 fork（`silent-reader-cn/huly-mcp`）相对上游 `dearlordylord/huly-mcp` 的改动，
以及在一套**自建、带企业微信定制、模型版本 0.7.427** 的 Huly 测试环境上的实测结论。

- 上游：0.57.0（2026-12-12）
- 本 fork 基准：`0.57.0` + 下述修复
- 验证环境：自建 Huly 0.7.427（`MODEL_VERSION=0.7.427`），工作区含 issue / 文档 / 聊天 / 日历 /
  HR / Drive / Planner 数据

## 一、这个 fork 修了什么

### 1. 模型漂移日志刷屏（stderr 噪音）

**现象**：只要命令触发完整模型加载（`issues list`、`channels list`、`calendar events list`、
`contacts persons list`、`spaces list` 等），stderr 会刷出几十行：

```
no document found, failed to apply model transaction, skipping _id="..." _class="core:class:TxUpdateDoc" objectId="..."
```

**原因**：服务端模型比客户端内置模型新时，Huly 会重放那些"目标文档在旧模型里不存在"的模型事务，
`@hcengineering/core` 的 `ModelDb.addTxes` 为每一条都调用一次 `ctx.warn`。自建部署跨版本升级后必然出现，
属于**良性噪音**（不影响读写结果）。

**处理**：在 `@hcengineering/api-client` 的 `getModel()` 处安装一个日志过滤器（`patches/` 内），
只统计、不逐条打印：

| `HULY_MODEL_DRIFT_LOG` | 行为 |
| --- | --- |
| 未设置（默认） | 完全静默 |
| `summary` / `1` / `true` | 每次连接输出一行汇总，例如 `model drift: skipped 37 model transaction(s); ...` |
| `all` | 逐条输出（排查模型兼容性时用） |

### 2. 位置参数 vs `--flag` 两种写法都支持

**现象**：一部分命令用位置参数（`huly issues update GEEK 34 --status ...`、`huly documents delete <teamspace> <document>`），
一部分用 `--flag`。上层 agent / 脚本习惯统一用 flag，撞上位置参数命令就直接
`Unrecognized flag: --project`。

**处理**：`cli-options.ts` 现在把位置参数字段同时注册成命名 flag，两种写法等价；显式 flag 优先于同名字段。
`--help` 新增一行提示：

```
Positional arguments can also be passed by name: --project, --identifier.
```

覆盖全部 500+ 命令（`update_issue`、`delete_comment`、`search`、`documents delete` 等），无需逐个改。

### 3. 上传不再强制 `--content-type`

**现象**：`attachments add-to-issue` / `drive files upload` / `chat` / `inventory` / `recruiting` / `hr` 上传，
漏传 `--content-type` 时报 `contentType: is missing`。

**处理**：`contentType` 变为可选，缺省时按文件名扩展名推断（40+ 常见类型），无法识别时回落
`application/octet-stream`。推断结果仍走原有白名单校验，不会放宽允许的类型。
MCP 工具 schema 同步变成可选，agent 少一次参数猜测。

### 4. `INTERNAL_ERROR` 不再是无字天书

**现象**：某些命令（下文的 `office rooms list` 就是典型）失败时只有
`{"code":"INTERNAL_ERROR","message":"An unexpected error occurred."}`，没有任何线索。

**原因**：Effect 的 `Cause` 里如果是 defect（未捕获的 throw），旧代码直接返回固定文案，
错误名、错误 message、`error.cause` 全部丢弃。

**处理**：defect 现在会带上脱敏后的一层摘要：

```json
{"code":"INTERNAL_ERROR","message":"An unexpected error occurred. Cause: Error: Schema validation failed (Composite)"}
```

摘要只保留 `name: message` + 一层 `cause`（不含堆栈、不含请求体），并把
`token=` / `password=` / `secret=` / `authorization=` / `api-key=` / `Bearer xxx` 等形态的值替换为 `<redacted>`。

### 5. 虚拟办公室房间列表完全不可用（真实 bug）

**现象**：`huly office rooms list` 在标准自建部署上 100% 失败（`INTERNAL_ERROR`）。

**原因**：默认数据里有一个 `love:ids:Reception` 房间，它的 `floor` 是**空字符串**；
`summarizeRoom` 直接 `FloorId.make(room.floor)`，而 `FloorId` 是非空 + 无首尾空白的 brand，
`make` 会校验并抛错，导致整张房间列表挂掉。

**处理**：`RoomSummary.floorId` 变为可选，空/空白楼层视为"无楼层"；18 个默认房间现在都能正常列出。

### 6. 部署兼容性巡检脚本

新增 `scripts/compat-sweep.mjs`：对一台部署跑一组**只读**探针（30 条命令，覆盖 projects / issues /
workflow statuses / milestones / components / labels / spaces / documents / channels / calendar /
contacts / hr / drive / planner / notifications / activity / search / inventory / recruiting /
time / office / processes），输出进度、JSON 与 Markdown 报表，不会改任何数据。

```bash
HULY_URL=http://host:8087 HULY_WORKSPACE=ws \
HULY_EMAIL=you@example.com HULY_PASSWORD=secret \
node scripts/compat-sweep.mjs --md compat.md --json compat.json
```

升级 Huly 前后各跑一次，就能看出哪些模块退化。

## 二、实测结果（0.7.427 自建部署）

`pnpm compat:sweep` 结果：**30 个探针，16 个有数据、13 个为空、1 个之前失败（已修）**。

| 模块 | 结果 |
| --- | --- |
| projects / issues（列表、详情、状态流、标签、里程碑、组件） | ✅ 正常 |
| documents（teamspace 列表、文档读取、Markdown 往返） | ✅ 正常，表格以 HTML 形式返回 |
| channels / 频道消息 | ✅ 正常 |
| calendar（事件、日历列表） | ✅ 正常 |
| contacts（Person / Organization） | ✅ 正常 |
| HR（staff、departments、requests） | ✅ 正常 |
| drive（Drive 列表、目录项） | ✅ 正常 |
| planner todos / notifications / activity / fulltext search | ✅ 正常 |
| inventory / recruiting / time reports / processes | ✅ 接口可用，测试环境无数据（0 行） |
| office（floors / offices / rooms / meeting-minutes） | ✅ 修复后正常（此前 rooms 直接报错） |
| mail | ⚠️ 部署侧 `DISABLED_FEATURES` 关闭了 mailboxes |
| virtual office 实时部分（LiveKit 相关） | ⚠️ 需要部署侧配置 LIVEKIT，否则只能读配置类数据 |

读写闭环也逐个验证过：issue 建/读/改/评论/删、文档建/读/删、频道发消息、日历建事件、
附件上传下载（字节一致）、全文搜索。测试产生的数据已全部清理。

## 三、已知限制（上游行为，未改）

1. **托管 API Token**：老版本部署没有该功能，只能用 `HULY_EMAIL` + `HULY_PASSWORD` 兜底。
2. **Markdown 往返**：表格会转成 HTML 片段，其余（标题、加粗、列表、代码块、链接）保持一致。
3. **`office`/`virtual-office` 的实时能力**依赖部署侧 LiveKit / Love 服务配置。
4. **原生 resident 桥**：打包的 native 二进制用于跨客户端共享后端；本地从源码构建需要 Rust +
   `zigbuild` 工具链，否则 `test/resident/*`、`test/helpers/stdio-build.test.ts` 等边界测试无法运行
   （与业务逻辑无关）。

## 四、怎么用

```bash
# CLI（推荐给脚本 / agent）
pnpm add --global @firfi/huly-cli      # 或 npm i -g
export HULY_URL=http://host:8087 HULY_WORKSPACE=ws
export HULY_EMAIL=you@example.com HULY_PASSWORD=secret
huly issues list --project GEEK
huly issues update --project GEEK --identifier 34 --status "In Progress"

# MCP（stdio）
MCP_TRANSPORT=stdio-resident npx -y @firfi/huly-mcp@latest
```

OpenCode / Claude Code 配置、代理工具面（默认只暴露 6 个代理工具，`HULY_TOOL_MODE=native` 可全量）
见根 `README.md`。
