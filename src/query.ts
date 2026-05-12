/**
 * Query Engine - Claude Code Evolved
 * 
 * Core architecture:
 * - QueryEngine class manages conversation lifecycle
 * - System prompt assembly with memory, skills, tools
 * - Tool execution with permission checking
 * - Context compaction for long conversations
 */

import { generateId, type ToolContext, type Tool, type Message, type QueryConfig, type QueryResult, type ContentBlock } from './types.js'
import { getEnabledTools, executeTool, type ToolExecutionResult } from './tools.js'
import { buildMemoryPrompt, readMemoryIndex, loadMemories } from './memdir.js'
import { getAllSkills, executeSkill } from './skills.js'

// ============ Query Engine ============

export class QueryEngine {
  private config: QueryConfig
  private messages: Message[] = []
  private toolUseId: number = 0
  private context: ToolContext
  private permissionContext = {
    mode: 'default' as const,
    alwaysAllowRules: [] as string[],
    alwaysDenyRules: [] as string[],
    alwaysAskRules: [] as string[]
  }
  
  constructor(config: QueryConfig) {
    this.config = {
      maxTurns: 100,
      maxBudgetUsd: 10,
      ...config
    }
    
    this.context = this.createContext()
  }
  
  private createContext(): ToolContext {
    return {
      abortController: new AbortController(),
      readFileState: new Map(),
      getAppState: <T>() => ({} as T),
      setAppState: <T>(updater: (prev: T) => T) => {},
      messages: this.messages,
      sessionId: generateId(),
      cwd: this.config.cwd
    }
  }
  
  /**
   * Build the system prompt with all context
   */
  private async buildSystemPrompt(): Promise<string> {
    const parts: string[] = []
    
    // 1. Custom system prompt
    if (this.config.customSystemPrompt) {
      parts.push(this.config.customSystemPrompt)
    }
    
    // 2. Memory prompt
    const memoryPrompt = buildMemoryPrompt()
    parts.push(memoryPrompt)
    
    // 3. Memory content (from index)
    try {
      const index = await readMemoryIndex()
      if (index.length > 0) {
        parts.push('\n## Memory Index')
        for (const entry of index) {
          parts.push(`- [${entry.title}](${entry.path}) — ${entry.hook}`)
        }
      }
    } catch {}
    
    // 4. Tools section
    parts.push('\n## Available Tools')
    const tools = getEnabledTools()
    for (const tool of tools) {
      parts.push(`### ${tool.name}`)
      parts.push(tool.description)
      if (tool.searchHint) {
        parts.push(`*Search hint: ${tool.searchHint}*`)
      }
    }
    
    // 5. Skills section
    const skills = getAllSkills()
    if (skills.length > 0) {
      parts.push('\n## Available Skills')
      for (const skill of skills) {
        parts.push(`### ${skill.name}`)
        parts.push(skill.description)
        if (skill.aliases) {
          parts.push(`*Aliases: ${skill.aliases.join(', ')}*`)
        }
        if (skill.whenToUse) {
          parts.push(`*Use when: ${skill.whenToUse}*`)
        }
      }
    }
    
    // 6. Append system prompt
    if (this.config.appendSystemPrompt) {
      parts.push('\n' + this.config.appendSystemPrompt)
    }
    
    return parts.join('\n\n')
  }
  
  /**
   * Process a user message and return the response
   */
  async query(userMessage: string): Promise<QueryResult> {
    const startTime = Date.now()
    
    // Add user message
    const userMsg: Message = {
      id: generateId(),
      role: 'user',
      content: userMessage,
      timestamp: Date.now()
    }
    this.messages.push(userMsg)
    
    // Build messages for API
    const apiMessages = await this.buildApiMessages()
    
    // Call the model (placeholder - would call actual API)
    const response = await this.callModel(apiMessages)
    
    // Process response
    if (response.content) {
      const assistantMsg: Message = {
        id: generateId(),
        role: 'assistant',
        content: response.content,
        timestamp: Date.now()
      }
      this.messages.push(assistantMsg)
    }
    
    // Process any tool calls
    if (response.toolCalls) {
      for (const toolCall of response.toolCalls) {
        const result = await this.executeToolCall(toolCall.name, toolCall.input)
        
        const toolMsg: Message = {
          id: generateId(),
          role: 'tool',
          content: typeof result === 'string' ? result : JSON.stringify(result),
          timestamp: Date.now(),
          toolUseId: toolCall.id
        }
        this.messages.push(toolMsg)
      }
    }
    
    return {
      message: this.messages[this.messages.length - 1],
      toolsUsed: response.toolCalls?.map(t => t.name) || [],
      tokensUsed: response.tokensUsed || 0,
      costUsd: response.costUsd || 0,
      duration: Date.now() - startTime
    }
  }
  
  private async buildApiMessages(): Promise<Array<{ role: string; content: string | object[] }>> {
    const systemPrompt = await this.buildSystemPrompt()
    
    const messages: Array<{ role: string; content: string | object[] }> = [
      { role: 'system', content: systemPrompt }
    ]
    
    // Add conversation history (with compaction if needed)
    for (const msg of this.messages) {
      if (msg.role === 'user') {
        messages.push({ role: 'user', content: msg.content as string })
      } else if (msg.role === 'assistant') {
        if (typeof msg.content === 'string') {
          messages.push({ role: 'assistant', content: msg.content })
        } else {
          messages.push({ role: 'assistant', content: msg.content })
        }
      } else if (msg.role === 'tool') {
        messages.push({
          role: 'user',
          content: [{
            type: 'tool_result',
            tool_use_id: msg.toolUseId,
            content: msg.content as string
          }]
        })
      }
    }
    
    return messages
  }
  
  private async executeToolCall(toolName: string, input: Record<string, unknown>): Promise<unknown> {
    const tool = getEnabledTools().find(t => t.name === toolName)
    
    if (!tool) {
      return { error: `Tool not found: ${toolName}` }
    }
    
    const result = await executeTool(
      tool,
      input,
      this.context,
      this.permissionContext
    )
    
    if (result.error) {
      return { error: result.error }
    }
    
    return result.output
  }
  
  private async callModel(
    messages: Array<{ role: string; content: string | object[] }>
  ): Promise<{
    content?: string | ContentBlock[]
    toolCalls?: Array<{ id: string; name: string; input: Record<string, unknown> }>
    tokensUsed?: number
    costUsd?: number
  }> {
    // PLACEHOLDER - In real implementation, this calls the actual API
    // For now, return a simple response
    
    return {
      content: 'This is a placeholder response. In a full implementation, this would call the Claude API.',
      tokensUsed: 100,
      costUsd: 0.001
    }
  }
  
  /**
   * Compact the conversation history to save context
   */
  async compact(): Promise<void> {
    // Find a good compaction point
    const boundaryIndex = this.findCompactionBoundary()
    
    if (boundaryIndex <= 1) return // Nothing to compact
    
    // Create summary of compacted messages
    const compactedSummary = this.summarizeMessages(this.messages.slice(0, boundaryIndex))
    
    // Keep system prompt and recent messages
    this.messages = [
      {
        id: generateId(),
        role: 'system',
        content: `## Previous Conversation Summary\n\n${compactedSummary}`,
        timestamp: Date.now()
      },
      ...this.messages.slice(boundaryIndex)
    ]
  }
  
  private findCompactionBoundary(): number {
    // Simple heuristic: compact if more than 20 messages
    // In Claude Code, this is much more sophisticated (token-based)
    const MAX_MESSAGES = 20
    
    if (this.messages.length <= MAX_MESSAGES) {
      return -1
    }
    
    return this.messages.length - MAX_MESSAGES
  }
  
  private summarizeMessages(messages: Message[]): string {
    // Simple summarization
    // In Claude Code, this uses the model to generate a summary
    
    const userMessages = messages.filter(m => m.role === 'user')
    const assistantMessages = messages.filter(m => m.role === 'assistant')
    const toolResults = messages.filter(m => m.role === 'tool')
    
    return `Conversation had:
- ${userMessages.length} user messages
- ${assistantMessages.length} assistant messages
- ${toolResults.length} tool executions

Key topics discussed: [summary would go here]`
  }
  
  /**
   * Add a tool decision (for learning/permission memory)
   */
  addToolDecision(toolName: string, decision: 'accept' | 'reject', source: string = 'user'): void {
    if (!this.context.toolDecisions) {
      this.context.toolDecisions = new Map()
    }
    
    this.context.toolDecisions.set(toolName, {
      source,
      decision,
      timestamp: Date.now()
    })
  }
  
  /**
   * Set permission rules
   */
  setPermissionRules(
    alwaysAllow?: string[],
    alwaysDeny?: string[],
    alwaysAsk?: string[]
  ): void {
    if (alwaysAllow) this.permissionContext.alwaysAllowRules = alwaysAllow
    if (alwaysDeny) this.permissionContext.alwaysDenyRules = alwaysDeny
    if (alwaysAsk) this.permissionContext.alwaysAskRules = alwaysAsk
  }
  
  /**
   * Abort current query
   */
  abort(): void {
    this.context.abortController.abort()
  }
  
  /**
   * Get conversation history
   */
  getHistory(): Message[] {
    return [...this.messages]
  }
}

// ============ Convenience Functions ============

export async function createQuery(
  config: Partial<QueryConfig> & { cwd: string }
): Promise<QueryEngine> {
  const fullConfig: QueryConfig = {
    cwd: config.cwd,
    tools: getEnabledTools(),
    skills: getAllSkills(),
    memoryDir: process.env.MEMORY_DIR || '~/.claude/memory',
    ...config
  }
  
  return new QueryEngine(fullConfig)
}
