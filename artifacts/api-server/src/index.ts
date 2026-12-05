import app from "./app";
import { logger } from "./lib/logger";
import { env } from "./config/env";

// Importing config/env validates the whole environment at boot and throws
// with the list of invalid keys before any socket is opened.
app.listen(env.PORT, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port: env.PORT }, "Server listening");
});
