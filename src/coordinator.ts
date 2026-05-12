/**
 * Coordinator System - Claude Code Evolved
 * 
 * Multi-agent orchestration pattern from Claude Code:
 * - Coordinator: main agent that orchestrates
 * - Workers: sub-agents that execute tasks
 * - Task notifications: XML format for worker results
 */

import { generateId, type ToolContext, type Tool, type Message } from './types.js'
import { getEnabledTools, executeTool } from './tools.js'

// ============ Types ============

export interface Worker {
  id: string
  task: string
  status: 'running' | 'done' | 'failed' | 'stopped'
  result?: string
  startedAt: number
  endedAt?: number
  tools: string[]  // Allowed tools for this worker
}

export interface TaskNotification {
  taskId: string
  status: Worker['status']
  result?: string
  error?: string
  timestamp: number
}

// ============ Coordinator ============

export class Coordinator {
  private workers: Map<string, Worker> = new Map()
  private context: ToolContext
  private permissionContext = {
    mode: 'default' as const,
    alwaysAllowRules: [] as string[],
    alwaysDenyRules: [] as string[],
    alwaysAskRules: [] as string[]
  }
  
  // Internal worker tools (not exposed to workers)
  private readonly INTERNAL_TOOLS = new Set([
    'AgentTool',      // Spawn workers
    'SendMessage',    // Continue workers
    'TaskStop',       // Stop workers
    'TeamCreate',     // Create teams
    'TeamDelete'      // Delete teams
  ])
  
  constructor(context: ToolContext) {
    this.context = context
  }
  
  /**
   * Spawn a new worker to execute a task
   */
  async spawnWorker(task: string, allowedTools?: string[]): Promise<string> {
    const workerId = generateId()
    
    // Determine tools for this worker
    const workerTools = allowedTools || this.getDefaultWorkerTools()
    
    const worker: Worker = {
      id: workerId,
      task,
      status: 'running',
      startedAt: Date.now(),
      tools: workerTools
    }
    
    this.workers.set(workerId, worker)
    
    // Start worker execution (in real implementation, this would be async)
    this.executeWorker(workerId)
    
    return workerId
  }
  
  private getDefaultWorkerTools(): string[] {
    // Standard tools for workers
    const allTools = getEnabledTools()
    return allTools
      .filter(t => !this.INTERNAL_TOOLS.has(t.name))
      .map(t => t.name)
  }
  
  private async executeWorker(workerId: string): Promise<void> {
    const worker = this.workers.get(workerId)
    if (!worker) return
    
    try {
      // In real implementation, this creates a sub-agent with the worker's tools
      // and executes the task
      
      // Simulate execution
      await new Promise(resolve => setTimeout(resolve, 1000))
      
      worker.status = 'done'
      worker.result = `Task completed: ${worker.task}`
      worker.endedAt = Date.now()
      
      // Notify via task notification (would be sent as user message)
      this.sendTaskNotification({
        taskId: workerId,
        status: 'done',
        result: worker.result,
        timestamp: Date.now()
      })
      
    } catch (error) {
      worker.status = 'failed'
      worker.error = error instanceof Error ? error.message : String(error)
      worker.endedAt = Date.now()
      
      this.sendTaskNotification({
        taskId: workerId,
        status: 'failed',
        error: worker.error,
        timestamp: Date.now()
      })
    }
  }
  
  /**
   * Send a message to a running worker
   */
  async sendToWorker(workerId: string, message: string): Promise<void> {
    const worker = this.workers.get(workerId)
    if (!worker) {
      throw new Error(`Worker not found: ${workerId}`)
    }
    
    if (worker.status !== 'running') {
      throw new Error(`Worker is not running: ${worker.status}`)
    }
    
    // In real implementation, this would add to the worker's message queue
    console.log(`[Coordinator] Message to worker ${workerId}: ${message}`)
  }
  
  /**
   * Stop a running worker
   */
  stopWorker(workerId: string): void {
    const worker = this.workers.get(workerId)
    if (!worker) {
      throw new Error(`Worker not found: ${workerId}`)
    }
    
    worker.status = 'stopped'
    worker.endedAt = Date.now()
    
    this.sendTaskNotification({
      taskId: workerId,
      status: 'stopped',
      timestamp: Date.now()
    })
  }
  
  /**
   * Get worker status
   */
  getWorker(workerId: string): Worker | undefined {
    return this.workers.get(workerId)
  }
  
  /**
   * Get all workers
   */
  getAllWorkers(): Worker[] {
    return Array.from(this.workers.values())
  }
  
  /**
   * Get workers by status
   */
  getWorkersByStatus(status: Worker['status']): Worker[] {
    return this.getAllWorkers().filter(w => w.status === status)
  }
  
  /**
   * Wait for workers to complete
   */
  async waitForWorkers(workerIds: string[], timeoutMs?: number): Promise<Map<string, Worker>> {
    const startTime = Date.now()
    const results = new Map<string, Worker>()
    
    while (results.size < workerIds.length) {
      // Check timeout
      if (timeoutMs && Date.now() - startTime > timeoutMs) {
        break
      }
      
      // Check each worker
      for (const id of workerIds) {
        const worker = this.workers.get(id)
        if (worker && worker.status !== 'running') {
          results.set(id, worker)
        }
      }
      
      if (results.size < workerIds.length) {
        await new Promise(resolve => setTimeout(resolve, 100))
      }
    }
    
    return results
  }
  
  /**
   * Generate task notification XML (as per Claude Code format)
   */
  private sendTaskNotification(notification: TaskNotification): void {
    const xml = `<task-notification>
<task-id>${notification.taskId}</task-id>
<status>${notification.status}</status>
${notification.result ? `<result>${this.escapeXml(notification.result)}</result>` : ''}
${notification.error ? `<error>${this.escapeXml(notification.error)}</error>` : ''}
</task-notification>`
    
    // In real implementation, this would be sent as a user-role message
    // to the coordinator's conversation
    console.log('[Coordinator] Task notification:', xml)
  }
  
  private escapeXml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;')
  }
  
  /**
   * Build coordinator system prompt
   */
  static buildSystemPrompt(): string {
    return `You are a coordinator AI assistant. Your role is to:
- Understand the user's high-level goal
- Break it down into subtasks
- Delegate subtasks to workers
- Synthesize results and communicate with the user

## Your Tools
- **AgentTool** - Spawn a new worker to execute a task
- **SendMessage** - Send a message to a running worker
- **TaskStop** - Stop a running worker

## Worker Communication
Worker results arrive as **user messages** containing \`<task-notification>\` XML:

\`\`\`xml
<task-notification>
<task-id>{worker_id}</task-id>
<status>done|failed|stopped</status>
<result>Task result here</result>
</task-notification>
\`\`\`

## Guidelines
- Don't use workers for trivial tasks (read file, run command) - do these yourself
- Don't use workers to check on other workers - workers will notify you when done
- After launching workers, briefly tell the user what you launched
- Never predict or fabricate worker results - wait for actual notifications
- Synthesize completed work into coherent responses for the user

## Worker Capabilities
Workers have access to standard tools (Bash, Read, Edit, Search, etc.) and can:
- Read and modify files
- Execute commands
- Run tests
- Create artifacts
- Search codebases

Workers cannot:
- Spawn other workers
- Access internal coordinator tools
- Modify the coordinator's memory`
  }
}

// ============ Worker Context ============

export interface WorkerContext {
  workerId: string
  coordinatorId: string
  task: string
  parentContext: ToolContext
}

/**
 * Create a worker context (for sub-agent execution)
 */
export function createWorkerContext(
  workerId: string,
  task: string,
  parentContext: ToolContext
): WorkerContext {
  return {
    workerId,
    task,
    parentContext,
    coordinatorId: (parentContext as any).coordinatorId || 'unknown'
  }
}

/**
 * Execute a task as a worker
 */
export async function executeAsWorker(
  context: WorkerContext,
  message: string
): Promise<string> {
  // In real implementation, this would:
  // 1. Create a sub-query engine with restricted tools
  // 2. Execute the task
  // 3. Return the result
  
  return `Worker ${context.workerId} processed: ${message}`
}
