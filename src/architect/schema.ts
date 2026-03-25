// src/architect/schema.ts
// Zod schemas for the escalate_code_architect tool

import { z } from 'zod';
import { TechStack } from '../shared/types.js';

// Relevant code snippet (renamed from filesTouched)
const RelevantCodeSnippetSchema = z.object({
  path: z.string(),
  code: z.string()
});

// Architect input schema
export const ArchitectSchema = z.object({
  tech: TechStack,
  featureDescription: z.string(),
  relevantCodeSnippets: z.array(RelevantCodeSnippetSchema),
  srcDirectoryListing: z.string().optional(),
  existingPatterns: z.string().optional(),
  constraints: z.string().optional(),
  additionalContext: z.string().optional()
});

export type ArchitectInput = z.infer<typeof ArchitectSchema>;