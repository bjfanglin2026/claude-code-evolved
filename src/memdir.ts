/**
 * Memory System - Claude Code Evolved
 * 
 * 4-layer memory taxonomy from Claude Code:
 * - user: 用户角色、偏好、目标
 * - feedback: 纠正(avoid) + 确认(keep doing)
 * - project: 进行中的工作、事件、目标
 * - reference: 外部系统指针
 */

import * as fs from 'fs/promises'
import * as path from 'path'
import { generateId, type MemoryType, type MemoryFile, type MemoryIndex } from './types.js'

// ============ Constants ============

const MEMORY_DIR = process.env.MEMORY_DIR || path.join(process.env.HOME || '~', '.claude', 'memory')
const ENTRYPOINT = 'MEMORY.md'
const MAX_ENTRYPOINT_LINES = 200
const MAX_ENTRYPOINT_BYTES = 25_000

// ============ Frontmatter Parsing ============

interface ParsedFrontmatter {
  name?: string
  description?: string
  type?: MemoryType
  lastModified?: string
  content: string
}

function parseFrontmatter(raw: string): ParsedFrontmatter {
  const lines = raw.split('\n')
  const contentStart = lines.findIndex(l => l === '---', 1)
  
  if (contentStart === -1) {
    return { content: raw }
  }
  
  const frontmatterLines = lines.slice(1, contentStart)
  const content = lines.slice(contentStart + 1).join('\n')
  
  const result: ParsedFrontmatter = { content }
  
  for (const line of frontmatterLines) {
    const [key, ...valueParts] = line.split(':')
    if (key && valueParts.length > 0) {
      const value = valueParts.join(':').trim()
      if (key === 'name') result.name = value
      if (key === 'description') result.description = value
      if (key === 'type') result.type = value as MemoryType
      if (key === 'last_modified') result.lastModified = value
    }
  }
  
  return result
}

function serializeFrontmatter(mem: Omit<MemoryFile, 'content'>): string {
  return `---
name: ${mem.name}
description: ${mem.description}
type: ${mem.type}
last_modified: ${mem.lastModified}
---

`
}

// ============ Memory Operations ============

/**
 * Save a memory to disk
 */
export async function saveMemory(
  type: MemoryType,
  name: string,
  description: string,
  content: string
): Promise<string> {
  const filename = `${type}_${Date.now()}_${name.replace(/[^a-zA-Z0-9]/g, '_')}.md`
  const filepath = path.join(MEMORY_DIR, filename)
  
  const memory: Omit<MemoryFile, 'content'> = {
    name,
    description,
    type,
    lastModified: new Date().toISOString()
  }
  
  const fullContent = serializeFrontmatter(memory) + content
  
  await fs.mkdir(MEMORY_DIR, { recursive: true })
  await fs.writeFile(filepath, fullContent, 'utf-8')
  
  // Update index
  await appendToIndex(filename, name, description)
  
  return filepath
}

/**
 * Load all memories
 */
export async function loadMemories(): Promise<MemoryFile[]> {
  try {
    const files = await fs.readdir(MEMORY_DIR)
    const mdFiles = files.filter(f => f.endsWith('.md') && f !== ENTRYPOINT)
    
    const memories: MemoryFile[] = []
    
    for (const file of mdFiles) {
      const filepath = path.join(MEMORY_DIR, file)
      const content = await fs.readFile(filepath, 'utf-8')
      const parsed = parseFrontmatter(content)
      
      if (parsed.name && parsed.type) {
        memories.push({
          name: parsed.name,
          description: parsed.description || '',
          type: parsed.type,
          lastModified: parsed.lastModified || new Date().toISOString(),
          content: parsed.content
        })
      }
    }
    
    return memories
  } catch {
    return []
  }
}

/**
 * Search memories by type or content
 */
export async function searchMemories(
  query?: string,
  type?: MemoryType
): Promise<MemoryFile[]> {
  const memories = await loadMemories()
  
  return memories.filter(m => {
    if (type && m.type !== type) return false
    if (query) {
      const q = query.toLowerCase()
      return (
        m.name.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q)
      )
    }
    return true
  })
}

// ============ Memory Index (MEMORY.md) ============

interface IndexEntry {
  path: string
  title: string
  hook: string
}

/**
 * Read the MEMORY.md index
 */
export async function readMemoryIndex(): Promise<IndexEntry[]> {
  const indexPath = path.join(MEMORY_DIR, ENTRYPOINT)
  
  try {
    const content = await fs.readFile(indexPath, 'utf-8')
    return parseMemoryIndex(content)
  } catch {
    return []
  }
}

function parseMemoryIndex(content: string): IndexEntry[] {
  const entries: IndexEntry[] = []
  const lines = content.split('\n')
  
  for (const line of lines) {
    // Match: - [Title](filename.md) — one-line hook
    const match = line.match(/^- \[(.+?)\]\((.+?)\) — (.+)$/)
    if (match) {
      entries.push({
        title: match[1]!,
        path: match[2]!,
        hook: match[3]!
      })
    }
  }
  
  return entries
}

/**
 * Append an entry to MEMORY.md index
 */
export async function appendToIndex(
  filename: string,
  title: string,
  hook: string
): Promise<void> {
  const indexPath = path.join(MEMORY_DIR, ENTRYPOINT)
  
  // Ensure directory exists
  await fs.mkdir(MEMORY_DIR, { recursive: true })
  
  // Check if entry already exists
  const existing = await readMemoryIndex()
  if (existing.some(e => e.path === filename)) {
    return // Don't duplicate
  }
  
  const entry = `- [${title}](${filename}) — ${hook}\n`
  
  try {
    await fs.appendFile(indexPath, entry, 'utf-8')
  } catch {
    // File doesn't exist, create it
    await fs.writeFile(indexPath, entry, 'utf-8')
  }
  
  // Check if index is too large
  await truncateIndexIfNeeded(indexPath)
}

/**
 * Truncate MEMORY.md if it exceeds limits
 */
async function truncateIndexIfNeeded(indexPath: string): Promise<void> {
  const stat = await fs.stat(indexPath)
  
  if (stat.size > MAX_ENTRYPOINT_BYTES) {
    // Byte truncate
    const content = await fs.readFile(indexPath, 'utf-8')
    const truncated = content.substring(0, MAX_ENTRYPOINT_BYTES - 100) + 
      '\n\n> WARNING: MEMORY.md exceeded size limit and was truncated.'
    await fs.writeFile(indexPath, truncated, 'utf-8')
  }
  
  // Also check line count
  const content = await fs.readFile(indexPath, 'utf-8')
  const lines = content.split('\n').filter(l => l.trim())
  
  if (lines.length > MAX_ENTRYPOINT_LINES) {
    const truncated = lines.slice(0, MAX_ENTRYPOINT_LINES).join('\n') +
      '\n\n> WARNING: MEMORY.md exceeded line limit and was truncated.'
    await fs.writeFile(indexPath, truncated, 'utf-8')
  }
}

// ============ Memory Prompt Builder ============

export function buildMemoryPrompt(): string {
  return `# Memory

You have a persistent, file-based memory system at \`${MEMORY_DIR}\`.

## Types of memory

<types>
<type>
  <name>user</name>
  <scope>always private</scope>
  <description>Information about the user's role, goals, preferences, and knowledge.</description>
  <when_to_save>When you learn details about the user</when_to_save>
</type>
<type>
  <name>feedback</name>
  <scope>private or team</scope>
  <description>Guidance on what to avoid and what to keep doing. Record BOTH corrections AND confirmations.</description>
  <when_to_save>When user corrects you OR confirms an approach worked</when_to_save>
  <body_structure>Lead with the rule, then "Why:" and "How to apply:"</body_structure>
</type>
<type>
  <name>project</name>
  <scope>private or team</scope>
  <description>Ongoing work, goals, incidents within the project.</description>
  <when_to_save>When you learn who is doing what, why, or by when</when_to_save>
</type>
<type>
  <name>reference</name>
  <scope>private or team</scope>
  <description>Pointers to external systems (dashboards, docs, APIs).</description>
  <when_to_save>When you learn about external systems relevant to work</when_to_save>
</type>
</types>

## How to save memories

**Step 1** — Write to a file:
\`\`\`
${MEMORY_DIR}/<type>_<timestamp>_<name>.md
\`\`\`

**Step 2** — Add pointer to MEMORY.md:
\`\`\`
- [Title](filename.md) — one-line hook
\`\`\`

## What NOT to save

- Derivable from code: architecture, patterns, git history
- Information already in the project
- Obvious or trivial facts
</types>`
}

// ============ Quick Access Functions ============

export async function rememberUser(name: string, description: string, content: string): Promise<void> {
  await saveMemory('user', name, description, content)
}

export async function rememberFeedback(
  rule: string,
  why: string,
  howToApply: string,
  isTeam: boolean = false
): Promise<void> {
  const content = `**Rule:** ${rule}

**Why:** ${why}

**How to apply:** ${howToApply}`
  
  await saveMemory('feedback', rule, `${isTeam ? '[team] ' : ''}feedback`, content)
}

export async function rememberProject(
  name: string,
  goal: string,
  deadline?: string,
  owner?: string
): Promise<void> {
  const content = `**Goal:** ${goal}${deadline ? `\n**Deadline:** ${deadline}` : ''}${owner ? `\n**Owner:** ${owner}` : ''}`
  await saveMemory('project', name, `project: ${goal}`, content)
}

export async function rememberReference(
  name: string,
  system: string,
  url: string,
  description: string
): Promise<void> {
  const content = `**System:** ${system}
**URL:** ${url}
**Description:** ${description}`
  await saveMemory('reference', name, `external: ${system}`, content)
}

// ============ Auto Memory (KAIROS-style daily log) ============

export async function appendToDailyLog(entry: string): Promise<void> {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  
  const logPath = path.join(MEMORY_DIR, 'logs', String(year), month, `${year}-${month}-${day}.md`)
  
  await fs.mkdir(path.dirname(logPath), { recursive: true })
  
  const timestamp = now.toISOString().substring(11, 19) // HH:MM:SS
  const logEntry = `- [${timestamp}] ${entry}\n`
  
  try {
    await fs.appendFile(logPath, logEntry, 'utf-8')
  } catch {
    await fs.writeFile(logPath, logEntry, 'utf-8')
  }
}
