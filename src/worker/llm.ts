import { apiStyleFromPreset, DEMO_MODEL_ID } from "../shared/providers";
import type { ChatRole, ProviderPreset } from "../shared/types";
import { safeFetch } from "./safe-url";

export interface LlmMessage {
  role: ChatRole;
  content: string;
}

export interface LlmRequest {
  preset: ProviderPreset;
  baseUrl: string;
  apiKey: string;
  modelId: string;
  messages: LlmMessage[];
  stream?: boolean;
}

export async function completeChat(request: LlmRequest): Promise<string> {
  const style = apiStyleFromPreset(request.preset);
  if (style === "demo") return demoReply(request.messages);
  if (style === "anthropic") return completeAnthropic(request);
  if (style === "gemini") return completeGemini(request);
  return completeOpenAi(request);
}

export async function* streamChat(request: LlmRequest): AsyncGenerator<string> {
  const style = apiStyleFromPreset(request.preset);
  if (style === "demo") {
    const text = demoReply(request.messages);
    for (const chunk of chunkText(text, 18)) {
      yield chunk;
    }
    return;
  }
  if (style === "anthropic") {
    yield* streamAnthropic(request);
    return;
  }
  if (style === "gemini") {
    yield* streamGemini(request);
    return;
  }
  yield* streamOpenAi(request);
}

export function demoReply(messages: LlmMessage[]): string {
  const system = messages.find((item) => item.role === "system")?.content ?? "";
  const lastUser = [...messages].reverse().find((item) => item.role === "user")?.content ?? "";
  const agentMatch = system.match(/Agent[:：]\s*([^\n]+)/) || system.match(/agent "([^"]+)"/) || system.match(/<agent name="([^"]+)"/);
  const agentName = agentMatch?.[1]?.trim();
  const memoryHint = system.includes("相关记忆") || system.includes("handoff") || system.includes("交接") ? "我已读取当前 Agent 的精简上下文（persona、交接摘要与相关记忆/知识）。" : "当前是普通对话，没有挂载 Agent。";
  return [
    agentName ? `【Demo · ${agentName}】` : "【Demo 演示模型】",
    memoryHint,
    `你刚才说：${lastUser.slice(0, 280) || "（空消息）"}`,
    "这是内置演示回复，不消耗任何 API Key。配置真实模型后，对话工作台会改走对应提供商。",
    `模型标识：${DEMO_MODEL_ID}`,
  ].join("\n");
}

async function completeOpenAi(request: LlmRequest): Promise<string> {
  const response = await safeFetch(`${trimSlash(request.baseUrl)}/chat/completions`, {
    method: "POST",
    headers: openAiHeaders(request),
    body: JSON.stringify({
      model: request.modelId,
      messages: request.messages,
      stream: false,
    }),
  });
  const json = (await readJson(response)) as { choices?: { message?: { content?: string } }[]; error?: { message?: string } };
  if (!response.ok) throw new Error(json.error?.message || `OpenAI-compatible 请求失败 (${response.status})`);
  return json.choices?.[0]?.message?.content?.trim() || "";
}

async function* streamOpenAi(request: LlmRequest): AsyncGenerator<string> {
  const response = await safeFetch(`${trimSlash(request.baseUrl)}/chat/completions`, {
    method: "POST",
    headers: openAiHeaders(request),
    body: JSON.stringify({
      model: request.modelId,
      messages: request.messages,
      stream: true,
    }),
  });
  if (!response.ok || !response.body) {
    const text = await completeOpenAi({ ...request, stream: false });
    yield text;
    return;
  }
  for await (const payload of readSse(response.body)) {
    if (payload === "[DONE]") break;
    try {
      const json = JSON.parse(payload) as { choices?: { delta?: { content?: string } }[] };
      const delta = json.choices?.[0]?.delta?.content;
      if (delta) yield delta;
    } catch {
      // ignore malformed keep-alive chunks
    }
  }
}

async function completeAnthropic(request: LlmRequest): Promise<string> {
  const { system, messages } = splitSystem(request.messages);
  const response = await safeFetch(`${trimSlash(request.baseUrl)}/v1/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": request.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: request.modelId,
      max_tokens: 2048,
      system,
      messages,
    }),
  });
  const json = (await readJson(response)) as { content?: { text?: string }[]; error?: { message?: string } };
  if (!response.ok) throw new Error(json.error?.message || `Anthropic 请求失败 (${response.status})`);
  return (json.content ?? []).map((part) => part.text ?? "").join("").trim();
}

async function* streamAnthropic(request: LlmRequest): AsyncGenerator<string> {
  const { system, messages } = splitSystem(request.messages);
  const response = await safeFetch(`${trimSlash(request.baseUrl)}/v1/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": request.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: request.modelId,
      max_tokens: 2048,
      system,
      messages,
      stream: true,
    }),
  });
  if (!response.ok || !response.body) {
    yield await completeAnthropic(request);
    return;
  }
  for await (const payload of readSse(response.body)) {
    try {
      const json = JSON.parse(payload) as { type?: string; delta?: { text?: string } };
      if (json.type === "content_block_delta" && json.delta?.text) yield json.delta.text;
    } catch {
      // ignore
    }
  }
}

async function completeGemini(request: LlmRequest): Promise<string> {
  const url = `${trimSlash(request.baseUrl)}/models/${encodeURIComponent(request.modelId)}:generateContent?key=${encodeURIComponent(request.apiKey)}`;
  const response = await safeFetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(toGeminiBody(request.messages)),
  });
  const json = (await readJson(response)) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    error?: { message?: string };
  };
  if (!response.ok) throw new Error(json.error?.message || `Gemini 请求失败 (${response.status})`);
  return (json.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? "").join("").trim();
}

async function* streamGemini(request: LlmRequest): AsyncGenerator<string> {
  const url = `${trimSlash(request.baseUrl)}/models/${encodeURIComponent(request.modelId)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(request.apiKey)}`;
  const response = await safeFetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(toGeminiBody(request.messages)),
  });
  if (!response.ok || !response.body) {
    yield await completeGemini(request);
    return;
  }
  for await (const payload of readSse(response.body)) {
    try {
      const json = JSON.parse(payload) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const text = (json.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? "").join("");
      if (text) yield text;
    } catch {
      // ignore
    }
  }
}

function toGeminiBody(messages: LlmMessage[]) {
  const { system, messages: rest } = splitSystem(messages);
  return {
    systemInstruction: system ? { parts: [{ text: system }] } : undefined,
    contents: rest.map((item) => ({
      role: item.role === "assistant" ? "model" : "user",
      parts: [{ text: item.content }],
    })),
  };
}

function splitSystem(messages: LlmMessage[]) {
  const system = messages.filter((item) => item.role === "system").map((item) => item.content).join("\n\n");
  const rest = messages
    .filter((item) => item.role !== "system")
    .map((item) => ({ role: item.role === "assistant" ? "assistant" : "user", content: item.content }));
  return { system, messages: rest };
}

function openAiHeaders(request: LlmRequest): Record<string, string> {
  return {
    "content-type": "application/json",
    authorization: `Bearer ${request.apiKey}`,
  };
}

async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => ({}));
}

async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n");
    buffer = parts.pop() ?? "";
    for (const line of parts) {
      const trimmed = line.trim();
      if (trimmed.startsWith("data:")) yield trimmed.slice(5).trim();
    }
  }
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function chunkText(text: string, size: number): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += size) chunks.push(text.slice(i, i + size));
  return chunks;
}
