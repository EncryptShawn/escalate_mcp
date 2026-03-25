// src/shared/types.ts
// Common types used across architect and debugger tools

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
export const FailedAttemptSchema = z.object({
  description: z.string(),
  outcome: z.string()
});

export type FailedAttempt = z.infer<typeof FailedAttemptSchema>;

export const CodeSnippetSchema = z.object({
  filename: z.string().optional(),
  code: z.string(),
  description: z.string().optional()
});

export type CodeSnippet = z.infer<typeof CodeSnippetSchema>;

// Re-export types from other shared modules
export type { SkillsResult } from './skills.js';
export type { Context7Result } from './context7.js';
export type { LLMResponse } from './llm.js';