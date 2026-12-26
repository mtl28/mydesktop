import { readCompressedText } from "../../shared/compression";
import type { CommitRecord, KnowledgeRecord, MemoryRecord } from "../../shared/types";

export async function hydrateMemory(memory: MemoryRecord): Promise<MemoryRecord> {
  const content = await readCompressedText(memory.content, memory.contentGz);
  return { ...memory, content };
}

export async function hydrateKnowledge(item: KnowledgeRecord): Promise<KnowledgeRecord> {
  const content = await readCompressedText(item.content, item.contentGz);
  return { ...item, content };
}

export async function hydrateCommit(commit: CommitRecord): Promise<CommitRecord> {
  if (commit.snapshotGz) {
    const snapshot = await readCompressedText(commit.snapshotPlain ?? "", commit.snapshotGz);
    return { ...commit, snapshotPlain: snapshot };
  }
  return commit;
}
