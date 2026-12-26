import type { CanonicalKnowledge, CanonicalMemory, CanonicalSnapshot, Skill, Visibility } from "./types.js";

const SECRET_KEYS = /^(api[_-]?key|secret|password|passwd|token|credential|authorization|private[_-]?key)$/i;

export function cloneCanonical(snapshot: CanonicalSnapshot): CanonicalSnapshot {
  return JSON.parse(JSON.stringify(snapshot)) as CanonicalSnapshot;
}

export function emptyCanonical(): CanonicalSnapshot {
  return {
    version: 1,
    slug: "",
    name: "",
    description: "",
    category: "",
    tags: [],
    visibility: "private",
    persona: "",
    skills: [],
    sourcePlatform: "",
    sourceModel: "",
    sourceAgentId: "",
    sharedMemories: [],
    knowledge: [],
    limits: [],
  };
}

export function normalizeSkills(value: unknown): Skill[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 40).map((item, index) => {
    const skill = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    return {
      name: clip(String(skill.name ?? `skill-${index + 1}`), 120),
      description: clip(String(skill.description ?? ""), 2_000),
      instructions: clip(String(skill.instructions ?? ""), 20_000),
    };
  });
}

export function normalizeMemories(value: unknown): CanonicalMemory[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 50).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (hasSecretField(row)) return [];
    const title = clip(String(row.title ?? "").trim(), 200);
    const content = clip(String(row.content ?? ""), 20_000);
    if (!title || !content) return [];
    return [
      {
        title,
        content,
        tags: normalizeTags(row.tags),
        category: clip(String(row.category ?? ""), 80),
      },
    ];
  });
}

export function normalizeKnowledge(value: unknown): CanonicalKnowledge[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 50).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (hasSecretField(row)) return [];
    const title = clip(String(row.title ?? "").trim(), 200);
    const content = clip(String(row.content ?? ""), 50_000);
    if (!title || !content) return [];
    return [
      {
        title,
        content,
        tags: normalizeTags(row.tags),
        category: clip(String(row.category ?? ""), 80),
        sourceType: clip(String(row.sourceType ?? row.source_type ?? "note"), 40),
      },
    ];
  });
}

export function normalizeLimits(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => clip(String(item ?? "").trim(), 400))
    .filter(Boolean)
    .slice(0, 20);
}

export function hasSecretField(value: Record<string, unknown>): boolean {
  return Object.keys(value).some((key) => SECRET_KEYS.test(key));
}

export function rejectSecretPayload(input: Record<string, unknown>): void {
  if (hasSecretField(input)) {
    throw new Error("快照不能包含密钥、Token 或凭据字段");
  }
}

export function assertSnapshotSize(snapshot: CanonicalSnapshot): void {
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot)).byteLength;
  if (bytes > 1_500_000) throw new Error("规范快照过大");
}

function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => clip(String(item).trim(), 40)).filter(Boolean))].slice(0, 20);
}

function clip(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

export function visibilityOf(value: unknown, fallback: Visibility): Visibility {
  return value === "shared" || value === "private" ? value : fallback;
}
