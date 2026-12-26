import { adaptInstructions } from "../shared/model-adapter.js";
import { targetModelFromPreset } from "../shared/providers.js";
import { previewText, scoreText } from "../shared/text.js";
import type {
  AgentRecord,
  ChatContextBundle,
  KnowledgeRecord,
  MemoryRecord,
  ProviderPreset,
  UserRecord,
} from "../shared/types.js";
import type { DataStore } from "./store/types.js";

export async function assembleChatContext(options: {
  store: DataStore;
  user: UserRecord;
  agent: AgentRecord | null;
  query: string;
  preset: ProviderPreset;
}): Promise<ChatContextBundle> {
  const targetModel = targetModelFromPreset(options.preset);
  if (!options.agent) {
    return {
      targetModel,
      systemPrompt: "You are a helpful assistant inside athelenena. Answer clearly and concisely.",
      agentSlug: null,
      memoryIds: [],
      knowledgeIds: [],
    };
  }

  const agent = options.agent;
  const memories = (await options.store.listMemories(options.user.id, agent.id, false)).filter(
    (item) => item.scope === "shared" || item.userId === options.user.id,
  );
  const knowledge = await options.store.listKnowledge(options.user.id, agent.id, false);
  const relevantMemories = rankRelevant(memories, options.query, 6);
  const relevantKnowledge = rankRelevant(knowledge, options.query, 6);
  const summary = agent.handoffSummary.trim() || "（尚未生成交接摘要）";

  const systemPrompt = [
    adaptInstructions({
      targetModel,
      name: agent.name,
      persona: agent.persona,
      skills: agent.skills,
      handoffSummary: summary,
    }),
    "相关记忆（已排除归档项；私有记忆仅对当前用户可见）：",
    relevantMemories.length
      ? relevantMemories.map((item) => `- [${item.scope}] ${item.title}: ${previewText(item.content, 220)}`).join("\n")
      : "（无）",
    "相关知识：",
    relevantKnowledge.length
      ? relevantKnowledge.map((item) => `- ${item.title}: ${previewText(item.content, 220)}`).join("\n")
      : "（无）",
  ].join("\n\n");

  return {
    targetModel,
    systemPrompt,
    agentSlug: agent.slug,
    memoryIds: relevantMemories.map((item) => item.id),
    knowledgeIds: relevantKnowledge.map((item) => item.id),
  };
}

function rankRelevant<T extends MemoryRecord | KnowledgeRecord>(items: T[], query: string, limit: number): T[] {
  const active = items.filter((item) => !item.isArchived);
  if (!query.trim()) return active.slice(0, limit);
  return [...active]
    .map((item) => ({ item, score: Math.max(scoreText(item.title, query), scoreText(item.content, query)) }))
    .sort((a, b) => b.score - a.score || b.item.updatedAt.localeCompare(a.item.updatedAt))
    .slice(0, limit)
    .map((entry) => entry.item);
}
