# Claude Code Evolved

基于 Claude Code npm source map 泄露源码的架构分析与进化版本。

## 背景

2026年3月31日，Claude Code 的源代码通过 npm 发行包中的 `.map` 文件被公开泄露。本项目旨在：
1. 深度分析 Claude Code 的架构设计
2. 提取可复用的设计模式
3. 构建一个进化的开源实现

## 源码来源

- **Gitee镜像**: https://gitee.com/jeecg/claude-code
- **GitHub**: https://github.com/MuhammadHananAsghar/claude-code
- **泄露日期**: 2026-03-31
- **文件数**: 1,902 个文件, 512,685 行 TypeScript

---

## 核心架构 (v2)

```
┌──────────────────────────────────────────────────────────────────┐
│                         QueryEngine                               │
│              (对话生命周期管理 + Token预算)                        │
├──────────────────────────────────────────────────────────────────┤
│  types.ts     │ 核心类型定义 (Tool/Memory/Message/Skill)          │
│  tools.ts     │ 工具工厂模式 + 权限检查 + 命令语义分类              │
│  skills.ts    │ 技能系统 (bundled + disk + MCP)                   │
│  memdir.ts    │ 4层记忆系统 (user/feedback/project/reference)     │
│  coordinator.ts│ 多Worker协调模式 + 任务通知XML格式                 │
│  query.ts     │ 查询引擎 + 系统提示词构建                          │
│  compact.ts   │ 上下文压缩 (Token阈值检测 + Snip边界)             │
│  hooks.ts     │ 生命周期钩子 (PreToolUse/PostCompact等)          │
│  bashSecurity.ts│ Bash安全分析 (AST级命令检查)                      │
└──────────────────────────────────────────────────────────────────┘
```

---

## 设计模式详解

### 1. 工具工厂模式 (`tools.ts`)

```typescript
const TOOL_DEFAULTS = {
  isEnabled: () => true,
  isConcurrencySafe: () => false,
  isReadOnly: () => false,
  isDestructive: () => false,
  interruptBehavior: () => 'block',
}

export function buildTool<Def>(def: Def): Tool {
  return { ...TOOL_DEFAULTS, userFacingName: () => def.name, ...def }
}
```

**优势**: 60+工具统一默认值，避免`?.() ?? true`到处空值判断

### 2. 4层记忆分类 (`memdir.ts`)

```
memory/
├── MEMORY.md          # 索引（≤200行，≤25KB）
├── user_*.md         # 用户角色、偏好
├── feedback_*.md      # 纠正(avoid) + 确认(keep doing)
├── project_*.md       # 进行中工作、事件
└── reference_*.md     # 外部系统指针
```

**frontmatter规范**:
```yaml
name: <标题>
description: <一行描述>
type: <user|feedback|project|reference>
last_modified: <ISO日期>
```

### 3. 工具结果持久化 (`tools.ts`)

```typescript
const DEFAULT_MAX_RESULT_CHARS = 100_000

if (result.length > maxChars) {
  const path = await persistToDisk(result)
  return { preview: truncate(result), persisted: { path, size } }
}
```

### 4. 命令语义分类 (`tools.ts`)

```typescript
SEARCH_COMMANDS  // grep, find, rg → 折叠显示"搜索"
READ_COMMANDS    // cat, head, wc, jq → 折叠显示"读取"
LIST_COMMANDS    // ls, tree, du → 折叠显示"列出"
SILENT_COMMANDS  // mv, cp, rm → 无输出显示
```

### 5. Bash安全分析 (`bashSecurity.ts`)

- **命令替换检测**: `$()`, backticks, `${}`, `<()`, `()>`
- **Zsh危险命令**: `zmodload`, `zpty`, `ztcp`, `sysopen`
- **注入检测**: IFS、变量注入、Unicode空格
- **权限决策**: `allow` / `deny` / `ask` 三级

### 6. 上下文压缩 (`compact.ts`)

```typescript
const AUTOCOMPACT_BUFFER_TOKENS = 13_000
const WARNING_THRESHOLD_BUFFER_TOKENS = 20_000

// Token阈值检测
if (tokenUsage > contextWindow - AUTOCOMPACT_BUFFER_TOKENS) {
  await compactConversation(messages)
}
```

**压缩策略**:
- `auto`: Token超阈值自动压缩
- `aggressive`: 激进压缩，保留更少历史
- `gentle`: 保守压缩，保留更多上下文

### 7. 钩子系统 (`hooks.ts`)

```typescript
// 事件类型
type HookEvent = 
  | 'pre_tool_use' | 'post_tool_use'
  | 'pre_compact' | 'post_compact'
  | 'session_start' | 'session_end'
  | 'stop' | 'stop_failure'

// 注册钩子
registry.register('pre_tool_use', async (input) => {
  if (isDangerous(input.toolName, input.toolInput)) {
    return { continue: false, error: 'Blocked' }
  }
  return null
})
```

### 8. 协调者模式 (`coordinator.ts`)

```
Coordinator (主会话)
  ├─ AgentTool → Worker 1
  ├─ AgentTool → Worker 2
  └─ SendMessage → 继续Worker
```

**Worker通信格式**:
```xml
<task-notification>
<task-id>{worker_id}</task-id>
<status>done|failed|stopped</status>
<result>结果内容</result>
</task-notification>
```

---

## 当前实现

### v1 核心模块 (已发布)
- [x] `types.ts` - 核心类型定义 (254行)
- [x] `tools.ts` - 工具工厂模式 (290行)
- [x] `memdir.ts` - 4层记忆系统 (375行)
- [x] `skills.ts` - 技能系统 (313行)
- [x] `query.ts` - 查询引擎 (350行)
- [x] `coordinator.ts` - 多Agent协调 (325行)

### v2 增强模块 (本版本新增)
- [x] `compact.ts` - 上下文压缩系统 (8492字节)
  - Token阈值检测
  - 自动压缩策略
  - Snip边界标记
  - 转录持久化
- [x] `bashSecurity.ts` - Bash安全分析 (9863字节)
  - 命令替换检测
  - Zsh危险命令封锁
  - 注入模式检测
  - Sed编辑验证
- [x] `hooks.ts` - 生命周期钩子 (7402字节)
  - PreToolUse / PostToolUse
  - SessionStart / SessionEnd
  - PreCompact / PostCompact
  - 异步钩子注册表

---

## 文件统计

```
v1: 6个文件, ~1,907行
v2: 9个文件, ~2,896行
总大小: ~144KB
```

---

## 待实现 (v3展望)

1. **完整工具实现**: Bash/Read/Edit/Search等45个工具
2. **API集成**: Claude API调用 + 流式处理
3. **MCP支持**: Model Context Protocol服务器
4. **REPL界面**: 命令行交互界面
5. **Web UI**: 浏览器界面
6. **Tree-sitter**: AST级别Bash解析
7. **插件系统**: 第三方扩展支持

---

## License

MIT
