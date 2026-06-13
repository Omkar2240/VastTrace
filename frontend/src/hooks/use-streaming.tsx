import { useState } from "react";

export function useStreamingChat() {
  const [response, setResponse] = useState("");
  const [loading, setLoading] = useState(false);

  const sendMessage = async (query: string) => {
    setLoading(true);
    setResponse("");

    const res = await fetch(
      "http://localhost:8000/api/chat",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          query,
        }),
      }
    );

    if (!res.body) {
      throw new Error("No stream received");
    }

    const reader = res.body.getReader();

    const decoder = new TextDecoder();

    while (true) {
      const { done, value } =
        await reader.read();

      if (done) break;

      const chunk = decoder.decode(value, {
        stream: true,
      });

      setResponse((prev) => prev + chunk);
    }

    setLoading(false);
  };

  return {
    response,
    loading,
    sendMessage,
  };
}