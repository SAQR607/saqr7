import { test } from "node:test";
import assert from "node:assert/strict";
import { extractLaunchData } from "./launchData.ts";

test("extracts tgWebAppData from the query and cleans the URL", () => {
  const href =
    "https://www.saqr7.tech/admin?tgWebAppData=auth_date%3D1%26hash%3Dabc&keep=1";
  const { data, cleaned } = extractLaunchData(href);
  assert.equal(data, "auth_date=1&hash=abc");
  assert.equal(cleaned, "https://www.saqr7.tech/admin?keep=1");
});

test("extracts tgWebAppData from the hash and cleans the hash", () => {
  const href = "https://www.saqr7.tech/en/admin#tgWebAppData=user%3D%7B%22id%22%3A1%7D&x=2";
  const { data, cleaned } = extractLaunchData(href);
  assert.equal(data, 'user={"id":1}');
  assert.equal(cleaned, "https://www.saqr7.tech/en/admin#x=2");
});

test("query wins when both query and hash carry the parameter", () => {
  const href =
    "https://www.saqr7.tech/admin?tgWebAppData=fromQuery#tgWebAppData=fromHash";
  const { data, cleaned } = extractLaunchData(href);
  assert.equal(data, "fromQuery");
  assert.equal(cleaned, "https://www.saqr7.tech/admin");
});

test("missing parameter returns empty data and the original URL", () => {
  const href = "https://www.saqr7.tech/en/admin?ref=nav";
  const { data, cleaned } = extractLaunchData(href);
  assert.equal(data, "");
  assert.equal(cleaned, href);
});

test("malformed URL never throws", () => {
  const { data, cleaned } = extractLaunchData("not a url");
  assert.equal(data, "");
  assert.equal(cleaned, "not a url");
});

test("an empty tgWebAppData value captures nothing but is still stripped", () => {
  const href = "https://www.saqr7.tech/admin?tgWebAppData=";
  const { data, cleaned } = extractLaunchData(href);
  assert.equal(data, "");
  assert.equal(cleaned, "https://www.saqr7.tech/admin");
});
