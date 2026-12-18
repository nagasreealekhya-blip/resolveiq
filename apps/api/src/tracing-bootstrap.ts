/**
 * First import of main.ts: loads configuration and starts tracing BEFORE any
 * module (Nest/Express/http) is required. The HTTP instrumentation cannot patch a
 * module that was already loaded, so this ordering is what makes request spans
 * (and therefore API→DB correlation) actually appear.
 */
import { loadEnv } from "./env";
import { startTracing } from "./tracing";

loadEnv();
startTracing();
