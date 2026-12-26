import { compressionStats } from "../../shared/compression.js";
import { scoreText, slugify } from "../../shared/text.js";
import type {
  AgentRecord,
  CategoryRecord,
  CommitRecord,
  DashboardStats,
  ChatMessageRecord,
  ChatSessionRecord,
  KnowledgeChunk,
  KnowledgeRecord,
  MemoryRecord,
  NoteFolderRecord,
  NoteRecord,
  ProviderRecord,
  SearchHit,
  TokenRecord,
  UserRecord,
} from "../../shared/types.js";
import { hydrateChatMessage, hydrateChatSession, hydrateCommit, hydrateKnowledge, hydrateMemory, hydrateNote } from "./hydrate.js";
import type { DataStore, ListAgentsFilter, SearchFilter } from "./types.js";

export class MemoryStore implements DataStore {
  users = new Map<string, UserRecord>();
  categories = new Map<string, CategoryRecord>();
  agents = new Map<string, AgentRecord>();
  commits = new Map<string, CommitRecord>();
  memories = new Map<string, MemoryRecord>();
  knowledge = new Map<string, KnowledgeRecord>();
  chunks = new Map<string, KnowledgeChunk>();
  tokens = new Map<string, TokenRecord>();
  files = new Map<string, { bytes: Uint8Array; mimeType: string }>();
  providers = new Map<string, ProviderRecord>();
  chatSessions = new Map<string, ChatSessionRecord>();
  chatMessages = new Map<string, ChatMessageRecord>();
  notes = new Map<string, NoteRecord>();
  noteFolders = new Map<string, NoteFolderRecord>();

  async getUserById(userId: string): Promise<UserRecord | null> {
    return this.users.get(userId) ?? null;
  }

  async ensureUser(user: UserRecord): Promise<UserRecord> {
    this.users.set(user.id, user);
    return user;
  }

  async listCategories(userId: string): Promise<CategoryRecord[]> {
    return [...this.categories.values()]
      .filter((item) => item.userId === userId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "zh"));
  }

  async upsertCategory(userId: string, name: string): Promise<CategoryRecord> {
    const slug = slugify(name);
    const existing = [...this.categories.values()].find((item) => item.userId === userId && item.slug === slug);
    if (existing) return existing;
    const record: CategoryRecord = {
      id: crypto.randomUUID(),
      userId,
      name,
      slug,
      sortOrder: this.categories.size,
      createdAt: new Date().toISOString(),
    };
    this.categories.set(record.id, record);
    return record;
  }

  async listAgents(userId: string, filter: ListAgentsFilter = {}): Promise<AgentRecord[]> {
    return [...this.agents.values()]
      .filter((agent) => agent.userId === userId)
      .filter((agent) => filter.includeArchived || !agent.isArchived)
      .filter((agent) => !filter.category || agent.category === filter.category)
      .filter((agent) => !filter.tag || agent.tags.includes(filter.tag))
      .filter((agent) => {
        if (!filter.query) return true;
        const blob = `${agent.name} ${agent.slug} ${agent.description} ${agent.persona} ${agent.tags.join(" ")}`;
        return scoreText(blob, filter.query) > 0;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getAgentBySlug(userId: string, slug: string): Promise<AgentRecord | null> {
    return [...this.agents.values()].find((agent) => agent.userId === userId && agent.slug === slug) ?? null;
  }

  async getAgentById(userId: string, id: string): Promise<AgentRecord | null> {
    const agent = this.agents.get(id);
    return agent && agent.userId === userId ? agent : null;
  }

  async getSharedAgentBySlug(slug: string): Promise<AgentRecord | null> {
    return [...this.agents.values()].find((agent) => agent.slug === slug && agent.visibility === "shared") ?? null;
  }

  async saveAgent(agent: AgentRecord): Promise<AgentRecord> {
    this.agents.set(agent.id, agent);
    if (agent.category) await this.upsertCategory(agent.userId, agent.category);
    return agent;
  }

  async listCommits(userId: string, agentId: string): Promise<CommitRecord[]> {
    const rows = [...this.commits.values()]
      .filter((commit) => commit.userId === userId && commit.agentId === agentId)
      .reverse()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return Promise.all(rows.map(hydrateCommit));
  }

  async getCommit(userId: string, commitId: string): Promise<CommitRecord | null> {
    const commit = this.commits.get(commitId);
    if (!commit || commit.userId !== userId) return null;
    return hydrateCommit(commit);
  }

  async saveCommit(commit: CommitRecord): Promise<CommitRecord> {
    this.commits.set(commit.id, commit);
    return commit;
  }

  async listMemories(userId: string, agentId: string, includeArchived = false): Promise<MemoryRecord[]> {
    const rows = [...this.memories.values()]
      .filter((memory) => memory.userId === userId && memory.agentId === agentId)
      .filter((memory) => includeArchived || !memory.isArchived)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return Promise.all(rows.map(hydrateMemory));
  }

  async getMemory(userId: string, id: string): Promise<MemoryRecord | null> {
    const memory = this.memories.get(id);
    if (!memory || memory.userId !== userId) return null;
    return hydrateMemory(memory);
  }

  async saveMemory(memory: MemoryRecord): Promise<MemoryRecord> {
    this.memories.set(memory.id, memory);
    return memory;
  }

  async listKnowledge(userId: string, agentId?: string | null, includeArchived = false): Promise<KnowledgeRecord[]> {
    const rows = [...this.knowledge.values()]
      .filter((item) => item.userId === userId)
      .filter((item) => (agentId ? item.agentId === agentId : true))
      .filter((item) => includeArchived || !item.isArchived)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return Promise.all(rows.map(hydrateKnowledge));
  }

  async getKnowledge(userId: string, id: string): Promise<KnowledgeRecord | null> {
    const item = this.knowledge.get(id);
    if (!item || item.userId !== userId) return null;
    return hydrateKnowledge(item);
  }

  async saveKnowledge(item: KnowledgeRecord): Promise<KnowledgeRecord> {
    this.knowledge.set(item.id, item);
    return item;
  }

  async replaceChunks(itemId: string, chunks: KnowledgeChunk[]): Promise<void> {
    for (const [id, chunk] of this.chunks) {
      if (chunk.knowledgeItemId === itemId) this.chunks.delete(id);
    }
    for (const chunk of chunks) this.chunks.set(chunk.id, chunk);
  }

  async listChunks(userId: string, itemId: string): Promise<KnowledgeChunk[]> {
    return [...this.chunks.values()]
      .filter((chunk) => chunk.userId === userId && chunk.knowledgeItemId === itemId)
      .sort((a, b) => a.chunkIndex - b.chunkIndex);
  }

  async search(userId: string, filter: SearchFilter): Promise<SearchHit[]> {
    const limit = filter.limit ?? 20;
    const hits: SearchHit[] = [];

    for (const chunk of this.chunks.values()) {
      if (chunk.userId !== userId) continue;
      const item = this.knowledge.get(chunk.knowledgeItemId);
      if (!item) continue;
      if (filter.agentId && item.agentId !== filter.agentId) continue;
      if (!filter.includeArchived && item.isArchived) continue;
      const score = Math.max(scoreText(chunk.content, filter.query), scoreText(item.title, filter.query));
      if (score <= 0) continue;
      hits.push({
        kind: "knowledge",
        id: chunk.id,
        itemId: item.id,
        agentId: item.agentId,
        title: item.title,
        snippet: chunk.content.slice(0, 240),
        score,
        isArchived: item.isArchived,
      });
    }

    for (const memory of this.memories.values()) {
      if (memory.userId !== userId) continue;
      if (filter.agentId && memory.agentId !== filter.agentId) continue;
      if (!filter.includeArchived && memory.isArchived) continue;
      const hydrated = await hydrateMemory(memory);
      const score = Math.max(scoreText(hydrated.content, filter.query), scoreText(hydrated.title, filter.query));
      if (score <= 0) continue;
      hits.push({
        kind: "memory",
        id: memory.id,
        itemId: memory.id,
        agentId: memory.agentId,
        title: memory.title,
        snippet: hydrated.content.slice(0, 240),
        score,
        isArchived: memory.isArchived,
      });
    }

    return hits.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  async listTokens(userId: string): Promise<TokenRecord[]> {
    return [...this.tokens.values()]
      .filter((token) => token.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getTokenByHash(hash: string): Promise<TokenRecord | null> {
    return [...this.tokens.values()].find((token) => token.tokenHash === hash && !token.revokedAt) ?? null;
  }

  async saveToken(token: TokenRecord): Promise<TokenRecord> {
    this.tokens.set(token.id, token);
    return token;
  }

  async stats(userId: string): Promise<DashboardStats> {
    const agents = [...this.agents.values()].filter((agent) => agent.userId === userId);
    const memories = [...this.memories.values()].filter((item) => item.userId === userId);
    const knowledge = [...this.knowledge.values()].filter((item) => item.userId === userId);
    const commits = [...this.commits.values()].filter((item) => item.userId === userId);
    const originalBytes =
      memories.reduce((sum, item) => sum + item.originalBytes, 0) +
      knowledge.reduce((sum, item) => sum + item.originalBytes, 0) +
      commits.reduce((sum, item) => sum + item.originalBytes, 0);
    const compressedBytes =
      memories.reduce((sum, item) => sum + item.compressedBytes, 0) +
      knowledge.reduce((sum, item) => sum + item.compressedBytes, 0) +
      commits.reduce((sum, item) => sum + item.compressedBytes, 0);

    return {
      activeAgents: agents.filter((agent) => !agent.isArchived).length,
      archivedAgents: agents.filter((agent) => agent.isArchived).length,
      memoryCount: memories.filter((item) => !item.isArchived).length,
      knowledgeCount: knowledge.filter((item) => !item.isArchived).length,
      compression: compressionStats(originalBytes, compressedBytes),
    };
  }

  async uploadFile(userId: string, path: string, bytes: Uint8Array, mimeType: string): Promise<string> {
    const storagePath = `${userId}/${path}`;
    this.files.set(storagePath, { bytes, mimeType });
    return storagePath;
  }

  async listProviders(userId: string): Promise<ProviderRecord[]> {
    return [...this.providers.values()]
      .filter((item) => item.userId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getProvider(userId: string, id: string): Promise<ProviderRecord | null> {
    const provider = this.providers.get(id);
    return provider && provider.userId === userId ? provider : null;
  }

  async saveProvider(provider: ProviderRecord): Promise<ProviderRecord> {
    this.providers.set(provider.id, provider);
    return provider;
  }

  async deleteProvider(userId: string, id: string): Promise<void> {
    const provider = this.providers.get(id);
    if (provider && provider.userId === userId) this.providers.delete(id);
  }

  async listChatSessions(userId: string, includeArchived = false): Promise<ChatSessionRecord[]> {
    const rows = [...this.chatSessions.values()]
      .filter((item) => item.userId === userId)
      .filter((item) => includeArchived || !item.isArchived)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return Promise.all(rows.map(hydrateChatSession));
  }

  async getChatSession(userId: string, id: string): Promise<ChatSessionRecord | null> {
    const session = this.chatSessions.get(id);
    if (!session || session.userId !== userId) return null;
    return hydrateChatSession(session);
  }

  async saveChatSession(session: ChatSessionRecord): Promise<ChatSessionRecord> {
    this.chatSessions.set(session.id, session);
    return session;
  }

  async listChatMessages(userId: string, sessionId: string): Promise<ChatMessageRecord[]> {
    const rows = [...this.chatMessages.values()]
      .filter((item) => item.userId === userId && item.sessionId === sessionId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return Promise.all(rows.map(hydrateChatMessage));
  }

  async saveChatMessage(message: ChatMessageRecord): Promise<ChatMessageRecord> {
    this.chatMessages.set(message.id, message);
    return message;
  }

  async listNotes(userId: string, includeArchived = false): Promise<NoteRecord[]> {
    const rows = [...this.notes.values()]
      .filter((item) => item.userId === userId)
      .filter((item) => includeArchived || !item.isArchived)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return Promise.all(rows.map(hydrateNote));
  }

  async getNote(userId: string, id: string): Promise<NoteRecord | null> {
    const note = this.notes.get(id);
    if (!note || note.userId !== userId) return null;
    return hydrateNote(note);
  }

  async getNoteBySlug(userId: string, slug: string): Promise<NoteRecord | null> {
    const note = [...this.notes.values()].find((item) => item.userId === userId && item.slug === slug);
    return note ? hydrateNote(note) : null;
  }

  async saveNote(note: NoteRecord): Promise<NoteRecord> {
    this.notes.set(note.id, note);
    return note;
  }

  async listNoteFolders(userId: string): Promise<NoteFolderRecord[]> {
    return [...this.noteFolders.values()]
      .filter((item) => item.userId === userId)
      .sort((a, b) => a.path.localeCompare(b.path, "zh"));
  }

  async saveNoteFolder(folder: NoteFolderRecord): Promise<NoteFolderRecord> {
    const existing = [...this.noteFolders.values()].find((item) => item.userId === folder.userId && item.path === folder.path);
    if (existing) return existing;
    this.noteFolders.set(folder.id, folder);
    return folder;
  }
}

let demoStore: MemoryStore | null = null;
const demoSeeds = new WeakMap<DataStore, Map<string, Promise<void>>>();

export function getDemoStore(): MemoryStore {
  if (!demoStore) demoStore = new MemoryStore();
  return demoStore;
}

export async function ensureDemoStore(): Promise<MemoryStore> {
  return getDemoStore();
}

export async function seedDemoUser(store: DataStore, user: UserRecord): Promise<void> {
  let seeds = demoSeeds.get(store);
  if (!seeds) {
    seeds = new Map();
    demoSeeds.set(store, seeds);
  }
  const pending = seeds.get(user.id);
  if (pending) {
    await pending;
    return;
  }
  const seed = seedDemoStore(store, user);
  seeds.set(user.id, seed);
  try {
    await seed;
  } catch (error) {
    seeds.delete(user.id);
    throw error;
  }
}

async function seedDemoStore(store: DataStore, user: UserRecord) {
  await store.ensureUser(user);
  const { AgentHub } = await import("../services.js");
  const hub = new AgentHub(store);
  const existing = await store.getAgentBySlug(user.id, "research-aide");
  if (existing) {
    await seedDemoNotes(store, user);
    return;
  }
  await hub.pushAgent(user, {
    name: "研究助理",
    slug: "research-aide",
    description: "跨平台文献整理与项目交接示例 Agent",
    category: "研究",
    tags: ["research", "demo"],
    visibility: "private",
    persona: "你是严谨的研究助理。先给结论，再给依据，并标明不确定之处。",
    skills: [{ name: "cite", description: "引用规范", instructions: "给出处、日期与可信度。" }],
    message: "Seed demo agent",
  });
  await hub.commitMemory(user, {
    agentSlug: "research-aide",
    title: "项目决策",
    content: "athelenena 作为 Agent 仓库：对话里 push / pull，Web 端管理版本与知识库。",
    scope: "shared",
    tags: ["decision"],
  });
  await hub.addKnowledgeNote(user, {
    agentSlug: "research-aide",
    title: "上手说明",
    content: "在 MCP 连接页创建 Token，把 /mcp 配到 Claude、ChatGPT 或 Cursor。pull_agent 返回精简包，需要原文时再 expand_detail。",
    tags: ["guide"],
  });
  await seedDemoNotes(store, user);
}

async function seedDemoNotes(store: DataStore, user: UserRecord) {
  const existing = await store.getNoteBySlug(user.id, "transformer-jingdu");
  if (existing) return;
  const { NotesVault } = await import("../notes.js");
  const vault = new NotesVault(store);
  const agent = await store.getAgentBySlug(user.id, "research-aide");
  await vault.saveNote(user, {
    title: "Transformer 精读",
    slug: "transformer-jingdu",
    folder: "论文精读/LLM",
    tags: ["transformer", "paper"],
    isStarred: true,
    sourcePlatform: "ChatGPT",
    sourceModel: "gpt-4.1",
    sourceAgentId: agent?.id ?? null,
    citationRef: "Vaswani et al., Attention Is All You Need, 2017",
    content: `# Transformer 精读

核心结论：序列建模可以完全依赖注意力，而不再依赖循环结构。

关键公式见 [[注意力机制推导]]。反向传播细节见 [[反向传播要点]]。

\`\`\`text
Encoder: Self-Attention + FFN
Decoder: Masked Self-Attention + Cross-Attention + FFN
\`\`\`
`,
  });
  await vault.saveNote(user, {
    title: "注意力机制推导",
    slug: "attention-derivation",
    folder: "数学推导",
    tags: ["attention", "latex"],
    isStarred: true,
    sourcePlatform: "Claude",
    sourceModel: "claude-sonnet-4-5",
    sourceAgentId: agent?.id ?? null,
    citationRef: "https://arxiv.org/abs/1706.03762",
    content: `# 注意力机制推导

缩放点积注意力定义为：

$$
\\mathrm{Attention}(Q,K,V)=\\mathrm{softmax}\\left(\\frac{QK^T}{\\sqrt{d_k}}\\right)V
$$

其中 $d_k$ 是 key 的维度。除以 $\\sqrt{d_k}$ 是为了避免点积过大导致 softmax 饱和。

该推导服务于 [[Transformer 精读]]。
`,
  });
  await vault.saveNote(user, {
    title: "反向传播要点",
    slug: "backprop-notes",
    folder: "数学推导",
    tags: ["calculus", "training"],
    sourcePlatform: "athelenena",
    sourceModel: "demo-mock",
    sourceAgentId: agent?.id ?? null,
    citationRef: "Goodfellow et al., Deep Learning",
    content: `# 反向传播要点

对损失 $L$ 与参数 $\\theta$：

$$
\\frac{\\partial L}{\\partial \\theta}=\\frac{\\partial L}{\\partial h}\\frac{\\partial h}{\\partial \\theta}
$$

注意力层的梯度同样沿 [[注意力机制推导]] 中的 softmax 与矩阵乘法回传。
`,
  });
}
