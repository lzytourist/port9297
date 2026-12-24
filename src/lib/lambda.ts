/** Lambda details shared by the pages and the API routes. */

/** Runtimes AWS Emulator can run (checked against v1.0.961: Node.js and Python only). */
export const RUNTIMES = [
  { id: "nodejs24.x", label: "Node.js 24.x" },
  { id: "nodejs22.x", label: "Node.js 22.x" },
  { id: "nodejs20.x", label: "Node.js 20.x" },
  { id: "python3.14", label: "Python 3.14" },
  { id: "python3.13", label: "Python 3.13" },
  { id: "python3.12", label: "Python 3.12" },
  { id: "python3.11", label: "Python 3.11" },
] as const;

export type RuntimeId = (typeof RUNTIMES)[number]["id"];

export function isRuntime(value: unknown): value is RuntimeId {
  return RUNTIMES.some((r) => r.id === value);
}

/** Starter code for a new function: file name, contents and handler setting. */
export function starterCode(runtime: RuntimeId): { file: string; code: string; handler: string } {
  if (runtime.startsWith("python")) {
    return {
      file: "lambda_function.py",
      handler: "lambda_function.lambda_handler",
      code: [
        "import json",
        "",
        "",
        "def lambda_handler(event, context):",
        "    # Anything you print shows up in the function logs.",
        '    print("Received event:", json.dumps(event))',
        "    return {",
        '        "statusCode": 200,',
        '        "body": json.dumps({"message": "Hello from Lambda!", "input": event}),',
        "    }",
        "",
      ].join("\n"),
    };
  }
  return {
    file: "index.mjs",
    handler: "index.handler",
    code: [
      "export const handler = async (event) => {",
      "  // Anything you log shows up in the function logs.",
      '  console.log("Received event:", JSON.stringify(event));',
      "  return {",
      "    statusCode: 200,",
      '    body: JSON.stringify({ message: "Hello from Lambda!", input: event }),',
      "  };",
      "};",
      "",
    ].join("\n"),
  };
}

/** Lambda function names: letters, numbers, hyphens and underscores, up to 64 characters. */
export function functionNameError(name: string): string | null {
  if (!name) return "Enter a function name.";
  if (name.length > 64) return "Function names can be at most 64 characters long.";
  if (!/^[A-Za-z0-9_-]+$/.test(name)) return "Use only letters, numbers, hyphens (-) and underscores (_).";
  return null;
}

/** Environment variable keys: start with a letter, then letters, numbers and underscores. */
export function envKeyError(key: string): string | null {
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(key)) {
    return "Keys start with a letter and use only letters, numbers and underscores.";
  }
  return null;
}

/** A function as the console API returns it. */
export interface FunctionSummary {
  name: string;
  arn?: string;
  runtime?: string;
  handler?: string;
  memorySize?: number;
  timeout?: number;
  codeSize?: number;
  description?: string;
  lastModified?: string;
  role?: string;
  environment: Record<string, string>;
  state?: string;
  lastUpdateStatus?: string;
}

export function runtimeLabel(id?: string): string {
  return RUNTIMES.find((r) => r.id === id)?.label ?? id ?? "-";
}

