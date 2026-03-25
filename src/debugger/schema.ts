// src/debugger/schema.ts
// Zod schemas for the escalate_code_debugger tool

import { z } from 'zod';
import { TechStack, FailedAttemptSchema, CodeSnippetSchema } from '../shared/types.js';

// Debugger input schema
export const DebuggerSchema = z.object({
  tech: TechStack,
  task: z.string(),
  errorOutput: z.string().optional(),
  failedAttempts: z.array(FailedAttemptSchema).optional(),
  codeSnippets: z.array(CodeSnippetSchema).optional(),
  connectedSystems: z.string().optional(),
  environmentDetails: z.string().optional(),
  additionalContext: z.string().optional()
});

export type DebuggerInput = z.infer<typeof DebuggerSchema>;