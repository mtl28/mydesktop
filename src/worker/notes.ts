import { maybeCompressText } from "../shared/compression.js";
import { folderAncestors, noteExcerpt, parseWikilinks, toObsidianMarkdown } from "../shared/notes.js";
import { createId, nowIso, scoreText, slugify, uniqueTags } from "../shared/text.js";
import type { NoteFolderRecord, NoteRecord, UserRecord, Visibility } from "../shared/types.js";
import { AppError } from "./services.js";
import type { DataStore } from "./store/types.js";

export interface NoteInput {
  id?: string;
  slug?: string;
  title: string;
  folder?: string;
  tags?: string[];
  isStarred?: boolean;
  visibility?: Visibility;
  sourcePlatform?: string;
  sourceModel?: string;
  sourceAgentId?: string | null;
  citationRef?: string;
  content: string;
}

export interface NoteListFilter {
  query?: string;
  folder?: string;
  tag?: string;
  starred?: boolean;
  includeArchived?: boolean;
}

export class NotesVault {
  constructor(private store: DataStore) {}

  async listNotes(user: UserRecord, filter: NoteListFilter = {}) {
    const notes = await this.store.listNotes(user.id, filter.includeArchived);
    return notes.filter((note) => {
      if (filter.folder && note.folder !== filter.folder && !note.folder.startsWith(`${filter.folder}/`)) return false;
      if (filter.tag && !note.tags.includes(filter.tag)) return false;
      if (filter.starred && !note.isStarred) return false;
      if (filter.query) {
        const blob = `${note.title} ${note.excerpt} ${note.content} ${note.folder} ${note.tags.join(" ")} ${note.citationRef}`;
        return scoreText(blob, filter.query) > 0;
      }
      return true;
    });
  }

  async listFolders(user: UserRecord) {
    const folders = await this.store.listNoteFolders(user.id);
    const notes = await this.store.listNotes(user.id, true);
    const paths = new Set(folders.map((item) => item.path));
    for (const note of notes) {
      for (const path of folderAncestors(note.folder)) paths.add(path);
    }
    return [...paths].sort((a, b) => a.localeCompare(b, "zh"));
  }

  async createFolder(user: UserRecord, path: string) {
    const normalized = folderAncestors(path).at(-1);
    if (!normalized) throw new AppError("文件夹路径不能为空");
    for (const ancestor of folderAncestors(normalized)) {
      await this.store.saveNoteFolder({
        id: createId(),
        userId: user.id,
        path: ancestor,
        createdAt: nowIso(),
      });
    }
    return { path: normalized };
  }

  async getNote(user: UserRecord, idOrSlug: string) {
    const note = (await this.store.getNote(user.id, idOrSlug)) ?? (await this.store.getNoteBySlug(user.id, idOrSlug));
    if (!note) throw new AppError("笔记不存在", 404);
    const backlinks = await this.backlinksFor(user, note);
    return { note, backlinks };
  }

  async saveNote(user: UserRecord, input: NoteInput): Promise<NoteRecord> {
    if (!input.title?.trim()) throw new AppError("标题不能为空");
    if ((input.content ?? "").length > 400_000) throw new AppError("笔记内容过长");
    const slug = slugify(input.slug || input.title);
    const existing =
      (input.id ? await this.store.getNote(user.id, input.id) : null) ?? (await this.store.getNoteBySlug(user.id, slug));
    const packed = await maybeCompressText(input.content ?? "");
    const timestamp = nowIso();
    const folder = (input.folder ?? existing?.folder ?? "").trim();
    if (folder) await this.createFolder(user, folder);
    const note: NoteRecord = {
      id: existing?.id ?? createId(),
      userId: user.id,
      slug,
      title: input.title.trim(),
      folder,
      tags: uniqueTags(input.tags ?? existing?.tags),
      isStarred: input.isStarred ?? existing?.isStarred ?? false,
      isArchived: existing?.isArchived ?? false,
      visibility: input.visibility ?? existing?.visibility ?? "private",
      sourcePlatform: input.sourcePlatform ?? existing?.sourcePlatform ?? "",
      sourceModel: input.sourceModel ?? existing?.sourceModel ?? "",
      sourceAgentId: input.sourceAgentId === undefined ? existing?.sourceAgentId ?? null : input.sourceAgentId,
      citationRef: input.citationRef ?? existing?.citationRef ?? "",
      wikilinks: parseWikilinks(input.content ?? ""),
      excerpt: noteExcerpt(input.content ?? ""),
      content: packed.gzipBase64 ? "" : packed.plain,
      contentGzip: packed.gzipBase64,
      originalBytes: packed.originalBytes,
      compressedBytes: packed.compressedBytes,
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    await this.store.saveNote(note);
    return { ...note, content: input.content ?? "" };
  }

  async updateNoteMeta(
    user: UserRecord,
    id: string,
    patch: Partial<Pick<NoteRecord, "isStarred" | "isArchived" | "folder" | "tags" | "visibility">>,
  ) {
    const current = await this.getNote(user, id);
    return this.saveNote(user, {
      id: current.note.id,
      slug: current.note.slug,
      title: current.note.title,
      folder: patch.folder ?? current.note.folder,
      tags: patch.tags ?? current.note.tags,
      isStarred: patch.isStarred ?? current.note.isStarred,
      visibility: patch.visibility ?? current.note.visibility,
      sourcePlatform: current.note.sourcePlatform,
      sourceModel: current.note.sourceModel,
      sourceAgentId: current.note.sourceAgentId,
      citationRef: current.note.citationRef,
      content: current.note.content,
    }).then(async (note) => {
      if (patch.isArchived !== undefined) {
        note.isArchived = patch.isArchived;
        note.updatedAt = nowIso();
        const packed = await maybeCompressText(note.content);
        note.content = packed.gzipBase64 ? "" : packed.plain;
        note.contentGzip = packed.gzipBase64;
        note.originalBytes = packed.originalBytes;
        note.compressedBytes = packed.compressedBytes;
        await this.store.saveNote(note);
        return { ...note, content: packed.plain };
      }
      return note;
    });
  }

  async exportMarkdown(user: UserRecord, id: string) {
    const { note } = await this.getNote(user, id);
    return {
      filename: `${note.slug || "note"}.md`,
      markdown: toObsidianMarkdown(note),
    };
  }

  async resolveWikilink(user: UserRecord, title: string) {
    const notes = await this.store.listNotes(user.id, true);
    const found = notes.find((note) => note.title === title || note.slug === slugify(title));
    return found ?? null;
  }

  private async backlinksFor(user: UserRecord, note: NoteRecord) {
    const notes = await this.store.listNotes(user.id, true);
    return notes
      .filter((item) => item.id !== note.id)
      .filter((item) => item.wikilinks.includes(note.title) || item.wikilinks.includes(note.slug))
      .map((item) => ({ id: item.id, slug: item.slug, title: item.title, folder: item.folder }));
  }
}

export type { NoteFolderRecord };
