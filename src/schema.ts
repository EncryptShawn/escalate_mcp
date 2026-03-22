// src/schema.ts
// Zod schemas for the MCP Coding Advisor request payloads

import { z } from 'zod';

// TechStack enum covering the values the agent is expected to send
export const TechStack = z.enum([
  'node',
  'python',
  'nestjs',
  'react',
  'nextjs',
  'vue',
  'angular',
  'typescript',
  'express',
  'fastapi',
  'django',
  'other'
]);

export type TechStack = z.infer<typeof TechStack>;

// Shared optional fields for both modes
const FailedAttemptSchema = z.object({
  description: z.string(),
  outcome: z.string()
});

const CodeSnippetSchema = z.object({
  filename: z.string().optional(),
  code: z.string(),
  description: z.string().optional()
});

// Troubleshoot mode schema
const TroubleshootSchema = z.object({
  mode: z.literal('troubleshoot'),
  tech: TechStack,
  task: z.string(),
  errorOutput: z.string().optional(),
  failedAttempts: z.array(FailedAttemptSchema).optional(),
  codeSnippets: z.array(CodeSnippetSchema).optional(),
  additionalContext: z.string().optional()
});

// Implement mode schema
const ImplementSchema = z.object({
  mode: z.literal('implement'),
  tech: TechStack,
  featureDescription: z.string(),
  filesTouched: z.array(
    z.object({
      path: z.string(),
      relevantContent: z.string()
    })
  ),
  existingPatterns: z.string().optional(),
  constraints: z.string().optional(),
  additionalContext: z.string().optional()
});

// Discriminated union
export const AdvisorSchema = z.discriminatedUnion('mode', [
  TroubleshootSchema,
  ImplementSchema
]);

// Inferred types for use throughout the application
export type AdvisorInput = z.infer<typeof AdvisorSchema>;
export type TroubleshootInput = z.infer<typeof TroubleshootSchema>;
export type ImplementInput = z.infer<typeof ImplementSchema>;