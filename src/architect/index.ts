// src/architect/index.ts
// Tool registration for escalate_code_architect

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { ArchitectSchema, ArchitectInput } from './schema.js';
import { findSkills, getContext7Docs, callLLM, logToStderr, formatZodError, buildMetadataHeader } from '../shared/index.js';
import { buildPrompt } from './prompt-builder.js';

/**
 * Register the escalate_code_architect tool on the given MCP server
 */
export function registerArchitectTool(server: McpServer): void {
  server.tool(
    'escalate_code_architect',
    'Get senior‑architect guidance for building a new feature. Provides a professional architecture design and implementation plan ready for a developer to execute.',
    {
      input: z.string().describe(`JSON string containing the request payload:
{
  "tech": "node" | "python" | "nestjs" | "react" | "nextjs" | "vue" | "angular" | "typescript" | "express" | "fastapi" | "django" | "other",
  "featureDescription": "clear description of what is being built",
  "relevantCodeSnippets": [
    {
      "path": "relative/path/to/file.ext",
      "code": "relevant code snippet"
    }
  ],
  "srcDirectoryListing": "optional string listing of src folder",
  "existingPatterns": "optional string describing naming conventions, folder structure, error handling style",
  "constraints": "optional string with must‑nots, required libraries, etc.",
  "additionalContext": "optional string with anything else useful"
}

Example:
JSON.stringify({
  "tech": "react",
  "featureDescription": "Add dark mode toggle to the header",
  "relevantCodeSnippets": [
    {
      "path": "src/components/Header.tsx",
      "code": "export default function Header() {\\n  return (\\n    <header>\\n      <h1>My App</h1>\\n    </header>\\n  );\\n}"
    }
  ],
  "srcDirectoryListing": "src/\\n  components/\\n    Header.tsx\\n    Button.tsx\\n  contexts/\\n    ThemeContext.tsx",
  "constraints": "Must use existing theme context, no new dependencies"
})`)
    },
    async ({ input }) => {
      try {
        // Parse and validate input
        let parsed: ArchitectInput;
        try {
          const json = JSON.parse(input);
          parsed = ArchitectSchema.parse(json);
        } catch (error) {
          if (error instanceof SyntaxError) {
            return {
              content: [{
                type: 'text' as const,
                text: `Invalid JSON: ${error.message}`
              }],
              isError: true
            };
          }
          if (error instanceof z.ZodError) {
            return {
              content: [{
                type: 'text' as const,
                text: `Validation error:\n${formatZodError(error)}`
              }],
              isError: true
            };
          }
          throw error;
        }

        // Log user request
        logToStderr(`Request: ${input.substring(0, 500)}`, 'user');
        logToStderr(`[architect] ${parsed.tech}: ${parsed.featureDescription.substring(0, 100)}...`, 'info');

        // Gather enrichment context in parallel
        const [skills, context7] = await Promise.all([
          findSkills(parsed.tech, parsed.featureDescription),
          getContext7Docs(parsed.tech, parsed.featureDescription)
        ]);

        logToStderr(`Skills: ${skills.found ? 'found' : 'not found'}, Context7: ${context7.found ? 'found' : 'not found'}`, 'info');

        // Build prompt
        const { systemPrompt, userMessage, useWebSearch } = buildPrompt(parsed, skills, context7);
        
        if (useWebSearch) {
          logToStderr('Web search triggered (no skills or Context7 data found)', 'info');
        }

        // Call LLM
        let llmResponse;
        try {
          llmResponse = await callLLM(systemPrompt, userMessage, useWebSearch);
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : 'Unknown LLM error';
          logToStderr(`LLM call failed: ${errorMessage}`, 'error');
          return {
            content: [{
              type: 'text' as const,
              text: `LLM call failed: ${errorMessage}`
            }],
            isError: true
          };
        }

        logToStderr(`LLM done: ${llmResponse.model}, tokens: ${llmResponse.usage?.promptTokens || '?'}+${llmResponse.usage?.completionTokens || '?'}`, 'info');

        // Build metadata header
        const metadataHeader = buildMetadataHeader(
          llmResponse.model,
          skills,
          context7,
          useWebSearch
        );

        // Combine header with LLM response
        const fullResponse = metadataHeader + llmResponse.content;

        // Log assistant response
        logToStderr(`Response: ${fullResponse.substring(0, 500)}`, 'assistant');

        return {
          content: [{
            type: 'text' as const,
            text: fullResponse
          }]
        };
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        logToStderr(`Unexpected error in escalate_code_architect tool: ${errorMessage}`, 'error');
        return {
          content: [{
            type: 'text' as const,
            text: `Internal server error: ${errorMessage}`
          }],
          isError: true
        };
      }
    }
  );
}