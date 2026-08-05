import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { getLocale, localesDir, resolveLocale, setLocale, t } from "../src/util/i18n.js";

const tempRoots: string[] = [];

afterEach(() => {
  delete process.env.IBMI_DOCS_LOCALE;
  delete process.env.IBMI_DOCS_CONFIG;
  for (const root of tempRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe("i18n", () => {
  it("resolves locale with CLI > env > config > en priority", () => {
    delete process.env.IBMI_DOCS_LOCALE;
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ibmi-docs-i18n-"));
    tempRoots.push(root);
    const configFile = path.join(root, "config.json");
    process.env.IBMI_DOCS_CONFIG = configFile;
    fs.writeFileSync(configFile, JSON.stringify({ locale: "de" }), "utf8");

    expect(resolveLocale()).toBe("de");
    expect(resolveLocale({ cliLocale: "en" })).toBe("en");

    process.env.IBMI_DOCS_LOCALE = "de";
    expect(resolveLocale({ cliLocale: "en" })).toBe("en");
    expect(resolveLocale()).toBe("de");
  });

  it("translates keys for en and de with interpolation", () => {
    setLocale("en");
    expect(getLocale()).toBe("en");
    expect(t("common.errors.question_empty")).toBe("Question cannot be empty.");
    expect(t("postinstall.pack_already_installed", { version: "1.2.3" }))
      .toBe("Data pack 1.2.3 already installed and intact; skipping download.");

    setLocale("de");
    expect(t("cli.doctor.runtime_policy")).toContain("Kein RDi");
    expect(t("postinstall.lock_held", { seconds: 120 })).toContain("120");
  });

  it("loads locale files from package locales directory", () => {
    expect(fs.existsSync(path.join(localesDir(), "en.json"))).toBe(true);
    expect(fs.existsSync(path.join(localesDir(), "de.json"))).toBe(true);
  });
});
