# Hermes Kanban Importer — OTP Oracle POC

This folder turns `otp-oracle-poc-codex.md` into Hermes Kanban cards.

## Files

- `otp-oracle-poc-codex.md` — source spec
- `AGENTS.md` — project instructions for Hermes agents
- `tasks.otp-oracle-poc.json` — curated Kanban cards
- `import-hermes-kanban.mjs` — Node.js importer that calls `hermes kanban create`

## Recommended safe flow

Create a fresh sandbox project:

```bash
mkdir -p ~/GitHub/otp-oracle-poc-hermes
cd ~/GitHub/otp-oracle-poc-hermes
```

Copy these files into that folder:

```bash
cp /path/to/hermes-md-kanban-importer/otp-oracle-poc-codex.md .
cp /path/to/hermes-md-kanban-importer/AGENTS.md .
cp /path/to/hermes-md-kanban-importer/tasks.otp-oracle-poc.json .
cp /path/to/hermes-md-kanban-importer/import-hermes-kanban.mjs .
```

Initialize Git:

```bash
git init
git add .
git commit -m "init otp oracle poc kanban lab"
```

Make sure Hermes is ready:

```bash
hermes kanban init
hermes gateway start
```

Preview commands first:

```bash
node import-hermes-kanban.mjs \
  --tasks tasks.otp-oracle-poc.json \
  --workspace "dir:$PWD" \
  --dry-run
```

Import cards safely:

```bash
node import-hermes-kanban.mjs \
  --tasks tasks.otp-oracle-poc.json \
  --workspace "dir:$PWD"
```

Safe mode only assigns the first card. Later cards are imported without assignee so they do not all run at once.

## If you intentionally want all cards to start

Warning: this can run researcher, analyst, writer, reviewer, and default workers at the same time.

```bash
node import-hermes-kanban.mjs \
  --tasks tasks.otp-oracle-poc.json \
  --workspace "dir:$PWD" \
  --ready-all
```

## Optional: use a separate board

```bash
hermes kanban boards create otp-oracle-poc --name "OTP Oracle POC"

node import-hermes-kanban.mjs \
  --board otp-oracle-poc \
  --tasks tasks.otp-oracle-poc.json \
  --workspace "dir:$PWD"
```

## Suggested workflow

1. Let card 01 finish.
2. Assign card 02 to `analyst`.
3. Assign implementation cards one by one to `default`.
4. Assign docs card to `writer`.
5. Assign review card to `reviewer`.

This avoids the writer or reviewer running before implementation exists.
