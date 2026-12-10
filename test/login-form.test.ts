import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const loginFormPath = new URL(
  "../components/account/LoginForm.tsx",
  import.meta.url,
);

test("login form submits credentials through native form semantics", async () => {
  const source = await readFile(loginFormPath, "utf8");

  assert.match(source, /<form className="space-y-5" onSubmit=\{login\}>/);
  assert.match(source, /type="submit"/);
  assert.match(source, /event\.preventDefault\(\)/);
  assert.match(source, /if \(isSubmitting\) return;/);
  assert.doesNotMatch(source, /onClick=\{login\}/);
});

test("login success and error messages use distinct semantic tones", async () => {
  const source = await readFile(loginFormPath, "utf8");

  assert.match(source, /error && <p role="alert"[^>]+red-/);
  assert.match(source, /message && <p role="status"[^>]+emerald-/);
  assert.doesNotMatch(source, /message && <p[^>]+red-/);
});
