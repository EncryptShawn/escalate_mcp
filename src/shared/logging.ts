// src/shared/logging.ts
// Logging utilities for MCP servers

/**
 * Log to stderr (never to stdout as it would corrupt MCP protocol)
 * If VERBOSE_LOGGING environment variable is set to 'true' or '1',
 * also logs to console for easy visibility during development
 */
export function logToStderr(message: string, label?: string): void {
  const prefix = label ? `[${label}] ` : '';
  const logLine = `${new Date().toISOString()} ${prefix}${message}`;
  
  // Always write to stderr (required for MCP protocol)
  process.stderr.write(`${logLine}\n`);
  
  // Also log to console if verbose logging is enabled
  if (process.env.VERBOSE_LOGGING === 'true' || process.env.VERBOSE_LOGGING === '1' || process.env.DEBUG === 'true') {
    // Use console.error to match stderr output
    console.error(logLine);
  }
}

/**
 * Format ZodError messages for agent readability
 */
export function formatZodError(error: import('zod').ZodError): string {
  return error.errors.map(err => `${err.path.join('.')}: ${err.message}`).join('\n');
}

/**
 * Build metadata header for the response
 */
export function buildMetadataHeader(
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