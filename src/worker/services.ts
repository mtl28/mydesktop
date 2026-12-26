import {
  assertSnapshotSize,
  cloneCanonical,
  emptyCanonical,
  normalizeKnowledge,
  normalizeLimits,
  normalizeMemories,
  normalizeSkills,
  rejectSecretPayload,
  visibilityOf,
} from "../shared/canonical.js";
import { maybeCompressText } from "../shared/compression.js";
import { extractTextFromFile } from "../shared/extract.js";
import { adaptInstructions, normalizeTargetModel } from "../shared/model-adapter.js";
import { buildCategoryDigest, buildHandoffSummary } from "../shared/summarize.js";
import { chunkText, createId, nowIso, previewText, randomToken, sha256Hex, slugify, uniqueTags } from "../shared/text.js";
import type {
  AgentRecord,
  CanonicalSnapshot,
  CompactIndexEntry,
  EnvBindings,
  ItemKind,
  KnowledgeRecord,
  MemoryRecord,
  MemoryScope,
  PullBundle,
  Skill,
  TargetModel,
  UserRecord,
  Visibility,
} from "../shared/types.js";
import { embedText } from "./embeddings.js";
import { SupabaseStore } from "./store/supabase.js";
import type { DataStore } from "./store/types.js";

export class AppError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface PushAgentInput {
  slug?: string;
  name: string;
  description?: string;
  category?: string;
  tags?: string[];
  visibility?: Visibility;
  persona?: string;
  skills?: Skill[];
  message?: string;
  sourcePlatform?: string;
  sourceModel?: string;
  sourceAgentId?: string;
  sharedMemories?: unknown;
  knowledge?: unknown;
  limits?: unknown;
  canonical?: CanonicalSnapshot;
}

export class AgentHub {
  constructor(
    private store: DataStore,
    private env: EnvBindings = {},
  ) {}

  async listAgents(user: UserRecord, filter: { category?: string; tag?: string; query?: string; includeArchived?: boolean } = {}) {
    return this.store.listAgents(user.id, filter);
  }

  async getAgent(user: UserRecord, slug: string) {
    const agent = await this.store.getAgentBySlug(user.id, slug);
    if (!agent) throw new AppError("Agent 不存在", 404);
    return withCanonical(agent);
  }

  async pushAgent(user: UserRecord, input: PushAgentInput): Promise<AgentRecord> {
    if (!input.name?.trim()) throw new AppError("name 不能为空");
    try {
      rejectSecretPayload(input as unknown as Record<string, unknown>);
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : "快照不能包含密钥");
    }
    const slug = slugify(input.slug || input.name);
    const existingRaw = await this.store.getAgentBySlug(user.id, slug);
    const existing = existingRaw ? withCanonical(existingRaw) : null;
    const timestamp = nowIso();
    const canonical = buildCanonicalSnapshot(input, existing, slug);
    try {
      assertSnapshotSize(canonical);
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : "规范快照过大");
    }
    const agent: AgentRecord = {
      id: existing?.id ?? createId(),
      userId: user.id,
      slug,
      name: canonical.name,
      description: canonical.description,
      category: canonical.category,
      tags: canonical.tags,
      visibility: canonical.visibility,
      isArchived: existing?.isArchived ?? false,
      persona: canonical.persona,
      skills: canonical.skills,
      canonical,
      currentCommitId: existing?.currentCommitId ?? null,
      handoffSummary: existing?.handoffSummary ?? "",
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };

    const snapshot = JSON.stringify(canonical);
    const packed = await maybeCompressText(snapshot);
    const commitId = createId();
    await this.store.saveCommit({
      id: commitId,
      agentId: agent.id,
      userId: user.id,
      message: input.message?.trim() || (existing ? "Update agent" : "Create agent"),
      persona: agent.persona,
      skills: agent.skills,
      snapshotPlain: packed.gzipBase64 ? null : packed.plain,
      snapshotGz: packed.gzipBase64,
      originalBytes: packed.originalBytes,
      compressedBytes: packed.compressedBytes,
      parentCommitId: existing?.currentCommitId ?? null,
      createdAt: timestamp,
    });
    agent.currentCommitId = commitId;
    await this.store.saveAgent(agent);
    await this.syncCanonicalItems(user, agent, canonical, input);
    return agent;
  }

  async pullAgent(user: UserRecord, slug: string, targetModel?: string): Promise<PullBundle> {
    const agent = await this.getAgent(user, slug);
    if (agent.isArchived) throw new AppError("Agent 已归档，请先取消归档或传入 include_archived 列表查看", 409);
    const model = normalizeTargetModel(targetModel);
    const memories = (await this.store.listMemories(user.id, agent.id, false)).filter((item) => item.scope === "shared" || item.userId === user.id);
    const knowledge = await this.store.listKnowledge(user.id, agent.id, false);
    const summary = agent.handoffSummary || buildHandoffSummary({ agent, memories, knowledge });

    const canonical = cloneCanonical(agent.canonical);
    const formattedInstructions = adaptInstructions({
      targetModel: model,
      name: canonical.name,
      persona: canonical.persona,
      skills: canonical.skills,
      handoffSummary: summary,
    });

    return {
      slug: canonical.slug,
      name: canonical.name,
      description: canonical.description,
      category: canonical.category,
      tags: canonical.tags,
      visibility: canonical.visibility,
      targetModel: model,
      persona: canonical.persona,
      skills: canonical.skills,
      formattedInstructions,
      handoffSummary: summary,
      commitId: agent.currentCommitId,
      memoryIndex: memories.map(toMemoryIndex),
      knowledgeIndex: knowledge.map(toKnowledgeIndex),
      canonical,
      adaptation: {
        targetModel: model,
        formattedInstructions,
      },
      note: "canonical 是推送时保存的原始快照，不会随目标平台改写。formattedInstructions 只是该平台的适配视图。需要原文时请调用 expand_detail。私有记忆不会进入快照、分享或导出。",
    };
  }

  async commitMemory(
    user: UserRecord,
    input: { agentSlug: string; title: string; content: string; scope?: MemoryScope; tags?: string[]; category?: string },
  ): Promise<MemoryRecord> {
    const agent = await this.getAgent(user, input.agentSlug);
    if (!input.title?.trim() || !input.content?.trim()) throw new AppError("title 与 content 不能为空");
    const packed = await maybeCompressText(input.content);
    const timestamp = nowIso();
    const memory: MemoryRecord = {
      id: createId(),
      userId: user.id,
      agentId: agent.id,
      scope: input.scope === "private" ? "private" : "shared",
      title: input.title.trim(),
      content: packed.gzipBase64 ? "" : packed.plain,
      contentGz: packed.gzipBase64,
      tags: uniqueTags(input.tags),
      category: input.category ?? agent.category,
      isArchived: false,
      originalBytes: packed.originalBytes,
      compressedBytes: packed.compressedBytes,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await this.store.saveMemory(memory);
    return { ...memory, content: input.content };
  }

  async addKnowledgeNote(
    user: UserRecord,
    input: { agentSlug?: string; title: string; content: string; tags?: string[]; category?: string },
  ): Promise<KnowledgeRecord> {
    const agent = input.agentSlug ? await this.getAgent(user, input.agentSlug) : null;
    return this.persistKnowledge(user, {
      agentId: agent?.id ?? null,
      title: input.title,
      content: input.content,
      sourceType: "note",
      tags: input.tags,
      category: input.category ?? agent?.category ?? "",
    });
  }

  async uploadKnowledgeFile(
    user: UserRecord,
    input: {
      agentSlug?: string;
      title?: string;
      fileName: string;
      mimeType: string;
      bytes: Uint8Array;
      extractedText?: string;
      tags?: string[];
      category?: string;
    },
  ): Promise<KnowledgeRecord> {
    if (input.bytes.byteLength > 10 * 1024 * 1024) throw new AppError("文件不能超过 10 MB");
    if (input.fileName.length > 240) throw new AppError("文件名过长");
    if ((input.extractedText?.length ?? 0) > 400_000) throw new AppError("提取文本过长");
    const agent = input.agentSlug ? await this.getAgent(user, input.agentSlug) : null;
    const extracted = input.extractedText?.trim()
      ? { text: input.extractedText, sourceType: "file" }
      : await extractTextFromFile(input.fileName, input.mimeType, input.bytes);
    let storagePath: string | null = null;
    if (this.store.uploadFile) {
      storagePath = await this.store.uploadFile(user.id, `${createId()}-${input.fileName}`, input.bytes, input.mimeType || "application/octet-stream");
    }
    return this.persistKnowledge(user, {
      agentId: agent?.id ?? null,
      title: input.title?.trim() || input.fileName,
      content: extracted.text,
      sourceType: extracted.sourceType,
      fileName: input.fileName,
      mimeType: input.mimeType,
      storagePath,
      tags: input.tags,
      category: input.category ?? agent?.category ?? "",
    });
  }

  async searchKnowledge(
    user: UserRecord,
    input: { query: string; agentSlug?: string; includeArchived?: boolean; limit?: number },
  ) {
    if (!input.query?.trim()) throw new AppError("query 不能为空");
    const query = input.query.trim();
    if (query.length > 500) throw new AppError("query 过长");
    const agent = input.agentSlug ? await this.getAgent(user, input.agentSlug) : null;
    const requestedLimit = input.limit ?? 20;
    const filter = {
      query,
      agentId: agent?.id ?? null,
      includeArchived: Boolean(input.includeArchived),
      limit: Math.min(50, Math.max(1, Number.isFinite(requestedLimit) ? requestedLimit : 20)),
    };

    if (this.env.OPENAI_API_KEY && this.store instanceof SupabaseStore) {
      const embedding = await embedText(this.env, filter.query);
      if (embedding) {
        const semantic = await this.store.searchSemantic(user.id, embedding, filter);
        if (semantic.length) return { mode: "semantic" as const, hits: semantic };
      }
    }

    const hits = await this.store.search(user.id, filter);
    return { mode: "fts" as const, hits };
  }

  async expandDetail(user: UserRecord, kind: string, id: string) {
    if (kind === "memory") {
      const memory = await this.store.getMemory(user.id, id);
      if (!memory) throw new AppError("记忆不存在", 404);
      return { kind, id, title: memory.title, scope: memory.scope, content: memory.content, originalBytes: memory.originalBytes, compressedBytes: memory.compressedBytes };
    }
    if (kind === "knowledge") {
      const item = await this.store.getKnowledge(user.id, id);
      if (!item) throw new AppError("知识条目不存在", 404);
      return { kind, id, title: item.title, sourceType: item.sourceType, content: item.content, originalBytes: item.originalBytes, compressedBytes: item.compressedBytes };
    }
    if (kind === "commit") {
      const commit = await this.store.getCommit(user.id, id);
      if (!commit) throw new AppError("提交不存在", 404);
      return { kind, id, message: commit.message, persona: commit.persona, skills: commit.skills, snapshot: commit.snapshotPlain, originalBytes: commit.originalBytes, compressedBytes: commit.compressedBytes };
    }
    if (kind === "agent") {
      const found = (await this.store.getAgentById(user.id, id)) ?? (await this.store.getAgentBySlug(user.id, id));
      if (!found) throw new AppError("Agent 不存在", 404);
      const agent = withCanonical(found);
      return {
        kind,
        id: agent.id,
        slug: agent.slug,
        persona: agent.canonical.persona,
        skills: agent.canonical.skills,
        handoffSummary: agent.handoffSummary,
        canonical: cloneCanonical(agent.canonical),
      };
    }
    throw new AppError("kind 必须是 memory | knowledge | commit | agent");
  }

  async archiveItem(user: UserRecord, kind: ItemKind, id: string, archived: boolean) {
    const timestamp = nowIso();
    if (kind === "agent") {
      const agent = (await this.store.getAgentById(user.id, id)) ?? (await this.store.getAgentBySlug(user.id, id));
      if (!agent) throw new AppError("Agent 不存在", 404);
      agent.isArchived = archived;
      agent.updatedAt = timestamp;
      await this.store.saveAgent(agent);
      return agent;
    }
    if (kind === "memory") {
      const memory = await this.store.getMemory(user.id, id);
      if (!memory) throw new AppError("记忆不存在", 404);
      const packed = await maybeCompressText(memory.content);
      memory.isArchived = archived;
      memory.updatedAt = timestamp;
      memory.content = packed.gzipBase64 ? "" : packed.plain;
      memory.contentGz = packed.gzipBase64;
      memory.originalBytes = packed.originalBytes;
      memory.compressedBytes = packed.compressedBytes;
      await this.store.saveMemory(memory);
      return { ...memory, content: packed.plain };
    }
    if (kind === "knowledge") {
      const item = await this.store.getKnowledge(user.id, id);
      if (!item) throw new AppError("知识条目不存在", 404);
      item.isArchived = archived;
      item.updatedAt = timestamp;
      await this.store.saveKnowledge(item);
      return item;
    }
    throw new AppError("kind 必须是 agent | memory | knowledge");
  }

  async summarizeAgent(user: UserRecord, input: { agentSlug?: string; category?: string }) {
    if (input.category && !input.agentSlug) {
      const agents = await this.store.listAgents(user.id, { category: input.category, includeArchived: false });
      return { type: "category_digest" as const, category: input.category, digest: buildCategoryDigest({ category: input.category, agents }) };
    }
    if (!input.agentSlug) throw new AppError("请提供 agent_slug 或 category");
    const agent = await this.getAgent(user, input.agentSlug);
    const memories = await this.store.listMemories(user.id, agent.id, false);
    const knowledge = await this.store.listKnowledge(user.id, agent.id, false);
    const summary = buildHandoffSummary({ agent, memories, knowledge });
    agent.handoffSummary = summary;
    agent.updatedAt = nowIso();
    await this.store.saveAgent(agent);
    return { type: "handoff_summary" as const, slug: agent.slug, summary };
  }

  async listCommits(user: UserRecord, slug: string) {
    const agent = await this.getAgent(user, slug);
    return this.store.listCommits(user.id, agent.id);
  }

  async rollback(user: UserRecord, slug: string, commitId: string) {
    const agent = await this.getAgent(user, slug);
    const commit = await this.store.getCommit(user.id, commitId);
    if (!commit || commit.agentId !== agent.id) throw new AppError("提交不存在", 404);
    const restored = canonicalFromCommit(commit.snapshotPlain, agent, commit.persona, commit.skills);
    return this.pushAgent(user, {
      slug: restored.slug || agent.slug,
      name: restored.name || agent.name,
      description: restored.description,
      category: restored.category,
      tags: restored.tags,
      visibility: restored.visibility,
      persona: restored.persona,
      skills: restored.skills,
      sourcePlatform: restored.sourcePlatform,
      sourceModel: restored.sourceModel,
      sourceAgentId: restored.sourceAgentId,
      sharedMemories: restored.sharedMemories,
      knowledge: restored.knowledge,
      limits: restored.limits,
      canonical: restored,
      message: `Rollback to ${commit.id.slice(0, 8)}: ${commit.message}`,
    });
  }

  async exportAgent(user: UserRecord, slug: string) {
    const agent = await this.getAgent(user, slug);
    const memories = (await this.store.listMemories(user.id, agent.id, true)).filter((item) => item.scope === "shared");
    const knowledge = await this.store.listKnowledge(user.id, agent.id, true);
    const commits = await this.store.listCommits(user.id, agent.id);
    return {
      agent: { ...agent, handoffSummary: agent.handoffSummary },
      canonical: cloneCanonical(agent.canonical),
      memories,
      knowledge,
      commits: commits.map((commit) => ({ id: commit.id, message: commit.message, createdAt: commit.createdAt })),
      excluded: "private memories",
    };
  }

  async forkAgent(user: UserRecord, sourceSlug: string, ownerHint?: string) {
    const owned = await this.store.getAgentBySlug(user.id, sourceSlug);
    const source = owned ?? (await this.store.getSharedAgentBySlug(sourceSlug));
    if (!source) throw new AppError("找不到可复制的 Agent", 404);
    if (source.visibility !== "shared" && source.userId !== user.id) throw new AppError("该 Agent 未共享", 403);

    const newSlug = `${source.slug}-fork-${Date.now().toString(36)}`;
    const sourceCanonical = withCanonical(source).canonical;
    const forked = await this.pushAgent(user, {
      slug: newSlug,
      name: `${sourceCanonical.name} 副本`,
      description: sourceCanonical.description,
      category: sourceCanonical.category,
      tags: sourceCanonical.tags,
      visibility: "private",
      persona: sourceCanonical.persona,
      skills: sourceCanonical.skills,
      sourcePlatform: sourceCanonical.sourcePlatform,
      sourceModel: sourceCanonical.sourceModel,
      sourceAgentId: sourceCanonical.sourceAgentId,
      sharedMemories: sourceCanonical.sharedMemories,
      knowledge: sourceCanonical.knowledge,
      limits: [...sourceCanonical.limits, `Forked from ${source.slug}; private memories were not copied.`],
      message: `Fork from ${source.slug}${ownerHint ? ` (${ownerHint})` : ""}`,
    });

    const sharedMemories = (await this.store.listMemories(source.userId, source.id, false)).filter((item) => item.scope === "shared");
    for (const memory of sharedMemories) {
      await this.commitMemory(user, {
        agentSlug: forked.slug,
        title: memory.title,
        content: memory.content,
        scope: "shared",
        tags: memory.tags,
        category: memory.category,
      });
    }
    const knowledge = await this.store.listKnowledge(source.userId, source.id, false);
    for (const item of knowledge) {
      await this.addKnowledgeNote(user, {
        agentSlug: forked.slug,
        title: item.title,
        content: item.content,
        tags: item.tags,
        category: item.category,
      });
    }
    return forked;
  }

  async createToken(user: UserRecord, name: string) {
    const raw = randomToken();
    const record = {
      id: createId(),
      userId: user.id,
      name: name.trim() || "MCP Token",
      tokenHash: await sha256Hex(raw),
      tokenPrefix: raw.slice(0, 10),
      lastUsedAt: null,
      revokedAt: null,
      createdAt: nowIso(),
    };
    await this.store.saveToken(record);
    return { token: raw, record: publicToken(record) };
  }

  async listTokens(user: UserRecord) {
    return (await this.store.listTokens(user.id)).map(publicToken);
  }

  async revokeToken(user: UserRecord, id: string) {
    const tokens = await this.store.listTokens(user.id);
    const token = tokens.find((item) => item.id === id);
    if (!token) throw new AppError("Token 不存在", 404);
    token.revokedAt = nowIso();
    await this.store.saveToken(token);
    return publicToken(token);
  }

  async authenticateApiToken(raw: string): Promise<UserRecord> {
    const hash = await sha256Hex(raw);
    const token = await this.store.getTokenByHash(hash);
    if (!token) throw new AppError("无效的 API Token", 401);
    token.lastUsedAt = nowIso();
    await this.store.saveToken(token);
    const user = await this.store.getUserById(token.userId);
    if (!user) throw new AppError("用户不存在", 401);
    return user;
  }

  stats(user: UserRecord) {
    return this.store.stats(user.id);
  }

  listCategories(user: UserRecord) {
    return this.store.listCategories(user.id);
  }

  listMemories(user: UserRecord, slug: string, includeArchived = false) {
    return this.getAgent(user, slug).then((agent) => this.store.listMemories(user.id, agent.id, includeArchived));
  }

  private async syncCanonicalItems(user: UserRecord, agent: AgentRecord, canonical: CanonicalSnapshot, input: PushAgentInput) {
    if (input.sharedMemories !== undefined || input.canonical?.sharedMemories) {
      const existing = await this.store.listMemories(user.id, agent.id, true);
      for (const memory of canonical.sharedMemories) {
        const current = existing.find((item) => item.scope === "shared" && item.title === memory.title);
        if (current && current.content === memory.content) continue;
        if (current) {
          const packed = await maybeCompressText(memory.content);
          current.content = packed.gzipBase64 ? "" : packed.plain;
          current.contentGz = packed.gzipBase64;
          current.tags = uniqueTags(memory.tags);
          current.category = memory.category || agent.category;
          current.isArchived = false;
          current.originalBytes = packed.originalBytes;
          current.compressedBytes = packed.compressedBytes;
          current.updatedAt = nowIso();
          await this.store.saveMemory(current);
        } else {
          await this.commitMemory(user, {
            agentSlug: agent.slug,
            title: memory.title,
            content: memory.content,
            scope: "shared",
            tags: memory.tags,
            category: memory.category || agent.category,
          });
        }
      }
    }
    if (input.knowledge !== undefined || input.canonical?.knowledge) {
      const existing = await this.store.listKnowledge(user.id, agent.id, true);
      for (const item of canonical.knowledge) {
        const current = existing.find((row) => row.title === item.title);
        if (current && current.content === item.content) continue;
        if (current) {
          const packed = await maybeCompressText(item.content);
          current.content = packed.gzipBase64 ? "" : packed.plain;
          current.contentGz = packed.gzipBase64;
          current.tags = uniqueTags(item.tags);
          current.category = item.category || agent.category;
          current.sourceType = item.sourceType || current.sourceType;
          current.isArchived = false;
          current.originalBytes = packed.originalBytes;
          current.compressedBytes = packed.compressedBytes;
          current.updatedAt = nowIso();
          await this.store.saveKnowledge(current);
        } else {
          await this.persistKnowledge(user, {
            agentId: agent.id,
            title: item.title,
            content: item.content,
            sourceType: item.sourceType || "note",
            tags: item.tags,
            category: item.category || agent.category,
          });
        }
      }
    }
  }

  listKnowledge(user: UserRecord, slug?: string, includeArchived = false) {
    if (!slug) return this.store.listKnowledge(user.id, null, includeArchived);
    return this.getAgent(user, slug).then((agent) => this.store.listKnowledge(user.id, agent.id, includeArchived));
  }

  private async persistKnowledge(
    user: UserRecord,
    input: {
      agentId: string | null;
      title: string;
      content: string;
      sourceType: string;
      fileName?: string;
      mimeType?: string;
      storagePath?: string | null;
      tags?: string[];
      category?: string;
    },
  ): Promise<KnowledgeRecord> {
    if (!input.title?.trim()) throw new AppError("title 不能为空");
    const content = (input.content || "").slice(0, 400_000);
    const packed = await maybeCompressText(content);
    const timestamp = nowIso();
    const item: KnowledgeRecord = {
      id: createId(),
      userId: user.id,
      agentId: input.agentId,
      title: input.title.trim(),
      sourceType: input.sourceType,
      fileName: input.fileName ?? null,
      mimeType: input.mimeType ?? null,
      storagePath: input.storagePath ?? null,
      content: packed.gzipBase64 ? "" : packed.plain,
      contentGz: packed.gzipBase64,
      tags: uniqueTags(input.tags),
      category: input.category ?? "",
      isArchived: false,
      originalBytes: packed.originalBytes,
      compressedBytes: packed.compressedBytes,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await this.store.saveKnowledge(item);
    const chunks = chunkText(content || item.title)
      .slice(0, 200)
      .map((chunk, index) => ({
        id: createId(),
        knowledgeItemId: item.id,
        userId: user.id,
        chunkIndex: index,
        content: chunk,
        embedding: null as number[] | null,
      }));
    if (this.env.OPENAI_API_KEY) {
      for (const chunk of chunks.slice(0, 40)) {
        chunk.embedding = await embedText(this.env, chunk.content);
      }
    }
    await this.store.replaceChunks(item.id, chunks);
    return { ...item, content };
  }
}

function withCanonical(agent: AgentRecord): AgentRecord {
  if (agent.canonical?.version === 1) return { ...agent, canonical: cloneCanonical(agent.canonical) };
  return { ...agent, canonical: reconstructCanonical(agent) };
}

function reconstructCanonical(agent: AgentRecord): CanonicalSnapshot {
  return {
    ...emptyCanonical(),
    slug: agent.slug,
    name: agent.name,
    description: agent.description,
    category: agent.category,
    tags: agent.tags ?? [],
    visibility: agent.visibility,
    persona: agent.persona,
    skills: agent.skills ?? [],
    limits: ["This agent was stored before canonical snapshots; the snapshot was reconstructed from saved agent fields."],
  };
}

function buildCanonicalSnapshot(input: PushAgentInput, existing: AgentRecord | null, slug: string): CanonicalSnapshot {
  if (input.canonical?.version === 1) return cloneCanonical({ ...input.canonical, slug, name: input.name.trim() || input.canonical.name });
  const previous = existing?.canonical;
  const providedLimits = normalizeLimits(input.limits ?? previous?.limits);
  const limits = [
    ...providedLimits,
    "Secrets, API keys, and credentials are not stored in the canonical snapshot.",
    "Private memories stay outside the snapshot, share, and export.",
  ];
  if ((input.sourcePlatform ?? previous?.sourcePlatform) && providedLimits.length === 0) {
    limits.push("Source-platform internals that were not included in this push were not stored.");
  }
  const snapshot: CanonicalSnapshot = {
    version: 1,
    slug,
    name: input.name.trim().slice(0, 120),
    description: (input.description ?? previous?.description ?? existing?.description ?? "").slice(0, 4_000),
    category: (input.category ?? previous?.category ?? existing?.category ?? "").slice(0, 80),
    tags: uniqueTags(input.tags ?? previous?.tags ?? existing?.tags),
    visibility: visibilityOf(input.visibility, previous?.visibility ?? existing?.visibility ?? "private"),
    persona: (input.persona ?? previous?.persona ?? existing?.persona ?? "").slice(0, 100_000),
    skills: input.skills ? normalizeSkills(input.skills) : (previous?.skills ?? existing?.skills ?? []),
    sourcePlatform: (input.sourcePlatform ?? previous?.sourcePlatform ?? "").slice(0, 80),
    sourceModel: (input.sourceModel ?? previous?.sourceModel ?? "").slice(0, 80),
    sourceAgentId: (input.sourceAgentId ?? previous?.sourceAgentId ?? "").slice(0, 120),
    sharedMemories: input.sharedMemories !== undefined ? normalizeMemories(input.sharedMemories) : (previous?.sharedMemories ?? []),
    knowledge: input.knowledge !== undefined ? normalizeKnowledge(input.knowledge) : (previous?.knowledge ?? []),
    limits: [...new Set(limits)],
  };
  return snapshot;
}

function canonicalFromCommit(snapshotPlain: string | null, agent: AgentRecord, persona: string, skills: Skill[]): CanonicalSnapshot {
  if (snapshotPlain) {
    try {
      const parsed = JSON.parse(snapshotPlain) as CanonicalSnapshot;
      if (parsed?.version === 1) return cloneCanonical(parsed);
    } catch {
      // Older commits stored a smaller JSON blob.
    }
  }
  return {
    ...reconstructCanonical(agent),
    persona,
    skills,
    limits: ["Rollback restored persona and skills from a commit that did not store a full canonical snapshot."],
  };
}

function toMemoryIndex(memory: MemoryRecord): CompactIndexEntry {
  return {
    id: memory.id,
    title: memory.title,
    preview: previewText(memory.content),
    tags: memory.tags,
    scope: memory.scope,
    originalBytes: memory.originalBytes,
    compressedBytes: memory.compressedBytes,
  };
}

function toKnowledgeIndex(item: KnowledgeRecord): CompactIndexEntry {
  return {
    id: item.id,
    title: item.title,
    preview: previewText(item.content),
    tags: item.tags,
    sourceType: item.sourceType,
    originalBytes: item.originalBytes,
    compressedBytes: item.compressedBytes,
  };
}

function publicToken(token: { id: string; name: string; tokenPrefix: string; lastUsedAt: string | null; revokedAt: string | null; createdAt: string }) {
  return {
    id: token.id,
    name: token.name,
    tokenPrefix: token.tokenPrefix,
    lastUsedAt: token.lastUsedAt,
    revokedAt: token.revokedAt,
    createdAt: token.createdAt,
  };
}

export function asTargetModel(value: unknown): TargetModel {
  return normalizeTargetModel(typeof value === "string" ? value : "generic");
}
