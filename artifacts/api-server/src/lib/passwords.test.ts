import { test } from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword } from "./passwords";

test("round-trips a correct password", async () => {
  const stored = await hashPassword("correct horse battery staple");
  assert.match(stored, /^scrypt\$\d+\$\d+\$\d+\$/);
  assert.equal(await verifyPassword("correct horse battery staple", stored), true);
});

test("rejects a wrong password", async () => {
  const stored = await hashPassword("hunter2");
  assert.equal(await verifyPassword("hunter3", stored), false);
});

test("rejects a tampered hash", async () => {
  const stored = await hashPassword("secret");
  const parts = stored.split("$");
  // Flip the FIRST character of the key (decide from the first char too —
  // deciding from the last one left the key unchanged whenever it already
  // started with "A", making this assertion flaky).
  const key = parts[5];
  parts[5] = (key.at(0) === "A" ? "B" : "A") + key.slice(1);
  assert.equal(await verifyPassword("secret", parts.join("$")), false);
});

test("rejects malformed stored values without throwing", async () => {
  for (const bad of ["", "plaintext", "scrypt$only$three$parts", "bcrypt$10$abc"]) {
    assert.equal(await verifyPassword("anything", bad), false);
  }
});

test("rejects absurd scrypt parameters in a stored hash", async () => {
  const stored = await hashPassword("x");
  const parts = stored.split("$");
  parts[1] = "999999999"; // N out of bounds
  assert.equal(await verifyPassword("x", parts.join("$")), false);
});
