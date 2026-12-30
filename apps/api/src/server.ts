import { buildApp } from "./app";
import { ConfigError, loadConfig } from "./config";
import { Store } from "./db";
import { RazorpayLinks } from "./razorpay";

try {
  const config = loadConfig();
  const store = new Store(config.databasePath);
  const payments = config.razorpay ? new RazorpayLinks(config.razorpay.keyId, config.razorpay.keySecret) : null;
  const app = await buildApp({ config, store, payments });
  await app.listen({ port: config.port, host: config.host });
} catch (e) {
  process.stderr.write(e instanceof ConfigError ? `whereleak API: ${e.message}\n` : `whereleak API failed to start: ${(e as Error).name}\n`);
  process.exit(1);
}
