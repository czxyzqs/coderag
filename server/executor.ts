import { spawn } from "node:child_process";

export interface CommandResult {
  code: number | null;
}

export function runCommand(
  command: string,
  args: string[],
  options: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    redact?: string[];
    onLog: (line: string) => void;
  }
): Promise<CommandResult> {
  const redact = (value: string) =>
    (options.redact ?? []).reduce((line, secret) => {
      if (!secret) return line;
      return line.split(secret).join("[redacted]");
    }, value);

  options.onLog(`$ ${[command, ...args].map(redact).join(" ")}`);

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      stdio: ["ignore", "pipe", "pipe"]
    });

    child.stdout.on("data", (chunk: Buffer) => {
      for (const line of chunk.toString().split(/\r?\n/).filter(Boolean)) {
        options.onLog(redact(line));
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      for (const line of chunk.toString().split(/\r?\n/).filter(Boolean)) {
        options.onLog(redact(line));
      }
    });

    child.on("error", reject);
    child.on("close", (code) => resolve({ code }));
  });
}
