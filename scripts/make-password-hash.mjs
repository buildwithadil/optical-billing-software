import { hashPassword, PBKDF2_ITERATIONS } from "../src/lib/crypto.ts";

async function readPipedPassword() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/u, "");
}

function readTerminalPassword() {
  const stdin = process.stdin;

  return new Promise((resolve, reject) => {
    let password = "";

    const cleanup = (error) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener("data", onData);
      if (error) reject(error);
      else {
        process.stdout.write("\n");
        resolve(password);
      }
    };

    const onData = (chunk) => {
      for (const character of chunk.toString("utf8")) {
        if (character === "\u0003") {
          cleanup(new Error("Password input cancelled"));
          return;
        }
        if (character === "\r" || character === "\n") {
          cleanup();
          return;
        }
        if (character === "\u007f" || character === "\b") {
          password = password.slice(0, -1);
          continue;
        }
        password += character;
      }
    };

    stdin.setEncoding("utf8");
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

try {
  const password = process.stdin.isTTY ? await readTerminalPassword() : await readPipedPassword();
  const storedHash = await hashPassword(password);

  if (!storedHash.startsWith(`${PBKDF2_ITERATIONS}:`)) {
    throw new Error("Unexpected password hash format");
  }

  process.stdout.write(`${storedHash}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : "Unable to create password hash"}\n`);
  process.exitCode = 1;
}
