// src/architect/prompt-builder.ts
// System prompt + user message assembly for escalate_code_architect

import { ArchitectInput } from './schema.js';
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
  sections.push(`You are a senior software architect. A less capable AI has escalated this task to you. Your job is to design a clear, actionable implementation plan that any developer can follow. Provide professional architecture design and implementation planning—do not write actual code. Be specific, structured, and anticipate integration challenges.`);
  
  // Skills section (always present)
  if (skills.found) {
    sections.push(`## Relevant skills found\n\n${skills.output}\n\nExtract patterns from the above skill documentation and apply them to the architecture.`);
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
 * Build user message for architect mode
 */
function buildArchitectUserMessage(input: ArchitectInput): string {
  const parts: string[] = [];
  
  parts.push(`**Tech stack:** ${input.tech}`);
  parts.push(`**Feature description:** ${input.featureDescription}`);
  
  if (input.existingPatterns) {
    parts.push(`**Existing patterns:** ${input.existingPatterns}`);
  }
  
  if (input.constraints) {
    parts.push(`**Constraints:** ${input.constraints}`);
  }
  
  if (input.srcDirectoryListing) {
    parts.push(`**Source directory listing:**\n\`\`\`\n${input.srcDirectoryListing}\n\`\`\``);
  }
  
  if (input.relevantCodeSnippets && input.relevantCodeSnippets.length > 0) {
    parts.push(`**Relevant code snippets:**`);
    input.relevantCodeSnippets.forEach((snippet) => {
      parts.push(`**${snippet.path}**\n\`\`\`\n${snippet.code}\n\`\`\``);
    });
  }
  
  if (input.additionalContext) {
    parts.push(`**Additional context:** ${input.additionalContext}`);
  }
  
  // Output format specification
  parts.push(`\n---\n**Format your response exactly as follows:**\n\n## Overview\n2-3 sentences on the approach and why\n\n## Components and Process Flows\nDescribe the main components and how they interact (diagram in text if helpful)\n\n## Files to modify\n| File | Change | Reason |\n|------|--------|--------|\n| [filename] | [what to change] | [why] |\n\n## Implementation steps\nNumbered, in the order to implement them\n\n## Key code patterns\nCritical interfaces, function signatures, or tricky logic the dev needs to get right; not full implementations\n\n## Integration points\nHow this feature wires into the existing system\n\n## Risks / watch out for\nGotchas specific to this codebase or stack\n\n## Gotchas and things to look out for\nExtra section for implementation pitfalls, common mistakes, and verification steps`);
  
  return parts.join('\n\n');
}

/**
 * Main function to build the complete prompt
 */
export function buildPrompt(
  input: ArchitectInput,
  skills: SkillsResult,
  context7: Context7Result
): BuiltPrompt {
  const systemPrompt = buildSystemPrompt(skills, context7);
  
  const userMessage = buildArchitectUserMessage(input);
  
  // Determine if web search is needed
  const useWebSearch = !skills.found && !context7.found;
  
  return {
    systemPrompt,
    userMessage,
    useWebSearch
  };
}