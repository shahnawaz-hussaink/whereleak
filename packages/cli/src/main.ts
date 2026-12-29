import { run } from "./cli";

run(process.argv.slice(2), {
  out: (s) => process.stdout.write(s),
  err: (s) => process.stderr.write(s),
}).then(
  (code) => {
    process.exitCode = code;
  },
  (e: unknown) => {
    process.stderr.write(`whereleak hit an unexpected error: ${(e as Error).message}\n`);
    process.exitCode = 1;
  },
);
