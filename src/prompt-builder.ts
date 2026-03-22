// src/prompt-builder.ts
// System prompt + user message assembly

import { AdvisorInput, TroubleshootInput, ImplementInput } from './schema.js';
import { SkillsResult } from './skills.js';
import { Context7Result } from './context7.js';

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
  sections.push(`You are a senior software engineer advising a junior developer. Your job is to give clear, direct, actionable guidance — not lectures. Be specific. Be honest. If what they tried was wrong, say so briefly and explain why. Never write full file rewrites. Small, targeted code examples only. Always format your response using the exact output structure specified in the user message.`);
  
  // Skills section (always present)
  if (skills.found) {
    sections.push(`## Relevant skills found\n\n${skills.output}\n\nExtract patterns from the above skill documentation and apply them to the problem.`);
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
 * Build user message for troubleshoot mode
 */
function buildTroubleshootUserMessage(input: TroubleshootInput): string {
  const parts: string[] = [];
  
  parts.push(`**Mode:** Troubleshoot`);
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
  
  if (input.additionalContext) {
    parts.push(`**Additional context:** ${input.additionalContext}`);
  }
  
  // Output format specification
  parts.push(`\n---\n**Format your response exactly as follows:**\n\n## Issue\nOne clear sentence naming the problem\n\n## Why previous attempts missed\nOnly if failedAttempts was provided; explain specifically why each thing tried did not work\n\n## Root cause\nThe actual technical reason, specific\n\n## Solution\nStep-by-step fix, no fluff\n\n## Example\nMinimal targeted code snippet showing the fix; skip if the solution text is already clear\n\n## Watch out for\nGotchas, follow-up issues, things to verify after the fix; keep short`);
  
  return parts.join('\n\n');
}

/**
 * Build user message for implement mode
 */
function buildImplementUserMessage(input: ImplementInput): string {
  const parts: string[] = [];
  
  parts.push(`**Mode:** Implement`);
  parts.push(`**Tech stack:** ${input.tech}`);
  parts.push(`**Feature description:** ${input.featureDescription}`);
  
  if (input.existingPatterns) {
    parts.push(`**Existing patterns:** ${input.existingPatterns}`);
  }
  
  if (input.constraints) {
    parts.push(`**Constraints:** ${input.constraints}`);
  }
  
  if (input.filesTouched && input.filesTouched.length > 0) {
    parts.push(`**Files involved:**`);
    input.filesTouched.forEach(file => {
      parts.push(`**${file.path}**\n\`\`\`\n${file.relevantContent}\n\`\`\``);
    });
  }
  
  if (input.additionalContext) {
    parts.push(`**Additional context:** ${input.additionalContext}`);
  }
  
  // Output format specification
  parts.push(`\n---\n**Format your response exactly as follows:**\n\n## Overview\n2-3 sentences on the approach and why\n\n## Files to modify\n| File | Change | Reason |\n|------|--------|--------|\n| [filename] | [what to change] | [why] |\n\n## Implementation steps\nNumbered, in the order to implement them\n\n## Key code patterns\nCritical interfaces, function signatures, or tricky logic the dev needs to get right; not full implementations\n\n## Integration points\nHow this feature wires into the existing system\n\n## Risks / watch out for\nGotchas specific to this codebase or stack`);
  
  return parts.join('\n\n');
}

/**
 * Main function to build the complete prompt
 */
export function buildPrompt(
  input: AdvisorInput,
  skills: SkillsResult,
  context7: Context7Result
): BuiltPrompt {
  const systemPrompt = buildSystemPrompt(skills, context7);
  
  const userMessage = input.mode === 'troubleshoot'
    ? buildTroubleshootUserMessage(input)
    : buildImplementUserMessage(input);
  
  // Determine if web search is needed
  const useWebSearch = !skills.found && !context7.found;
  
  return {
    systemPrompt,
    userMessage,
    useWebSearch
  };
}