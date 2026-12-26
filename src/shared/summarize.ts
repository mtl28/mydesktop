import type { AgentRecord, KnowledgeRecord, MemoryRecord } from "./types.js";
import { previewText } from "./text.js";

export function buildHandoffSummary(options: {
  agent: AgentRecord;
  memories: MemoryRecord[];
  knowledge: KnowledgeRecord[];
}): string {
  const { agent, memories, knowledge } = options;
  const activeMemories = memories.filter((item) => !item.isArchived);
  const activeKnowledge = knowledge.filter((item) => !item.isArchived);
  const shared = activeMemories.filter((item) => item.scope === "shared");
  const privateItems = activeMemories.filter((item) => item.scope === "private");

  const lines = [
    `Agent「${agent.name}」当前交接摘要`,
    agent.description ? `简介：${agent.description}` : "",
    `分类：${agent.category || "未分类"}；标签：${agent.tags.join(", ") || "无"}`,
    `Persona 要点：${previewText(agent.persona, 220) || "（空）"}`,
    `技能数：${agent.skills.length}；共享记忆 ${shared.length} 条；私有记忆 ${privateItems.length} 条；知识条目 ${activeKnowledge.length} 条`,
  ].filter(Boolean);

  if (shared.length) {
    lines.push("共享记忆：");
    for (const memory of shared.slice(0, 8)) {
      lines.push(`- ${memory.title}：${previewText(memory.content, 120)}`);
    }
  }

  if (privateItems.length) {
    lines.push("私有记忆（仅本人可见）：");
    for (const memory of privateItems.slice(0, 5)) {
      lines.push(`- ${memory.title}：${previewText(memory.content, 100)}`);
    }
  }

  if (activeKnowledge.length) {
    lines.push("知识库：");
    for (const item of activeKnowledge.slice(0, 8)) {
      lines.push(`- ${item.title}（${item.sourceType}）：${previewText(item.content, 100)}`);
    }
  }

  return lines.join("\n");
}

export function buildCategoryDigest(options: {
  category: string;
  agents: AgentRecord[];
}): string {
  const { category, agents } = options;
  const active = agents.filter((agent) => !agent.isArchived);
  const lines = [
    `分类「${category || "全部"}」汇总`,
    `活跃 Agent 数量：${active.length}`,
  ];
  for (const agent of active) {
    lines.push("");
    lines.push(`## ${agent.name} (${agent.slug})`);
    lines.push(agent.handoffSummary || previewText(agent.description || agent.persona, 180) || "暂无摘要");
  }
  if (!active.length) lines.push("该分类下暂无活跃 Agent。");
  return lines.join("\n");
}
