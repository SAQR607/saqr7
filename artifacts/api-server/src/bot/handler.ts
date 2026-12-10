/**
 * Pure update-handling logic for the bot worker — Telegram API calls are
 * injected so tests can exercise authorization and dedup without network.
 */
import { HELP_TEXT, quickActionFor, quickKeyboard } from "./menu";

export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    text?: string;
    chat: { id: number };
    from?: { id: number; first_name?: string; username?: string };
  };
}

export interface UpdateHandlerDeps {
  /** Numeric IDs of administrators (from config/bot-env — never usernames). */
  authorizedIds: ReadonlySet<number>;
  /** HTTPS Mini App URL attached to the /start button. */
  miniAppUrl: string;
  send: (
    chatId: number,
    text: string,
    replyMarkup?: Record<string, unknown>,
  ) => Promise<void>;
  /**
   * Admin schedule commands (M7): /schedule /bookings /cancel /complete
   * /noshow → reply text, or null for unknown commands. Runs only for
   * authorized admins; omitted in tests that don't exercise commands.
   */
  command?: (name: string, arg: string) => Promise<string | null>;
}

export type HandleResult = "processed" | "duplicate" | "ignored";

const MAX_SEEN_UPDATES = 500;

export function createUpdateHandler(deps: UpdateHandlerDeps) {
  // Bounded dedup of update_ids: protects against redelivery when a crash
  // happens before the poll offset advances.
  const seen = new Set<number>();

  return async function handleUpdate(
    update: TelegramUpdate,
  ): Promise<HandleResult> {
    const id = update.update_id;
    if (seen.has(id)) return "duplicate";
    seen.add(id);
    if (seen.size > MAX_SEEN_UPDATES) {
      // Set iteration order is insertion order → drop the oldest entry.
      const oldest = seen.values().next().value;
      if (oldest !== undefined) seen.delete(oldest);
    }

    const message = update.message;
    if (!message) return "ignored";
    const { text, chat } = message;
    if (!text) return "ignored";
    const chatId = chat.id;
    const fromId = message.from?.id;
    const authorized = fromId !== undefined && deps.authorizedIds.has(fromId);

    // Persistent quick-action keyboard press (not a slash command).
    if (!text.startsWith("/")) {
      if (!authorized) return "ignored";
      const action = quickActionFor(text, deps.miniAppUrl);
      if (!action) return "ignored";
      if (action.kind === "help") {
        await deps.send(chatId, HELP_TEXT);
        return "processed";
      }
      if (action.kind === "web_app") {
        // Pressing a web_app keyboard button opens the app directly and
        // never produces a text message; this branch only runs if a client
        // echoed the label — answer with a fresh launch button instead.
        await deps.send(chatId, "Opening the admin panel:", {
          inline_keyboard: [[{ text: "Open", web_app: { url: action.url } }]],
        });
        return "processed";
      }
      if (!deps.command) return "ignored";
      const reply = await deps.command(action.name, action.arg);
      await deps.send(chatId, reply ?? "No results.");
      return "processed";
    }

    // "/cmd@BotName arg..." → name + arg.
    const [head, ...rest] = text.slice(1).split(/\s+/);
    const name = (head ?? "").split("@")[0]!.toLowerCase();

    if (name === "start") {
      if (!authorized) {
        await deps.send(
          chatId,
          "Unauthorized. This bot is restricted to administrators.",
        );
        return "processed";
      }
      await deps.send(
        chatId,
        "Administrator access granted. Open the admin panel:",
        {
          inline_keyboard: [
            [{ text: "Open Admin Panel", web_app: { url: deps.miniAppUrl } }],
          ],
          // Persistent quick actions stay available after /start.
          keyboard: quickKeyboard(deps.miniAppUrl),
          resize_keyboard: true,
        },
      );
      return "processed";
    }

    if (deps.command) {
      // Unauthorized admins get silence — the bot's existence is not
      // advertised to whoever pokes it with a random command.
      if (!authorized) return "ignored";
      if (name === "help") {
        await deps.send(chatId, HELP_TEXT);
        return "processed";
      }
      const reply = await deps.command(name, rest.join(" "));
      await deps.send(
        chatId,
        reply ?? "Unknown command. Try /start, /help, /schedule, /bookings.",
      );
      return "processed";
    }

    // No command layer configured (tests, older worker): ignore silently.
    return "ignored";
  };
}
