# Adtaboo (Adversarial Taboo)

## Design Principles

### Same session, or same name while offline, = same person

A join is matched to an existing seat by sessionId first, then by name. A name match only claims a seat whose player is offline: typing the name of a connected player gets "That name is taken". A session match (a new tab or device with the same session) takes over the seat even while it is connected. The old connection receives `session:taken-over` and is force-disconnected. That client clears its session to prevent an auto-rejoin loop.

### Session Takeover Flow

1. Device B joins with device A's sessionId (or with A's name while A is offline)
2. Server emits `session:taken-over` to device A's socket
3. Server force-disconnects device A (`socket.disconnect(true)`)
4. Server updates player's socketId to device B
5. Device A clears localStorage session + resets store + shows error
6. Device A does NOT auto-rejoin (session cleared before Socket.IO reconnect fires)

## Disconnects, Leaves and Kicks

See [`docs/disconnect-reconnect.md`](../../docs/disconnect-reconnect.md) (principles and the adtaboo phase x role table).

### Phase Guard on `endCluing()`

`endCluing()` returns `null` if the phase is not `CLUING_A` or `CLUING_B`. This guards against double-call from concurrent sources (timer expiry, `clue:end-turn` event). Callers (`handleTurnEnd`) check for `null` and bail.

## Commands

```bash
# Run server + client dev
pnpm run dev:adtaboo

# Tests
cd games/adtaboo/server && npx vitest run

# Single test
cd games/adtaboo/server && npx vitest run src/AdtabooRoom.test.ts
```
