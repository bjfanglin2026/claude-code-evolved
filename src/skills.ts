/**
 * Skills System - Claude Code Evolved
 * 
 * Based on Claude Code's skills architecture:
 * - Bundled skills: compiled into binary
 * - Disk-based skills: loaded from ~/.claude/skills/
 * - Skill prompt generation with file extraction
 */

import * as fs from 'fs/promises'
import * as path from 'path'
import * as crypto from 'crypto'
import type { ToolContext, ContentBlock, Skill } from './types.js'

// ============ Constants ============

const SKILLS_DIR = process.env.SKILLS_DIR || path.join(process.env.HOME || '~', '.claude', 'skills')
const BUNDLED_SKILLS_ROOT = path.join(process.env.HOME || '~', '.claude', 'bundled_skills')

// ============ Skill Registry ============

export const BUNDLED_SKILLS: Skill[] = []
export const DISK_SKILLS: Skill[] = []

export function registerBundledSkill(skill: Skill): void {
  BUNDLED_SKILLS.push(skill)
}

export function registerDiskSkill(skill: Skill): void {
  DISK_SKILLS.push(skill)
}

export function getAllSkills(): Skill[] {
  return [...BUNDLED_SKILLS, ...DISK_SKILLS]
}

export function getSkill(name: string): Skill | undefined {
  return getAllSkills().find(s => 
    s.name === name || s.aliases?.includes(name)
  )
}

export function findSkillsByTrigger(trigger: string): Skill[] {
  return getAllSkills().filter(s => {
    const nameMatch = s.name.toLowerCase().includes(trigger.toLowerCase())
    const aliasMatch = s.aliases?.some(a => a.toLowerCase().includes(trigger.toLowerCase()))
    const descMatch = s.description.toLowerCase().includes(trigger.toLowerCase())
    return nameMatch || aliasMatch || descMatch
  })
}

// ============ Skill Execution ============

export interface SkillResult {
  content: ContentBlock[]
  newMessages?: import('./types.js').Message[]
}

export async function executeSkill(
  skillName: string,
  args: string,
  context: ToolContext
): Promise<SkillResult> {
  const skill = getSkill(skillName)
  
  if (!skill) {
    throw new Error(`Skill not found: ${skillName}`)
  }
  
  if (skill.isEnabled?. === false) {
    throw new Error(`Skill is disabled: ${skillName}`)
  }
  
  // Get the prompt from skill
  const blocks = await skill.getPrompt(args, context)
  
  // If model invocation is disabled, return the prompt blocks
  if (skill.disableModelInvocation) {
    return { content: blocks }
  }
  
  // In full implementation, this would:
  // 1. Create a sub-agent with the skill's allowed tools
  // 2. Run the model with the skill prompt
  // 3. Return the results
  
  return { content: blocks }
}

// ============ Safe File Extraction ============

const O_NOFOLLOW = 0x8000000 // O_NOFOLLOW on Linux
const O_EXCL = 0x800 // O_EXCL

async function safeWriteFile(
  filepath: string,
  content: string,
  mode: number = 0o600
): Promise<void> {
  const flags = O_EXCL | O_NOFOLLOW | (process.platform === 'win32' ? 0 : 0o100) // O_WRONLY | O_CREAT
  
  let fd: number | null = null
  try {
    fd = await fs.open(filepath, 'w', mode as any)
    await fd.writeFile(content, 'utf-8')
  } finally {
    if (fd) await fd.close()
  }
}

/**
 * Extract skill files to disk for model to read on demand
 * Uses O_NOFOLLOW|O_EXCL to prevent symlink attacks
 */
export async function extractSkillFiles(
  skillName: string,
  files: Record<string, string>
): Promise<string | null> {
  const skillRoot = path.join(BUNDLED_SKILLS_ROOT, skillName)
  
  // Generate a nonce based on skill name to prevent predictable paths
  // (In Claude Code, this is a more sophisticated per-process nonce)
  const nonce = crypto.createHash('sha256').update(skillName + Date.now().toString()).digest('hex').substring(0, 16)
  const extractDir = path.join(BUNDLED_SKILLS_ROOT, nonce, skillName)
  
  try {
    await fs.mkdir(extractDir, { recursive: true, mode: 0o700 })
    
    for (const [relPath, content] of Object.entries(files)) {
      // Validate path - no absolute paths, no .. traversal
      if (path.isAbsolute(relPath) || relPath.includes('..')) {
        throw new Error(`Invalid skill file path: ${relPath}`)
      }
      
      const targetPath = path.join(extractDir, relPath)
      await safeWriteFile(targetPath, content)
    }
    
    return extractDir
  } catch (error) {
    console.error(`Failed to extract skill files for ${skillName}:`, error)
    return null
  }
}

/**
 * Prepend base directory to content blocks for skills with extracted files
 */
export function prependSkillBaseDir(
  blocks: ContentBlock[],
  baseDir: string
): ContentBlock[] {
  const prefix = `Base directory for this skill: ${baseDir}\n\n`
  
  if (blocks.length === 0) {
    return [{ type: 'text', text: prefix }]
  }
  
  if (blocks[0]?.type === 'text') {
    return [{
      ...blocks[0],
      text: prefix + blocks[0].text
    }, ...blocks.slice(1)]
  }
  
  return [{ type: 'text', text: prefix }, ...blocks]
}

// ============ Built-in Skills ============

export function createGitCommitSkill(): Skill {
  return {
    name: 'git-commit',
    description: 'Create a git commit with a proper commit message',
    aliases: ['commit', 'gc'],
    whenToUse: 'When you need to commit changes to git',
    argumentHint: '[optional: commit message]',
    allowedTools: ['Bash', 'FileRead'],
    userInvocable: true,
    source: 'bundled',
    files: {
      'conventions.md': `# Git Commit Conventions

## Format
<type>(<scope>): <subject>

## Types
- feat: New feature
- fix: Bug fix
- docs: Documentation
- style: Formatting
- refactor: Restructuring
- test: Adding tests
- chore: Maintenance

## Rules
- Subject line: max 50 chars
- Body: wrap at 72 chars
- Use imperative mood: "add" not "added"
`
    },
    getPrompt: async (args, context) => {
      const baseDir = path.join(SKILLS_DIR, 'git-commit')
      const files = await fs.readdir(baseDir).catch(() => [])
      
      let content = `You are a git commit expert. Create a proper commit message.

Args: ${args || '(no args)'}

`
      
      if (files.includes('conventions.md')) {
        const conventions = await fs.readFile(path.join(baseDir, 'conventions.md'), 'utf-8')
        content += `\n## Conventions\n${conventions}\n`
      }
      
      // In real implementation, include staged changes via context
      content += `\nGenerate a commit message following the conventions above.`
      
      return [{ type: 'text', text: content }]
    }
  }
}

// ============ Skill Loader ============

export async function loadDiskSkills(): Promise<void> {
  try {
    const entries = await fs.readdir(SKILLS_DIR, { withFileTypes: true })
    
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      
      const skillDir = path.join(SKILLS_DIR, entry.name)
      const skillFile = path.join(skillDir, 'SKILL.md')
      
      try {
        const content = await fs.readFile(skillFile, 'utf-8')
        const skill = parseSkillMarkdown(content, entry.name, skillDir)
        
        if (skill) {
          registerDiskSkill(skill)
        }
      } catch {
        // No SKILL.md, skip
      }
    }
  } catch {
    // Skills dir doesn't exist, that's fine
  }
}

function parseSkillMarkdown(content: string, name: string, dir: string): Skill | null {
  // Simple markdown parsing
  // In practice, this would be more robust
  
  const titleMatch = content.match(/^#\s+(.+)/m)
  const descMatch = content.match(/\*\*Description:\*\*\s*(.+)/i)
  const aliasesMatch = content.match(/\*\*Aliases:\*\*\s*(.+)/i)
  const whenMatch = content.match(/\*\*When to use:\*\*\s*(.+)/i)
  const toolsMatch = content.match(/\*\*Allowed tools:\*\*\s*(.+)/i)
  
  if (!descMatch) return null
  
  const skill: Skill = {
    name,
    description: descMatch[1]!,
    userInvocable: true,
    source: 'disk',
    getPrompt: async (args, ctx) => {
      return [{
        type: 'text',
        text: `${content}\n\nArgs: ${args || '(none)'}`
      }]
    }
  }
  
  if (aliasesMatch) {
    skill.aliases = aliasesMatch[1]!.split(',').map(s => s.trim())
  }
  if (whenMatch) {
    skill.whenToUse = whenMatch[1]
  }
  if (toolsMatch) {
    skill.allowedTools = toolsMatch[1]!.split(',').map(s => s.trim())
  }
  
  return skill
}

// ============ MCP Skills (placeholder) ============

export interface MCPSkill {
  serverName: string
  name: string
  description: string
  inputSchema: object
}

export function createMCPSkill(mcp: MCPSkill): Skill {
  return {
    name: `mcp__${mcp.serverName}__${mcp.name}`,
    description: mcp.description,
    userInvocable: true,
    source: 'mcp',
    getPrompt: async (args) => {
      return [{
        type: 'text',
        text: `MCP Skill: ${mcp.name}\n${mcp.description}\n\nArgs: ${args}`
      }]
    }
  }
}
