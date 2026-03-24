// src/index.ts
// MCP server entrypoint, tool registration, orchestration

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { AdvisorSchema, AdvisorInput } from './schema.js';
import { findSkills } from './skills.js';
import { getContext7Docs } from './context7.js';
import { buildPrompt } from './prompt-builder.js';
import { callLLM, LLMResponse } from './llm.js';

/**
 * Log to stderr (never to stdout as it would corrupt MCP protocol)
 */
function logToStderr(message: string, label?: string): void {
  const prefix = label ? `[${label}] ` : '';
  process.stderr.write(`${new Date().toISOString()} ${prefix}${message}\n`);
}

/**
 * Format ZodError messages for agent readability
 */
function formatZodError(error: z.ZodError): string {
  return error.errors.map(err => `${err.path.join('.')}: ${err.message}`).join('\n');
}

/**
 * Build metadata header for the response
 */
function buildMetadataHeader(
  model: string,
  skills: { found: boolean; query: string },
  context7: { found: boolean; library?: string },
  useWebSearch: boolean
): string {
  const skillsStatus = skills.found ? `✅ matched \`${skills.query}\`` : `❌ no match`;
  const context7Status = context7.found ? `✅ ${context7.library}` : `❌ not found`;
  const webSearchStatus = useWebSearch ? '✅ needed' : '⬜ not needed';
  
  return `> Coding Advisor | model: \`${model}\`\n> Skills: ${skillsStatus} | Context7: ${context7Status} | Web search: ${webSearchStatus}\n\n---\n\n`;
}

async function main(): Promise<void> {
  const server = new McpServer({
    name: 'coding-advisor',
    version: '1.0.0'
  });

  // Register the single 'advise' tool
  server.tool(
    'advise',
    'Get senior-engineer guidance: either troubleshoot a bug/error, or get an implementation plan for a new feature. Set mode="troubleshoot" or mode="implement".',
    {
      input: z.string().describe(`JSON string containing the request payload. Structure depends on mode:

TROUBLESHOOT MODE (mode="troubleshoot"):
{
  "mode": "troubleshoot",
  "tech": "node" | "python" | "nestjs" | "react" | "nextjs" | "vue" | "angular" | "typescript" | "express" | "fastapi" | "django" | "other",
  "task": "string describing what you were trying to accomplish",
  "errorOutput": "optional string with full error message or stack trace",
  "failedAttempts": "optional array of {description: string, outcome: string}",
  "codeSnippets": "optional array of {filename?: string, code: string, description?: string}",
  "additionalContext": "optional string with env details, versions, constraints"
}

IMPLEMENT MODE (mode="implement"):
{
  "mode": "implement",
  "tech": "same as above",
  "featureDescription": "clear description of what is being built",
  "filesTouched": "array of {path: string, relevantContent: string}",
  "existingPatterns": "optional string describing naming conventions, folder structure, error handling style",
  "constraints": "optional string with must-nots, required libraries, etc.",
  "additionalContext": "optional string with anything else useful"
}

Example troubleshoot call:
JSON.stringify({
  "mode": "troubleshoot",
  "tech": "nestjs",
  "task": "JWT guard blocking WebSocket connections",
  "errorOutput": "UnauthorizedException: Unauthorized\\n  at JwtAuthGuard...",
  "failedAttempts": [{"description": "Added @UseGuards(JwtAuthGuard) to gateway class", "outcome": "All connections rejected immediately"}],
  "codeSnippets": [{"filename": "chat.gateway.ts", "code": "@UseGuards(JwtAuthGuard)\\n@WebSocketGateway()\\nexport class ChatGateway {}"}]
})`)
    },
    async ({ input }) => {
      try {
        // Parse and validate input
        let parsed: AdvisorInput;
        try {
          const json = JSON.parse(input);
          parsed = AdvisorSchema.parse(json);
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

        // Extract tech and task
        const tech = parsed.tech;
        const task = parsed.mode === 'troubleshoot' ? parsed.task : parsed.featureDescription;
        
        // Log user request (first 500 characters)
        logToStderr(`Request: ${input.substring(0, 500)}`, 'user');
        // Keep existing mode/tech log for debugging
        logToStderr(`[${parsed.mode}] ${tech}: ${task.substring(0, 100)}...`, 'info');

        // Gather enrichment context in parallel
        const [skills, context7] = await Promise.all([
          findSkills(tech, task),
          getContext7Docs(tech, task)
        ]);

        logToStderr(`Skills: ${skills.found ? 'found' : 'not found'}, Context7: ${context7.found ? 'found' : 'not found'}`, 'info');

        // Build prompt
        const { systemPrompt, userMessage, useWebSearch } = buildPrompt(parsed, skills, context7);
        
        if (useWebSearch) {
          logToStderr('Web search triggered (no skills or Context7 data found)', 'info');
        }

        // Call LLM
        let llmResponse: LLMResponse;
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

        // Log assistant response (first 500 characters)
        logToStderr(`Response: ${fullResponse.substring(0, 500)}`, 'assistant');

        return {
          content: [{
            type: 'text' as const,
            text: fullResponse
          }]
        };
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        logToStderr(`Unexpected error in advise tool: ${errorMessage}`, 'error');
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

  // Connect to stdio transport
  const transport = new StdioServerTransport();
  await server.connect(transport);
  logToStderr('Coding Advisor MCP server started', 'info');
}

// Start the server
main().catch(error => {
  logToStderr(`Fatal error: ${error instanceof Error ? error.message : String(error)}`, 'error');
  process.exit(1);
});