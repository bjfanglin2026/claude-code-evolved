/**
 * Tool System - Claude Code Evolved
 * 
 * Key design patterns from Claude Code:
 * 1. buildTool() factory -统一默认值填充
 * 2. ToolUseContext -依赖注入
 * 3. 工具元数据丰富化 (searchHint, getActivityDescription, etc.)
 * 4. isSearchOrReadCommand -UI折叠标记
 * 5. interruptBehavior -中断行为控制
 */

import { generateId, type ToolContext, type ToolDefinition, type ToolResult, type PermissionContext, type PermissionResult } from './types.js'

// ============ Tool Defaults ============

const TOOL_DEFAULTS = {
  isEnabled: () => true,
  isConcurrencySafe: (_input?: unknown) => false,
  isReadOnly: (_input?: unknown) => false,
  isDestructive: (_input?: unknown) => false,
  interruptBehavior: () => 'block' as const,
  checkPermissions: (
    input: Record<string, unknown>,
    _ctx?: ToolContext
  ): Promise<PermissionResult> => Promise.resolve({ behavior: 'allow', updatedInput: input }),
  toAutoClassifierInput: (_input?: unknown) => '',
  userFacingName: (_input?: unknown) => '',
}

type ToolDefaults = typeof TOOL_DEFAULTS

// ============ buildTool Factory ============

type DefaultableKeys = 'isEnabled' | 'isConcurrencySafe' | 'isReadOnly' | 'isDestructive' | 'checkPermissions' | 'toAutoClassifierInput' | 'userFacingName'

export type Tool<
  Input extends Record<string, unknown> = Record<string, unknown>,
  Output = unknown,
> = {
  [K in keyof ToolDefaults]-?: K extends keyof Input
    ? Input[K]
    : ToolDefaults[K]
} & {
  name: string
  description: string
  inputSchema: Input
  call(args: Input, context: ToolContext): Promise<ToolResult<Output>>
}

/**
 * Build a complete Tool from a partial definition
 * Fills in safe defaults for commonly-stubbed methods
 */
export function buildTool<
  Input extends Record<string, unknown>,
  Output,
  Def extends Partial<ToolDefinition<Input, Output>> & { name: string; call: ToolDefinition<Input, Output>['call'] }
>(def: Def): Tool<Input, Output> {
  return {
    // Apply defaults
    ...TOOL_DEFAULTS,
    userFacingName: () => def.name,
    
    // Override with user definition
    ...def,
    
    // Ensure required fields
    name: def.name,
    inputSchema: def.inputSchema ?? {} as Input,
  } as Tool<Input, Output>
}

// ============ Base Tools Registry ============

export const ALL_TOOLS: Tool[] = []

export function registerTool(tool: Tool): void {
  ALL_TOOLS.push(tool)
}

export function getTool(name: string): Tool | undefined {
  return ALL_TOOLS.find(t => t.name === name)
}

export function getEnabledTools(): Tool[] {
  return ALL_TOOLS.filter(t => t.isEnabled?.() ?? true)
}

// ============ Tool Permission Checking ============

export async function checkToolPermission(
  tool: Tool,
  input: Record<string, unknown>,
  context: ToolContext,
  permissionContext: PermissionContext
): Promise<PermissionResult> {
  // 1. Check alwaysAllow rules
  for (const rule of permissionContext.alwaysAllowRules) {
    if (matchRule(tool.name, rule, input)) {
      return { behavior: 'allow' }
    }
  }
  
  // 2. Check alwaysDeny rules
  for (const rule of permissionContext.alwaysDenyRules) {
    if (matchRule(tool.name, rule, input)) {
      return { behavior: 'deny', reason: `Matched deny rule: ${rule}` }
    }
  }
  
  // 3. Check alwaysAsk rules
  for (const rule of permissionContext.alwaysAskRules) {
    if (matchRule(tool.name, rule, input)) {
      return { behavior: 'ask', reason: `Matched ask rule: ${rule}` }
    }
  }
  
  // 4. Fall back to tool's own check
  if (tool.checkPermissions) {
    return tool.checkPermissions(input, context)
  }
  
  return { behavior: 'allow' }
}

// ============ Rule Matching ============

function matchRule(toolName: string, rule: string, input: Record<string, unknown>): boolean {
  // Exact match
  if (toolName === rule) return true
  
  // Wildcard match "Bash(*)" or "Bash(git *)"
  if (rule.includes('(') && rule.includes('*')) {
    const [name, pattern] = rule.split('(')
    if (name === toolName && pattern === '*)') return true
    // TODO: implement glob pattern matching
  }
  
  return false
}

// ============ Search/Read Command Classification ============

export interface CommandSemantic {
  isSearch: boolean
  isRead: boolean
  isList: boolean
}

const SEARCH_COMMANDS = new Set(['grep', 'find', 'rg', 'ag', 'ack', 'locate', 'which', 'whereis'])
const READ_COMMANDS = new Set(['cat', 'head', 'tail', 'less', 'more', 'wc', 'stat', 'file', 'strings', 'jq', 'awk', 'cut', 'sort', 'uniq', 'tr'])
const LIST_COMMANDS = new Set(['ls', 'tree', 'du'])
const SILENT_COMMANDS = new Set(['mv', 'cp', 'rm', 'mkdir', 'rmdir', 'chmod', 'chown', 'touch', 'ln', 'cd', 'export', 'unset', 'wait'])

export function classifyCommand(command: string): CommandSemantic {
  const parts = command.trim().split(/\s+/)
  const cmd = parts[0]
  
  if (SEARCH_COMMANDS.has(cmd)) {
    return { isSearch: true, isRead: false, isList: false }
  }
  if (READ_COMMANDS.has(cmd)) {
    return { isSearch: false, isRead: true, isList: false }
  }
  if (LIST_COMMANDS.has(cmd)) {
    return { isSearch: false, isRead: false, isList: true }
  }
  if (SILENT_COMMANDS.has(cmd)) {
    return { isSearch: false, isRead: false, isList: false }
  }
  
  return { isSearch: false, isRead: false, isList: false }
}

// ============ Tool Result Handling ============

export interface PersistedResult {
  path: string
  preview: string
  size: number
}

const DEFAULT_MAX_RESULT_CHARS = 100_000
const resultStorage = new Map<string, PersistedResult>()

export async function handleLargeResult(
  toolName: string,
  result: string,
  maxChars: number = DEFAULT_MAX_RESULT_CHARS
): Promise<{ preview: string; persisted?: PersistedResult }> {
  if (result.length <= maxChars) {
    return { preview: result }
  }
  
  // Persist to disk and return preview + path
  const id = generateId()
  const path = `/tmp/tool_results/${toolName}_${id}.txt`
  
  // In real implementation, write to disk here
  // await writeFile(path, result)
  
  const preview = result.substring(0, maxChars) + `\n\n[Result persisted to ${path}]`
  
  resultStorage.set(id, { path, preview, size: result.length })
  
  return {
    preview,
    persisted: resultStorage.get(id)
  }
}

// ============ Tool Execution ============

export interface ToolExecutionResult {
  toolUseId: string
  output: unknown
  newMessages?: import('./types.js').Message[]
  error?: string
}

export async function executeTool(
  tool: Tool,
  input: Record<string, unknown>,
  context: ToolContext,
  permissionContext: PermissionContext
): Promise<ToolExecutionResult> {
  const toolUseId = generateId()
  
  // Check permissions
  const permission = await checkToolPermission(tool, input, context, permissionContext)
  if (permission.behavior === 'deny') {
    return {
      toolUseId,
      output: null,
      error: permission.reason ?? 'Permission denied'
    }
  }
  
  if (permission.behavior === 'ask') {
    // In real implementation, this would prompt the user
    // For now, we'll ask and wait
    return {
      toolUseId,
      output: null,
      error: 'User confirmation required'
    }
  }
  
  // Execute the tool
  try {
    const result = await tool.call(input as any, context)
    return {
      toolUseId,
      output: result.data,
      newMessages: result.newMessages
    }
  } catch (error) {
    return {
      toolUseId,
      output: null,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

// ============ Tool Descriptions ============

export function generateToolDescription(tool: Tool): string {
  const lines = [
    `## ${tool.name}`,
    '',
    tool.description,
  ]
  
  if (tool.searchHint) {
    lines.push(`**Search hint:** ${tool.searchHint}`)
  }
  
  if (tool.getActivityDescription) {
    lines.push(`**Activity:** ${tool.getActivityDescription({})}`)
  }
  
  return lines.join('\n')
}

export function generateAllToolDescriptions(): string {
  return getEnabledTools()
    .map(t => generateToolDescription(t))
    .join('\n\n')
}
