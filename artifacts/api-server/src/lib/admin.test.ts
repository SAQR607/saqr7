import { test } from "node:test";
import assert from "node:assert/strict";
import { can, resolveAdminRole } from "./admin";

const OWNER = 100;
const SUPERVISOR = 200;
const STRANGER = 300;

const owners = new Set([OWNER]);
const supervisors = new Set([SUPERVISOR]);

test("owner resolves to the owner role with full permissions", () => {
  assert.equal(resolveAdminRole(owners, supervisors, OWNER), "owner");
  assert.ok(can("owner", "courses:read"));
  assert.ok(can("owner", "courses:write"));
  assert.ok(can("owner", "courses:publish"));
  assert.ok(can("owner", "courses:archive"));
});

test("supervisor gets a DISTINCT, smaller permission set", () => {
  assert.equal(resolveAdminRole(owners, supervisors, SUPERVISOR), "supervisor");
  assert.ok(can("supervisor", "courses:read"));
  assert.ok(can("supervisor", "courses:write"));
  // Visibility changes are owner-only — being allowlisted is NOT enough.
  assert.equal(can("supervisor", "courses:publish"), false);
  assert.equal(can("supervisor", "courses:archive"), false);
});

test("unknown identities get no role at all", () => {
  assert.equal(resolveAdminRole(owners, supervisors, STRANGER), null);
  assert.equal(resolveAdminRole(owners, supervisors, -1), null);
});

test("an ID on both lists is owner (explicit owner entry wins)", () => {
  const both = new Set([OWNER]);
  assert.equal(resolveAdminRole(both, both, OWNER), "owner");
});
