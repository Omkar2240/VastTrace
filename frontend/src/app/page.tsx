"use client";

import { useChat } from '@ai-sdk/react';
import { TextStreamChatTransport } from 'ai';
import { useState, useEffect, useRef } from 'react';

// Helper to parse JSON lines stream from assistant response
function parseJSONLinesStream(content: string) {
  const lines = content.split("\n");
  let statusMessage = "";
  let sources: Array<{ title: string; url: string; content: string }> = [];
  let assistantText = "";
  
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx].trim();
    if (!line) continue;
    
    try {
      const parsed = JSON.parse(line);
      if (parsed.type === 'status') {
        statusMessage = parsed.message;
      } else if (parsed.type === 'sources') {
        sources = parsed.data;
      } else if (parsed.type === 'text') {
        assistantText += parsed.delta;
      }
    } catch (e) {
      // Incomplete line
      if (line.startsWith('{"type":"text","delta":') || line.startsWith('{"type": "text", "delta":')) {
        const deltaKey = line.indexOf('"delta"');
        if (deltaKey !== -1) {
          const colonIndex = line.indexOf(':', deltaKey);
          if (colonIndex !== -1) {
            const quoteStart = line.indexOf('"', colonIndex + 1);
            if (quoteStart !== -1) {
              let cleanDelta = line.substring(quoteStart + 1);
              if (cleanDelta.endsWith('"}')) {
                cleanDelta = cleanDelta.substring(0, cleanDelta.length - 2);
              }
              if (cleanDelta.endsWith('"')) {
                cleanDelta = cleanDelta.substring(0, cleanDelta.length - 1);
              }
              cleanDelta = cleanDelta
                .replace(/\\n/g, '\n')
                .replace(/\\"/g, '"')
                .replace(/\\\\/g, '\\')
                .replace(/\\t/g, '\t');
              assistantText += cleanDelta;
            }
          }
        }
      }
    }
  }
  
  return { statusMessage, sources, assistantText };
}

// Helper to extract text from a UIMessage (since it uses a parts array in newer SDK versions)
function getMessageText(message?: any): string {
  if (!message) return "";
  if (!message.parts) return "";
  let rawText = "";
  let reasoning = "";
  for (const part of message.parts) {
    if (part.type === 'text') {
      rawText += part.text;
    } else if (part.type === 'reasoning') {
      reasoning += part.text;
    }
  }
  
  // If it's user role, return the text directly
  if (message.role === 'user') {
    return rawText;
  }
  
  // If assistant message contains JSON lines, parse clean text
  if (rawText.trim().startsWith('{"type":') || rawText.includes('\n{"type":')) {
    const parsed = parseJSONLinesStream(rawText);
    if (reasoning) {
      return `<think>${reasoning}</think>${parsed.assistantText}`;
    }
    return parsed.assistantText;
  }
  
  if (reasoning) {
    return `<think>${reasoning}</think>${rawText}`;
  }
  return rawText;
}

// Helper to extract raw text (containing JSON lines stream) from a UIMessage
function getMessageRawText(message?: any): string {
  if (!message) return "";
  if (!message.parts) return "";
  let rawText = "";
  for (const part of message.parts) {
    if (part.type === 'text') {
      rawText += part.text;
    }
  }
  return rawText;
}

// Configure the raw text stream transport for the FastAPI backend endpoint
const transport = new TextStreamChatTransport({
  api: 'http://localhost:8000/api/chat',
  prepareSendMessagesRequest: ({ messages }) => {
    const lastMessage = messages[messages.length - 1];
    return {
      body: {
        query: getMessageText(lastMessage),
      },
    };
  },
});

// Suggestions for initial screen
const SUGGESTIONS = [
  {
    title: "Quantum Breakthroughs",
    desc: "What is the status of the global superconductor race?",
    prompt: "What is the current status of the global superconductor race? Cite sources."
  },
  {
    title: "SpaceX Flight Test",
    desc: "Compare the latest SpaceX Starship flight outcomes.",
    prompt: "Summarize and compare the outcomes of the latest SpaceX Starship test flights. Cite sources."
  },
  {
    title: "AI Hardware",
    desc: "Compare Blackwell GPUs vs the latest custom TPUs.",
    prompt: "What are the key differences between NVIDIA's Blackwell GPUs and the latest custom TPUs in 2026?"
  },
  {
    title: "Tech Innovation",
    desc: "Explain how quantum key distribution works.",
    prompt: "How does quantum key distribution (QKD) work and what are its practical limitations?"
  }
];

// Helper to parse thinking block from assistant responses
function parseThinkBlock(text: string) {
  const thinkStart = text.indexOf("<think>");
  if (thinkStart === -1) {
    return {
      thinking: "",
      answer: text,
      isThinking: false,
      hasThinkBlock: false,
    };
  }

  const beforeThink = text.substring(0, thinkStart);
  const thinkEnd = text.indexOf("</think>", thinkStart + 7);

  if (thinkEnd === -1) {
    return {
      thinking: text.substring(thinkStart + 7),
      answer: beforeThink,
      isThinking: true,
      hasThinkBlock: true,
    };
  }

  return {
    thinking: text.substring(thinkStart + 7, thinkEnd),
    answer: beforeThink + text.substring(thinkEnd + 8),
    isThinking: false,
    hasThinkBlock: true,
  };
}

// Helper to extract clean domain name from URL
function getDomainName(url: string): string {
  try {
    const domain = new URL(url).hostname;
    return domain.replace(/^www\./, "");
  } catch (e) {
    return url;
  }
}

// extractSourcesAndContent deprecated in favor of parseJSONLinesStream

// Custom simple parser to format paragraphs, bold, lists and source citations
const renderInlineText = (text: string, sources: Array<{ title: string; url: string; content: string }> = []) => {
  // Matches both [Source X] and [X] formats
  const parts = text.split(/(\*\*.*?\*\*|`.*?`|\[Source \d+\]|\[\d+\])/g);

  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i} className="font-bold text-white">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={i} className="px-1.5 py-0.5 bg-slate-900/80 border border-slate-800 rounded font-mono text-emerald-400 text-[13px]">
          {part.slice(1, -1)}
        </code>
      );
    }
    const sourceMatch = part.match(/\[(?:Source )?(\d+)\]/);
    if (sourceMatch) {
      const sourceNum = parseInt(sourceMatch[1]);
      const source = sources[sourceNum - 1];

      if (source && source.url) {
        const domain = getDomainName(source.url);
        return (
          <span key={i} className="relative group inline-block mx-0.5">
            {/* Inline pill replacing the citation number */}
            <a
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-semibold bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/15 rounded-md transition-all select-none hover:-translate-y-0.5 active:translate-y-0 duration-200"
            >
              <img
                src={`https://www.google.com/s2/favicons?domain=${new URL(source.url).hostname}&sz=32`}
                alt=""
                className="w-3 h-3 rounded-sm object-contain shrink-0 bg-slate-950 border border-white/5 p-0.5"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='currentColor'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9'/%3E%3C/svg%3E";
                }}
              />
              <span>{domain}</span>
              <span className="text-[9px] text-emerald-500/70 font-mono">[{sourceNum}]</span>
            </a>

            {/* Responsive Hover Card */}
            <span className="invisible group-hover:visible opacity-0 group-hover:opacity-100 transition-all duration-305 absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-72 sm:w-85 bg-slate-950/90 border border-white/[0.08] rounded-2xl p-4 shadow-2xl backdrop-blur-xl z-50 pointer-events-none group-hover:pointer-events-auto">
              <span className="flex items-start gap-2.5 mb-2.5 select-none">
                <img
                  src={`https://www.google.com/s2/favicons?domain=${new URL(source.url).hostname}&sz=64`}
                  alt=""
                  className="w-5 h-5 rounded-md object-contain shrink-0 mt-0.5 bg-slate-900 border border-white/5 p-0.5"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='currentColor'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9'/%3E%3C/svg%3E";
                  }}
                />
                <span className="flex-1 min-w-0 text-left">
                  <span className="block font-bold text-slate-100 text-sm leading-snug line-clamp-2">
                    {source.title}
                  </span>
                  <span className="block text-[10px] text-emerald-450 font-mono tracking-tight mt-0.5 truncate">
                    {source.url}
                  </span>
                </span>
              </span>

              <span className="block text-left text-slate-400 text-xs leading-relaxed line-clamp-3 mb-3 font-normal border-t border-white/[0.04] pt-2.5">
                {source.content}
              </span>

              <span className="flex justify-start border-t border-white/[0.04] pt-2">
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-400 hover:text-emerald-350 transition-colors pointer-events-auto active:scale-95 duration-200"
                >
                  <span>Explore Source</span>
                  <svg className="w-3.5 h-3.5 stroke-[2.5]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                  </svg>
                </a>
              </span>

              {/* Triangle pointer */}
              <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-slate-950/90 -mt-[1px]" />
            </span>
          </span>
        );
      }

      // Fallback if source data is not populated yet
      return (
        <span
          key={i}
          className="inline-flex items-center justify-center px-1.5 py-0.5 mx-0.5 text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded select-none cursor-wait"
        >
          [{sourceNum}]
        </span>
      );
    }
    return part;
  });
};

const renderFormattedContent = (content: string, sources: Array<{ title: string; url: string; content: string }> = []) => {
  if (!content) return null;

  const lines = content.split('\n');

  return lines.map((line, idx) => {
    let cleanLine = line.trim();
    if (!cleanLine) return <div key={idx} className="h-3" />;

    const isBullet = cleanLine.startsWith('* ') || cleanLine.startsWith('- ');
    const isNumbered = /^\d+\.\s/.test(cleanLine);

    if (isBullet) {
      cleanLine = cleanLine.replace(/^[\*\-]\s+/, '');
      return (
        <ul key={idx} className="list-disc pl-5 mb-2 text-slate-300">
          <li className="leading-relaxed">{renderInlineText(cleanLine, sources)}</li>
        </ul>
      );
    }

    if (isNumbered) {
      const match = cleanLine.match(/^(\d+)\.\s+/);
      const number = match ? match[1] : '';
      cleanLine = cleanLine.replace(/^\d+\.\s+/, '');
      return (
        <ol key={idx} className="list-decimal pl-5 mb-2 text-slate-300">
          <li className="leading-relaxed" value={parseInt(number)}>{renderInlineText(cleanLine, sources)}</li>
        </ol>
      );
    }

    if (cleanLine.startsWith('### ')) {
      return (
        <h3 key={idx} className="text-[11px] font-bold font-mono text-emerald-400 mt-6 mb-2 tracking-wider uppercase select-none">
          {renderInlineText(cleanLine.replace('### ', ''), sources)}
        </h3>
      );
    }
    if (cleanLine.startsWith('## ')) {
      return (
        <h2 key={idx} className="text-xl font-bold font-display text-slate-100 mt-6 mb-2.5 tracking-tight leading-snug text-balance">
          {renderInlineText(cleanLine.replace('## ', ''), sources)}
        </h2>
      );
    }
    if (cleanLine.startsWith('# ')) {
      return (
        <h1 key={idx} className="text-2xl font-extrabold font-display text-white mt-8 mb-3 tracking-tight leading-snug text-balance">
          {renderInlineText(cleanLine.replace('# ', ''), sources)}
        </h1>
      );
    }

    return (
      <p key={idx} className="mb-3.5 leading-relaxed text-slate-300 text-[15px] font-normal font-sans">
        {renderInlineText(line, sources)}
      </p>
    );
  });
};

// Component for Assistant response block
function AssistantMessage({ content, isStreaming }: { content: string; isStreaming: boolean }) {
  const { statusMessage, sources, assistantText } = parseJSONLinesStream(content);
  const { thinking, answer, isThinking, hasThinkBlock } = parseThinkBlock(assistantText);
  const [isExpanded, setIsExpanded] = useState(true);
  const [elapsedTime, setElapsedTime] = useState(0);
  const timerRef = useRef<any>(null);

  // Precision stopwatch for the reasoning process
  useEffect(() => {
    if (isThinking) {
      if (!timerRef.current) {
        const startTime = Date.now();
        timerRef.current = setInterval(() => {
          setElapsedTime(parseFloat(((Date.now() - startTime) / 1000).toFixed(1)));
        }, 100);
      }
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, [isThinking]);

  // Auto expand the thought block if it starts thinking
  useEffect(() => {
    if (isThinking) {
      setIsExpanded(true);
    }
  }, [isThinking]);

  return (
    <div className="flex flex-col mb-8 animate-slide-up w-full">
      {/* Top indicator: Logo avatar + Name + Status */}
      <div className="flex items-center gap-2 mb-3 select-none">
        <div className="w-5.5 h-5.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center shrink-0">
          <svg className="w-3.5 h-3.5 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M13 10V3L4 14h7v7l9-11h-7z" />
          </svg>
        </div>
        <span className="text-[10px] font-bold text-slate-400 tracking-wider font-mono">VastTrace COGNITION</span>
        {isThinking && (
          <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-[9px] text-emerald-400 font-mono tracking-wide">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            REASONING
          </span>
        )}
      </div>

      {/* Real-time Web Search Progress Indicator */}
      {statusMessage && isStreaming && (
        <div className="flex items-center gap-3 py-3 px-4 rounded-2xl bg-slate-950/20 border border-white/[0.02] shadow-sm select-none animate-slide-up w-full max-w-md mb-5">
          <div className="relative w-5 h-5 flex items-center justify-center shrink-0">
            <span className="absolute inset-0 rounded-full border border-emerald-500/30 animate-ping" />
            <svg className="w-3.5 h-3.5 text-emerald-400 animate-spin" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M4 4v5h.582m15.356 2A8.001 8.001 0 1121.21 8H18" />
            </svg>
          </div>
          <div className="flex-1 min-w-0">
            <span className="block text-[9px] font-bold text-slate-500 tracking-wider font-mono uppercase">WEB ACCESS</span>
            <span className="block text-xs text-slate-300 truncate mt-0.5 font-sans font-medium">
              {statusMessage}
            </span>
          </div>
        </div>
      )}

      {/* Accordion dropdown for Thought Process */}
      {hasThinkBlock && (
        <div className="mb-5 bg-slate-950/40 border border-white/[0.04] rounded-2xl overflow-hidden shadow-2xl backdrop-blur-sm">
          <div className="flex items-center justify-between px-4 py-2.5 bg-slate-950/60 border-b border-white/[0.04] text-slate-400 font-mono text-[11px] select-none">
            <div className="flex items-center gap-2">
              <span className="flex gap-1.5">
                <span className="w-2 h-2 rounded-full bg-red-500/30" />
                <span className="w-2 h-2 rounded-full bg-yellow-500/30" />
                <span className="w-2 h-2 rounded-full bg-green-500/30" />
              </span>
              <span className="text-slate-500">|</span>
              <span className="flex items-center gap-2">
                <svg className={`w-3.5 h-3.5 text-emerald-400 ${isThinking ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                <span className="text-slate-300 font-bold uppercase tracking-wider">COGNITION TRACE</span>
              </span>
            </div>
            <div className="flex items-center gap-3">
              {elapsedTime > 0 && (
                <span className="text-emerald-400 font-bold tabular-nums">
                  {elapsedTime.toFixed(1)}s
                </span>
              )}
              <button
                onClick={() => setIsExpanded(!isExpanded)}
                className="hover:text-white text-slate-500 transition-colors p-0.5 hover:bg-white/5 rounded cursor-pointer"
                title={isExpanded ? "Collapse trace" : "Expand trace"}
              >
                <svg className={`w-4 h-4 transition-transform duration-300 ${isExpanded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
                </svg>
              </button>
            </div>
          </div>
          {isExpanded && (
            <div className="px-5 py-4 bg-slate-950/20 border-l border-emerald-500/30 text-slate-400 font-mono text-[11px] leading-relaxed whitespace-pre-wrap max-h-56 overflow-y-auto">
              {thinking}
              {isThinking && (
                <span className="inline-block w-1.5 h-3.5 ml-1 bg-emerald-400 animate-pulse align-middle" />
              )}
            </div>
          )}
        </div>
      )}

      {/* Sources horizontal deck */}
      {sources.length > 0 && (
        <div className="mb-6 flex flex-col gap-2.5">
          <div className="flex items-center gap-2 text-slate-400 select-none">
            <svg className="w-4 h-4 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
            </svg>
            <span className="text-[10px] font-bold tracking-wider font-mono uppercase text-slate-400">Sources ({sources.length})</span>
          </div>
          <div className="flex gap-2.5 overflow-x-auto pb-2.5 custom-scrollbar">
            {sources.map((source, i) => (
              <a
                key={i}
                href={source.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 p-3 rounded-2xl glass-panel glass-panel-hover shrink-0 w-52 sm:w-60 group cursor-pointer shadow-md animate-slide-up relative"
                style={{ animationDelay: `${i * 60}ms` }}
              >
                {/* Index badge */}
                <span className="absolute top-2.5 right-3 text-[9px] font-mono font-bold text-slate-600 group-hover:text-emerald-500/50 transition-colors">
                  0{i + 1}
                </span>

                <img
                  src={`https://www.google.com/s2/favicons?domain=${new URL(source.url).hostname}&sz=64`}
                  alt=""
                  className="w-5 h-5 rounded-md object-contain shrink-0 bg-slate-955 border border-white/5 p-0.5"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='currentColor'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9'/%3E%3C/svg%3E";
                  }}
                />
                <div className="flex-1 min-w-0 pr-4">
                  <span className="block font-bold text-[12px] text-slate-200 group-hover:text-emerald-400 transition-colors truncate text-left">
                    {source.title}
                  </span>
                  <span className="block text-[10px] text-slate-500 group-hover:text-slate-400 transition-colors truncate text-left mt-0.5 font-mono">
                    {getDomainName(source.url)}
                  </span>
                </div>
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Main answer text output */}
      <div className="text-slate-300 leading-relaxed font-sans pr-1 sm:pr-4">
        {answer ? (
          renderFormattedContent(answer, sources)
        ) : (
          isStreaming && !thinking && !statusMessage && (
            <div className="space-y-4 py-2 select-none animate-scan">
              {/* Skeleton status indicator */}
              <div className="flex items-center gap-2 text-xs font-mono text-emerald-400/80">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                <span>SYNTHESIZING REAL-TIME SEARCH INDEX...</span>
              </div>

              {/* Skeleton text lines */}
              <div className="space-y-2.5">
                <div className="h-3.5 bg-slate-950/50 rounded-lg w-[94%] border border-white/[0.02]" />
                <div className="h-3.5 bg-slate-950/50 rounded-lg w-[88%] border border-white/[0.02]" />
                <div className="h-3.5 bg-slate-950/50 rounded-lg w-[55%] border border-white/[0.02]" />
              </div>
            </div>
          )
        )}
      </div>
    </div>
  );
}

export default function Chat() {
  const [input, setInput] = useState("");

  const { messages, sendMessage, status, setMessages, error } = useChat({
    transport,
  });

  const isLoading = status === 'submitted' || status === 'streaming';

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Auto scroll to bottom
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isLoading]);

  // Handle auto-resizing of search input textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 180)}px`;
    }
  }, [input]);

  const handleFormSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!input.trim() || isLoading) return;
    sendMessage({ text: input });
    setInput("");
  };

  const handleSuggestionClick = (promptText: string) => {
    sendMessage({ text: promptText });
  };

  const handleClearChat = () => {
    setMessages([]);
    setInput("");
  };

  return (
    <div className="min-h-screen flex flex-col bg-background relative cyber-grid text-foreground">
      {/* Skip to main content link for accessibility */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50 focus:px-4 focus:py-2 focus:bg-emerald-500 focus:text-background focus:font-bold focus:rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-400 select-none transition-all"
      >
        Skip to Content
      </a>

      {/* Subtle Noise Filter Overlay */}
      <div className="noise-overlay" />

      {/* Top Layered Radial Accent */}
      <div className="absolute top-0 left-0 right-0 h-[450px] radial-glow" />

      {/* Navigation Header */}
      <header className="sticky top-0 z-40 bg-background/50 backdrop-blur-xl border-b border-white/[0.04] px-6 py-3.5 flex items-center justify-between">
        <div className="flex items-center gap-2 select-none group">
          <div className="w-7 h-7 rounded-lg bg-emerald-500 flex items-center justify-center shadow-lg shadow-emerald-500/20 transition-transform group-hover:rotate-12 duration-300">
            <svg className="w-4 h-4 text-background" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
          </div>
          <span className="font-display font-black text-xl text-white tracking-tight">
            VastTrace<span className="text-emerald-400">.</span>
          </span>
        </div>

        <div className="flex items-center gap-3">
          {messages.length > 0 && (
            <button
              onClick={handleClearChat}
              className="px-3 py-1.5 rounded-xl border border-white/[0.05] hover:border-emerald-500/30 bg-slate-950/40 hover:bg-slate-950/80 text-xs font-semibold text-slate-300 hover:text-white transition-all flex items-center gap-1.5 active:scale-95 duration-200"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              New Search
            </button>
          )}

          <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/5 border border-emerald-500/10 text-[9px] font-bold text-emerald-400 font-mono tracking-wider select-none">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <span>LIVE WEB SEARCH</span>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main id="main-content" className="flex-1 max-w-3xl w-full mx-auto flex flex-col justify-center px-4 relative z-10 pb-32">
        {messages.length === 0 ? (
          /* LANDING/INITIAL STATE */
          <div className="py-16 flex flex-col items-center justify-center animate-slide-up text-center">
            {/* Main branding heading */}
            <h1 className="font-display font-extrabold text-4xl sm:text-5xl md:text-6xl text-white tracking-tight leading-[1.05] text-balance mb-4">
              Search augmented with <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 via-teal-300 to-emerald-400 bg-[length:200%_auto] animate-[pulse_6s_ease_infinite] drop-shadow-sm">deep reasoning</span>
            </h1>
            <p className="text-slate-400 text-sm sm:text-[15px] max-w-xl mb-10 leading-relaxed font-normal">
              VastTrace queries search networks in real-time, extracts core facts, and runs multi-step cognition to structure exact answers.
            </p>

            {/* Input Form Panel */}
            <form
              onSubmit={handleFormSubmit}
              className="w-full max-w-2xl bg-slate-950/40 border border-white/[0.05] backdrop-blur-xl rounded-2xl p-3.5 shadow-2xl glow-focus transition-all duration-300 relative"
            >
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (input.trim() && !isLoading) {
                      handleFormSubmit();
                    }
                  }
                }}
                placeholder="Analyze SpaceX's flight progress or search the web..."
                className="w-full bg-transparent border-0 ring-0 focus:ring-0 outline-none text-slate-100 placeholder-slate-500 px-2.5 pt-2 pb-3.5 text-[15px] leading-relaxed resize-none min-h-[56px] font-sans"
                rows={1}
              />

              <div className="flex items-center justify-between border-t border-white/[0.04] pt-3 px-1.5">
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/5 border border-emerald-500/10 text-[10px] text-emerald-400/90 font-mono font-bold select-none">
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                    </svg>
                    <span>COGNITION ENGINE ACTIVE</span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={!input.trim() || isLoading}
                  className="w-9 h-9 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 disabled:opacity-20 disabled:pointer-events-none flex items-center justify-center transition-all cursor-pointer shadow-lg shadow-emerald-500/10 hover:shadow-emerald-500/20 active:scale-95 duration-200 shrink-0"
                >
                  <svg className="w-4 h-4 text-background stroke-[2.5]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                  </svg>
                </button>
              </div>
            </form>

            {/* Suggestions cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-2xl w-full mt-10">
              {SUGGESTIONS.map((item, index) => (
                <button
                  key={index}
                  onClick={() => handleSuggestionClick(item.prompt)}
                  className="p-4 text-left rounded-2xl glass-panel glass-panel-hover flex gap-3.5 items-start group relative overflow-hidden"
                >
                  <span className="text-[11px] font-mono text-emerald-500/50 group-hover:text-emerald-400 transition-colors mt-0.5 tabular-nums select-none">
                    0{index + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-slate-200 group-hover:text-white text-sm mb-1 transition-colors">
                      {item.title}
                    </h3>
                    <p className="text-[12px] text-slate-400 group-hover:text-slate-300 transition-colors leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                  <svg className="w-3.5 h-3.5 text-slate-600 group-hover:text-emerald-400 group-hover:translate-x-0.5 transition-all self-center shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              ))}
            </div>
          </div>
        ) : (
          /* CONVERSATION FEED */
          <div className="py-8 flex-1 flex flex-col justify-start">
            <div className="space-y-8">
              {messages.map((message, index) => {
                const isUser = message.role === 'user';

                if (isUser) {
                  return (
                    <div key={message.id} className="flex justify-end animate-slide-up">
                      <div className="max-w-[85%] sm:max-w-2xl bg-slate-950/40 border border-white/[0.04] rounded-2xl rounded-tr-sm px-5 py-4 shadow-xl backdrop-blur-sm">
                        <span className="block text-[9px] font-mono text-slate-500 tracking-wider mb-2 uppercase select-none">USER INQUIRY</span>
                        <p className="text-slate-250 text-[15px] whitespace-pre-wrap leading-relaxed font-sans font-normal">
                          {getMessageText(message)}
                        </p>
                      </div>
                    </div>
                  );
                }

                // Assistant Response Bubble
                return (
                  <AssistantMessage
                    key={message.id}
                    content={getMessageRawText(message)}
                    isStreaming={isLoading && index === messages.length - 1}
                  />
                );
              })}

              {error && (
                <div className="p-4 rounded-2xl bg-red-950/20 border border-red-500/20 shadow-2xl backdrop-blur-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 select-none animate-slide-up">
                  <div className="flex gap-3 items-start sm:items-center">
                    <div className="w-8 h-8 rounded-lg bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-400 shrink-0">
                      <svg className="w-4.5 h-4.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                      </svg>
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-100">Cognition Engine Disconnected</h4>
                      <p className="text-[12px] text-slate-400 mt-0.5 leading-relaxed">
                        The query stream failed to connect. Please check if the backend service is running on port 8000.
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      const userMessages = messages.filter(m => m.role === 'user');
                      if (userMessages.length > 0) {
                        const lastText = getMessageText(userMessages[userMessages.length - 1]);
                        if (lastText) {
                          sendMessage({ text: lastText });
                        }
                      }
                    }}
                    type="button"
                    className="px-4 py-2 text-xs font-bold bg-red-500/15 hover:bg-red-500/25 active:scale-95 duration-200 text-red-400 border border-red-500/20 hover:border-red-500/30 rounded-xl transition-all cursor-pointer select-none shrink-0"
                  >
                    Retry Connection
                  </button>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="w-full max-w-3xl mx-auto px-6 py-6 border-t border-white/[0.04] flex flex-col sm:flex-row items-center justify-between gap-3 text-slate-500 font-mono text-[10px] relative z-10 select-none">
        <div className="flex items-center gap-1.5">
          <span>&copy; 2026 VastTrace COGNITION INC.</span>
        </div>
        <div className="flex items-center gap-4">
          <a href="#" className="hover:text-emerald-400 transition-colors">Privacy Policy</a>
          <span>&middot;</span>
          <a href="#" className="hover:text-emerald-400 transition-colors">Terms of Service</a>
          <span>&middot;</span>
          <a href="#" className="hover:text-emerald-400 transition-colors">API Documentation</a>
          <span>&middot;</span>
          <a href="#" className="hover:text-emerald-400 transition-colors">System Status</a>
        </div>
      </footer>

      {/* STICKY BOTTOM INPUT DOCK (Shown in conversation mode) */}
      {messages.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 bg-gradient-to-t from-background via-background/95 to-transparent pt-16 pb-8 px-4 z-30">
          <div className="max-w-3xl w-full mx-auto">
            <form
              onSubmit={handleFormSubmit}
              className="bg-slate-950/60 border border-white/[0.04] backdrop-blur-xl rounded-2xl p-2.5 shadow-2xl glow-focus flex items-end gap-2.5 relative"
            >
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (input.trim() && !isLoading) {
                      handleFormSubmit();
                    }
                  }
                }}
                placeholder="Ask follow-up questions..."
                className="flex-1 bg-transparent border-0 ring-0 focus:ring-0 outline-none text-slate-200 placeholder-slate-500 px-3 py-2 text-[15px] leading-relaxed resize-none h-[42px] min-h-[42px] max-h-[140px] font-sans"
                rows={1}
              />
              <button
                type="submit"
                disabled={!input.trim() || isLoading}
                className="w-9 h-9 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 disabled:opacity-20 disabled:pointer-events-none flex items-center justify-center transition-all cursor-pointer shadow-lg shadow-emerald-500/10 shrink-0 duration-200 active:scale-95"
              >
                <svg className="w-4 h-4 text-background stroke-[2.5]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                </svg>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}