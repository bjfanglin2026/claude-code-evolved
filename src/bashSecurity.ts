/**
 * Bash Security Analysis - Claude Code Evolved (v2)
 * 
 * Based on Claude Code's bashSecurity.ts with AST-level analysis:
 * - Command substitution detection
 * - Process substitution blocking
 * - Zsh dangerous command blocking
 * - Injection pattern detection
 */

// ============ Security Check IDs ============

const BASH_SECURITY_CHECK_IDS = {
  INCOMPLETE_COMMANDS: 1,
  JQ_SYSTEM_FUNCTION: 2,
  JQ_FILE_ARGUMENTS: 3,
  OBFUSCATED_FLAGS: 4,
  SHELL_METACHARACTERS: 5,
  DANGEROUS_VARIABLES: 6,
  NEWLINES: 7,
  COMMAND_SUBSTITUTION: 8,
  INPUT_REDIRECTION: 9,
  OUTPUT_REDIRECTION: 10,
  IFS_INJECTION: 11,
  GIT_SUBSTITUTION: 12,
  PROC_ENVIRON: 13,
  MALFORMED_TOKEN: 14,
  BACKSLASH_WHITESPACE: 15,
  BRACE_EXPANSION: 16,
  CONTROL_CHARACTERS: 17,
  UNICODE_WHITESPACE: 18,
  MID_WORD_HASH: 19,
  ZSH_DANGEROUS: 20
} as const

// ============ Dangerous Patterns ============

const COMMAND_SUBSTITUTION_PATTERNS = [
  { pattern: /<\(/, message: 'process substitution <()' },
  { pattern: />\(/, message: 'process substitution >()' },
  { pattern: /=\(/, message: 'Zsh process substitution =()' },
  { pattern: /(?:^|[\s;&|])=[a-zA-Z_]/, message: 'Zsh equals expansion (=cmd)' },
  { pattern: /\$\(/, message: '$() command substitution' },
  { pattern: /\$\{/, message: '${} parameter substitution' },
  { pattern: /\$\[/, message: '$[] legacy arithmetic expansion' },
  { pattern: /~\[/, message: 'Zsh-style parameter expansion' },
  { pattern: /\(e:/, message: 'Zsh-style glob qualifiers' },
  { pattern: /\(\+/, message: 'Zsh glob qualifier with command execution' },
  { pattern: /\}\s*always\s*\{/, message: 'Zsh always block' },
  { pattern: /<#/, message: 'PowerShell comment syntax' },
  { pattern: /`/, message: 'backtick command substitution' }
]

const DANGEROUS_VARIABLES = [
  'BASH_ENV',
  'ENV',
  'BASH_ALIASES',
  'ENV_HISTSIZE'
]

const INPUT_REDIRECTION_PATTERNS = [
  { pattern: /<\s*\(/, message: 'input from process substitution' },
  { pattern: /<<\s*[^-\s]/, message: 'here-document with variable expansion' }
]

const OUTPUT_REDIRECTION_PATTERNS = [
  { pattern: />\s*\|/, message: 'output to pipe' },
  { pattern: />\s*\(/, message: 'output to process substitution' }
]

// Zsh dangerous commands
const ZSH_DANGEROUS_COMMANDS = new Set([
  'zmodload', 'emulate', 'sysopen', 'sysread', 'syswrite', 'sysseek',
  'zpty', 'ztcp', 'zsocket', 'mapfile', 'zf_rm', 'zf_mv', 'zf_ln',
  'zf_chmod', 'zf_chown', 'zf_mkdir', 'zf_rmdir', 'zf_chgrp'
])

// ============ Analysis Result ============

export interface SecurityAnalysis {
  isSafe: boolean
  warnings: SecurityWarning[]
  blocked: boolean
  blockReason?: string
}

export interface SecurityWarning {
  code: number
  message: string
  position?: number
}

// ============ Main Security Check ============

/**
 * Analyze a bash command for security issues
 * Returns detailed analysis with specific issues found
 */
export function analyzeBashSecurity(command: string): SecurityAnalysis {
  const warnings: SecurityWarning[] = []
  
  // Check for incomplete commands
  if (hasIncompleteCommands(command)) {
    warnings.push({
      code: BASH_SECURITY_CHECK_IDS.INCOMPLETE_COMMANDS,
      message: 'Incomplete or malformed command'
    })
  }
  
  // Check command substitution
  for (const { pattern, message } of COMMAND_SUBSTITUTION_PATTERNS) {
    if (pattern.test(command)) {
      warnings.push({
        code: BASH_SECURITY_CHECK_IDS.COMMAND_SUBSTITUTION,
        message: `Dangerous pattern: ${message}`
      })
    }
  }
  
  // Check dangerous variables
  for (const variable of DANGEROUS_VARIABLES) {
    if (command.includes(variable)) {
      warnings.push({
        code: BASH_SECURITY_CHECK_IDS.DANGEROUS_VARIABLES,
        message: `Dangerous variable: ${variable}`
      })
    }
  }
  
  // Check input redirection
  for (const { pattern, message } of INPUT_REDIRECTION_PATTERNS) {
    if (pattern.test(command)) {
      warnings.push({
        code: BASH_SECURITY_CHECK_IDS.INPUT_REDIRECTION,
        message: `Dangerous input: ${message}`
      })
    }
  }
  
  // Check output redirection
  for (const { pattern, message } of OUTPUT_REDIRECTION_PATTERNS) {
    if (pattern.test(command)) {
      warnings.push({
        code: BASH_SECURITY_CHECK_IDS.OUTPUT_REDIRECTION,
        message: `Dangerous output: ${message}`
      })
    }
  }
  
  // Check for newlines
  if (command.includes('\n')) {
    warnings.push({
      code: BASH_SECURITY_CHECK_IDS.NEWLINES,
      message: 'Embedded newlines in command'
    })
  }
  
  // Check for control characters
  const controlChars = /[\x00-\x1F\x7F]/
  if (controlChars.test(command)) {
    warnings.push({
      code: BASH_SECURITY_CHECK_IDS.CONTROL_CHARACTERS,
      message: 'Control characters detected'
    })
  }
  
  // Extract and check base command for Zsh dangers
  const baseCommand = extractBaseCommand(command)
  if (ZSH_DANGEROUS_COMMANDS.has(baseCommand.toLowerCase())) {
    warnings.push({
      code: BASH_SECURITY_CHECK_IDS.ZSH_DANGEROUS,
      message: `Dangerous Zsh command: ${baseCommand}`
    })
  }
  
  // Check for git commit substitution
  if (/\$\{?\}/.test(command) && command.includes('git')) {
    warnings.push({
      code: BASH_SECURITY_CHECK_IDS.GIT_SUBSTITUTION,
      message: 'Variable expansion in git command'
    })
  }
  
  // Check for IFS injection
  if (/IFS/.test(command)) {
    warnings.push({
      code: BASH_SECURITY_CHECK_IDS.IFS_INJECTION,
      message: 'IFS variable injection'
    })
  }
  
  // Determine if command should be blocked
  const blocked = warnings.some(w => 
    w.code === BASH_SECURITY_CHECK_IDS.COMMAND_SUBSTITUTION ||
    w.code === BASH_SECURITY_CHECK_IDS.ZSH_DANGEROUS ||
    w.code === BASH_SECURITY_CHECK_IDS.CONTROL_CHARACTERS
  )
  
  return {
    isSafe: warnings.length === 0,
    warnings,
    blocked,
    blockReason: blocked 
      ? warnings.find(w => 
          w.code === BASH_SECURITY_CHECK_IDS.COMMAND_SUBSTITUTION ||
          w.code === BASH_SECURITY_CHECK_IDS.ZSH_DANGEROUS
        )?.message
      : undefined
  }
}

// ============ Helper Functions ============

function hasIncompleteCommands(command: string): boolean {
  // Check for unclosed quotes
  const singleQuotes = (command.match(/'/g) || []).length
  const doubleQuotes = (command.match(/"/g) || []).length
  
  if (singleQuotes % 2 !== 0) return true
  if (doubleQuotes % 2 !== 0) return true
  
  // Check for unclosed parentheses
  let parenDepth = 0
  for (const char of command) {
    if (char === '(') parenDepth++
    if (char === ')') parenDepth--
    if (parenDepth < 0) return true
  }
  if (parenDepth !== 0) return true
  
  return false
}

function extractBaseCommand(command: string): string {
  // Remove redirections, pipes, etc
  const cleaned = command
    .replace(/\|[^|]+$/, '')
    .replace(/>\s*\S+/, '')
    .replace(/<\s*\S+/, '')
    .trim()
  
  // Get first word
  const parts = cleaned.split(/\s+/)
  return parts[0] || ''
}

// ============ Permission Decision ============

export interface PermissionRequest {
  command: string
  analysis: SecurityAnalysis
  context?: string
}

export type PermissionDecision = 'allow' | 'deny' | 'ask'

/**
 * Decide whether to allow a command based on security analysis
 */
export function decidePermission(request: PermissionRequest): PermissionDecision {
  const { analysis, context } = request
  
  // Always block known dangerous patterns
  if (analysis.blocked) {
    return 'deny'
  }
  
  // Allow safe commands
  if (analysis.isSafe) {
    return 'allow'
  }
  
  // Medium risk - depends on context
  if (context === 'trusted') {
    return 'allow'
  }
  
  // Check if all warnings are non-critical
  const criticalCodes = [
    BASH_SECURITY_CHECK_IDS.COMMAND_SUBSTITUTION,
    BASH_SECURITY_CHECK_IDS.ZSH_DANGEROUS,
    BASH_SECURITY_CHECK_IDS.CONTROL_CHARACTERS,
    BASH_SECURITY_CHECK_IDS.INPUT_REDIRECTION
  ]
  
  const hasCritical = analysis.warnings.some(w => criticalCodes.includes(w.code))
  
  if (!hasCritical) {
    return context === 'interactive' ? 'ask' : 'allow'
  }
  
  return 'ask'
}

// ============ Sed Edit Parser ============

export interface SedEdit {
  type: 'substitute' | 'delete' | 'insert' | 'append'
  pattern: string
  replacement?: string
  flags?: string[]
  lineNumber?: number
  target?: string
}

/**
 * Parse sed edit command for validation
 */
export function parseSedEdit(command: string): SedEdit[] {
  const edits: SedEdit[] = []
  
  // Match sed substitution: s/pattern/replacement/flags
  const subRegex = /s([^a-zA-Z])([^/]+)\1([^/]*)\1([gIi]*)/g
  let match
  
  while ((match = subRegex.exec(command)) !== null) {
    edits.push({
      type: 'substitute',
      pattern: match[2]!,
      replacement: match[3],
      flags: match[4] ? [match[4]] : []
    })
  }
  
  // Match sed delete: /pattern/d or Nd
  const deleteRegex = /(?:^|\s)(\d+|[\/"].*[\/"])?d/g
  while ((match = deleteRegex.exec(command)) !== null) {
    edits.push({
      type: 'delete',
      pattern: match[1] || ''
    })
  }
  
  return edits
}

/**
 * Validate sed edit for safety
 */
export function validateSedEdit(edit: SedEdit): boolean {
  // Check for dangerous patterns in replacement
  if (edit.replacement) {
    // No command substitution in replacement
    if (/\$\(/.test(edit.replacement)) return false
    // No backticks
    if (/`/.test(edit.replacement)) return false
    // No variable expansion (unless simple)
    if (/\$\{?\w/.test(edit.replacement)) {
      // Only allow simple $var, not ${complex}
      if (!/^\$\w+$/.test(edit.replacement)) return false
    }
  }
  
  // Check for dangerous patterns in search
  if (edit.pattern) {
    // No regex special chars that could cause issues
    // Allow most regex but block some dangerous ones
    if (edit.pattern.includes('\\e')) return false
  }
  
  return true
}
