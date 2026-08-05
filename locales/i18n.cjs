"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const SUPPORTED_LOCALES = ["en", "de"];

let currentLocale = "en";
const localeCache = new Map();

function localesDir() {
  const candidates = [
    path.resolve(__dirname),
    path.resolve(__dirname, "..", "locales")
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "en.json"))) return candidate;
  }
  return candidates[0];
}

function loadLocaleFile(locale) {
  if (localeCache.has(locale)) return localeCache.get(locale);
  const file = path.join(localesDir(), `${locale}.json`);
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  localeCache.set(locale, data);
  return data;
}

function configFilePath() {
  const fromEnv = process.env.IBMI_DOCS_CONFIG?.trim();
  if (fromEnv) return path.resolve(fromEnv);
  return path.join(os.homedir(), ".ibmi-docs", "config.json");
}

function readConfigLocale() {
  try {
    const configPath = configFilePath();
    if (!fs.existsSync(configPath)) return undefined;
    const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    return config.locale?.trim() || undefined;
  } catch {
    return undefined;
  }
}

function normalizeLocale(raw) {
  if (!raw) return undefined;
  const lower = raw.trim().toLowerCase();
  if (lower === "en" || lower.startsWith("en-")) return "en";
  if (lower === "de" || lower.startsWith("de-")) return "de";
  return undefined;
}

function resolveLocale(opts = {}) {
  const fromCli = normalizeLocale(opts.cliLocale);
  if (fromCli) return fromCli;
  const fromEnv = normalizeLocale(process.env.IBMI_DOCS_LOCALE);
  if (fromEnv) return fromEnv;
  const fromConfig = normalizeLocale(readConfigLocale());
  if (fromConfig) return fromConfig;
  return "en";
}

function setLocale(locale) {
  if (!SUPPORTED_LOCALES.includes(locale)) {
    throw new Error(`Unsupported locale: ${locale}`);
  }
  currentLocale = locale;
}

function getLocale() {
  return currentLocale;
}

function t(key, params) {
  const dict = loadLocaleFile(currentLocale);
  let value = dict[key] ?? loadLocaleFile("en")[key] ?? key;
  if (params) {
    for (const [name, paramValue] of Object.entries(params)) {
      value = value.replace(new RegExp(`\\{${name}\\}`, "g"), String(paramValue));
    }
  }
  return value;
}

module.exports = {
  resolveLocale,
  setLocale,
  getLocale,
  t,
  localesDir
};
