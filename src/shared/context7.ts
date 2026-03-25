// src/shared/context7.ts
// Context7 REST API client for documentation lookup

export interface Context7Result {
  found: boolean;
  library?: string;  // human-readable library name
  content?: string;  // docs excerpt, capped at 6000 chars
  error?: string;    // reason for failure if not found
}

interface Context7SearchResult {
  id: string;
  name: string;
  description: string;
}

interface Context7DocsResponse {
  content: string;
  library: {
    name: string;
  };
}

/**
 * Fetch documentation from Context7 API
 */
export async function getContext7Docs(tech: string, topic: string): Promise<Context7Result> {
  const apiKey = process.env.CONTEXT7_API_KEY;
  const baseUrl = 'https://context7.com/api/v1';
  
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  
  if (apiKey) {
    headers['CONTEXT7_API_KEY'] = apiKey;
  }

  let libraryId: string | null = null;
  let libraryName: string | null = null;
  
  // Step 1: Search for library ID
  try {
    const searchController = new AbortController();
    const searchTimeout = setTimeout(() => searchController.abort(), 8000);
    
    const searchUrl = `${baseUrl}/search?query=${encodeURIComponent(tech)}&limit=3`;
    const searchResponse = await fetch(searchUrl, {
      headers,
      signal: searchController.signal
    });
    
    clearTimeout(searchTimeout);
    
    if (!searchResponse.ok) {
      throw new Error(`Search failed with status ${searchResponse.status}`);
    }
    
    const searchResults = await searchResponse.json() as Context7SearchResult[];
    
    if (!searchResults || searchResults.length === 0) {
      return {
        found: false,
        error: `No libraries found for tech: ${tech}`
      };
    }
    
    // Take the first result
    libraryId = searchResults[0].id;
    libraryName = searchResults[0].name;
  } catch (error) {
    return {
      found: false,
      error: error instanceof Error ? error.message : 'Unknown search error'
    };
  }

  // Step 2: Fetch docs for the library and topic
  try {
    const docsController = new AbortController();
    const docsTimeout = setTimeout(() => docsController.abort(), 10000);
    
    const docsUrl = `${baseUrl}/libraries/${encodeURIComponent(libraryId)}/docs?topic=${encodeURIComponent(topic)}&tokens=4000`;
    const docsResponse = await fetch(docsUrl, {
      headers,
      signal: docsController.signal
    });
    
    clearTimeout(docsTimeout);
    
    if (!docsResponse.ok) {
      throw new Error(`Docs fetch failed with status ${docsResponse.status}`);
    }
    
    const docsData = await docsResponse.json() as Context7DocsResponse;
    
    if (!docsData.content || docsData.content.trim().length === 0) {
      return {
        found: false,
        error: 'No documentation content returned'
      };
    }
    
    // Cap content at 6000 characters to avoid blowing context window
    const cappedContent = docsData.content.length > 6000 
      ? docsData.content.slice(0, 6000) + '... [truncated]'
      : docsData.content;
    
    return {
      found: true,
      library: libraryName || docsData.library.name,
      content: cappedContent
    };
  } catch (error) {
    return {
      found: false,
      error: error instanceof Error ? error.message : 'Unknown docs fetch error'
    };
  }
}