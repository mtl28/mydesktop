export type Visibility = "private" | "shared";
export type MemoryScope = "shared" | "private";
export type TargetModel = "claude" | "gpt" | "gemini" | "generic";
export type ItemKind = "agent" | "memory" | "knowledge" | "chat" | "note";
export type ProviderPreset = "openai" | "anthropic" | "gemini" | "deepseek" | "openrouter" | "custom" | "demo";
export type ChatRole = "system" | "user" | "assistant";
export type ExpandKind = "memory" | "knowledge" | "commit" | "agent";

export interface Skill {
  name: string;
  description: string;
  instructions: string;
}

export interface CanonicalMemory {
  title: string;
  content: string;
  tags: string[];
  category: string;
}

export interface CanonicalKnowledge {
  title: string;
  content: string;
  tags: string[];
  category: string;
  sourceType: string;
}

export interface CanonicalSnapshot {
  version: 1;
  slug: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  visibility: Visibility;
  persona: string;
  skills: Skill[];
  sourcePlatform: string;
  sourceModel: string;
  sourceAgentId: string;
  sharedMemories: CanonicalMemory[];
  knowledge: CanonicalKnowledge[];
  limits: string[];
}

export interface AgentRecord {
  id: string;
  userId: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  visibility: Visibility;
  isArchived: boolean;
  persona: string;
  skills: Skill[];
  canonical: CanonicalSnapshot;
  currentCommitId: string | null;
  handoffSummary: string;
  createdAt: string;
  updatedAt: string;
}

export interface CommitRecord {
  id: string;
  agentId: string;
  userId: string;
  message: string;
  persona: string;
  skills: Skill[];
  snapshotPlain: string | null;
  snapshotGz: string | null;
  originalBytes: number;
  compressedBytes: number;
  parentCommitId: string | null;
  createdAt: string;
}

export interface MemoryRecord {
  id: string;
  userId: string;
  agentId: string;
  scope: MemoryScope;
  title: string;
  content: string;
  contentGz: string | null;
  tags: string[];
  category: string;
  isArchived: boolean;
  originalBytes: number;
  compressedBytes: number;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeRecord {
  id: string;
  userId: string;
  agentId: string | null;
  title: string;
  sourceType: string;
  fileName: string | null;
  mimeType: string | null;
  storagePath: string | null;
  content: string;
  contentGz: string | null;
  tags: string[];
  category: string;
  isArchived: boolean;
  originalBytes: number;
  compressedBytes: number;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeChunk {
  id: string;
  knowledgeItemId: string;
  userId: string;
  chunkIndex: number;
  content: string;
  embedding: number[] | null;
}

export interface CategoryRecord {
  id: string;
  userId: string;
  name: string;
  slug: string;
  sortOrder: number;
  createdAt: string;
}

export interface TokenRecord {
  id: string;
  userId: string;
  name: string;
  tokenHash: string;
  tokenPrefix: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface UserRecord {
  id: string;
  email: string;
  displayName: string;
}

export interface CompressionStats {
  originalBytes: number;
  compressedBytes: number;
  savedBytes: number;
  savedRatio: number;
}

export interface DashboardStats {
  activeAgents: number;
  archivedAgents: number;
  memoryCount: number;
  knowledgeCount: number;
  compression: CompressionStats;
}

export interface SearchHit {
  kind: "knowledge" | "memory";
  id: string;
  itemId: string;
  agentId: string | null;
  title: string;
  snippet: string;
  score: number;
  isArchived: boolean;
}

export interface CompactIndexEntry {
  id: string;
  title: string;
  preview: string;
  tags: string[];
  scope?: MemoryScope;
  sourceType?: string;
  originalBytes: number;
  compressedBytes: number;
}

export interface PullBundle {
  slug: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  visibility: Visibility;
  targetModel: TargetModel;
  persona: string;
  skills: Skill[];
  formattedInstructions: string;
  handoffSummary: string;
  commitId: string | null;
  memoryIndex: CompactIndexEntry[];
  knowledgeIndex: CompactIndexEntry[];
  canonical: CanonicalSnapshot;
  adaptation: {
    targetModel: TargetModel;
    formattedInstructions: string;
  };
  note: string;
}

export interface ProviderRecord {
  id: string;
  userId: string;
  preset: Exclude<ProviderPreset, "demo">;
  displayName: string;
  baseUrl: string;
  apiKey: string;
  modelId: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicProvider {
  id: string;
  preset: ProviderPreset;
  displayName: string;
  baseUrl: string;
  modelId: string;
  apiKeyMasked: string;
  hasApiKey: boolean;
  isDemo: boolean;
}

export interface ChatSessionRecord {
  id: string;
  userId: string;
  title: string;
  agentId: string | null;
  providerId: string;
  modelId: string;
  isArchived: boolean;
  transcriptPlain: string | null;
  transcriptGz: string | null;
  originalBytes: number;
  compressedBytes: number;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageRecord {
  id: string;
  sessionId: string;
  userId: string;
  role: ChatRole;
  content: string;
  contentGz: string | null;
  providerId: string | null;
  modelId: string | null;
  originalBytes: number;
  compressedBytes: number;
  createdAt: string;
}

export interface ChatContextBundle {
  targetModel: TargetModel;
  systemPrompt: string;
  agentSlug: string | null;
  memoryIds: string[];
  knowledgeIds: string[];
}

export interface NoteRecord {
  id: string;
  userId: string;
  slug: string;
  title: string;
  folder: string;
  tags: string[];
  isStarred: boolean;
  isArchived: boolean;
  visibility: Visibility;
  sourcePlatform: string;
  sourceModel: string;
  sourceAgentId: string | null;
  citationRef: string;
  wikilinks: string[];
  excerpt: string;
  content: string;
  contentGzip: string | null;
  originalBytes: number;
  compressedBytes: number;
  createdAt: string;
  updatedAt: string;
}

export interface NoteFolderRecord {
  id: string;
  userId: string;
  path: string;
  createdAt: string;
}

export interface EnvBindings {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  OPENAI_API_KEY?: string;
  EMBEDDING_MODEL?: string;
  PUBLIC_ORIGIN?: string;
  ASSETS?: Fetcher;
}
