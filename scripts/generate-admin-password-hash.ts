import { hashAdminPassword } from "../lib/admin-password";

const password = process.env.ADMIN_PASSWORD;
if (!password) {
  throw new Error(
    "Set ADMIN_PASSWORD only in this operator process before generating the server-only hash.",
  );
}

const encoded = await hashAdminPassword(password);
process.stdout.write(`${encoded}\n`);
