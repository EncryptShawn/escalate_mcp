# MCP Coding Advisor
## Engineering Implementation Guidelines
*Confidential — Internal Engineering Use*

---

## 1. Purpose & Scope

This document is the complete specification for building the MCP Coding Advisor server. It covers architecture, project layout, module contracts, data schemas, prompt design, integration points, error handling, and Kilo Code wiring. A developer with solid TypeScript fundamentals should be able to implement this end-to-end from this document alone.

The server exposes a single MCP tool called `advise`. A coding agent (Kilo Code) calls it with a structured JSON payload describing either a bug to troubleshoot or a feature to plan. The server enriches the request using three data sources — a skills CLI, the Context7 docs API, and web search — then calls Claude via APIPie.ai and returns a consistently formatted markdown response.

---

## 2. Architecture Overview

### 2.1 Request Flow

The following describes the full lifecycle of a single `advise` call:

1. Kilo Code serialises its structured request as a JSON string and calls the `advise` MCP tool
2. `index.ts` receives the call, parses and validates the payload against the Zod schema
3. `skills.ts` and `context7.ts` are called in parallel (`Promise.all`) to gather enrichment context
4. `prompt-builder.ts` assembles the system prompt (stable, includes any enrichment data found) and the user message (dynamic, built from the agent's payload)
5. If neither skills nor Context7 returned useful data, the web search flag is set — a `:search` prefix is prepended to the user message so APIPie routes it through search-augmented generation
6. `llm.ts` calls APIPie.ai's OpenAI-compatible endpoint and returns the model's response
7. `index.ts` prepends a metadata header to the response and returns a single MCP text content block to Kilo Code

### 2.2 Transport

The server runs over **stdio transport** — the standard for MCP servers invoked as a subprocess by a coding agent. Do not implement HTTP or SSE transport. Kilo Code launches the process and communicates over stdin/stdout. All logging must go to **stderr** to avoid corrupting the MCP protocol stream on stdout.

### 2.3 Why Not a Turnkey Server

Existing open-source MCP servers (Kilo Code's own, various community ones) are designed for generic tool orchestration and carry abstractions that fight against custom prompt-building logic. Rolling our own gives us full control over the request schema, the enrichment pipeline, and the response format. The implementation is approximately 250 lines of TypeScript across six files.

---

## 3. Project Layout

The repository root should contain:

```
mcp-coding-advisor/
  src/
    index.ts          ← MCP server entrypoint, tool registration, orchestration
    schema.ts         ← Zod schemas for both request modes
    prompt-builder.ts ← System prompt + user message assembly
    skills.ts         ← npx skills find subprocess runner
    context7.ts       ← Context7 REST API client
    llm.ts            ← APIPie.ai call (OpenAI-compatible)
  package.json
  tsconfig.json
  .env.example
  README.md
```

No other files are needed. Do not add a test directory, a build pipeline, or a Docker setup in the initial implementation.

---

## 4. Dependencies & Configuration

### 4.1 package.json

**Production dependencies** — keep these minimal:

| Package | Version & Purpose |
|---------|-------------------|
| `@modelcontextprotocol/sdk` | `^1.10.2` — official MCP server/transport primitives |
| `zod` | `^3.24.0` — runtime schema validation and type inference |

**Development dependencies:**

| Package | Purpose |
|---------|---------|
| `typescript` | `^5.7.0` |
| `tsx` | `^4.19.0` — run TypeScript directly without a build step during development |
| `@types/node` | `^22.0.0` |

**Scripts to define:**

| Script | Command |
|--------|---------|
| `dev` | `tsx src/index.ts` |
| `build` | `tsc` |
| `start` | `node dist/index.js` |

### 4.2 tsconfig.json

Use these settings exactly — the `module`/`moduleResolution` combination matters for the SDK imports:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "Node16",
    "moduleResolution": "Node16",
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true
  }
}
```

> **Note:** `module: Node16` is required. CommonJS or ESNext will cause import resolution errors with the MCP SDK.

### 4.3 Environment Variables

| Variable | Description |
|----------|-------------|
| `APIPIE_API_KEY` | **Required.** Your APIPie.ai secret key. |
| `APIPIE_MODEL` | Optional. Defaults to `claude-sonnet-4-5`. Can override to any APIPie-supported model string. |
| `CONTEXT7_API_KEY` | Optional but recommended. Free at context7.com/dashboard. Without it, requests hit public rate limits. |

All env vars are injected via the Kilo Code MCP server config, not from a `.env` file. The process running `tsx` inherits them from the config. Never read from `dotenv` in production — it adds a dependency and creates confusion about which values are actually active.

---

## 5. Request Schema (`schema.ts`)

Define a Zod discriminated union on the `mode` field. The agent always sends the entire payload serialised as a JSON string in a single `input` field — this lets us validate cleanly with a discriminated union rather than splitting into separate tool registrations.

### 5.1 Shared Types

Define a `TechStack` enum covering the values the agent is expected to send:

```
node | python | nestjs | react | nextjs | vue | angular |
typescript | express | fastapi | django | other
```

### 5.2 Troubleshoot Mode Schema

**Required fields:**

| Field | Type & Description |
|-------|--------------------|
| `mode` | `"troubleshoot"` (literal) |
| `tech` | `TechStack` enum value |
| `task` | `string` — what the agent was trying to accomplish |

**Optional fields:**

| Field | Type & Description |
|-------|--------------------|
| `errorOutput` | `string` — full error message or stack trace |
| `failedAttempts` | Array of `{ description: string, outcome: string }` |
| `codeSnippets` | Array of `{ filename?: string, code: string, description?: string }` |
| `additionalContext` | `string` — env details, versions, constraints |

### 5.3 Implement Mode Schema

**Required fields:**

| Field | Type & Description |
|-------|--------------------|
| `mode` | `"implement"` (literal) |
| `tech` | `TechStack` enum value |
| `featureDescription` | `string` — clear description of what is being built |
| `filesTouched` | Array of `{ path: string, relevantContent: string }` |

**Optional fields:**

| Field | Type & Description |
|-------|--------------------|
| `existingPatterns` | `string` — naming conventions, folder structure, error handling style |
| `constraints` | `string` — must-nots, required libraries, etc. |
| `additionalContext` | `string` — anything else useful |

### 5.4 Union and Exports

Export the discriminated union as `AdvisorSchema` and export inferred types as `AdvisorInput`, `TroubleshootInput`, and `ImplementationInput`. These types are used throughout the other modules.

> The `filesTouched` array in implement mode is the most important field for response quality. Guide the agent to include actual content excerpts — existing interfaces, function signatures, import lists, config keys — not just filenames. This is what gives the LLM enough context to produce a real implementation plan rather than a generic one.

---

## 6. Skills Lookup (`skills.ts`)

### 6.1 Mechanism

Run `npx --yes skills find "<query>"` as a child process using Node's `execSync`. The `--yes` flag ensures npx does not prompt for confirmation on first run. Capture stdout. Treat any non-empty output that does not contain the phrases `'no skills found'` or `'no results'` as a successful match.

### 6.2 Query Strategy

Automatically try two query variations to maximise the chance of a hit:

1. **First:** `tech` + a cleaned version of the task (strip common filler words: *how to, the, a, an, in, for, with, and, or* — then take the first 4 significant words)
2. **Second:** `tech` + the full task string, truncated to 80 characters

Return as soon as one variation matches. If neither matches, return `found: false` with the last query attempted — the prompt builder uses this to tell the LLM what was searched.

### 6.3 Timeout and Error Handling

Wrap `execSync` in a try/catch. Set timeout to `15,000ms`. On any exception (timeout, spawn failure, non-zero exit code) return `found: false` with an empty output string. Never let a skills lookup failure propagate as a thrown error — it must degrade gracefully.

### 6.4 Return Shape

```typescript
interface SkillsResult {
  found: boolean
  query: string   // last query attempted
  output: string  // raw stdout, empty if not found
}
```

---

## 7. Context7 Integration (`context7.ts`)

### 7.1 Why REST Not MCP Client-to-Client

Context7 exposes its data over both a remote MCP endpoint (`https://mcp.context7.com/mcp`) and a REST API (`https://context7.com/api/v1`). Calling MCP-over-HTTP from inside a stdio MCP server requires implementing a second MCP client, managing its connection lifecycle, and handling streaming responses — significant complexity for no benefit. The REST API returns identical data and is stable. Use it.

### 7.2 Two-Step Call Sequence

**Step 1 — Resolve library ID:** `GET /search?query={tech}&limit=3`. Take the first result's `id` field.

**Step 2 — Fetch docs:** `GET /libraries/{id}/docs?topic={task}&tokens=4000`. The `topic` parameter filters the returned docs to the relevant section. Cap the returned content to **6,000 characters** before including it in the prompt to avoid blowing the context window.

### 7.3 Authentication

Pass the `CONTEXT7_API_KEY` environment variable as a `CONTEXT7_API_KEY` header on both requests. If the env var is not set, still make the request — the public endpoint works without a key at lower rate limits. Do not throw or short-circuit if the key is absent.

### 7.4 Timeout and Error Handling

Use `AbortController` to enforce timeouts: `8,000ms` on the search call, `10,000ms` on the docs call. Wrap the entire function in try/catch. On any failure (network error, non-2xx status, empty content), return `found: false` with an error string. Never propagate. The enrichment pipeline must be bulletproof.

### 7.5 Return Shape

```typescript
interface Context7Result {
  found: boolean
  library?: string  // human-readable library name
  content?: string  // docs excerpt, capped at 6000 chars
  error?: string    // reason for failure if not found
}
```

---

## 8. Prompt Builder (`prompt-builder.ts`)

This is the most important module. The quality of the LLM's output is entirely determined by what goes into these two strings.

### 8.1 System Prompt

The system prompt is stable across calls — it sets up the persona, any enrichment data found, and the output format requirement. Build it from sections joined with double newlines:

**Persona section** *(always present)*

Open with a direct role statement. Something like: *You are a senior software engineer advising a junior developer. Your job is to give clear, direct, actionable guidance — not lectures. Be specific. Be honest. If what they tried was wrong, say so briefly and explain why. Never write full file rewrites. Small, targeted code examples only. Always format your response using the exact output structure specified in the user message.*

**Skills section** *(always present)*

- If skills were found: include the full output under a `## Relevant skills found` heading and instruct the model to extract patterns from it.
- If not found: include a short note saying no matching skill was found for query X and the model should rely on its own expertise.

Always include this section so the model knows the lookup was attempted.

**Context7 section** *(conditional)*

Only include this section if `context7.found` is `true`. Include the library name in the heading and the full content excerpt. If Context7 was not available, omit the section entirely — do not include a 'not available' note in the system prompt, as that wastes tokens.

### 8.2 User Message — Troubleshoot Mode

Build the user message from the agent's payload in this order: mode declaration, tech stack and task, error output (if present, in a code block), failed attempts (if present, as a numbered list with description and outcome), code snippets (if present, each in a labelled code block), additional context (if present).

Append the output format specification at the end of the user message as a hard requirement. The format for troubleshoot mode is:

- `## Issue` — one clear sentence naming the problem
- `## Why previous attempts missed` — only if `failedAttempts` was provided; explain specifically why each thing tried did not work
- `## Root cause` — the actual technical reason, specific
- `## Solution` — step-by-step fix, no fluff
- `## Example` — minimal targeted code snippet showing the fix; skip if the solution text is already clear
- `## Watch out for` — gotchas, follow-up issues, things to verify after the fix; keep short

### 8.3 User Message — Implement Mode

Build from: mode declaration, tech and feature description, existing patterns (if present), constraints (if present), files involved (each as a labelled code block with its `relevantContent`).

Append the output format for implement mode:

- `## Overview` — 2-3 sentences on the approach and why
- `## Files to modify` — a markdown table: `File | Change | Reason`
- `## Implementation steps` — numbered, in the order to implement them
- `## Key code patterns` — critical interfaces, function signatures, or tricky logic the dev needs to get right; not full implementations
- `## Integration points` — how this feature wires into the existing system
- `## Risks / watch out for` — gotchas specific to this codebase or stack

### 8.4 Web Search Flag

Return `useWebSearch: true` when `skills.found` is `false` **AND** `context7.found` is `false`. The LLM call uses this flag to prepend `:search` to the user message, directing APIPie to augment the response with a live web search. Do not set this flag if either source returned data — the enrichment is sufficient.

### 8.5 Return Shape

```typescript
interface BuiltPrompt {
  systemPrompt: string
  userMessage: string
  useWebSearch: boolean
}
```

---

## 9. LLM Call (`llm.ts`)

### 9.1 APIPie.ai Endpoint

APIPie.ai is OpenAI protocol-compatible. The base URL is `https://apipie.ai/v1`. Use the `/chat/completions` endpoint. Pass `Authorization: Bearer {APIPIE_API_KEY}` as a header.

### 9.2 Request Body

| Field | Value |
|-------|-------|
| `model` | Value of `APIPIE_MODEL` env var, or `claude-sonnet-4-5` as default |
| `messages` | Array of two messages: `{ role: system, content: systemPrompt }` and `{ role: user, content: userMessage }` |
| `max_tokens` | `4096` |
| `temperature` | `0.3` — low temperature for precise technical guidance, not creative output |

### 9.3 Web Search Prefix

If `useWebSearch` is `true`, prepend `:search ` (with a single space after) to the user message content before including it in the `messages` array. APIPie detects this prefix and routes the request through search-augmented generation. The prefix is stripped from the model's perspective — it only affects APIPie's routing.

### 9.4 Timeout

Use `AbortController` with a `60,000ms` timeout. LLM calls can be slow, especially with search augmentation. 60 seconds is appropriate. Throw a descriptive error on abort so the caller can surface it to the agent.

### 9.5 Error Handling

Check `response.ok` before parsing. On a non-2xx response, read the body as text and include it in the error message — APIPie returns useful error descriptions that help diagnose auth or model name issues. Validate that `choices[0].message.content` exists and is non-empty before returning.

### 9.6 Return Shape

```typescript
interface LLMResponse {
  content: string
  model: string
  usage?: { promptTokens: number, completionTokens: number }
}
```

---

## 10. Server Entrypoint (`index.ts`)

### 10.1 Server Instantiation

Instantiate `McpServer` from `@modelcontextprotocol/sdk/server/mcp.js` with name `coding-advisor` and version `1.0.0`. Connect it to a `StdioServerTransport` from `@modelcontextprotocol/sdk/server/stdio.js`. Call `server.connect(transport)` in an async `main()` function. Catch and log any fatal error to stderr then exit with code `1`.

### 10.2 Tool Registration

Register a single tool named `advise`. The tool description shown to the agent should explain both modes: *Get senior-engineer guidance: either troubleshoot a bug/error, or get an implementation plan for a new feature. Set `mode='troubleshoot'` or `mode='implement'`.*

The tool's input schema accepts a single field named `input` of type `z.string()`. Its description must be comprehensive — it is what the agent reads to understand how to call the tool. Include the discriminated union structure, all fields for both modes, and example usage. The agent will not read any external documentation.

### 10.3 Tool Handler Logic

Inside the handler, execute in this order:

1. Parse `input` as JSON. Validate with `AdvisorSchema.parse()`. On `ZodError`, format each error as `path: message` and return an `isError: true` MCP response. On `SyntaxError`, return a clear JSON parse failure message. Do not throw.
2. Extract `tech` and `task` from the parsed input (`task` comes from the `task` field in troubleshoot mode, `featureDescription` in implement mode).
3. Call `findSkills(tech, task)` and `getContext7Docs(tech, task)` in parallel using `Promise.all`.
4. Call `buildPrompt(parsed, skills, context7)` to get `systemPrompt`, `userMessage`, and `useWebSearch`.
5. Call `callLLM(systemPrompt, userMessage, useWebSearch)`. Wrap in try/catch — on error, return `isError: true` with the error message.
6. Build a metadata header string (see §10.4). Prepend it to the LLM content with a `---` divider.
7. Return `{ content: [{ type: 'text', text: fullResponse }] }`.

### 10.4 Metadata Header

Prepend a short markdown block to every response so the agent (and developer) can see what context sources were used:

```
> Coding Advisor | model: `claude-sonnet-4-5`
> Skills: ✅ matched `nestjs webhook` | Context7: ✅ NestJS | Web search: ⬜ not needed
```

Use checkmarks and crosses consistently. This header is informational — the agent may ignore it, but it is invaluable for debugging.

### 10.5 Logging

All log output goes to **stderr**. Use `process.stderr.write()` directly — do not use `console.log()` as it writes to stdout and will corrupt the MCP protocol stream. Log at these points: server start, mode and tech on each call, skills/context7 results, whether web search was triggered, LLM done with model and token counts.

---

## 11. Kilo Code Integration

### 11.1 MCP Settings File Location

Kilo Code reads MCP server configurations from a JSON file. Paths by platform:

- **macOS:** `~/Library/Application Support/Code/User/globalStorage/kilocode.kilo-code/settings/mcp_settings.json`
- **Windows:** `%APPDATA%\Code\User\globalStorage\kilocode.kilo-code\settings\mcp_settings.json`
- **Linux:** `~/.config/Code/User/globalStorage/kilocode.kilo-code/settings/mcp_settings.json`

### 11.2 Configuration Block

Add the following entry to the `mcpServers` object in the settings file. Use an absolute path to the project. The command `npx tsx` is used so there is no build step required during development:

```json
"coding-advisor": {
  "command": "npx",
  "args": ["tsx", "/ABSOLUTE/PATH/TO/mcp-coding-advisor/src/index.ts"],
  "env": {
    "APIPIE_API_KEY": "your-apipie-key-here",
    "CONTEXT7_API_KEY": "your-context7-key-here"
  }
}
```

> The path must be absolute. Relative paths will fail because Kilo Code launches the process from an unrelated working directory.

### 11.3 Verifying the Connection

After saving the settings file, reload VS Code or restart the Kilo Code extension. In the Kilo Code panel, open the MCP Servers section — `coding-advisor` should appear with a green status indicator. If it shows red or is missing, check stderr output in the Kilo Code extension logs (**Help > Toggle Developer Tools > Console**).

### 11.4 How the Agent Should Call the Tool

The agent calls the tool by constructing a JSON object matching the appropriate mode schema, serialising it to a string, and passing it as the `input` field. Example for troubleshoot mode:

```javascript
use_mcp_tool({
  server_name: "coding-advisor",
  tool_name: "advise",
  arguments: {
    input: JSON.stringify({
      mode: "troubleshoot",
      tech: "nestjs",
      task: "JWT guard blocking WebSocket connections",
      errorOutput: "UnauthorizedException: Unauthorized\n  at JwtAuthGuard...",
      failedAttempts: [
        {
          description: "Added @UseGuards(JwtAuthGuard) to gateway class",
          outcome: "All connections rejected immediately"
        }
      ],
      codeSnippets: [
        {
          filename: "chat.gateway.ts",
          code: "@UseGuards(JwtAuthGuard)\n@WebSocketGateway()\nexport class ChatGateway {}"
        }
      ]
    })
  }
})
```

---

## 12. Error Handling Philosophy

The enrichment pipeline (skills + context7) must **never** fail the overall request. Both are optional context sources. Any exception in either is caught, logged to stderr, and treated as `found: false`. The LLM call is the only critical path — if it fails, return an `isError: true` MCP response with a clear message.

Schema validation errors are the most likely failure mode in practice. Format `ZodError` messages to be agent-readable — `path.to.field: error message` per line — so the calling agent can self-correct its payload without human intervention.

Never swallow errors silently. Every catch block must log to stderr so the developer can see what happened in the Kilo Code extension logs.

---

## 13. Response Quality Guidelines

The output format requirements in the prompt builder are the primary quality lever. These guidelines explain the intent behind the format so the developer understands what they're enforcing and can adjust if needed.

### Troubleshoot Mode Intent

The response should read like a senior engineer who has seen the error before, immediately knows what it is, and cuts straight to the point. The root cause section is the most important — it should name the actual technical reason, not describe symptoms. The example section should show the minimal diff, not a full file rewrite. The "watch out for" section prevents the junior dev from fixing one thing and breaking another.

### Implement Mode Intent

The response should read like a design review from a senior engineer before the junior starts coding. The overview gives them the mental model. The files table prevents them from touching the wrong things. The implementation steps give them a sequenced plan they can tick off. The key code patterns section is where the real value is — show them the interface boundary, the type signature, the middleware registration pattern — whatever the junior is most likely to get wrong.

### What the Format Enforces

Putting the output format specification in the **user message** (not the system prompt) means it is always the last thing the model reads before generating. This consistently outperforms putting format instructions in the system prompt when you need strict structural compliance.

---

## 14. Implementation Checklist

Work through these in order. Each step should pass before starting the next.

- [ ] Create the project directory and initialise with `npm init -y`
- [ ] Install production and dev dependencies
- [ ] Add `tsconfig.json` with Node16 module settings
- [ ] Implement `schema.ts` — run `tsc --noEmit` to confirm zero type errors before proceeding
- [ ] Implement `skills.ts` — manually test by calling `findSkills('nestjs', 'webhook handling')` from a scratch script
- [ ] Implement `context7.ts` — manually test with a real tech and topic; confirm the two-step call sequence works and errors degrade gracefully
- [ ] Implement `llm.ts` — test with a hardcoded system prompt and user message; confirm APIPie returns a response and the `:search` prefix works when set
- [ ] Implement `prompt-builder.ts` — unit-test the output strings by logging them before the LLM call in a test script
- [ ] Implement `index.ts` — register the tool, wire the pipeline, confirm it starts without errors (`npm run dev` should hang waiting for stdin, which is correct)
- [ ] Add the Kilo Code MCP config entry, reload VS Code, confirm the server shows green in the MCP Servers panel
- [ ] Make a real call from Kilo Code in troubleshoot mode with a real error from your codebase
- [ ] Make a real call in implement mode with actual file contents from a feature you are planning

> **Most common first-run issues:** The absolute path in the Kilo Code config — double-check it. Second most common is `APIPIE_API_KEY` not being set; the error message from `llm.ts` should make this obvious.

---

## 15. Future Considerations *(Out of Scope for v1)*

These are acknowledged but explicitly not part of this implementation:

- Caching skills results per session to avoid repeated `npx` calls for the same tech/task combination
- Supporting multiple tools (one per mode) instead of a single tool with a discriminated union — this would give the agent clearer tool descriptions but adds registration boilerplate
- Streaming responses — the MCP SDK supports streaming content blocks; useful if response latency becomes a concern
- A built output (`npm run build` + `dist/`) for production deployment — `tsx` is sufficient for development and single-developer use
- Rate limiting or request queuing if multiple agents share the same server instance

---

*End of Engineering Guidelines*
