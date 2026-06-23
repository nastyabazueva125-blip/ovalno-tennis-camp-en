# Tennis Camp · Blobs snapshot

Backup of the Tennis Camp state in Netlify Blobs as of 2026-05-21.

## inbox_folder_2026-05-21.json

Source: the `inbox` store, key `folders/овально-дизайн-теннис.json`.

Contains:
- 257 messages from the Telegram chat (Anastasia, Artyom, Pyotr Yuryevich, Daniyar, etc.)
- `meta.analysis` — AI breakdown (stage/tasks/summary) by Llama 3.3 70B
- `meta.artifacts` — 4 generated documents:
  - `designerDoc` — design doc for the team (= `ovalno-tennis-designer-doc.md` in the knowledge repo)
  - `clientStructure` — structure for the client (= `ovalno-tennis-client-structure.md`)
  - `mindMap` — mind map based on the Anomaly methodology
  - `cta` — catalog of CTA wordings
- `meta.calls` — transcript of the 2026-05-17 call (Pyotr, Daniyar, Nastya)

## How to update the snapshot

In `/home/claude/landing-studio/`:

```bash
set -a && . ./.env.local && set +a
node scripts/dump-tennis-snapshot.mjs
cp /home/claude/tennis-snapshot/inbox_folder.json \
   /home/claude/cases/tennis-social-camp/legacy-snapshot/inbox_folder_$(date +%Y-%m-%d).json
cd /home/claude/cases/tennis-social-camp
git add legacy-snapshot/ && git commit -m "snapshot $(date +%Y-%m-%d)" && git push
```
