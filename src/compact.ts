/**
 * Context Compaction System - Claude Code Evolved (v2)
 * 
 * Based on Claude Code's autoCompact + microCompact architecture:
 * - Token-based threshold detection
 * - Multiple compaction strategies
 * - Snip boundaries for semantic preservation
 * - Session memory extraction
 */

import { generateId, type Message, type MemoryFile } from './types.js'
import { saveMemory } from './memdir.js'

// ============ Constants ============

const AUTOCOMPACT_BUFFER_TOKENS = 13_000
const WARNING_THRESHOLD_BUFFER_TOKENS = 20_000
const ERROR_THRESHOLD_BUFFER_TOKENS = 20_000
const MAX_OUTPUT_TOKENS_FOR_SUMMARY = 20_000

interface CompactionResult {
  success: boolean
  originalCount: number
  compactedCount: number
  summary?: string
  boundaryId?: string
}

// ============ Token Estimation ============

/**
 * Estimate token count (rough approximation)
 * In Claude Code, this uses tiktoken or similar
 */
export function estimateTokens(text: string): number {
  // Rough approximation: ~4 chars per token for English
  return Math.ceil(text.length / 4)
}

/**
 * Calculate total tokens in conversation
 */
export function calculateTotalTokens(messages: Message[]): number {
  let total = 0
  for (const msg of messages) {
    const content = typeof msg.content === 'string' 
      ? msg.content 
      : JSON.stringify(msg.content)
    total += estimateTokens(content)
  }
  return total
}

// ============ Threshold Detection ============

interface TokenWarningState {
  percentLeft: number
  isAboveWarningThreshold: boolean
  isAboveErrorThreshold: boolean
  isAboveAutoCompactThreshold: boolean
}

export function calculateTokenWarningState(
  tokenUsage: number,
  contextWindow: number
): TokenWarningState {
  const percentLeft = ((contextWindow - tokenUsage) / contextWindow) * 100
  
  return {
    percentLeft,
    isAboveWarningThreshold: tokenUsage > contextWindow - WARNING_THRESHOLD_BUFFER_TOKENS,
    isAboveErrorThreshold: tokenUsage > contextWindow - ERROR_THRESHOLD_BUFFER_TOKENS,
    isAboveAutoCompactThreshold: tokenUsage > contextWindow - AUTOCOMPACT_BUFFER_TOKENS
  }
}

// ============ Compaction Strategies ============

/**
 * Find optimal compaction boundary
 */
function findCompactionBoundary(
  messages: Message[],
  maxTokens: number
): number {
  const targetTokens = maxTokens - MAX_OUTPUT_TOKENS_FOR_SUMMARY
  let accumulated = 0
  
  // Work backwards from the end
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]
    const content = typeof msg.content === 'string'
      ? msg.content
      : JSON.stringify(msg.content)
    
    accumulated += estimateTokens(content)
    
    if (accumulated >= targetTokens) {
      return i
    }
  }
  
  return 0
}

/**
 * Generate summary of compacted messages
 */
async function generateSummary(
  messages: Message[],
  maxTokens: number = 500
): Promise<string> {
  // In Claude Code, this uses the model to generate a summary
  // Here we use a simple extractive approach
  
  const summaries: string[] = []
  let tokenCount = 0
  
  for (const msg of messages) {
    if (msg.role === 'user') {
      const content = typeof msg.content === 'string'
        ? msg.content.substring(0, 200)
        : '[complex content]'
      
      const msgTokens = estimateTokens(content)
      if (tokenCount + msgTokens > maxTokens) break
      
      summaries.push(`User: ${content}`)
      tokenCount += msgTokens
    }
  }
  
  return summaries.join('\n') || 'Conversation summary unavailable'
}

/**
 * Main compaction function
 */
export async function compactConversation(
  messages: Message[],
  contextWindow: number,
  options?: {
    force?: boolean
    strategy?: 'auto' | 'aggressive' | 'gentle'
  }
): Promise<CompactionResult> {
  const totalTokens = calculateTotalTokens(messages)
  const threshold = contextWindow - AUTOCOMPACT_BUFFER_TOKENS
  
  // Check if compaction is needed
  if (!options?.force && totalTokens < threshold) {
    return {
      success: false,
      originalCount: messages.length,
      compactedCount: messages.length
    }
  }
  
  // Find boundary
  const boundaryIndex = findCompactionBoundary(messages, threshold)
  
  if (boundaryIndex >= messages.length - 1) {
    return {
      success: false,
      originalCount: messages.length,
      compactedCount: messages.length
    }
  }
  
  // Generate summary of compacted portion
  const compactedMessages = messages.slice(0, boundaryIndex)
  const summary = await generateSummary(compactedMessages)
  
  // Create boundary message
  const boundaryId = generateId()
  const boundaryMessage: Message = {
    id: boundaryId,
    role: 'system',
    content: `## Earlier Conversation (compacted)

${summary}

--- ${new Date().toISOString()} ---`,
    timestamp: Date.now()
  }
  
  // Keep recent messages + boundary
  const resultMessages = [boundaryMessage, ...messages.slice(boundaryIndex)]
  
  // In real implementation, this would replace the messages array
  // and write compacted portion to transcript file
  
  return {
    success: true,
    originalCount: messages.length,
    compactedCount: resultMessages.length,
    summary,
    boundaryId
  }
}

// ============ Snip Boundaries ============

/**
 * Snip boundary for partial history truncation
 * Lighter than full compaction - just marks semantic boundaries
 */
export interface SnipBoundary {
  id: string
  type: 'snip'
  timestamp: number
  summary: string
  messageCount: number
}

export function createSnipBoundary(messages: Message[]): SnipBoundary {
  return {
    id: generateId(),
    type: 'snip',
    timestamp: Date.now(),
    summary: generateSimpleSummary(messages),
    messageCount: messages.length
  }
}

function generateSimpleSummary(messages: Message[]): string {
  const userMsgs = messages.filter(m => m.role === 'user').length
  const assistantMsgs = messages.filter(m => m.role === 'assistant').length
  const toolMsgs = messages.filter(m => m.role === 'tool').length
  
  return `${messages.length} messages (${userMsgs} user, ${assistantMsgs} assistant, ${toolMsgs} tool)`
}

// ============ Session Memory Extraction ============

/**
 * Extract key information from conversation to memory
 */
export async function extractSessionMemories(
  messages: Message[]
): Promise<Partial<MemoryFile>[]> {
  const memories: Partial<MemoryFile>[] = []
  
  // Look for user preferences/feedback
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]
    
    if (msg.role === 'user') {
      const content = typeof msg.content === 'string'
        ? msg.content
        : JSON.stringify(msg.content)
      
      // Check for feedback patterns
      const feedbackPatterns = [
        { pattern: /don't|do not|stop/i, type: 'feedback', action: 'avoid' },
        { pattern: /good|correct|yes|perfect/i, type: 'feedback', action: 'keep' },
        { pattern: /prefer|preference/i, type: 'user', action: 'preference' }
      ]
      
      for (const { pattern, type, action } of feedbackPatterns) {
        if (pattern.test(content)) {
          memories.push({
            type: type as any,
            name: `Session ${action}: ${content.substring(0, 50)}`,
            description: action
          })
        }
      }
    }
  }
  
  return memories
}

// ============ Transcript Persistence ============

const TRANSCRIPT_DIR = process.env.TRANSCRIPT_DIR || 
  path.join(process.env.HOME || '~', '.claude', 'transcripts')

/**
 * Write conversation to transcript file (for crash recovery)
 */
export async function writeTranscript(
  sessionId: string,
  messages: Message[]
): Promise<void> {
  const fs = await import('fs/promises')
  const path = await import('path')
  
  const transcriptPath = path.join(TRANSCRIPT_DIR, `${sessionId}.jsonl`)
  
  await fs.mkdir(TRANSCRIPT_DIR, { recursive: true })
  
  const lines = messages.map(m => JSON.stringify(m))
  await fs.appendFile(transcriptPath, lines.join('\n') + '\n', 'utf-8')
}

/**
 * Load transcript for recovery
 */
export async function loadTranscript(sessionId: string): Promise<Message[] | null> {
  const fs = await import('fs/promises')
  const path = await import('path')
  
  const transcriptPath = path.join(TRANSCRIPT_DIR, `${sessionId}.jsonl`)
  
  try {
    const content = await fs.readFile(transcriptPath, 'utf-8')
    const lines = content.split('\n').filter(l => l.trim())
    return lines.map(l => JSON.parse(l) as Message)
  } catch {
    return null
  }
}

// Need path module
import * as path from 'path'
