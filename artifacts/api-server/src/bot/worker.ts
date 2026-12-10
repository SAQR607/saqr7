/**
 * Telegram bot worker — long-polling getUpdates loop.
 *
 * Runs as its own process (see package.json "bot" / "bot:dev"), completely
 * separate from the Express API. The token comes only from the environment
 * and is never logged: every error carries the method name, HTTP status and
 * Telegram's description — never the request URL (which embeds the token).
 */
import { botEnv } from "../config/bot-env";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import { createUpdateHandler, type TelegramUpdate } from "./handler";
import { runAdminCommand } from "./commands";
import { commandPayloads, menuButtonPayload } from "./menu";
import { acquirePollLock, type PollLock } from "./lock";

const API_BASE = `https://api.telegram.org/bot${botEnv.TELEGRAM_BOT_TOKEN}`;

class TelegramApiError extends Error {
  constructor(
    readonly method: string,
    readonly status: number,
    description: string,
  ) {
    super(`${method} failed (${status}): ${description}`);
    this.name = "TelegramApiError";
  }
}

async function callApi<T>(
  method: string,
  params: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(`${API_BASE}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(params),
    signal,
  });
  const body = (await res.json()) as {
    ok: boolean;
    result?: T;
    description?: string;
    error_code?: number;
  };
  if (!res.ok || !body.ok) {
    throw new TelegramApiError(
      method,
      body.error_code ?? res.status,
      body.description ?? "unknown error",
    );
  }
  return body.result as T;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

async function main(): Promise<void> {
  // 1) Sanity check — also proves the token works before polling starts.
  const me = await callApi<{ id: number; username: string }>("getMe", {});
  logger.info({ botId: me.id, username: me.username }, "bot identity verified");

  // 2) A configured webhook means another consumer owns updates. Refuse to
  //    start — the webhook is NEVER silently deleted.
  const webhook = await callApi<{ url: string }>("getWebhookInfo", {});
  if (webhook.url) {
    logger.error(
      { webhookUrl: webhook.url },
      "A webhook is configured; refusing to start the polling worker. " +
        "Remove it manually (deleteWebhook) if you really intend to poll.",
    );
    process.exit(1);
  }

  // 2b) Register the command menu (en + ar) and the Mini App menu button.
  //     A failure here must not stop polling — log and continue.
  try {
    const { english, arabic } = commandPayloads();
    await callApi("setMyCommands", { commands: english });
    await callApi("setMyCommands", { commands: arabic, language_code: "ar" });
    await callApi(
      "setChatMenuButton",
      menuButtonPayload(botEnv.TELEGRAM_MINI_APP_URL),
    );
    logger.info("bot command menu and menu button registered");
  } catch (err) {
    logger.warn(
      { message: err instanceof Error ? err.message : String(err) },
      "menu registration failed; polling continues",
    );
  }

  // 3) Single-instance lease: a session-level Postgres advisory lock held on
  //    one dedicated connection. A second worker fails to acquire and exits;
  //    if this process dies, Postgres frees the lock with the connection.
  const lockClient = await pool.connect();
  const lock: PollLock | null = await acquirePollLock(lockClient);
  if (!lock) {
    logger.error("another polling worker holds the advisory lock; exiting");
    process.exit(1);
  }

  const handler = createUpdateHandler({
    authorizedIds: new Set([
      ...botEnv.TELEGRAM_OWNER_ID,
      ...(botEnv.TELEGRAM_SUPERVISOR_ID ?? []),
    ]),
    miniAppUrl: botEnv.TELEGRAM_MINI_APP_URL,
    send: async (chatId, text, replyMarkup) => {
      await callApi("sendMessage", {
        chat_id: chatId,
        text,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
    },
    command: runAdminCommand,
  });

  const controller = new AbortController();
  let running = true;
  let offset = 0;
  let failures = 0;

  const shutdown = (signal: string) => {
    if (!running) return;
    running = false;
    controller.abort(); // aborts the in-flight long poll / backoff sleep
    logger.info({ signal }, "shutdown requested");
  };  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  while (running) {
    try {
      const updates = await callApi<TelegramUpdate[]>(
        "getUpdates",
        {
          offset,
          timeout: botEnv.TELEGRAM_POLL_TIMEOUT_SECONDS,
          allowed_updates: ["message"],
        },
        controller.signal,
      );
      failures = 0;

      for (const update of updates) {
        try {
          await handler(update);
        } catch (err) {
          // Log the message only; advance the offset anyway so one poisoned
          // update can never stall the queue.
          logger.error(
            { updateId: update.update_id, message: (err as Error).message },
            "update handling failed",
          );
        }
        offset = update.update_id + 1;
      }
    } catch (err) {
      if (!running) break;

      failures += 1;
      // Bounded exponential backoff: 1s, 2s, 4s … capped at 60s.
      const delay = Math.min(1000 * 2 ** (failures - 1), 60_000);
      const status = (err as { status?: number }).status;

      if (status === 409) {
        // Telegram allows a single getUpdates consumer per bot: another
        // worker is running. Back off instead of fighting over updates.
        logger.warn({ delay }, "another polling worker is active; backing off");
      } else {
        logger.error(
          { status, message: (err as Error).message, delay },
          "poll failed; backing off",
        );
      }
      await sleep(delay, controller.signal);
    }
  }

  logger.info("bot worker stopped");
  await lock.release();
  await pool.end();
  process.exit(0);
}

main().catch((err: unknown) => {
  // Message only — never the token-bearing API URL.
  logger.error(
    { message: err instanceof Error ? err.message : String(err) },
    "bot worker failed to start",
  );
  process.exit(1);
});
