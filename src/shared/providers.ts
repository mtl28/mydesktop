import type { ProviderPreset, TargetModel } from "./types.js";

export const DEMO_PROVIDER_ID = "demo";
export const DEMO_MODEL_ID = "demo-mock";

export interface ProviderPresetInfo {
  preset: Exclude<ProviderPreset, "demo">;
  label: string;
  baseUrl: string;
  defaultModel: string;
  apiStyle: "openai" | "anthropic" | "gemini";
}

export const PROVIDER_PRESETS: ProviderPresetInfo[] = [
  { preset: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", defaultModel: "gpt-4.1-mini", apiStyle: "openai" },
  { preset: "anthropic", label: "Anthropic (Claude)", baseUrl: "https://api.anthropic.com", defaultModel: "claude-sonnet-4-5", apiStyle: "anthropic" },
  { preset: "gemini", label: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta", defaultModel: "gemini-2.0-flash", apiStyle: "gemini" },
  { preset: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", defaultModel: "deepseek-chat", apiStyle: "openai" },
  { preset: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", defaultModel: "openai/gpt-4.1-mini", apiStyle: "openai" },
  { preset: "custom", label: "Custom OpenAI-compatible", baseUrl: "", defaultModel: "", apiStyle: "openai" },
];

export function presetInfo(preset: string): ProviderPresetInfo {
  return PROVIDER_PRESETS.find((item) => item.preset === preset) ?? PROVIDER_PRESETS[PROVIDER_PRESETS.length - 1]!;
}

export function maskApiKey(apiKey: string): string {
  const key = apiKey.trim();
  if (!key) return "";
  if (key.length <= 8) return "****";
  return `${key.slice(0, 3)}****${key.slice(-4)}`;
}

export function targetModelFromPreset(preset: ProviderPreset): TargetModel {
  if (preset === "anthropic") return "claude";
  if (preset === "gemini") return "gemini";
  if (preset === "openai" || preset === "deepseek" || preset === "openrouter") return "gpt";
  return "generic";
}

export function apiStyleFromPreset(preset: ProviderPreset): "openai" | "anthropic" | "gemini" | "demo" {
  if (preset === "demo") return "demo";
  return presetInfo(preset).apiStyle;
}
