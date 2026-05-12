/**
 * Hooks System - Claude Code Evolved (v2)
 * 
 * Lifecycle hooks from Claude Code:
 * - PreToolUse / PostToolUse
 * - PreCompact / PostCompact
 * - SessionStart / SessionEnd
 * - Stop hooks
 * - Sampling hooks
 */

import { generateId, type ToolContext, type Message } from './types.js'

// ============ Hook Types ============

export type HookEvent =
  | 'pre_tool_use'
  | 'post_tool_use'
  | 'pre_compact'
  | 'post_compact'
  | 'session_start'
  | 'session_end'
  | 'stop'
  | 'stop_failure'
  | 'subagent_start'
  | 'subagent_stop'
  | 'pre_sampling'
  | 'post_sampling'

export interface HookInput {
  toolName?: string
  toolInput?: Record<string, unknown>
  messages?: Message[]
  sessionId?: string
  cwd?: string
}

export interface HookOutput {
  input?: Record<string, unknown>
  messages?: Message[]
  continue?: boolean  // false to block the operation
  error?: string
}

export type HookHandler = (input: HookInput) => Promise<HookOutput | null>

// ============ Hook Registry ============

export class HookRegistry {
  private handlers: Map<HookEvent, HookHandler[]> = new Map()
  private enabled: boolean = true
  
  /**
   * Register a hook handler for an event
   */
  register(event: HookEvent, handler: HookHandler): () => void {
    const handlers = this.handlers.get(event) || []
    handlers.push(handler)
    this.handlers.set(event, handlers)
    
    // Return unregister function
    return () => {
      const current = this.handlers.get(event) || []
      this.handlers.set(event, current.filter(h => h !== handler))
    }
  }
  
  /**
   * Execute all handlers for an event
   */
  async execute(event: HookEvent, input: HookInput): Promise<HookOutput | null> {
    if (!this.enabled) return null
    
    const handlers = this.handlers.get(event) || []
    let result: HookOutput | null = null
    
    for (const handler of handlers) {
      try {
        result = await handler({ ...input, ...result })
      } catch (error) {
        console.error(`Hook error [${event}]:`, error)
        result = {
          error: error instanceof Error ? error.message : String(error)
        }
        break // Stop on error
      }
    }
    
    return result
  }
  
  /**
   * Enable/disable all hooks
   */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled
  }
  
  /**
   * Clear all handlers
   */
  clear(): void {
    this.handlers.clear()
  }
}

// Global registry
export const globalHookRegistry = new HookRegistry()

// ============ Built-in Hooks ============

/**
 * Pre-tool-use hook: validate and potentially modify tool input
 */
export function createPreToolUseHook(
  validator?: (toolName: string, input: Record<string, unknown>) => boolean | Promise<boolean>
): HookHandler {
  return async (input) => {
    if (!input.toolName || !input.toolInput) return null
    
    if (validator) {
      const allowed = await validator(input.toolName, input.toolInput)
      if (!allowed) {
        return { continue: false, error: 'Tool use blocked by hook' }
      }
    }
    
    return null // Continue normally
  }
}

/**
 * Post-tool-use hook: process tool results
 */
export function createPostToolUseHook(
  processor?: (toolName: string, input: Record<string, unknown>, result: unknown) => unknown
): HookHandler {
  return async (input) => {
    if (!input.toolName || !input.toolInput) return null
    
    // This would be called with actual results in real implementation
    return null
  }
}

/**
 * Session start hook: initialize session state
 */
export function createSessionStartHook(
  initializer?: (sessionId: string, cwd: string) => Promise<void>
): HookHandler {
  return async (input) => {
    if (initializer && input.sessionId && input.cwd) {
      await initializer(input.sessionId, input.cwd)
    }
    return null
  }
}

/**
 * Session end hook: cleanup and save state
 */
export function createSessionEndHook(
  cleanup?: (sessionId: string) => Promise<void>
): HookHandler {
  return async (input) => {
    if (cleanup && input.sessionId) {
      await cleanup(input.sessionId)
    }
    return null
  }
}

/**
 * Pre-compact hook: prepare for compaction
 */
export function createPreCompactHook(
  preparer?: (messages: Message[]) => Promise<void>
): HookHandler {
  return async (input) => {
    if (preparer && input.messages) {
      await preparer(input.messages)
    }
    return null
  }
}

/**
 * Post-compact hook: cleanup after compaction
 */
export function createPostCompactHook(
  cleanup?: (result: { originalCount: number; compactedCount: number }) => Promise<void>
): HookHandler {
  return async () => {
    return null
  }
}

// ============ Hook Utilities ============

/**
 * Create a hook from a shell command
 */
export function createShellHook(command: string): HookHandler {
  return async (input) => {
    // In real implementation, spawn the shell command with input as JSON
    // const child = spawn(command, ['--json'], { input: JSON.stringify(input) })
    // const output = await child.stdout.read()
    return null
  }
}

/**
 * Create a hook from a file path
 */
export function createFileHook(filePath: string): HookHandler {
  return async (input) => {
    // Load and execute the hook file
    // const hook = await import(filePath)
    // return await hook.default(input)
    return null
  }
}

// ============ Async Hook Registry ============

export class AsyncHookRegistry {
  private pending: Map<string, {
    resolve: (value: unknown) => void
    reject: (error: Error) => void
    timeout: NodeJS.Timeout
  }> = new Map()
  
  /**
   * Register a pending async operation
   */
  register(id: string, timeoutMs: number = 30000): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`Hook timeout: ${id}`))
      }, timeoutMs)
      
      this.pending.set(id, { resolve, reject, timeout })
    })
  }
  
  /**
   * Complete a pending operation
   */
  complete(id: string, value: unknown): void {
    const pending = this.pending.get(id)
    if (pending) {
      clearTimeout(pending.timeout)
      pending.resolve(value)
      this.pending.delete(id)
    }
  }
  
  /**
   * Fail a pending operation
   */
  fail(id: string, error: Error): void {
    const pending = this.pending.get(id)
    if (pending) {
      clearTimeout(pending.timeout)
      pending.reject(error)
      this.pending.delete(id)
    }
  }
}

export const asyncHookRegistry = new AsyncHookRegistry()

// ============ Post-Sampling Hooks ============

/**
 * Post-sampling hooks run after model generates a response
 * Can modify the response or inject additional content
 */
export interface SamplingHookInput {
  messages: Message[]
  response: Message
}

export interface SamplingHookOutput {
  response?: Message
  continue?: boolean
}

export type SamplingHookHandler = (
  input: SamplingHookInput
) => Promise<SamplingHookOutput | null>

export async function executePostSamplingHooks(
  handlers: SamplingHookHandler[],
  input: SamplingHookInput
): Promise<SamplingHookOutput | null> {
  let result: SamplingHookOutput | null = null
  
  for (const handler of handlers) {
    try {
      result = await handler({ ...input, response: result?.response || input.response })
    } catch (error) {
      console.error('Post-sampling hook error:', error)
    }
  }
  
  return result
}
