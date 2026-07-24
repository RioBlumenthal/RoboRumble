# Robo Rumble

Online multiplayer programming-robot game. Pure TypeScript rules engine, authoritative Socket.io server, Next.js client.

## Quick start

```bash
npx pnpm@9.15.0 install
npx pnpm@9.15.0 dev
```

- Web: http://localhost:3000 (or the next free port, e.g. 3002)
- Game server: http://localhost:3001

If port 3000 is already in use, Next.js will pick another port — that still works; the game server allows any `localhost` origin in development.

## Workspace

| Package | Role |
|---------|------|
| `packages/game-engine` | Pure rules (board, cards, phases) |
| `packages/shared` | Wire types & Socket.io events |
| `apps/server` | Authoritative rooms |
| `apps/web` | Next.js lobby + game UI |

## Scripts

- `pnpm dev` — web + server
- `pnpm test` — engine unit tests
- `pnpm build` — build all packages
