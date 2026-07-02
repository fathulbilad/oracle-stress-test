#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

function usage() {
  console.log(`
Usage:
  node import-hermes-kanban.mjs --tasks tasks.otp-oracle-poc.json --workspace "dir:$PWD"

Options:
  --tasks <file>       JSON task file. Default: tasks.otp-oracle-poc.json
  --workspace <value>  Hermes workspace. Example: "dir:$PWD". Default: dir:<current working directory>
  --tenant <value>     Hermes tenant. Default: value from JSON or current folder name
  --board <slug>       Optional Hermes board slug. Uses: hermes kanban --board <slug> create ...
  --ready-all          Assign every card immediately. Warning: all workers may run at once.
  --dry-run            Print commands without creating cards.
  --help               Show this message.

Default safe behavior:
  Only the first task is assigned. Later tasks are created unassigned so they do not all run at once.
`);
}

const args = process.argv.slice(2);
const getArg = (name, fallback = undefined) => {
  const idx = args.indexOf(name);
  if (idx === -1) return fallback;
  return args[idx + 1];
};

if (args.includes("--help") || args.includes("-h")) {
  usage();
  process.exit(0);
}

const scriptDir = path.dirname(new URL(import.meta.url).pathname);
const tasksPath = path.resolve(process.cwd(), getArg("--tasks", path.join(scriptDir, "tasks.otp-oracle-poc.json")));
const dryRun = args.includes("--dry-run");
const readyAll = args.includes("--ready-all");
const board = getArg("--board", undefined);

if (!fs.existsSync(tasksPath)) {
  console.error(`Task file not found: ${tasksPath}`);
  process.exit(1);
}

const spec = JSON.parse(fs.readFileSync(tasksPath, "utf8"));
const workspace = getArg("--workspace", `dir:${process.cwd()}`);
const tenant = getArg("--tenant", spec.tenant || path.basename(process.cwd()));

if (!Array.isArray(spec.tasks) || spec.tasks.length === 0) {
  console.error("No tasks found in task file.");
  process.exit(1);
}

function shellPreview(cmd, cmdArgs) {
  const quote = (s) => String(s).includes(" ") || String(s).includes("\n") || String(s).includes("\"")
    ? JSON.stringify(String(s))
    : String(s);
  return [cmd, ...cmdArgs.map(quote)].join(" ");
}

for (let i = 0; i < spec.tasks.length; i++) {
  const task = spec.tasks[i];
  const shouldAssign = readyAll || i === 0;
  const body = shouldAssign
    ? task.body
    : `Suggested assignee: @${task.assignee}\n\nThis card was imported in safe mode, so it is intentionally unassigned. Assign it when previous dependent work is finished.\n\n${task.body}`;

  const hermesArgs = ["kanban"];
  if (board) hermesArgs.push("--board", board);
  hermesArgs.push(
    "create",
    task.title,
    "--body",
    body,
    "--workspace",
    workspace,
    "--tenant",
    tenant,
    "--priority",
    String(task.priority ?? 3)
  );
  if (shouldAssign && task.assignee) {
    hermesArgs.push("--assignee", task.assignee);
  }

  console.log(`\n# ${i + 1}/${spec.tasks.length}: ${task.title}`);
  console.log(shellPreview("hermes", hermesArgs));

  if (!dryRun) {
    const result = spawnSync("hermes", hermesArgs, { stdio: "inherit" });
    if (result.error) {
      console.error(`Failed to run hermes: ${result.error.message}`);
      process.exit(1);
    }
    if (result.status !== 0) {
      console.error(`Hermes exited with status ${result.status}. Stopping import.`);
      process.exit(result.status ?? 1);
    }
  }
}

console.log(`\nDone. Imported ${spec.tasks.length} cards to Hermes Kanban.`);
console.log(readyAll
  ? "Mode: ready-all. Every card was assigned and may dispatch."
  : "Mode: safe. Only the first card was assigned; assign later cards manually when ready.");
