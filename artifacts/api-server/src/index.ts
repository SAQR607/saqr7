import app from "./app";
import { logger } from "./lib/logger";
import { env } from "./config/env";
import { checkSessionReminders } from "./lib/live";
import { checkBookingReminders } from "./lib/consultations";

// Importing config/env validates the whole environment at boot and throws
// with the list of invalid keys before any socket is opened.
app.listen(env.PORT, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port: env.PORT }, "Server listening");
});

// Live session reminders (M6): every 60s, email enrolled students about
// sessions starting within 30 minutes. The notifications table dedupes per
// (session, student), so overlapping ticks or a second instance never
// double-send. Server-process only — tests never import this entry point.
// shortcut: in-process timer; move to a dedicated scheduler only if the API
// is ever scaled to multiple nodes (dedupe already makes that safe).
setInterval(() => {
  void checkSessionReminders().catch((err: unknown) => {
    logger.warn({ err }, "session reminder tick failed");
  });
  void checkBookingReminders().catch((err: unknown) => {
    logger.warn({ err }, "booking reminder tick failed");
  });
}, 60_000).unref();
