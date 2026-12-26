import type {
  AgentRecord,
  CategoryRecord,
  ChatMessageRecord,
  ChatSessionRecord,
  CommitRecord,
  DashboardStats,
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

export interface ListAgentsFilter {
  category?: string;
  tag?: string;
  query?: string;
  includeArchived?: boolean;
}

export interface ListNotesFilter {
  includeArchived?: boolean;
}

export interface SearchFilter {
  query: string;
  agentId?: string | null;
  includeArchived?: boolean;
  limit?: number;
}

export interface DataStore {
  getUserById(userId: string): Promise<UserRecord | null>;
  ensureUser(user: UserRecord): Promise<UserRecord>;

  listCategories(userId: string): Promise<CategoryRecord[]>;
  upsertCategory(userId: string, name: string): Promise<CategoryRecord>;

  listAgents(userId: string, filter?: ListAgentsFilter): Promise<AgentRecord[]>;
  getAgentBySlug(userId: string, slug: string): Promise<AgentRecord | null>;
  getAgentById(userId: string, id: string): Promise<AgentRecord | null>;
  getSharedAgentBySlug(slug: string): Promise<AgentRecord | null>;
  saveAgent(agent: AgentRecord): Promise<AgentRecord>;

  listCommits(userId: string, agentId: string): Promise<CommitRecord[]>;
  getCommit(userId: string, commitId: string): Promise<CommitRecord | null>;
  saveCommit(commit: CommitRecord): Promise<CommitRecord>;

  listMemories(userId: string, agentId: string, includeArchived?: boolean): Promise<MemoryRecord[]>;
  getMemory(userId: string, id: string): Promise<MemoryRecord | null>;
  saveMemory(memory: MemoryRecord): Promise<MemoryRecord>;

  listKnowledge(userId: string, agentId?: string | null, includeArchived?: boolean): Promise<KnowledgeRecord[]>;
  getKnowledge(userId: string, id: string): Promise<KnowledgeRecord | null>;
  saveKnowledge(item: KnowledgeRecord): Promise<KnowledgeRecord>;
  replaceChunks(itemId: string, chunks: KnowledgeChunk[]): Promise<void>;
  listChunks(userId: string, itemId: string): Promise<KnowledgeChunk[]>;
  search(userId: string, filter: SearchFilter): Promise<SearchHit[]>;

  listTokens(userId: string): Promise<TokenRecord[]>;
  getTokenByHash(hash: string): Promise<TokenRecord | null>;
  saveToken(token: TokenRecord): Promise<TokenRecord>;

  stats(userId: string): Promise<DashboardStats>;
  uploadFile?(userId: string, path: string, bytes: Uint8Array, mimeType: string): Promise<string>;

  listProviders(userId: string): Promise<ProviderRecord[]>;
  getProvider(userId: string, id: string): Promise<ProviderRecord | null>;
  saveProvider(provider: ProviderRecord): Promise<ProviderRecord>;
  deleteProvider(userId: string, id: string): Promise<void>;

  listChatSessions(userId: string, includeArchived?: boolean): Promise<ChatSessionRecord[]>;
  getChatSession(userId: string, id: string): Promise<ChatSessionRecord | null>;
  saveChatSession(session: ChatSessionRecord): Promise<ChatSessionRecord>;
  listChatMessages(userId: string, sessionId: string): Promise<ChatMessageRecord[]>;
  saveChatMessage(message: ChatMessageRecord): Promise<ChatMessageRecord>;

  listNotes(userId: string, includeArchived?: boolean): Promise<NoteRecord[]>;
  getNote(userId: string, id: string): Promise<NoteRecord | null>;
  getNoteBySlug(userId: string, slug: string): Promise<NoteRecord | null>;
  saveNote(note: NoteRecord): Promise<NoteRecord>;
  listNoteFolders(userId: string): Promise<NoteFolderRecord[]>;
  saveNoteFolder(folder: NoteFolderRecord): Promise<NoteFolderRecord>;
}
