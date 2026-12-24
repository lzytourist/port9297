import https from "node:https";
import { EMULATOR_HOST } from "./config";

/** Calls the emulator's only control route, `GET /__admin/health`, which answers `ok`. */
export function checkHealth(port: number, ca: string, timeoutMs = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    const request = https.get(
      { host: EMULATOR_HOST, port, path: "/__admin/health", ca, timeout: timeoutMs },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => (body += chunk));
        response.on("end", () => resolve(response.statusCode === 200 && body.trim() === "ok"));
      },
    );
    request.on("timeout", () => request.destroy());
    request.on("error", () => resolve(false));
  });
}
