import { readCompressedText } from "../../shared/compression";
import type { ChatMessageRecord, ChatSessionRecord, CommitRecord, KnowledgeRecord, MemoryRecord } from "../../shared/types";

export async function hydrateMemory(memory: MemoryRecord): Promise<MemoryRecord> {
  const content = await readCompressedText(memory.content, memory.contentGz);
  return { ...memory, content };
}

export async function hydrateKnowledge(item: KnowledgeRecord): Promise<KnowledgeRecord> {
  const content = await readCompressedText(item.content, item.contentGz);
  return { ...item, content };
}

export async function hydrateChatMessage(message: ChatMessageRecord): Promise<ChatMessageRecord> {
  const content = await readCompressedText(message.content, message.contentGz);
  return { ...message, content };
}

export async function hydrateChatSession(session: ChatSessionRecord): Promise<ChatSessionRecord> {
  if (!session.transcriptGz) return session;
  const transcriptPlain = await readCompressedText(session.transcriptPlain ?? "", session.transcriptGz);
  return { ...session, transcriptPlain };
}

export async function hydrateCommit(commit: CommitRecord): Promise<CommitRecord> {
  if (commit.snapshotGz) {
    const snapshot = await readCompressedText(commit.snapshotPlain ?? "", commit.snapshotGz);
    return { ...commit, snapshotPlain: snapshot };
  }
  return commit;
}
