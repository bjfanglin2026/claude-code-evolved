/**
 * Core type definitions for Claude Code Evolved
 * Based on Claude Code architecture analysis
 */

// ============ Tool Types ============

export type ToolResult<T> = {
  data: T
  newMessages?: Message[]
  contextModifier?: (context: ToolContext) => ToolContext
}

export type ToolCallProgress<P extends ToolProgressData = ToolProgressData> = (
  progress: { toolUseID: string; data: P }
) => void

export type ToolProgressData =
  | { type: 'bash'; stdout: string; stderr: string; exitCode: number }
  | { type: 'read'; content: string; path: string }
  | { type: 'edit'; path: string; changes: string }
  | { type: 'write'; path: string; bytes: number }
  | { type: 'search'; matches: SearchMatch[] }
  | { type: 'task'; taskId: string; status: string }
  | { type: 'agent'; agentId: string; message: string }
  | { type: 'skill'; skillName: string; status: string }
  | { type: 'hook'; hookType: string }

export interface SearchMatch {
  path: string
  line: number
  content: string
  context?: string
}

export type ToolDefinition<
  Input extends Record<string, unknown> = Record<string, unknown>,
  Output = unknown,
  P extends ToolProgressData = ToolProgressData,
> = {
  name: string
  aliases?: string[]
  description: string
  inputSchema: Input
  outputSchema?: unknown
  
  // Core execution
  call(
    args: Input,
    context: ToolContext,
    onProgress?: ToolCallProgress<P>
  ): Promise<ToolResult<Output>>
  
  // Optional methods with defaults
  isEnabled?(): boolean
  isConcurrencySafe?(input: Input): boolean
  isReadOnly?(input: Input): boolean
  isDestructive?(input: Input): boolean
  interruptBehavior?(): 'cancel' | 'block'
  
  // UI/Hints
  searchHint?: string
  getActivityDescription?(input: Partial<Input>): string | null
  getToolUseSummary?(input: Partial<Input>): string | null
  isSearchOrReadCommand?(input: Input): { isSearch: boolean; isRead: boolean; isList?: boolean }
  
  // Rendering
  renderToolResultMessage?(output: Output): string
  renderToolUseProgressMessage?(progress: P[]): string
}

// ============ Tool Context (Dependency Injection) ============

export interface ToolContext {
  // Abort signal
  abortController: AbortController
  
  // File system cache (LRU)
  readFileState: FileStateCache
  
  // App state management
  getAppState<T>(): T
  setAppState<T>(updater: (prev: T) => T): void
  
  // Messages
  messages: Message[]
  
  // Session info
  sessionId: string
  cwd: string
  
  // Tool execution control
  toolDecisions?: Map<string, { source: string; decision: 'accept' | 'reject'; timestamp: number }>
  
  // User info
  userId?: string
  
  // Custom data
  [key: string]: unknown
}

export interface FileStateCache {
  get(key: string): { content: string; mtime: number } | undefined
  set(key: string, value: { content: string; mtime: number }): void
  has(key: string): boolean
}

// ============ Memory Types ============

export type MemoryType = 'user' | 'feedback' | 'project' | 'reference'

export interface MemoryFile {
  name: string
  description: string
  type: MemoryType
  lastModified: string
  content: string
}

export interface MemoryIndex {
  memories: Array<{
    path: string
    title: string
    hook: string  // one-liner
  }>
}

export const MEMORY_FRONTMATTER_TEMPLATE = `---
name: <title>
description: <one-line description>
type: <user|feedback|project|reference>
last_modified: <ISO date>
---

`

// ============ Message Types ============

export type MessageRole = 'user' | 'assistant' | 'system' | 'tool'

export interface Message {
  id: string
  role: MessageRole
  content: string | ContentBlock[]
  timestamp: number
  toolUseId?: string
  toolResult?: unknown
  attachments?: Attachment[]
}

export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; toolUseId: string; content: string; isError?: boolean }
  | { type: 'image'; url: string; alt?: string }

export interface Attachment {
  type: 'image' | 'file' | 'memory' | 'transcript'
  url?: string
  name?: string
  content?: string
}

// ============ Skill Types ============

export interface Skill {
  name: string
  description: string
  aliases?: string[]
  whenToUse?: string
  argumentHint?: string
  allowedTools?: string[]
  model?: string
  disableModelInvocation?: boolean
  userInvocable: boolean
  source: 'bundled' | 'disk' | 'mcp'
  files?: Record<string, string>  // extracted to disk on first use
  getPrompt(args: string, context: ToolContext): Promise<ContentBlock[]>
}

// ============ Coordinator Types ============

export interface Worker {
  id: string
  status: 'running' | 'done' | 'failed' | 'stopped'
  result?: string
  tools: string[]
}

export interface CoordinatorPlan {
  taskId: string
  workers: Worker[]
  results: Map<string, string>
}

// ============ Query Engine Types ============

export interface QueryConfig {
  cwd: string
  tools: ToolDefinition[]
  skills: Skill[]
  memoryDir: string
  model?: string
  maxTurns?: number
  maxBudgetUsd?: number
  customSystemPrompt?: string
  appendSystemPrompt?: string
}

export interface QueryResult {
  message: Message
  toolsUsed: string[]
  tokensUsed: number
  costUsd: number
  duration: number
}

// ============ Context Management ============

export interface CompactBoundary {
  id: string
  type: 'snip' | 'compact'
  timestamp: number
  summary: string
}

export interface ToolResultBudget {
  maxChars: number
  currentChars: number
  persistedResults: Map<string, { path: string; preview: string }>
}

// ============ Permission Types ============

export type PermissionMode = 'default' | 'accept' | 'reject' | 'bypass'

export interface PermissionContext {
  mode: PermissionMode
  alwaysAllowRules: string[]
  alwaysDenyRules: string[]
  alwaysAskRules: string[]
}

export interface PermissionResult {
  behavior: 'allow' | 'deny' | 'ask'
  updatedInput?: Record<string, unknown>
  reason?: string
}

// ============ Utils ============

export function generateId(): string {
  return Math.random().toString(36).substring(2, 15) + Date.now().toString(36)
}
