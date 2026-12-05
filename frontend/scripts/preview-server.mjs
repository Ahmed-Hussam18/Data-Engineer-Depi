/**
 * Shared preview-server helper for the validation scripts.
 * Starts `vite preview` and guarantees the whole process tree is killed
 * on Windows (server.kill() alone orphans the node child).
 */
import { spawn, execSync } from "node:child_process";

export const PREVIEW_PORT = 4173;
export const BASE = `http://localhost:${PREVIEW_PORT}`;

function killPortUsers() {
  try {
    const output = execSync(
      `netstat -ano | findstr ":${PREVIEW_PORT}" | findstr "LISTENING"`,
      { shell: "cmd.exe" },
    ).toString();
    const pids = new Set(
      output
        .split("\n")
        .map((line) => line.trim().split(/\s+/).pop())
        .filter((pid) => /^\d+$/.test(pid ?? "")),
    );
    for (const pid of pids) {
      try {
        execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" });
        console.log(`killed stale preview server pid ${pid}`);
      } catch {
        // best effort
      }
    }
  } catch {
    // no listener on the port — nothing to do
  }
}

export async function startPreviewServer() {
  killPortUsers();
  return new Promise((resolve, reject) => {
    const child = spawn(
      "npx",
      ["vite", "preview", "--port", String(PREVIEW_PORT), "--strictPort"],
      { cwd: new URL("..", import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, ""), shell: true, stdio: "pipe" },
    );
    child.stdout.on("data", (data) => {
      if (String(data).includes(String(PREVIEW_PORT))) resolve(child);
    });
    child.on("error", reject);
    setTimeout(() => reject(new Error("preview server timeout")), 30000);
  });
}

export function stopPreviewServer(child) {
  try {
    execSync(`taskkill /PID ${child.pid} /T /F`, { stdio: "ignore" });
  } catch {
    // already exited
  }
}
