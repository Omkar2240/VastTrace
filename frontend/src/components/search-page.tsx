'use client';

import { useChat } from '@ai-sdk/react';
import { TextStreamChatTransport } from 'ai';
import { useState } from 'react';

// Helper to extract text from a UIMessage
function getMessageText(message?: any): string {
  if (!message) return "";
  if (!message.parts) return "";
  let text = "";
  let reasoning = "";
  for (const part of message.parts) {
    if (part.type === 'text') {
      text += part.text;
    } else if (part.type === 'reasoning') {
      reasoning += part.text;
    }
  }
  if (reasoning) {
    return `<think>${reasoning}</think>${text}`;
  }
  return text;
}

export default function SearchPage() {
  const [input, setInput] = useState('');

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

  const { messages, sendMessage, status } = useChat({
    transport,
  });

  const isLoading = status === 'submitted' || status === 'streaming';

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;
    sendMessage({ text: input });
    setInput('');
  };

  return (
    <div className="max-w-2xl mx-auto p-4 py-10">
      <h1 className="text-2xl font-bold mb-4">⚡ Fast Search</h1>
      
      {/* Search Input */}
      <form onSubmit={handleFormSubmit} className="mb-8 flex gap-2">
        <input
          className="flex-1 p-2 border rounded shadow-sm text-black"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask anything..."
        />
        <button 
          type="submit" 
          disabled={isLoading}
          className="bg-blue-600 text-white px-4 py-2 rounded disabled:opacity-50"
        >
          Search
        </button>
      </form>

      {/* Results Feed */}
      <div className="space-y-4">
        {messages.map(m => (
          <div key={m.id} className={`p-4 rounded-lg ${
            m.role === 'user' ? 'bg-gray-100' : 'bg-white border'
          }`}>
            <strong className="block text-sm text-gray-500 mb-1">
              {m.role === 'user' ? 'You' : 'AI Mode'}
            </strong>
            <p className="whitespace-pre-wrap">{getMessageText(m)}</p>
          </div>
        ))}
        
        {/* Loading Indicator */}
        {isLoading && messages[messages.length - 1]?.role === 'user' && (
          <div className="animate-pulse text-gray-400 text-sm">
            Searching live web data...
          </div>
        )}
      </div>
    </div>
  );
}
