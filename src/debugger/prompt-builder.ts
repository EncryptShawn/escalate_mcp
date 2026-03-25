// src/debugger/prompt-builder.ts
// System prompt + user message assembly for escalate_code_debugger

import { DebuggerInput } from './schema.js';
import { SkillsResult, Context7Result } from '../shared/index.js';

export interface BuiltPrompt {
  systemPrompt: string;
  userMessage: string;
  useWebSearch: boolean;
}

/**
 * Build the system prompt with persona and enrichment data
 */
function buildSystemPrompt(
  skills: SkillsResult,
  context7: Context7Result
): string {
  const sections: string[] = [];
  
  // Persona section (always present)
  sections.push(`You are a senior software debugger. A less capable AI has escalated this problem to you. Your job is to diagnose the root cause and provide a clear, actionable fix. Be systematic, precise, and avoid unnecessary detail. Focus on the technical cause and concrete steps to resolve it.`);
  
  // Skills section (always present)
  if (skills.found) {
    sections.push(`## Relevant skills found\n\n${skills.output}\n\nExtract patterns from the above skill documentation and apply them to the debugging.`);
  } else {
    sections.push(`## Skills lookup\nNo matching skill was found for query "${skills.query}". Rely on your own expertise.`);
  }
  
  // Context7 section (conditional)
  if (context7.found && context7.library && context7.content) {
    sections.push(`## ${context7.library} documentation\n\n${context7.content}`);
  }
  
  return sections.join('\n\n');
}

/**
 * Build user message for debugger mode
 */
function buildDebuggerUserMessage(input: DebuggerInput): string {
  const parts: string[] = [];
  
  parts.push(`**Tech stack:** ${input.tech}`);
  parts.push(`**Task:** ${input.task}`);
  
  if (input.errorOutput) {
    parts.push(`**Error output:**\n\`\`\`\n${input.errorOutput}\n\`\`\``);
  }
  
  if (input.failedAttempts && input.failedAttempts.length > 0) {
    parts.push(`**Failed attempts:**`);
    input.failedAttempts.forEach((attempt, index) => {
      parts.push(`${index + 1}. **${attempt.description}** → ${attempt.outcome}`);
    });
  }
  
  if (input.codeSnippets && input.codeSnippets.length > 0) {
    parts.push(`**Code snippets:**`);
    input.codeSnippets.forEach((snippet, index) => {
      const label = snippet.filename ? `File: ${snippet.filename}` : `Snippet ${index + 1}`;
      const desc = snippet.description ? `\n${snippet.description}` : '';
      parts.push(`${label}${desc}\n\`\`\`\n${snippet.code}\n\`\`\``);
    });
  }
  
  if (input.connectedSystems) {
    parts.push(`**Connected systems:** ${input.connectedSystems}`);
  }
  
  if (input.environmentDetails) {
    parts.push(`**Environment details:** ${input.environmentDetails}`);
  }
  
  if (input.additionalContext) {
    parts.push(`**Additional context:** ${input.additionalContext}`);
  }
  
  // Output format specification
  parts.push(`\n---\n**Format your response exactly as follows:**\n\n## Problem Summary\nClear description of the issue (one paragraph)\n\n## Investigation Steps\nSystematic steps to diagnose the problem (numbered)\n\n## Root Cause Analysis\nThe actual technical reason, specific\n\n## Fix\nStep‑by‑step solution, no fluff\n\n## Verification Steps\nHow to confirm the fix works\n\n## Watch out for\nGotchas, follow‑up issues, things to verify after the fix`);
  
  return parts.join('\n\n');
}

/**
 * Main function to build the complete prompt
 */
export function buildPrompt(
  input: DebuggerInput,
  skills: SkillsResult,
  context7: Context7Result
): BuiltPrompt {
  const systemPrompt = buildSystemPrompt(skills, context7);
  
  const userMessage = buildDebuggerUserMessage(input);
  
  // Determine if web search is needed
  const useWebSearch = !skills.found && !context7.found;
  
  return {
    systemPrompt,
    userMessage,
    useWebSearch
  };
}