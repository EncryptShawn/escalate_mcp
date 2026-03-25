// src/shared/llm.ts
// APIPie.ai LLM call (OpenAI-compatible)

export interface LLMResponse {
  content: string;
  model: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
  };
}

interface OpenAICompatibleMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface OpenAICompatibleRequest {
  model: string;
  messages: OpenAICompatibleMessage[];
  max_tokens: number;
  temperature: number;
}

interface OpenAICompatibleResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: Array<{
    index: number;
    message: {
      role: string;
      content: string;
    };
    finish_reason: string;
  }>;
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

/**
 * Call APIPie.ai with the given system prompt and user message
 */
export async function callLLM(
  systemPrompt: string,
  userMessage: string,
  useWebSearch: boolean
): Promise<LLMResponse> {
  const apiKey = process.env.APIPIE_API_KEY;
  const model = process.env.APIPIE_MODEL || 'claude-sonnet-4-5';
  
  if (!apiKey) {
    throw new Error('APIPIE_API_KEY environment variable is not set');
  }
  
  const baseUrl = 'https://apipie.ai/v1';
  
  // Apply web search prefix if needed
  const finalUserMessage = useWebSearch ? `:search ${userMessage}` : userMessage;
  
  const messages: OpenAICompatibleMessage[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: finalUserMessage }
  ];
  
  const requestBody: OpenAICompatibleRequest = {
    model,
    messages,
    max_tokens: 4096,
    temperature: 0.3
  };
  
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60000); // 60 second timeout
  
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal
    });
    
    clearTimeout(timeout);
    
    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`APIPie.ai API error (${response.status}): ${errorText}`);
    }
    
    const data = await response.json() as OpenAICompatibleResponse;
    
    if (!data.choices || data.choices.length === 0 || !data.choices[0].message.content) {
      throw new Error('APIPie.ai returned empty response');
    }
    
    return {
      content: data.choices[0].message.content,
      model: data.model,
      usage: {
        promptTokens: data.usage.prompt_tokens,
        completionTokens: data.usage.completion_tokens
      }
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('LLM call timed out after 60 seconds');
    }
    throw error;
  }
}