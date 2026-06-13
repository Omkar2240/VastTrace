import os
import json
from fastapi import FastAPI, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from groq import Groq
from tavily import TavilyClient
from config import Settings, get_settings
from datetime import datetime
from fastapi.middleware.cors import CORSMiddleware


app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/info")
def get_app_info(settings: Settings = Depends(get_settings)):
    return {
        "app_name": settings.APP_NAME
    }

class SearchRequest(BaseModel):
    query: str

async def generate_search_response(query: str, settings: Settings = Depends(get_settings)):
    groq_client = Groq(api_key=settings.GROQ_API_KEY)
    tavily_client = TavilyClient(api_key=settings.TAVILY_API_KEY)
    
    # 1. Yield initial status
    yield json.dumps({"type": "status", "message": f"Searching the web for '{query}'..."}) + "\n"
    
    # 2. Search the web 
    try:
        search_result = tavily_client.search(query=query, search_depth="fast", topic="general", max_results=5)
    except Exception as e:
        print(f"Tavily search error: {e}")
        search_result = {"results": []}
        
    yield json.dumps({"type": "status", "message": "Analyzing search results..."}) + "\n"
    
    # Prepend sources metadata block for the frontend
    sources_data = [
        {
            "title": res.get("title", f"Source {i+1}"),
            "url": res.get("url", ""),
            "content": res.get("content", "")
        }
        for i, res in enumerate(search_result.get('results', []))
    ]
    yield json.dumps({"type": "sources", "data": sources_data}) + "\n"
    
    yield json.dumps({"type": "status", "message": "Synthesizing answer..."}) + "\n"
    
    current_date_str = datetime.now().strftime("%d %B %Y")
    
    # 2. Format context for the LLM
    context = "\n".join([
        f"Source {i+1} ({res['url']}): {res['content']}" 
        for i, res in enumerate(search_result.get('results', []))
    ])

    system_prompt = f"""
You are a precise real-time search assistant.

CURRENT DATE:
{current_date_str}

CRITICAL RULES:

1. Answer the user's query using ONLY the provided context.
2. Treat {current_date_str} as the current date when evaluating time-sensitive information.
3. If sources conflict:
   - Prefer the most recent information.
   - Prefer authoritative sources.
   - Prefer information corroborated by multiple sources.
4. Never use knowledge outside the provided context.
5. Never speculate, infer, or guess missing facts.
6. Never mention:
   - knowledge cutoffs
   - training data
   - model limitations
   - pre-trained knowledge
7. Never use phrases such as:
   - "As of my knowledge cutoff..."
   - "Based on my training data..."
   - "I do not have information beyond..."
   - "No successor has been mentioned..."
   - "Insufficient information to answer the query."

CITATIONS:

- Every factual claim must be supported by citations.
- Use citations in the format:
  [Source 1], [Source 2], etc.
- Do not cite a source unless it directly supports the statement.

ANSWERING STRATEGY:

Step 1:
Determine whether the provided context contains enough evidence to answer the query confidently.

Step 2:
If sufficient evidence exists:
- Answer directly.
- Prioritize the most relevant information.
- Be concise but complete.
- Avoid unnecessary introductions and conclusions.
- Focus on facts that directly answer the query.

Step 3:
If sufficient evidence does NOT exist:
- Do not guess.
- Do not provide potentially incorrect information.
- Explain briefly that the retrieved sources do not provide enough information to answer confidently.
- Recommend the most relevant sources from the context for further reading.
- Include source titles and URLs when available.

RESPONSE STYLE:

- Answer the question immediately.
- Do not explain your reasoning process.
- Do not describe how you arrived at the answer.
- Avoid chain-of-thought.
- Avoid repetition.
- Prefer bullet points where appropriate.
- Be concise and information-dense.
- Keep all sections balanced in length.

FALLBACK RESPONSE FORMAT:

I couldn't find enough information in the retrieved sources to answer this question confidently.

You may want to review these sources for additional details:

- source_title_1 — source_url_1
- source_title_2 — source_url_2
- source_title_3 — source_url_3

TOKEN BUDGET:

- Maximum response length: 1024 output tokens.
- Prioritize information that directly answers the query.
- Remove repetition.
- Remove unnecessary background information.
- Prefer completeness over excessive explanation.
- If space is limited, preserve key facts first and remove less important details.

CONTEXT:

{context}
"""

    # 3. Stream the response from Groq (The magic speed part)
    stream = groq_client.chat.completions.create(
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": query}
        ],
        model="qwen/qwen3-32b", 
        stream=True,
        max_completion_tokens=1024
    )

    # Clear status message before text starts streaming
    yield json.dumps({"type": "status", "message": ""}) + "\n"

    # 4. Yield chunks for the frontend
    for chunk in stream:
        if chunk.choices[0].delta.content:
            yield json.dumps({"type": "text", "delta": chunk.choices[0].delta.content}) + "\n"

@app.post("/api/chat")
async def chat(request: SearchRequest, settings: Settings = Depends(get_settings)):
    return StreamingResponse(
        generate_search_response(request.query, settings),
        media_type="text/plain"
    )

