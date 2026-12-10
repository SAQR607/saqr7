import { test } from "node:test";
import assert from "node:assert/strict";
import {
  commandPayloads,
  HELP_TEXT,
  menuButtonPayload,
  quickActionFor,
  quickKeyboard,
} from "./menu";
import { createUpdateHandler, type TelegramUpdate } from "./handler";

const MINI_APP_URL = "https://www.saqr7.tech/admin";
const OWNER_ID = 424242;

test("quick keyboard: 4x2 layout, web_app buttons deep-link to real screens", () => {
  const rows = quickKeyboard(MINI_APP_URL);
  assert.equal(rows.length, 4);
  for (const row of rows) assert.equal(row.length, 2);
  const urls = rows.flat().filter((b) => b.web_app).map((b) => b.web_app!.url);
  assert.deepEqual(urls, [
    MINI_APP_URL,
    `${MINI_APP_URL}/finance`,
    `${MINI_APP_URL}/courses`,
    `${MINI_APP_URL}/support`,
  ]);
});

test("every keyboard label maps to a real action; unknown labels map to null", () => {
  const rows = quickKeyboard(MINI_APP_URL);
  for (const btn of rows.flat()) {
    assert.notEqual(
      quickActionFor(btn.text, MINI_APP_URL),
      null,
      `label ${btn.text} has no action`,
    );
  }
  assert.equal(quickActionFor("something else", MINI_APP_URL), null);
  const bookings = quickActionFor("📅 Bookings", MINI_APP_URL);
  assert.deepEqual(bookings, { kind: "command", name: "bookings", arg: "" });
  const content = quickActionFor("📝 Content", MINI_APP_URL);
  assert.deepEqual(content, { kind: "command", name: "blog", arg: "list" });
});

test("command payloads: same command set in English and Arabic", () => {
  const { english, arabic } = commandPayloads();
  assert.deepEqual(
    english.map((c) => c.command),
    arabic.map((c) => c.command),
  );
  assert.ok(english.some((c) => c.command === "start"));
  assert.ok(english.some((c) => c.command === "help"));
  for (const c of [...english, ...arabic]) {
    assert.ok(c.description.length > 0 && c.description.length <= 256);
  }
});

test("menu button opens the Mini App", () => {
  assert.deepEqual(menuButtonPayload(MINI_APP_URL), {
    web_app: { url: MINI_APP_URL },
  });
});

// ── handler integration ─────────────────────────────────────────────────────

function makeHandler(authorizedIds: ReadonlySet<number> = new Set([OWNER_ID])) {
  const sent: Array<{
    chatId: number;
    text: string;
    replyMarkup?: Record<string, unknown>;
  }> = [];
  const calls: Array<{ name: string; arg: string }> = [];
  const handler = createUpdateHandler({
    authorizedIds,
    miniAppUrl: MINI_APP_URL,
    send: async (chatId, text, replyMarkup) => {
      sent.push({ chatId, text, replyMarkup });
    },
    command: async (name, arg) => {
      calls.push({ name, arg });
      return `ok:${name}:${arg}`;
    },
  });
  return { handler, sent, calls };
}

function textUpdate(id: number, text: string, fromId?: number): TelegramUpdate {
  return {
    update_id: id,
    message: {
      message_id: 1,
      text,
      chat: { id: 555 },
      ...(fromId !== undefined ? { from: { id: fromId, first_name: "X" } } : {}),
    },
  };
}

test("authorized quick-action press executes the mapped command", async () => {
  const { handler, sent, calls } = makeHandler();
  assert.equal(await handler(textUpdate(1, "📅 Bookings", OWNER_ID)), "processed");
  assert.deepEqual(calls, [{ name: "bookings", arg: "" }]);
  assert.equal(sent[0].text, "ok:bookings:");
});

test("unauthorized quick-action press is silently ignored", async () => {
  const { handler, sent, calls } = makeHandler();
  assert.equal(await handler(textUpdate(2, "📅 Bookings", 999999)), "ignored");
  assert.equal(calls.length, 0);
  assert.equal(sent.length, 0);
});

test("unrelated plain text stays ignored", async () => {
  const { handler, sent } = makeHandler();
  assert.equal(await handler(textUpdate(3, "hello there", OWNER_ID)), "ignored");
  assert.equal(sent.length, 0);
});

test("/help answers with the real command list", async () => {
  const { handler, sent } = makeHandler();
  assert.equal(await handler(textUpdate(4, "/help", OWNER_ID)), "processed");
  assert.equal(sent[0].text, HELP_TEXT);
});

test("/help from an unauthorized user is ignored", async () => {
  const { handler, sent } = makeHandler();
  assert.equal(await handler(textUpdate(5, "/help", 999999)), "ignored");
  assert.equal(sent.length, 0);
});

test("/start attaches both the inline launch button and the persistent keyboard", async () => {
  const { handler, sent } = makeHandler();
  await handler(textUpdate(6, "/start", OWNER_ID));
  const markup = sent[0].replyMarkup as {
    inline_keyboard: Array<Array<{ web_app?: { url: string } }>>;
    keyboard: Array<Array<{ text: string; web_app?: { url: string } }>>;
    resize_keyboard: boolean;
  };
  assert.equal(markup.inline_keyboard[0][0].web_app?.url, MINI_APP_URL);
  assert.equal(markup.keyboard.length, 4);
  assert.equal(markup.resize_keyboard, true);
});
