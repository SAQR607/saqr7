import { test } from "node:test";
import assert from "node:assert/strict";
import { createUpdateHandler, type TelegramUpdate } from "./handler";

const MINI_APP_URL = "https://www.saqr7.tech/admin";
const OWNER_ID = 424242;

function makeHandler(authorizedIds: ReadonlySet<number> = new Set([OWNER_ID])) {
  const sent: Array<{
    chatId: number;
    text: string;
    replyMarkup?: Record<string, unknown>;
  }> = [];
  const handler = createUpdateHandler({
    authorizedIds,
    miniAppUrl: MINI_APP_URL,
    send: async (chatId, text, replyMarkup) => {
      sent.push({ chatId, text, replyMarkup });
    },
  });
  return { handler, sent };
}

function startUpdate(id: number, fromId?: number): TelegramUpdate {
  return {
    update_id: id,
    message: {
      message_id: 1,
      text: "/start",
      chat: { id: 555 },
      ...(fromId !== undefined ? { from: { id: fromId, first_name: "X" } } : {}),
    },
  };
}

test("authorized administrator gets the Mini App button", async () => {
  const { handler, sent } = makeHandler();
  const result = await handler(startUpdate(1, OWNER_ID));
  assert.equal(result, "processed");
  assert.equal(sent.length, 1);
  const keyboard = (sent[0].replyMarkup as {
    inline_keyboard: Array<Array<{ web_app?: { url: string } }>>;
  }).inline_keyboard;
  assert.equal(keyboard[0][0].web_app?.url, MINI_APP_URL);
});

test("unauthorized Telegram user is rejected by numeric ID", async () => {
  const { handler, sent } = makeHandler(new Set([OWNER_ID]));
  const result = await handler(startUpdate(2, 999999));
  assert.equal(result, "processed");
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /Unauthorized/i);
  // No Mini App button for unauthorized users.
  assert.equal(sent[0].replyMarkup, undefined);
});

test("identity spoofing via username does not grant access", async () => {
  const { handler, sent } = makeHandler();
  const update: TelegramUpdate = {
    update_id: 3,
    message: {
      message_id: 2,
      text: "/start",
      chat: { id: 555 },
      from: { id: 999999, first_name: "Owner", username: "saqr_owner" },
    },
  };
  const result = await handler(update);
  assert.equal(result, "processed");
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /Unauthorized/i);
});

test("update without a from id is rejected", async () => {
  const { handler, sent } = makeHandler();
  const result = await handler(startUpdate(4));
  assert.equal(result, "processed");
  assert.match(sent[0].text, /Unauthorized/i);
});

test("duplicate update_ids are processed exactly once", async () => {
  const { handler, sent } = makeHandler();
  const update = startUpdate(42, OWNER_ID);

  assert.equal(await handler(update), "processed");
  assert.equal(await handler(update), "duplicate");
  assert.equal(await handler({ ...update }), "duplicate");
  assert.equal(sent.length, 1, "duplicate update caused a second side effect");
});

test("non-command and non-text messages are ignored", async () => {
  const { handler, sent } = makeHandler();
  const otherCommand: TelegramUpdate = {
    update_id: 5,
    message: { message_id: 3, text: "/status", chat: { id: 555 }, from: { id: OWNER_ID, first_name: "X" } },
  };
  const sticker: TelegramUpdate = {
    update_id: 6,
    message: { message_id: 4, chat: { id: 555 }, from: { id: OWNER_ID, first_name: "X" } },
  };
  assert.equal(await handler(otherCommand), "ignored");
  assert.equal(await handler(sticker), "ignored");
  assert.equal(sent.length, 0);
});

test("the dedup memory stays bounded", async () => {
  const { handler, sent } = makeHandler();
  // 600 distinct updates (MAX_SEEN_UPDATES is 500): oldest entries are evicted,
  // but nothing re-fires because evicted IDs are far behind current traffic.
  for (let i = 0; i < 600; i++) {
    await handler(startUpdate(1000 + i, OWNER_ID));
  }
  assert.equal(sent.length, 600);
  // Re-sending one of the recent (still-seen) updates stays deduplicated.
  assert.equal(await handler(startUpdate(1599, OWNER_ID)), "duplicate");
  assert.equal(sent.length, 600);
});
