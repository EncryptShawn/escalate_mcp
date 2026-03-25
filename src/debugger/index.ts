// src/debugger/index.ts
// Tool registration for escalate_code_debugger

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { DebuggerSchema, DebuggerInput } from './schema.js';
import { findSkills, getContext7Docs, callLLM, logToStderr, formatZodError, buildMetadataHeader } from '../shared/index.js';
import { buildPrompt } from './prompt-builder.js';

/**
 * Register the escalate_code_debugger tool on the given MCP server
 */
export function registerDebuggerTool(server: McpServer): void {
  server.tool(
    'escalate_code_debugger',
    'Get senior‑debugger guidance for troubleshooting a bug or error. Provides systematic diagnosis, root cause analysis, and a concrete fix.',
    {
      input: z.string().describe(`JSON string containing the request payload:
{
  "tech": "node" | "python" | "nestjs" | "react" | "nextjs" | "vue" | "angular" | "typescript" | "express" | "fastapi" | "django" | "other",
  "task": "string describing what you were trying to accomplish",
  "errorOutput": "optional string with full error message or stack trace",
  "failedAttempts": "optional array of {description: string, outcome: string}",
  "codeSnippets": "optional array of {filename?: string, code: string, description?: string}",
  "connectedSystems": "optional string describing relevant connected systems (database, APIs, etc.)",
  "environmentDetails": "optional string with environment details, versions, constraints",
  "additionalContext": "optional string with anything else useful"
}

Example:
JSON.stringify({
  "tech": "nestjs",
  "task": "JWT guard blocking WebSocket connections",
  "errorOutput": "UnauthorizedException: Unauthorized\\n  at JwtAuthGuard...",
  "failedAttempts": [
    {
      "description": "Added @UseGuards(JwtAuthGuard) to gateway class",
      "outcome": "All connections rejected immediately"
    }
  ],
  "codeSnippets": [
    {
      "filename": "chat.gateway.ts",
      "code": "@UseGuards(JwtAuthGuard)\\n@WebSocketGateway()\\nexport class ChatGateway {}"
    }
  ],
  "connectedSystems": "PostgreSQL database, Redis cache",
  "environmentDetails": "Node 20, NestJS 10, @nestjs/websockets 10"
})`)
    },
    async ({ input }) => {
      try {
        // Parse and validate input
        let parsed: DebuggerInput;
        try {
          const json = JSON.parse(input);
          parsed = DebuggerSchema.parse(json);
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
        logToStderr(`[debugger] ${parsed.tech}: ${parsed.task.substring(0, 100)}...`, 'info');

        // Gather enrichment context in parallel
        const [skills, context7] = await Promise.all([
          findSkills(parsed.tech, parsed.task),
          getContext7Docs(parsed.tech, parsed.task)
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
        logToStderr(`Unexpected error in escalate_code_debugger tool: ${errorMessage}`, 'error');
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