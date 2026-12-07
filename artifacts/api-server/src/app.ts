import express, { type Express } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { env } from "./config/env";

const app: Express = express();

// Only when explicitly configured (e.g. "1" behind a proxy): lets rate
// limiting see real client IPs. Never blanket-trusted by default.
if (env.TRUST_PROXY !== undefined) {
  app.set("trust proxy", env.TRUST_PROXY);
}

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

// Explicit origin allowlist (no wildcards) with credentialed requests —
// never the permissive `cors()` default in production.
app.use(
  cors({
    origin(origin, callback) {
      // Non-browser clients send no Origin header; browsers must be allowlisted.
      callback(null, !origin || env.ALLOWED_ORIGINS.has(origin));
    },
    credentials: true,
  }),
);
app.use(cookieParser());
// XPay webhooks MUST see the raw bytes (HMAC is computed over the exact
// payload) — this route is mounted before the global JSON parser, per the
// official Express recipe. Everything else keeps the parsed body.
app.use("/api/webhooks/xpay", express.raw({ type: "application/json" }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

export default app;
