import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type Locale = "en" | "de";

const SUPPORTED_LOCALES: Locale[] = ["en", "de"];

let currentLocale: Locale = "en";
const localeCache = new Map<Locale, Record<string, string>>();

export function localesDir(): string {
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(moduleDir, "..", "..", "..", "locales"),
    path.resolve(moduleDir, "..", "..", "locales")
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "en.json"))) return candidate;
  }
  return candidates[0];
}

function loadLocaleFile(locale: Locale): Record<string, string> {
  const cached = localeCache.get(locale);
  if (cached) return cached;
  const file = path.join(localesDir(), `${locale}.json`);
  const data = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, string>;
  localeCache.set(locale, data);
  return data;
}

export function configFilePath(): string {
  const fromEnv = process.env.IBMI_DOCS_CONFIG?.trim();
  if (fromEnv) return path.resolve(fromEnv);
  return path.join(os.homedir(), ".ibmi-docs", "config.json");
}

function readConfigLocale(): string | undefined {
  try {
    const configPath = configFilePath();
    if (!fs.existsSync(configPath)) return undefined;
    const config = JSON.parse(fs.readFileSync(configPath, "utf8")) as { locale?: string };
    return config.locale?.trim() || undefined;
  } catch {
    return undefined;
  }
}

function normalizeLocale(raw?: string): Locale | undefined {
  if (!raw) return undefined;
  const lower = raw.trim().toLowerCase();
  if (lower === "en" || lower.startsWith("en-")) return "en";
  if (lower === "de" || lower.startsWith("de-")) return "de";
  return undefined;
}

export function resolveLocale(opts?: { cliLocale?: string }): Locale {
  const fromCli = normalizeLocale(opts?.cliLocale);
  if (fromCli) return fromCli;
  const fromEnv = normalizeLocale(process.env.IBMI_DOCS_LOCALE);
  if (fromEnv) return fromEnv;
  const fromConfig = normalizeLocale(readConfigLocale());
  if (fromConfig) return fromConfig;
  return "en";
}

export function setLocale(locale: Locale): void {
  if (!SUPPORTED_LOCALES.includes(locale)) {
    throw new Error(`Unsupported locale: ${locale}`);
  }
  currentLocale = locale;
}

export function getLocale(): Locale {
  return currentLocale;
}

export function t(key: string, params?: Record<string, string | number>): string {
  const dict = loadLocaleFile(currentLocale);
  let value = dict[key] ?? loadLocaleFile("en")[key] ?? key;
  if (params) {
    for (const [name, paramValue] of Object.entries(params)) {
      value = value.replace(new RegExp(`\\{${name}\\}`, "g"), String(paramValue));
    }
  }
  return value;
}
