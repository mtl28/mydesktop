import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { compressionStats } from "../../shared/compression.js";
import { scoreText, slugify } from "../../shared/text.js";
import type {
  AgentRecord,
  CategoryRecord,
  CommitRecord,
  DashboardStats,
  EnvBindings,
  ChatMessageRecord,
  ChatSessionRecord,
  KnowledgeChunk,
  KnowledgeRecord,
  MemoryRecord,
  NoteFolderRecord,
  NoteRecord,
  ProviderRecord,
  SearchHit,
  Skill,
  TokenRecord,
  UserRecord,
} from "../../shared/types.js";
import { hydrateChatMessage, hydrateChatSession, hydrateCommit, hydrateKnowledge, hydrateMemory, hydrateNote } from "./hydrate.js";
import type { DataStore, ListAgentsFilter, SearchFilter } from "./types.js";

export class SupabaseStore implements DataStore {
  private client: SupabaseClient;

  constructor(env: EnvBindings) {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error("Supabase is not configured");
    }
    this.client = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  async getUserById(userId: string): Promise<UserRecord | null> {
    const { data, error } = await this.client.auth.admin.getUserById(userId);
    if (error || !data.user) return null;
    return {
      id: data.user.id,
      email: data.user.email ?? "",
      displayName: (data.user.user_metadata?.display_name as string | undefined) ?? data.user.email ?? "用户",
    };
  }

  async ensureUser(user: UserRecord): Promise<UserRecord> {
    await this.client.from("profiles").upsert({ id: user.id, display_name: user.displayName });
    return user;
  }

  async listCategories(userId: string): Promise<CategoryRecord[]> {
    const { data, error } = await this.client
      .from("categories")
      .select("*")
      .eq("user_id", userId)
      .order("sort_order", { ascending: true });
    if (error) throw error;
    return (data ?? []).map(mapCategory);
  }

  async upsertCategory(userId: string, name: string): Promise<CategoryRecord> {
    const slug = slugify(name);
    const { data: existing } = await this.client
      .from("categories")
      .select("*")
      .eq("user_id", userId)
      .eq("slug", slug)
      .maybeSingle();
    if (existing) return mapCategory(existing);
    const row = { user_id: userId, name, slug, sort_order: 0 };
    const { data, error } = await this.client.from("categories").insert(row).select("*").single();
    if (error) throw error;
    return mapCategory(data);
  }

  async listAgents(userId: string, filter: ListAgentsFilter = {}): Promise<AgentRecord[]> {
    let query = this.client.from("agents").select("*").eq("user_id", userId).order("updated_at", { ascending: false });
    if (!filter.includeArchived) query = query.eq("is_archived", false);
    if (filter.category) query = query.eq("category", filter.category);
    if (filter.tag) query = query.contains("tags", [filter.tag]);
    const { data, error } = await query;
    if (error) throw error;
    let agents = (data ?? []).map(mapAgent);
    if (filter.query) {
      agents = agents.filter((agent) => scoreText(`${agent.name} ${agent.slug} ${agent.description} ${agent.persona}`, filter.query!) > 0);
    }
    return agents;
  }

  async getAgentBySlug(userId: string, slug: string): Promise<AgentRecord | null> {
    const { data, error } = await this.client.from("agents").select("*").eq("user_id", userId).eq("slug", slug).maybeSingle();
    if (error) throw error;
    return data ? mapAgent(data) : null;
  }

  async getAgentById(userId: string, id: string): Promise<AgentRecord | null> {
    const { data, error } = await this.client.from("agents").select("*").eq("user_id", userId).eq("id", id).maybeSingle();
    if (error) throw error;
    return data ? mapAgent(data) : null;
  }

  async getSharedAgentBySlug(slug: string): Promise<AgentRecord | null> {
    const { data, error } = await this.client
      .from("agents")
      .select("*")
      .eq("slug", slug)
      .eq("visibility", "shared")
      .eq("is_archived", false)
      .maybeSingle();
    if (error) throw error;
    return data ? mapAgent(data) : null;
  }

  async saveAgent(agent: AgentRecord): Promise<AgentRecord> {
    const { error } = await this.client.from("agents").upsert(unmapAgent(agent));
    if (error) throw error;
    if (agent.category) await this.upsertCategory(agent.userId, agent.category);
    return agent;
  }

  async listCommits(userId: string, agentId: string): Promise<CommitRecord[]> {
    const { data, error } = await this.client
      .from("agent_commits")
      .select("*")
      .eq("user_id", userId)
      .eq("agent_id", agentId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });
    if (error) throw error;
    return Promise.all((data ?? []).map(mapCommit).map(hydrateCommit));
  }

  async getCommit(userId: string, commitId: string): Promise<CommitRecord | null> {
    const { data, error } = await this.client.from("agent_commits").select("*").eq("user_id", userId).eq("id", commitId).maybeSingle();
    if (error) throw error;
    return data ? hydrateCommit(mapCommit(data)) : null;
  }

  async saveCommit(commit: CommitRecord): Promise<CommitRecord> {
    const { error } = await this.client.from("agent_commits").upsert(unmapCommit(commit));
    if (error) throw error;
    return commit;
  }

  async listMemories(userId: string, agentId: string, includeArchived = false): Promise<MemoryRecord[]> {
    let query = this.client.from("memories").select("*").eq("user_id", userId).eq("agent_id", agentId).order("updated_at", { ascending: false });
    if (!includeArchived) query = query.eq("is_archived", false);
    const { data, error } = await query;
    if (error) throw error;
    return Promise.all((data ?? []).map(mapMemory).map(hydrateMemory));
  }

  async getMemory(userId: string, id: string): Promise<MemoryRecord | null> {
    const { data, error } = await this.client.from("memories").select("*").eq("user_id", userId).eq("id", id).maybeSingle();
    if (error) throw error;
    return data ? hydrateMemory(mapMemory(data)) : null;
  }

  async saveMemory(memory: MemoryRecord): Promise<MemoryRecord> {
    const stored = { ...memory, content: memory.contentGz ? "" : memory.content };
    const { error } = await this.client.from("memories").upsert(unmapMemory(stored));
    if (error) throw error;
    return memory;
  }

  async listKnowledge(userId: string, agentId?: string | null, includeArchived = false): Promise<KnowledgeRecord[]> {
    let query = this.client.from("knowledge_items").select("*").eq("user_id", userId).order("updated_at", { ascending: false });
    if (agentId) query = query.eq("agent_id", agentId);
    if (!includeArchived) query = query.eq("is_archived", false);
    const { data, error } = await query;
    if (error) throw error;
    return Promise.all((data ?? []).map(mapKnowledge).map(hydrateKnowledge));
  }

  async getKnowledge(userId: string, id: string): Promise<KnowledgeRecord | null> {
    const { data, error } = await this.client.from("knowledge_items").select("*").eq("user_id", userId).eq("id", id).maybeSingle();
    if (error) throw error;
    return data ? hydrateKnowledge(mapKnowledge(data)) : null;
  }

  async saveKnowledge(item: KnowledgeRecord): Promise<KnowledgeRecord> {
    const stored = { ...item, content: item.contentGz ? "" : item.content };
    const { error } = await this.client.from("knowledge_items").upsert(unmapKnowledge(stored));
    if (error) throw error;
    return item;
  }

  async replaceChunks(itemId: string, chunks: KnowledgeChunk[]): Promise<void> {
    const { error: delError } = await this.client.from("knowledge_chunks").delete().eq("knowledge_item_id", itemId);
    if (delError) throw delError;
    if (!chunks.length) return;
    const { error } = await this.client.from("knowledge_chunks").insert(chunks.map(unmapChunk));
    if (error) throw error;
  }

  async listChunks(userId: string, itemId: string): Promise<KnowledgeChunk[]> {
    const { data, error } = await this.client
      .from("knowledge_chunks")
      .select("*")
      .eq("user_id", userId)
      .eq("knowledge_item_id", itemId)
      .order("chunk_index", { ascending: true });
    if (error) throw error;
    return (data ?? []).map(mapChunk);
  }

  async search(userId: string, filter: SearchFilter): Promise<SearchHit[]> {
    const { data, error } = await this.client.rpc("search_knowledge_fts", {
      p_user_id: userId,
      p_query: filter.query,
      p_agent_id: filter.agentId ?? null,
      p_include_archived: filter.includeArchived ?? false,
      p_limit: filter.limit ?? 20,
    });
    if (error) throw error;
    const knowledgeHits: SearchHit[] = (data ?? []).map((row: Record<string, unknown>) => ({
      kind: "knowledge" as const,
      id: String(row.chunk_id),
      itemId: String(row.knowledge_item_id),
      agentId: (row.agent_id as string | null) ?? null,
      title: String(row.title ?? ""),
      snippet: String(row.content ?? "").slice(0, 240),
      score: Number(row.rank ?? 0),
      isArchived: Boolean(row.is_archived),
    }));

    const memories = await this.client.from("memories").select("*").eq("user_id", userId);
    if (memories.error) throw memories.error;
    const memoryHits: SearchHit[] = [];
    for (const row of memories.data ?? []) {
      const memory = await hydrateMemory(mapMemory(row));
      if (filter.agentId && memory.agentId !== filter.agentId) continue;
      if (!filter.includeArchived && memory.isArchived) continue;
      const score = Math.max(scoreText(memory.content, filter.query), scoreText(memory.title, filter.query));
      if (score <= 0) continue;
      memoryHits.push({
        kind: "memory",
        id: memory.id,
        itemId: memory.id,
        agentId: memory.agentId,
        title: memory.title,
        snippet: memory.content.slice(0, 240),
        score,
        isArchived: memory.isArchived,
      });
    }

    return [...knowledgeHits, ...memoryHits].sort((a, b) => b.score - a.score).slice(0, filter.limit ?? 20);
  }

  async searchSemantic(userId: string, embedding: number[], filter: SearchFilter): Promise<SearchHit[]> {
    const { data, error } = await this.client.rpc("search_knowledge_semantic", {
      p_user_id: userId,
      p_embedding: embedding,
      p_agent_id: filter.agentId ?? null,
      p_include_archived: filter.includeArchived ?? false,
      p_limit: filter.limit ?? 20,
    });
    if (error) throw error;
    return (data ?? []).map((row: Record<string, unknown>) => ({
      kind: "knowledge" as const,
      id: String(row.chunk_id),
      itemId: String(row.knowledge_item_id),
      agentId: (row.agent_id as string | null) ?? null,
      title: String(row.title ?? ""),
      snippet: String(row.content ?? "").slice(0, 240),
      score: Number(row.rank ?? 0),
      isArchived: Boolean(row.is_archived),
    }));
  }

  async listTokens(userId: string): Promise<TokenRecord[]> {
    const { data, error } = await this.client.from("api_tokens").select("*").eq("user_id", userId).order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []).map(mapToken);
  }

  async getTokenByHash(hash: string): Promise<TokenRecord | null> {
    const { data, error } = await this.client.from("api_tokens").select("*").eq("token_hash", hash).is("revoked_at", null).maybeSingle();
    if (error) throw error;
    return data ? mapToken(data) : null;
  }

  async saveToken(token: TokenRecord): Promise<TokenRecord> {
    const { error } = await this.client.from("api_tokens").upsert(unmapToken(token));
    if (error) throw error;
    return token;
  }

  async stats(userId: string): Promise<DashboardStats> {
    const [agents, memories, knowledge, commits] = await Promise.all([
      this.client.from("agents").select("is_archived").eq("user_id", userId),
      this.client.from("memories").select("is_archived, original_bytes, compressed_bytes").eq("user_id", userId),
      this.client.from("knowledge_items").select("is_archived, original_bytes, compressed_bytes").eq("user_id", userId),
      this.client.from("agent_commits").select("original_bytes, compressed_bytes").eq("user_id", userId),
    ]);
    if (agents.error) throw agents.error;
    if (memories.error) throw memories.error;
    if (knowledge.error) throw knowledge.error;
    if (commits.error) throw commits.error;

    const originalBytes =
      (memories.data ?? []).reduce((sum, row) => sum + Number(row.original_bytes ?? 0), 0) +
      (knowledge.data ?? []).reduce((sum, row) => sum + Number(row.original_bytes ?? 0), 0) +
      (commits.data ?? []).reduce((sum, row) => sum + Number(row.original_bytes ?? 0), 0);
    const compressedBytes =
      (memories.data ?? []).reduce((sum, row) => sum + Number(row.compressed_bytes ?? 0), 0) +
      (knowledge.data ?? []).reduce((sum, row) => sum + Number(row.compressed_bytes ?? 0), 0) +
      (commits.data ?? []).reduce((sum, row) => sum + Number(row.compressed_bytes ?? 0), 0);

    return {
      activeAgents: (agents.data ?? []).filter((row) => !row.is_archived).length,
      archivedAgents: (agents.data ?? []).filter((row) => row.is_archived).length,
      memoryCount: (memories.data ?? []).filter((row) => !row.is_archived).length,
      knowledgeCount: (knowledge.data ?? []).filter((row) => !row.is_archived).length,
      compression: compressionStats(originalBytes, compressedBytes),
    };
  }

  async uploadFile(userId: string, path: string, bytes: Uint8Array, mimeType: string): Promise<string> {
    const storagePath = `${userId}/${path}`;
    const { error } = await this.client.storage.from("knowledge-files").upload(storagePath, bytes, {
      contentType: mimeType,
      upsert: true,
    });
    if (error) throw error;
    return storagePath;
  }

  async updateChunkEmbedding(chunkId: string, embedding: number[]): Promise<void> {
    const { error } = await this.client.from("knowledge_chunks").update({ embedding }).eq("id", chunkId);
    if (error) throw error;
  }

  async listProviders(userId: string): Promise<ProviderRecord[]> {
    const { data, error } = await this.client.from("llm_providers").select("*").eq("user_id", userId).order("updated_at", { ascending: false });
    if (error) throw error;
    return (data ?? []).map(mapProvider);
  }

  async getProvider(userId: string, id: string): Promise<ProviderRecord | null> {
    const { data, error } = await this.client.from("llm_providers").select("*").eq("user_id", userId).eq("id", id).maybeSingle();
    if (error) throw error;
    return data ? mapProvider(data) : null;
  }

  async saveProvider(provider: ProviderRecord): Promise<ProviderRecord> {
    const { error } = await this.client.from("llm_providers").upsert(unmapProvider(provider));
    if (error) throw error;
    return provider;
  }

  async deleteProvider(userId: string, id: string): Promise<void> {
    const { error } = await this.client.from("llm_providers").delete().eq("user_id", userId).eq("id", id);
    if (error) throw error;
  }

  async listChatSessions(userId: string, includeArchived = false): Promise<ChatSessionRecord[]> {
    let query = this.client.from("chat_sessions").select("*").eq("user_id", userId).order("updated_at", { ascending: false });
    if (!includeArchived) query = query.eq("is_archived", false);
    const { data, error } = await query;
    if (error) throw error;
    return Promise.all((data ?? []).map(mapChatSession).map(hydrateChatSession));
  }

  async getChatSession(userId: string, id: string): Promise<ChatSessionRecord | null> {
    const { data, error } = await this.client.from("chat_sessions").select("*").eq("user_id", userId).eq("id", id).maybeSingle();
    if (error) throw error;
    return data ? hydrateChatSession(mapChatSession(data)) : null;
  }

  async saveChatSession(session: ChatSessionRecord): Promise<ChatSessionRecord> {
    const stored = {
      ...unmapChatSession(session),
      transcript_plain: session.transcriptGz ? null : session.transcriptPlain,
    };
    const { error } = await this.client.from("chat_sessions").upsert(stored);
    if (error) throw error;
    return session;
  }

  async listChatMessages(userId: string, sessionId: string): Promise<ChatMessageRecord[]> {
    const { data, error } = await this.client
      .from("chat_messages")
      .select("*")
      .eq("user_id", userId)
      .eq("session_id", sessionId)
      .order("created_at", { ascending: true });
    if (error) throw error;
    return Promise.all((data ?? []).map(mapChatMessage).map(hydrateChatMessage));
  }

  async saveChatMessage(message: ChatMessageRecord): Promise<ChatMessageRecord> {
    const stored = { ...unmapChatMessage(message), content: message.contentGz ? "" : message.content };
    const { error } = await this.client.from("chat_messages").upsert(stored);
    if (error) throw error;
    return message;
  }

  async listNotes(userId: string, includeArchived = false): Promise<NoteRecord[]> {
    let query = this.client.from("notes").select("*").eq("user_id", userId).order("updated_at", { ascending: false });
    if (!includeArchived) query = query.eq("is_archived", false);
    const { data, error } = await query;
    if (error) throw error;
    return Promise.all((data ?? []).map(mapNote).map(hydrateNote));
  }

  async getNote(userId: string, id: string): Promise<NoteRecord | null> {
    const { data, error } = await this.client.from("notes").select("*").eq("user_id", userId).eq("id", id).maybeSingle();
    if (error) throw error;
    return data ? hydrateNote(mapNote(data)) : null;
  }

  async getNoteBySlug(userId: string, slug: string): Promise<NoteRecord | null> {
    const { data, error } = await this.client.from("notes").select("*").eq("user_id", userId).eq("slug", slug).maybeSingle();
    if (error) throw error;
    return data ? hydrateNote(mapNote(data)) : null;
  }

  async saveNote(note: NoteRecord): Promise<NoteRecord> {
    const stored = { ...unmapNote(note), content: note.contentGzip ? "" : note.content };
    const { error } = await this.client.from("notes").upsert(stored);
    if (error) throw error;
    return note;
  }

  async listNoteFolders(userId: string): Promise<NoteFolderRecord[]> {
    const { data, error } = await this.client.from("note_folders").select("*").eq("user_id", userId).order("path", { ascending: true });
    if (error) throw error;
    return (data ?? []).map(mapNoteFolder);
  }

  async saveNoteFolder(folder: NoteFolderRecord): Promise<NoteFolderRecord> {
    const { data: existing } = await this.client
      .from("note_folders")
      .select("*")
      .eq("user_id", folder.userId)
      .eq("path", folder.path)
      .maybeSingle();
    if (existing) return mapNoteFolder(existing);
    const { data, error } = await this.client
      .from("note_folders")
      .insert({ id: folder.id, user_id: folder.userId, path: folder.path, created_at: folder.createdAt })
      .select("*")
      .single();
    if (error) throw error;
    return mapNoteFolder(data);
  }
}

function mapCategory(row: Record<string, unknown>): CategoryRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    name: String(row.name),
    slug: String(row.slug),
    sortOrder: Number(row.sort_order ?? 0),
    createdAt: String(row.created_at),
  };
}

function readCanonical(row: Record<string, unknown>): AgentRecord["canonical"] {
  const value = row.canonical_snapshot;
  if (value && typeof value === "object" && (value as { version?: number }).version === 1) {
    return value as AgentRecord["canonical"];
  }
  return {
    version: 1,
    slug: String(row.slug ?? ""),
    name: String(row.name ?? ""),
    description: String(row.description ?? ""),
    category: String(row.category ?? ""),
    tags: (row.tags as string[]) ?? [],
    visibility: row.visibility === "shared" ? "shared" : "private",
    persona: String(row.persona ?? ""),
    skills: (row.skills as Skill[]) ?? [],
    sourcePlatform: "",
    sourceModel: "",
    sourceAgentId: "",
    sharedMemories: [],
    knowledge: [],
    limits: ["This agent was stored before canonical snapshots; the snapshot was reconstructed from saved agent fields."],
  };
}

function mapAgent(row: Record<string, unknown>): AgentRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    slug: String(row.slug),
    name: String(row.name),
    description: String(row.description ?? ""),
    category: String(row.category ?? ""),
    tags: (row.tags as string[]) ?? [],
    visibility: row.visibility === "shared" ? "shared" : "private",
    isArchived: Boolean(row.is_archived),
    persona: String(row.persona ?? ""),
    skills: (row.skills as Skill[]) ?? [],
    canonical: readCanonical(row),
    currentCommitId: (row.current_commit_id as string | null) ?? null,
    handoffSummary: String(row.handoff_summary ?? ""),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function unmapAgent(agent: AgentRecord) {
  return {
    id: agent.id,
    user_id: agent.userId,
    slug: agent.slug,
    name: agent.name,
    description: agent.description,
    category: agent.category,
    tags: agent.tags,
    visibility: agent.visibility,
    is_archived: agent.isArchived,
    persona: agent.persona,
    skills: agent.skills,
    canonical_snapshot: agent.canonical ?? null,
    current_commit_id: agent.currentCommitId,
    handoff_summary: agent.handoffSummary,
    created_at: agent.createdAt,
    updated_at: agent.updatedAt,
  };
}

function mapCommit(row: Record<string, unknown>): CommitRecord {
  return {
    id: String(row.id),
    agentId: String(row.agent_id),
    userId: String(row.user_id),
    message: String(row.message),
    persona: String(row.persona ?? ""),
    skills: (row.skills as Skill[]) ?? [],
    snapshotPlain: (row.snapshot_plain as string | null) ?? null,
    snapshotGz: (row.snapshot_gz as string | null) ?? null,
    originalBytes: Number(row.original_bytes ?? 0),
    compressedBytes: Number(row.compressed_bytes ?? 0),
    parentCommitId: (row.parent_commit_id as string | null) ?? null,
    createdAt: String(row.created_at),
  };
}

function unmapCommit(commit: CommitRecord) {
  return {
    id: commit.id,
    agent_id: commit.agentId,
    user_id: commit.userId,
    message: commit.message,
    persona: commit.persona,
    skills: commit.skills,
    snapshot_plain: commit.snapshotGz ? null : commit.snapshotPlain,
    snapshot_gz: commit.snapshotGz,
    original_bytes: commit.originalBytes,
    compressed_bytes: commit.compressedBytes,
    parent_commit_id: commit.parentCommitId,
    created_at: commit.createdAt,
  };
}

function mapMemory(row: Record<string, unknown>): MemoryRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    agentId: String(row.agent_id),
    scope: row.scope === "private" ? "private" : "shared",
    title: String(row.title),
    content: String(row.content ?? ""),
    contentGz: (row.content_gz as string | null) ?? null,
    tags: (row.tags as string[]) ?? [],
    category: String(row.category ?? ""),
    isArchived: Boolean(row.is_archived),
    originalBytes: Number(row.original_bytes ?? 0),
    compressedBytes: Number(row.compressed_bytes ?? 0),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function unmapMemory(memory: MemoryRecord) {
  return {
    id: memory.id,
    user_id: memory.userId,
    agent_id: memory.agentId,
    scope: memory.scope,
    title: memory.title,
    content: memory.content,
    content_gz: memory.contentGz,
    tags: memory.tags,
    category: memory.category,
    is_archived: memory.isArchived,
    original_bytes: memory.originalBytes,
    compressed_bytes: memory.compressedBytes,
    created_at: memory.createdAt,
    updated_at: memory.updatedAt,
  };
}

function mapKnowledge(row: Record<string, unknown>): KnowledgeRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    agentId: (row.agent_id as string | null) ?? null,
    title: String(row.title),
    sourceType: String(row.source_type ?? "note"),
    fileName: (row.file_name as string | null) ?? null,
    mimeType: (row.mime_type as string | null) ?? null,
    storagePath: (row.storage_path as string | null) ?? null,
    content: String(row.content ?? ""),
    contentGz: (row.content_gz as string | null) ?? null,
    tags: (row.tags as string[]) ?? [],
    category: String(row.category ?? ""),
    isArchived: Boolean(row.is_archived),
    originalBytes: Number(row.original_bytes ?? 0),
    compressedBytes: Number(row.compressed_bytes ?? 0),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function unmapKnowledge(item: KnowledgeRecord) {
  return {
    id: item.id,
    user_id: item.userId,
    agent_id: item.agentId,
    title: item.title,
    source_type: item.sourceType,
    file_name: item.fileName,
    mime_type: item.mimeType,
    storage_path: item.storagePath,
    content: item.content,
    content_gz: item.contentGz,
    tags: item.tags,
    category: item.category,
    is_archived: item.isArchived,
    original_bytes: item.originalBytes,
    compressed_bytes: item.compressedBytes,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
  };
}

function mapChunk(row: Record<string, unknown>): KnowledgeChunk {
  return {
    id: String(row.id),
    knowledgeItemId: String(row.knowledge_item_id),
    userId: String(row.user_id),
    chunkIndex: Number(row.chunk_index ?? 0),
    content: String(row.content ?? ""),
    embedding: (row.embedding as number[] | null) ?? null,
  };
}

function unmapChunk(chunk: KnowledgeChunk) {
  return {
    id: chunk.id,
    knowledge_item_id: chunk.knowledgeItemId,
    user_id: chunk.userId,
    chunk_index: chunk.chunkIndex,
    content: chunk.content,
    embedding: chunk.embedding,
  };
}

function mapToken(row: Record<string, unknown>): TokenRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    name: String(row.name),
    tokenHash: String(row.token_hash),
    tokenPrefix: String(row.token_prefix),
    lastUsedAt: (row.last_used_at as string | null) ?? null,
    revokedAt: (row.revoked_at as string | null) ?? null,
    createdAt: String(row.created_at),
  };
}

function unmapToken(token: TokenRecord) {
  return {
    id: token.id,
    user_id: token.userId,
    name: token.name,
    token_hash: token.tokenHash,
    token_prefix: token.tokenPrefix,
    last_used_at: token.lastUsedAt,
    revoked_at: token.revokedAt,
    created_at: token.createdAt,
  };
}

function mapProvider(row: Record<string, unknown>): ProviderRecord {
  const preset = String(row.preset);
  return {
    id: String(row.id),
    userId: String(row.user_id),
    preset: preset === "openai" || preset === "anthropic" || preset === "gemini" || preset === "deepseek" || preset === "openrouter" ? preset : "custom",
    displayName: String(row.display_name ?? ""),
    baseUrl: String(row.base_url ?? ""),
    apiKey: String(row.api_key ?? ""),
    modelId: String(row.model_id ?? ""),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function unmapProvider(provider: ProviderRecord) {
  return {
    id: provider.id,
    user_id: provider.userId,
    preset: provider.preset,
    display_name: provider.displayName,
    base_url: provider.baseUrl,
    api_key: provider.apiKey,
    model_id: provider.modelId,
    created_at: provider.createdAt,
    updated_at: provider.updatedAt,
  };
}

function mapChatSession(row: Record<string, unknown>): ChatSessionRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    title: String(row.title ?? "新对话"),
    agentId: (row.agent_id as string | null) ?? null,
    providerId: String(row.provider_id ?? "demo"),
    modelId: String(row.model_id ?? "demo-mock"),
    isArchived: Boolean(row.is_archived),
    transcriptPlain: (row.transcript_plain as string | null) ?? null,
    transcriptGz: (row.transcript_gz as string | null) ?? null,
    originalBytes: Number(row.original_bytes ?? 0),
    compressedBytes: Number(row.compressed_bytes ?? 0),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function unmapChatSession(session: ChatSessionRecord) {
  return {
    id: session.id,
    user_id: session.userId,
    title: session.title,
    agent_id: session.agentId,
    provider_id: session.providerId,
    model_id: session.modelId,
    is_archived: session.isArchived,
    transcript_plain: session.transcriptPlain,
    transcript_gz: session.transcriptGz,
    original_bytes: session.originalBytes,
    compressed_bytes: session.compressedBytes,
    created_at: session.createdAt,
    updated_at: session.updatedAt,
  };
}

function mapChatMessage(row: Record<string, unknown>): ChatMessageRecord {
  const role = String(row.role);
  return {
    id: String(row.id),
    sessionId: String(row.session_id),
    userId: String(row.user_id),
    role: role === "assistant" || role === "system" ? role : "user",
    content: String(row.content ?? ""),
    contentGz: (row.content_gz as string | null) ?? null,
    providerId: (row.provider_id as string | null) ?? null,
    modelId: (row.model_id as string | null) ?? null,
    originalBytes: Number(row.original_bytes ?? 0),
    compressedBytes: Number(row.compressed_bytes ?? 0),
    createdAt: String(row.created_at),
  };
}

function unmapChatMessage(message: ChatMessageRecord) {
  return {
    id: message.id,
    session_id: message.sessionId,
    user_id: message.userId,
    role: message.role,
    content: message.content,
    content_gz: message.contentGz,
    provider_id: message.providerId,
    model_id: message.modelId,
    original_bytes: message.originalBytes,
    compressed_bytes: message.compressedBytes,
    created_at: message.createdAt,
  };
}

function mapNote(row: Record<string, unknown>): NoteRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    slug: String(row.slug),
    title: String(row.title),
    folder: String(row.folder ?? ""),
    tags: (row.tags as string[]) ?? [],
    isStarred: Boolean(row.is_starred),
    isArchived: Boolean(row.is_archived),
    visibility: row.visibility === "shared" ? "shared" : "private",
    sourcePlatform: String(row.source_platform ?? ""),
    sourceModel: String(row.source_model ?? ""),
    sourceAgentId: (row.source_agent_id as string | null) ?? null,
    citationRef: String(row.citation_ref ?? ""),
    wikilinks: (row.wikilinks as string[]) ?? [],
    excerpt: String(row.excerpt ?? ""),
    content: String(row.content ?? ""),
    contentGzip: (row.content_gzip as string | null) ?? null,
    originalBytes: Number(row.original_bytes ?? 0),
    compressedBytes: Number(row.compressed_bytes ?? 0),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function unmapNote(note: NoteRecord) {
  return {
    id: note.id,
    user_id: note.userId,
    slug: note.slug,
    title: note.title,
    folder: note.folder,
    tags: note.tags,
    is_starred: note.isStarred,
    is_archived: note.isArchived,
    visibility: note.visibility,
    source_platform: note.sourcePlatform,
    source_model: note.sourceModel,
    source_agent_id: note.sourceAgentId,
    citation_ref: note.citationRef,
    wikilinks: note.wikilinks,
    excerpt: note.excerpt,
    content: note.content,
    content_gzip: note.contentGzip,
    original_bytes: note.originalBytes,
    compressed_bytes: note.compressedBytes,
    created_at: note.createdAt,
    updated_at: note.updatedAt,
  };
}

function mapNoteFolder(row: Record<string, unknown>): NoteFolderRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    path: String(row.path),
    createdAt: String(row.created_at),
  };
}
