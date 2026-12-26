import { maybeCompressText, readCompressedText } from "../shared/compression.js";
import {
  DEMO_MODEL_ID,
  DEMO_PROVIDER_ID,
  maskApiKey,
  presetInfo,
  PROVIDER_PRESETS,
} from "../shared/providers.js";
import { createId, nowIso, previewText } from "../shared/text.js";
import type {
  ChatMessageRecord,
  ChatSessionRecord,
  ProviderPreset,
  ProviderRecord,
  PublicProvider,
  UserRecord,
} from "../shared/types.js";
import { assembleChatContext } from "./chat-context.js";
import { completeChat, streamChat, type LlmMessage } from "./llm.js";
import { assertSafeOutboundUrl } from "./safe-url.js";
import { AgentHub, AppError } from "./services.js";
import type { DataStore } from "./store/types.js";

export class ChatWorkbench {
  constructor(
    private store: DataStore,
    private hub: AgentHub,
  ) {}

  presets() {
    return PROVIDER_PRESETS;
  }

  async listProviders(user: UserRecord): Promise<PublicProvider[]> {
    const saved = await this.store.listProviders(user.id);
    return [demoPublicProvider(), ...saved.map(toPublicProvider)];
  }

  async saveProvider(
    user: UserRecord,
    input: {
      id?: string;
      preset: string;
      displayName?: string;
      baseUrl?: string;
      apiKey?: string;
      modelId?: string;
    },
  ): Promise<PublicProvider> {
    const preset = normalizePreset(input.preset);
    const info = presetInfo(preset);
    const existing = input.id ? await this.store.getProvider(user.id, input.id) : null;
    if (input.id && !existing) throw new AppError("模型配置不存在", 404);
    const apiKey = input.apiKey?.trim() ? input.apiKey.trim() : existing?.apiKey ?? "";
    if (!apiKey) throw new AppError("请填写 API Key");
    const modelId = (input.modelId ?? existing?.modelId ?? info.defaultModel).trim();
    if (!modelId) throw new AppError("请填写 model_id");
    const baseUrl = (input.baseUrl ?? existing?.baseUrl ?? info.baseUrl).trim();
    if (!baseUrl) throw new AppError("请填写 base_url");
    try {
      await assertSafeOutboundUrl(baseUrl);
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : "模型地址不被允许");
    }
    const timestamp = nowIso();
    const record: ProviderRecord = {
      id: existing?.id ?? createId(),
      userId: user.id,
      preset,
      displayName: (input.displayName ?? existing?.displayName ?? info.label).trim() || info.label,
      baseUrl,
      apiKey,
      modelId,
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    await this.store.saveProvider(record);
    return toPublicProvider(record);
  }

  async deleteProvider(user: UserRecord, id: string) {
    const existing = await this.store.getProvider(user.id, id);
    if (!existing) throw new AppError("模型配置不存在", 404);
    await this.store.deleteProvider(user.id, id);
    return { ok: true };
  }

  async listSessions(user: UserRecord, includeArchived = false) {
    return this.store.listChatSessions(user.id, includeArchived);
  }

  async createSession(user: UserRecord, input: { title?: string; agentSlug?: string; providerId?: string }) {
    const agent = input.agentSlug ? await this.hub.getAgent(user, input.agentSlug) : null;
    const resolved = await this.resolveProvider(user, input.providerId ?? DEMO_PROVIDER_ID);
    const timestamp = nowIso();
    const session: ChatSessionRecord = {
      id: createId(),
      userId: user.id,
      title: input.title?.trim() || (agent ? `${agent.name} 对话` : "新对话"),
      agentId: agent?.id ?? null,
      providerId: resolved.publicProvider.id,
      modelId: resolved.publicProvider.modelId,
      isArchived: false,
      transcriptPlain: null,
      transcriptGz: null,
      originalBytes: 0,
      compressedBytes: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await this.store.saveChatSession(session);
    return session;
  }

  async getSession(user: UserRecord, sessionId: string) {
    const session = await this.store.getChatSession(user.id, sessionId);
    if (!session) throw new AppError("对话不存在", 404);
    const messages = await this.loadMessages(user, session);
    const agent = session.agentId ? await this.store.getAgentById(user.id, session.agentId) : null;
    return { session, messages, agent };
  }

  async updateSession(
    user: UserRecord,
    sessionId: string,
    input: { title?: string; agentSlug?: string | null; providerId?: string },
  ) {
    const session = await this.requireActiveSession(user, sessionId);
    if (input.title?.trim()) session.title = input.title.trim();
    if (input.agentSlug !== undefined) {
      session.agentId = input.agentSlug ? (await this.hub.getAgent(user, input.agentSlug)).id : null;
    }
    if (input.providerId) {
      const resolved = await this.resolveProvider(user, input.providerId);
      session.providerId = resolved.publicProvider.id;
      session.modelId = resolved.publicProvider.modelId;
    }
    session.updatedAt = nowIso();
    await this.store.saveChatSession(session);
    return session;
  }

  async sendMessage(
    user: UserRecord,
    sessionId: string,
    input: { content: string; providerId?: string; stream?: boolean },
  ) {
    const session = await this.requireActiveSession(user, sessionId);
    const content = input.content.trim();
    if (!content) throw new AppError("消息不能为空");
    if (content.length > 32_000) throw new AppError("消息过长");
    if (input.providerId) {
      const resolved = await this.resolveProvider(user, input.providerId);
      session.providerId = resolved.publicProvider.id;
      session.modelId = resolved.publicProvider.modelId;
    }
    const resolved = await this.resolveProvider(user, session.providerId);
    const agent = session.agentId ? await this.store.getAgentById(user.id, session.agentId) : null;
    const context = await assembleChatContext({
      store: this.store,
      user,
      agent,
      query: content,
      preset: resolved.publicProvider.preset,
    });

    const userMessage = await this.persistMessage(user, session, "user", content, resolved.publicProvider.id, resolved.publicProvider.modelId);
    if (session.title === "新对话" || session.title.endsWith(" 对话")) {
      session.title = previewText(content, 24);
    }
    session.updatedAt = nowIso();
    await this.store.saveChatSession(session);
    const history = await this.store.listChatMessages(user.id, session.id);
    const llmMessages: LlmMessage[] = [
      { role: "system", content: context.systemPrompt },
      ...history.filter((item) => item.role !== "system").map((item) => ({ role: item.role, content: item.content })),
    ];

    if (input.stream) {
      return {
        stream: true as const,
        session,
        userMessage,
        context,
        resolved,
        llmMessages,
      };
    }

    const reply = await completeChat({
      preset: resolved.publicProvider.preset,
      baseUrl: resolved.baseUrl,
      apiKey: resolved.apiKey,
      modelId: resolved.publicProvider.modelId,
      messages: llmMessages,
    });
    const assistantMessage = await this.persistMessage(
      user,
      session,
      "assistant",
      reply,
      resolved.publicProvider.id,
      resolved.publicProvider.modelId,
    );
    session.updatedAt = nowIso();
    await this.store.saveChatSession(session);
    return { stream: false as const, session, userMessage, assistantMessage, context };
  }

  async finishAssistantStream(
    user: UserRecord,
    session: ChatSessionRecord,
    reply: string,
    providerId: string,
    modelId: string,
  ) {
    const assistantMessage = await this.persistMessage(user, session, "assistant", reply, providerId, modelId);
    session.updatedAt = nowIso();
    await this.store.saveChatSession(session);
    return assistantMessage;
  }

  async saveMessageToMemory(
    user: UserRecord,
    sessionId: string,
    input: { messageId: string; scope?: "shared" | "private"; title?: string },
  ) {
    const { messages, agent } = await this.getSession(user, sessionId);
    if (!agent) throw new AppError("请先为对话挂载一个 Agent");
    const message = messages.find((item) => item.id === input.messageId);
    if (!message) throw new AppError("消息不存在", 404);
    return this.hub.commitMemory(user, {
      agentSlug: agent.slug,
      title: input.title?.trim() || previewText(message.content, 32) || "对话摘录",
      content: message.content,
      scope: input.scope === "private" ? "private" : "shared",
      tags: ["chat"],
    });
  }

  async updateHandoffFromChat(user: UserRecord, sessionId: string) {
    const { messages, agent } = await this.getSession(user, sessionId);
    if (!agent) throw new AppError("请先为对话挂载一个 Agent");
    const base = await this.hub.summarizeAgent(user, { agentSlug: agent.slug });
    const transcript = messages
      .filter((item) => item.role !== "system")
      .slice(-12)
      .map((item) => `${item.role === "user" ? "用户" : "助手"}：${previewText(item.content, 160)}`)
      .join("\n");
    const summary = `${base.summary}\n\n最近对话要点：\n${transcript || "（无）"}`;
    const latest = await this.hub.getAgent(user, agent.slug);
    latest.handoffSummary = summary;
    latest.updatedAt = nowIso();
    await this.store.saveAgent(latest);
    return { type: "handoff_summary" as const, slug: latest.slug, summary, sessionId };
  }

  async archiveSession(user: UserRecord, sessionId: string, archived: boolean) {
    const session = await this.store.getChatSession(user.id, sessionId);
    if (!session) throw new AppError("对话不存在", 404);
    const messages = await this.store.listChatMessages(user.id, session.id);
    if (archived) {
      const transcript = JSON.stringify(
        messages.map((item) => ({ id: item.id, role: item.role, content: item.content, modelId: item.modelId, createdAt: item.createdAt })),
      );
      const packed = await maybeCompressText(transcript);
      session.transcriptPlain = packed.gzipBase64 ? null : packed.plain;
      session.transcriptGz = packed.gzipBase64;
      session.originalBytes = packed.originalBytes;
      session.compressedBytes = packed.compressedBytes;
      for (const message of messages) {
        const packedMessage = await maybeCompressText(message.content);
        message.content = packedMessage.gzipBase64 ? "" : packedMessage.plain;
        message.contentGz = packedMessage.gzipBase64;
        message.originalBytes = packedMessage.originalBytes;
        message.compressedBytes = packedMessage.compressedBytes;
        await this.store.saveChatMessage(message);
      }
    } else {
      session.transcriptPlain = null;
      session.transcriptGz = null;
    }
    session.isArchived = archived;
    session.updatedAt = nowIso();
    await this.store.saveChatSession(session);
    return session;
  }

  async resolveProvider(user: UserRecord, providerId: string) {
    if (!providerId || providerId === DEMO_PROVIDER_ID) {
      return {
        publicProvider: demoPublicProvider(),
        baseUrl: "",
        apiKey: "",
      };
    }
    const record = await this.store.getProvider(user.id, providerId);
    if (!record) throw new AppError("模型配置不存在", 404);
    if (!record.apiKey) throw new AppError("该模型尚未配置 API Key");
    return {
      publicProvider: toPublicProvider(record),
      baseUrl: record.baseUrl,
      apiKey: record.apiKey,
    };
  }

  private async requireActiveSession(user: UserRecord, sessionId: string) {
    const session = await this.store.getChatSession(user.id, sessionId);
    if (!session) throw new AppError("对话不存在", 404);
    if (session.isArchived) throw new AppError("对话已归档，请先取消归档", 409);
    return session;
  }

  private async persistMessage(
    user: UserRecord,
    session: ChatSessionRecord,
    role: ChatMessageRecord["role"],
    content: string,
    providerId: string,
    modelId: string,
  ) {
    const packed = await maybeCompressText(content);
    const message: ChatMessageRecord = {
      id: createId(),
      sessionId: session.id,
      userId: user.id,
      role,
      content: packed.gzipBase64 ? "" : packed.plain,
      contentGz: packed.gzipBase64,
      providerId,
      modelId,
      originalBytes: packed.originalBytes,
      compressedBytes: packed.compressedBytes,
      createdAt: nowIso(),
    };
    await this.store.saveChatMessage(message);
    return { ...message, content };
  }

  private async loadMessages(user: UserRecord, session: ChatSessionRecord) {
    const messages = await this.store.listChatMessages(user.id, session.id);
    if (messages.some((item) => item.content) || !session.isArchived) return messages;
    const transcript = await readCompressedText(session.transcriptPlain ?? "", session.transcriptGz);
    if (!transcript) return messages;
    try {
      const parsed = JSON.parse(transcript) as { id: string; role: ChatMessageRecord["role"]; content: string; modelId: string | null; createdAt: string }[];
      return parsed.map((item) => ({
        id: item.id,
        sessionId: session.id,
        userId: user.id,
        role: item.role,
        content: item.content,
        contentGz: null,
        providerId: session.providerId,
        modelId: item.modelId,
        originalBytes: 0,
        compressedBytes: 0,
        createdAt: item.createdAt,
      }));
    } catch {
      return messages;
    }
  }
}

export function toPublicProvider(record: ProviderRecord): PublicProvider {
  return {
    id: record.id,
    preset: record.preset,
    displayName: record.displayName,
    baseUrl: record.baseUrl,
    modelId: record.modelId,
    apiKeyMasked: maskApiKey(record.apiKey),
    hasApiKey: Boolean(record.apiKey),
    isDemo: false,
  };
}

export function demoPublicProvider(): PublicProvider {
  return {
    id: DEMO_PROVIDER_ID,
    preset: "demo",
    displayName: "Demo 演示模型",
    baseUrl: "",
    modelId: DEMO_MODEL_ID,
    apiKeyMasked: "",
    hasApiKey: false,
    isDemo: true,
  };
}

function normalizePreset(value: string): Exclude<ProviderPreset, "demo"> {
  if (value === "openai" || value === "anthropic" || value === "gemini" || value === "deepseek" || value === "openrouter" || value === "custom") {
    return value;
  }
  throw new AppError("不支持的模型提供商");
}

export { streamChat };
