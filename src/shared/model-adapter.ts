import type { Skill, TargetModel } from "./types.js";

export function normalizeTargetModel(value: string | undefined | null): TargetModel {
  const v = (value ?? "generic").toLowerCase();
  if (v === "claude" || v === "gpt" || v === "gemini" || v === "generic") return v;
  if (v.includes("claude")) return "claude";
  if (v.includes("gpt") || v.includes("openai") || v.includes("chatgpt")) return "gpt";
  if (v.includes("gemini") || v.includes("google")) return "gemini";
  if (v.includes("cursor")) return "generic";
  return "generic";
}

export function formatSkills(skills: Skill[]): string {
  if (!skills.length) return "(none)";
  return skills
    .map((skill, index) => {
      const title = skill.name || `skill-${index + 1}`;
      return `## ${title}\n${skill.description ? `${skill.description}\n` : ""}${skill.instructions}`.trim();
    })
    .join("\n\n");
}

export function adaptInstructions(options: {
  targetModel: TargetModel;
  name: string;
  persona: string;
  skills: Skill[];
  handoffSummary: string;
}): string {
  const { targetModel, name, persona, skills, handoffSummary } = options;
  const skillText = formatSkills(skills);
  const summary = handoffSummary.trim() || "(no handoff summary yet)";

  if (targetModel === "claude") {
    return [
      `<agent name="${escapeXml(name)}">`,
      `<persona>\n${persona.trim()}\n</persona>`,
      `<skills>\n${skillText}\n</skills>`,
      `<handoff_summary>\n${summary}\n</handoff_summary>`,
      `</agent>`,
      "Use expand_detail with listed IDs when you need the full original text.",
    ].join("\n\n");
  }

  if (targetModel === "gpt") {
    return [
      `# Agent: ${name}`,
      "You are continuing work as this agent. Follow the persona and skills exactly.",
      `## Persona\n${persona.trim()}`,
      `## Skills\n${skillText}`,
      `## Current state\n${summary}`,
      "Call expand_detail only when an indexed memory or knowledge item is required.",
    ].join("\n\n");
  }

  if (targetModel === "gemini") {
    return [
      `System instruction for agent "${name}":`,
      persona.trim(),
      "Skills and workflows:",
      skillText,
      "Handoff summary:",
      summary,
      "Retrieve full source text on demand via expand_detail; do not invent missing details.",
    ].join("\n\n");
  }

  return [
    `Agent: ${name}`,
    `Persona:\n${persona.trim()}`,
    `Skills:\n${skillText}`,
    `Handoff summary:\n${summary}`,
  ].join("\n\n");
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
