// src/shared/skills.ts
// Skills lookup via npx skills find subprocess

import { execSync } from 'node:child_process';
import { TechStack } from './types.js';

export interface SkillsResult {
  found: boolean;
  query: string;   // last query attempted
  output: string;  // raw stdout, empty if not found
}

/**
 * Clean a task string by removing common filler words and taking first 4 significant words
 */
function cleanTaskForQuery(task: string): string {
  const fillerWords = new Set([
    'how', 'to', 'the', 'a', 'an', 'in', 'for', 'with', 'and', 'or',
    'of', 'on', 'at', 'by', 'from', 'about', 'as', 'into', 'like',
    'through', 'after', 'over', 'between', 'out', 'against', 'during',
    'without', 'before', 'under', 'around', 'among'
  ]);

  const words = task.toLowerCase().split(/\s+/);
  const significantWords = words.filter(word => 
    word.length > 0 && !fillerWords.has(word) && /[a-z]/.test(word)
  );

  return significantWords.slice(0, 4).join(' ');
}

/**
 * Try two query variations to maximize chance of a hit
 */
function buildQueryVariations(tech: TechStack, task: string): string[] {
  const cleaned = cleanTaskForQuery(task);
  const fullTaskTruncated = task.length > 80 ? task.slice(0, 80) : task;
  
  return [
    `${tech} ${cleaned}`.trim(),
    `${tech} ${fullTaskTruncated}`.trim()
  ];
}

/**
 * Run npx skills find with timeout and error handling
 */
export async function findSkills(tech: TechStack, task: string): Promise<SkillsResult> {
  const queries = buildQueryVariations(tech, task);
  let lastQuery = '';
  
  for (const query of queries) {
    lastQuery = query;
    try {
      // Use execSync with timeout
      const command = `npx --yes skills find "${query.replace(/"/g, '\\"')}"`;
      const output = execSync(command, {
        encoding: 'utf-8',
        stdio: ['pipe', 'pipe', 'ignore'], // stderr ignored
        timeout: 15000, // 15 seconds timeout
        maxBuffer: 1024 * 1024 // 1MB buffer
      });

      // Check if output indicates no skills found
      const normalizedOutput = output.toLowerCase().trim();
      if (normalizedOutput.length === 0 ||
          normalizedOutput.includes('no skills found') ||
          normalizedOutput.includes('no results')) {
        continue; // Try next query
      }

      // Found a match
      return {
        found: true,
        query,
        output: output.trim()
      };
    } catch (error) {
      // Any exception (timeout, spawn failure, non-zero exit code) -> try next query
      continue;
    }
  }

  // Neither query matched
  return {
    found: false,
    query: lastQuery,
    output: ''
  };
}