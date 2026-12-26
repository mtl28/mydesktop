import type { EnvBindings } from "../shared/types.js";

export async function embedText(env: EnvBindings, text: string): Promise<number[] | null> {
  if (!env.OPENAI_API_KEY) return null;
  const model = env.EMBEDDING_MODEL || "text-embedding-3-small";
  const response = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model, input: text.slice(0, 8000) }),
  });
  if (!response.ok) return null;
  const json = (await response.json()) as { data?: { embedding?: number[] }[] };
  return json.data?.[0]?.embedding ?? null;
}
