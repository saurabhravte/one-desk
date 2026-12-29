/** Production role passwords for db:init (hosted Postgres such as Neon). */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isLocalDatabase, rolePasswordsFrom, runInitSql, withRolePasswords } from "./init-db";

const strong = (tag: string) => `${tag}-Xq7vR2mL9tK4wZ8pB3nC6yH1`;
const all = {
  APP_MIGRATOR_PASSWORD: strong("m"),
  APP_USER_PASSWORD: strong("u"),
  APP_SYSTEM_PASSWORD: strong("s"),
  APP_CORSAIR_PASSWORD: strong("c"),
};
const initSql = readFileSync(
  path.join(__dirname, "..", "init", "01-roles-and-extensions.sql"),
  "utf8",
);

describe("db:init role passwords", () => {
  it("uses the development passwords when none are set", () => {
    expect(rolePasswordsFrom({})).toBeNull();
  });

  it("needs all four, long enough, and names the variable but never the value", () => {
    expect(() => rolePasswordsFrom({ APP_USER_PASSWORD: strong("u") })).toThrow(
      /Missing: APP_MIGRATOR_PASSWORD, APP_SYSTEM_PASSWORD, APP_CORSAIR_PASSWORD/,
    );
    const short = { ...all, APP_SYSTEM_PASSWORD: "tooShort1" };
    expect(() => rolePasswordsFrom(short)).toThrow(/APP_SYSTEM_PASSWORD is too short/);
    expect(() => rolePasswordsFrom(short)).not.toThrow(/tooShort1/);
  });

  it("puts each production password in place of the development one", () => {
    const passwords = rolePasswordsFrom(all);
    if (!passwords) throw new Error("expected passwords");
    const sql = withRolePasswords(initSql, passwords);
    expect(sql).not.toMatch(/_dev'/);
    expect(sql).toContain(`CREATE ROLE app_system LOGIN BYPASSRLS PASSWORD '${strong("s")}'`);
    expect(sql).toContain(`CREATE ROLE app_user LOGIN NOBYPASSRLS PASSWORD '${strong("u")}'`);
  });

  it("keeps a password with a quote as one SQL value", () => {
    const passwords = rolePasswordsFrom({
      ...all,
      APP_USER_PASSWORD: "it's-a-long-random-pass-99",
    });
    if (!passwords) throw new Error("expected passwords");
    expect(withRolePasswords(initSql, passwords)).toContain(
      "PASSWORD 'it''s-a-long-random-pass-99'",
    );
  });

  it("refuses the development passwords on a database that isn't on this computer", async () => {
    expect(isLocalDatabase("postgres://postgres:pw@localhost:5432/dev")).toBe(true);
    expect(isLocalDatabase("postgres://o:pw@ep-cool-1.aws.neon.tech/neondb")).toBe(false);
    await expect(
      runInitSql("postgres://owner:pw@ep-cool-1.aws.neon.tech/neondb?sslmode=require", {}),
    ).rejects.toThrow(/development role passwords can't be used/);
  });
});
