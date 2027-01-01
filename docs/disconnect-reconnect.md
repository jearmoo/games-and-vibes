# Disconnect & Reconnect Principles

These principles govern how all games handle connection loss. They apply to both the shared `server-core`/`client-core` infrastructure and game-specific logic.

## Principles

### 1. Disconnects are temporary

A disconnected player can always rejoin by refreshing or reopening the page. The session is matched by UUID first, then by name (case and surrounding spaces ignored), but a name only claims a seat whose player is offline: typing the name of a connected player gets "That name is taken". A host kick during a game bars the player (by session and by name) until the room is back in the lobby; a Leave does not.

### 2. Don't alarm other players

No grayed-out names, no "offline" labels, no opacity dimming. Disconnects happen constantly on phones (screen lock, app switch, bad wifi). Broadcasting disconnection creates unnecessary anxiety.

**Exception:** A softened role-specific message is shown when someone with an active blocking responsibility is disconnected. For example, "Waiting for Alice..." on the cluing screen — this explains why the game appears paused without dramatizing the disconnection. The Odes cluer picker also greys out offline teammates, because the server refuses an offline cluer.

Players who left or were kicked mid game are not shown in rosters or pickers.

### 3. Roles fully preserved on reconnect

Cluer comes back as cluer, Taboo Master comes back as TM, team assignments are preserved, scores and timer state are restored. The reconnecting player should see the game exactly where they left it.

### 4. Timers never pause for disconnects

If a cluer disconnects mid-turn, the timer keeps running. This prevents griefing (disconnect to stall) and keeps the game moving. When the timer expires, the turn ends normally regardless of connection state.

### 5. The game is never stuck

If someone with a blocking role disconnects, a fallback actor can proceed:

- **Host auto-reassignment:** Immediate, to first connected player, when the host disconnects or leaves. If the host is offline when someone joins or rejoins (including after a server restart), the joiner becomes host; a returning departed player yields to a connected player. **Host hand back:** when host moved only because the host was offline, the original host gets it back on rejoin (`room:host-updated`). An explicit transfer, or the original host leaving or being kicked, ends the hand back.
- **Review fallback:** Adtaboo: the host can lock in and adjust cards if the reviewer (cluer) is disconnected or gone. Odes: any member of the playing team can adjust and lock in, so no fallback is needed. Interference: if no clue giver on the guessing team is connected, the other clue givers vote to lock in.
- **Turn start fallback:** Adtaboo: the host can start the turn if the cluer is disconnected or kicked before Begin. Odes: only the cluer starts; if the cluer is offline in READY, a member of the playing team picks a connected teammate as the new cluer.
- **Round advance:** Anyone can advance from ROUND_RESULT (Adtaboo, Odes; Interference needs half of the connected players) and anyone can start the first Yip Yap round from the lobby. After a Yip Yap round the next one deals once more than half of the connected players tap Ready. Ending the game (back to the lobby) stays host only.
- **TM reassignment (adtaboo):** A kicked or departed TM's role passes to a connected teammate. A TM who only disconnects keeps the role until a teammate reconnects; that reconnect hands it to a connected teammate (`ensureTabooMaster()`).

### 6. Kick and Leave trigger role reassignment

Disconnect is assumed temporary and keeps game roles (host and the adtaboo TM exceptions are in principle 5). Every Leave (lobby included) is handled like a kick: server-core runs the game's kick callback (`onPlayerKicked`) and broadcasts `room:player-left` with the new `hostId` and roster. When a player who holds a role is kicked or leaves:

- **Clue-giver (adtaboo setup):** Slot cleared, team must pick a new one.
- **Cluer (odes):** READY picks a new cluer, PLAYING ends the turn (cards so far go to review), REVIEW keeps the cluer and the playing team locks in.
- **Taboo Master (adtaboo):** Passed to a connected teammate (`releaseTabooMaster()`); in the lobby the slot is cleared.
- **Host who leaves:** Reassigned to first connected player. Does not get host back on rejoin.
- **Card (Two Rooms):** A Leave keeps the player's card, so a rejoin shows the same card. Only a kick deletes it.

Every room based game has a Leave control during a game, behind a confirm (Odes: the door icon in the header; Yip Yap: on the round screen).

### 7. Session takeover is clean

If the same player rejoins from a new tab or device (same session, or their name while their seat is offline), the old connection is force-disconnected with a `session:taken-over` event. The old client clears its localStorage session to prevent auto-rejoin loops. No duplicate players ever exist.

---

## Phase x Role Behavior

### Adtaboo

| Phase          | Clue-Giver Disconnects                                                    | Taboo Master Disconnects                                                                                       | Other Player                        | Host            |
| -------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------- | --------------- |
| LOBBY          | No game impact                                                            | No game impact                                                                                                 | No game impact                      | Auto-reassigned |
| PARALLEL_SETUP | Stays clue-giver (kick or Leave clears the slot, team picks new)          | Keeps the role (kick or Leave passes it to a connected teammate)                                               | No game impact                      | Auto-reassigned |
| CLUING_A/B     | Before Begin: host can start the turn. After: timer continues, can rejoin | Keeps the role, can buzz on rejoin (kick or Leave passes it to a connected teammate, who gets the taboo words) | No game impact                      | Auto-reassigned |
| REVIEW_A/B     | Host can lock in as fallback                                              | No game impact                                                                                                 | No game impact                      | Auto-reassigned |
| ROUND_RESULT   | No game impact                                                            | No game impact                                                                                                 | No game impact (anyone can advance) | Auto-reassigned |
| GAME_OVER      | No game impact                                                            | No game impact                                                                                                 | No game impact                      | Auto-reassigned |

### Odes for Cave Men

| Phase        | Cluer Disconnects                                         | Other Player                        | Host            |
| ------------ | --------------------------------------------------------- | ----------------------------------- | --------------- |
| LOBBY        | No game impact                                            | No game impact                      | Auto-reassigned |
| READY        | A playing team member picks a connected teammate as cluer | No game impact                      | Auto-reassigned |
| PLAYING      | Timer continues, can rejoin                               | No game impact                      | Auto-reassigned |
| REVIEW       | Any playing team member adjusts and locks in              | No game impact                      | Auto-reassigned |
| ROUND_RESULT | No game impact                                            | No game impact (anyone can advance) | Auto-reassigned |
| GAME_OVER    | No game impact                                            | No game impact                      | Auto-reassigned |

### Interference

Disconnect never changes roles. Removal (leave or host kick) of the guesser voids the round (no score change) and moves to ROUND_RESULT.

| Phase        | Guesser Disconnects                                                                                                                                                                              | Guesser Removed | Clue Giver Disconnects                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Clue Giver Removed                                          | Host                                                                                                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| LOBBY        | No game impact                                                                                                                                                                                   | No game impact  | No game impact                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | No game impact                                              | Auto-reassigned (server-core)                                                                                                                                                  |
| CLUING       | Stays guesser, cluing continues                                                                                                                                                                  | Round void      | If only disconnected givers are still pending, CLUING ends after an 8 s grace (reconnecting cancels it), and only if at least one clue exists. With zero clues it waits for a clue, a reconnect, or the clue timer (timer off: host can kick). Clue timer expiry still ends it at once                                                                                                                                                                                                     | Dropped from the round, never blocks (even with zero clues) | Disconnect or Leave: server-core reassigns to a connected player; after a disconnect it returns to the original host on rejoin. The host can also pass it with `host:transfer` |
| REVIEW       | Stays guesser, review continues                                                                                                                                                                  | Round void      | Remaining givers on the guessing side toggle and vote to lock in (TOGETHER and SOLO: every giver, destructive clue givers included; TEAMS: the guessing team only); half of the connected voters is enough to lock in, and a disconnect that settles the vote does so after the 8 s grace; TEAMS votes open to every participant if no guesser teammate is connected; the host has no extra say; with no giver connected the server locks in after the 8 s grace (reconnecting cancels it) | Same as disconnect                                          | Same as CLUING                                                                                                                                                                 |
| GUESSING     | Stays guesser in every mode and the game waits; can guess on reconnect; guess timer expiry is a TIMEOUT, nobody scores (no guess timer: host can kick to void)                                   | Round void      | No game impact                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | No game impact                                              | Same as CLUING                                                                                                                                                                 |
| ROUND_RESULT | No game impact (half of the connected players vote to advance after a 3 s hold; an earlier vote is ignored, not queued; a disconnect or leave that settles the vote does so after the 8 s grace) | Soft-removed    | No game impact                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Soft-removed                                                | Same as CLUING                                                                                                                                                                 |
| GAME_OVER    | No game impact                                                                                                                                                                                   | No game impact  | No game impact                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | No game impact                                              | Auto-reassigned (server-core)                                                                                                                                                  |

Disconnect grace: `DISCONNECT_GRACE_MS` (8 s), stored as `game.graceEnd` so it survives a restart (restored with at least its full length, since every player has to reconnect after a restart). Only a bare disconnect waits for it: submissions, skips, removals and the clue timer advance immediately, except that a submission which leaves only disconnected givers pending starts the grace instead.

Host handback: server-core moves the host away on a host disconnect and hands it back when that host rejoins, unless host was transferred in between. In Interference the current host can send `host:transfer { targetId }` (target connected and not removed, any phase) to pass it on; fill mode bots use it to give host back to the human.

Offline at a TEAMS start: a player who is offline and teamless when the game starts is placed on the smallest team (`team:updated`), so on reconnect they clue and guess like everyone else instead of sitting out the game teamless.

Soft removes mid game (leave or kick): server-core broadcasts `room:player-left` with the new `hostId`; Rosters (`playerDTOs`) exclude soft removed players (BaseRoom default; Interference, Adtaboo, Odes and Yip Yap override it and follow it).

GUESSING with zero surviving clues (all cancelled, or CLUING ended by the timer with none): the guesser view has `clues: []`; guessing works as usual (there is no pass: the guesser takes a shot in the dark or the guess timer runs out).

SOLO mode (individual scores, secret destructive clue givers) follows the table above with these differences:

- REVIEW works as in TOGETHER: every clue giver may cancel or restore any clue, half of the connected givers lock in, and with no giver connected the server locks in after the 8 s grace. Every manual toggle records who made it (`toggledByName`, shown to givers, never to the guesser before ROUND_RESULT), so a meddling destructive clue giver is visible.
- Roles: destructive clue givers are dealt at round start from every participant, connected or not. A destructive or constructive giver who disconnects keeps the role, and `room:rejoined` carries their own view with `isDestructive` again. Roles persist in `rooms.json` across a restart and are never reassigned mid round.
- Removal of a clue giver (either role): dropped from the round, scores nothing that round; a clue already sent stays and still cancels. The shown destructive count stays as dealt, since lowering it would reveal who left.
- No clue, no points: a giver still pending when CLUING ends (disconnected through the grace, or the clue timer) scores 0 whatever the guess.
- Guesser disconnect: same as the table, in every mode. The guesser stays guesser and the game waits for them (no disconnect grace in GUESSING). Guess timer expiry, online or offline, is a TIMEOUT: nobody scores, the guesser included, and the turn is used. With no guess timer the host can kick an absent guesser. Guesser removal: round void, nobody scores, the turn is used.
- Game length: every player guesses `turnsPerPlayer` times. An offline player is never picked to guess, and only connected players' owed turns count toward the length, so when no connected player still owes a turn the game ends after the current round. A player who reconnects before then counts again with the turns they still owe. A leaver's unused turns are dropped. A player not dealt into the current round (a mid game joiner, or a leaver who rejoins by name after the round they left) is a spectator for it and counts from the next round start, dealt in (and may be destructive) with the turns they owe, so coming in during the final round adds no turns. A leaver who rejoins during the round they left is dealt back into it with their role and owed turns.
- Below 4 players mid game the game goes on; with fewer than 3 clue givers no destructive clue givers are dealt.

Guesser rotation is an explicit queue per rotation group saved in game state (`guesserQueues`: one queue in TOGETHER, one per team in TEAMS, teams taken in order by round). At each round start: removed players drop out of their queue, players not yet queued (mid game joiners) are appended at the end in join order, then the first connected player in the queue guesses and moves to the back. A disconnected player is skipped for that round but keeps their spot at the front, so they guess at the first round start after they reconnect. If nobody in the queue is connected the first player guesses anyway (the round proceeds as with a disconnected guesser); SOLO never picks an offline guesser (see above). A team with nobody left voids its turn (`NO_GUESSER`).

### Yip Yap

| Phase     | Player Disconnects                                                                          | Player Leaves or Is Kicked                                                  | Host            |
| --------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | --------------- |
| LOBBY     | Clap size stays the same: it counts everyone in the room                                    | Removed; explicit clap size goes back to Auto                               | Auto-reassigned |
| ROUND     | Keeps team, word, out status, open clap and guess pick; still counts as an eligible guesser | Soft-removed: stays in this round's reveal, not dealt next round. See below | Auto-reassigned |
| GAME_OVER | Ready majority is recounted over connected players, so a disconnect can deal the next round | Removed; ready majority recounted                                           | Auto-reassigned |

Round details:

- Every game action is acked (`{ ok: true }` or `{ ok: false, message }`). The client shows a pending state, and on a refusal or a 6 s timeout shows the message and frees the control. While the socket is down or not yet re-seated, controls read "Reconnecting...".
- The rejoin snapshot (`buildRejoinState`) carries the whole public round: claim size, finished claps, out players, the open clap with its live selection, and the guess with every pick, lock and the timer start. The client replaces all local round state with it. On the result screen it carries the reveal and the ready list.
- A clapper who leaves or is kicked mid clap: the clap is dropped with no penalty (anyone not out may clap again). A selected player who leaves drops out of the selection. If too few players are left to pick, the clap stays open: the clapper can still guess the other team's word, which ends the round.
- A guesser who leaves no longer counts toward the guess majority; the majority is recounted at once and can end the guess. Disconnected guessers still count. With nobody left to guess, the guess fails.
- The host can kick at any time: from the lobby list, or from Players on the round and result screens.
- If wrong claps leave a team too small to clap, the other team wins the round. Only out players count toward this: a leave or a kick never hands over a win.
- Bad words: the host has New words on the round screen (behind a confirm). It deals new words and teams at once, late joiners included. The dropped round does not count, and wrong clap penalties already paid are refunded.
- If every dealt in player still seated is out, the round ends with no further points.
- Server restart: the guess timer resumes with its remaining time, or fails the guess at once if it ran out while the server was down.

### Two Rooms and a Boom

| Phase  | Player Disconnects                                           | Player Leaves                  | Player Kicked | Host            |
| ------ | ------------------------------------------------------------ | ------------------------------ | ------------- | --------------- |
| LOBBY  | No game impact; Deal deals to everyone seated, online or not | Removed                        | Removed       | Auto-reassigned |
| REVEAL | Keeps the card; it arrives face down on reconnect            | Card kept, same card on rejoin | Card deleted  | Auto-reassigned |

### Odes Comp (Pass-the-Phone) Mode

Single-device, no server. State persisted to localStorage via zustand `persist`. Page refresh during a turn resumes the timer with remaining time (or transitions to review if expired).

---

## Implementation Notes

- **Grace period:** No per-player grace period timer. A disconnected player keeps their seat (`connected: false`) until they rejoin. A player who leaves mid game stays soft removed (`connected: false, removed: true`) until they rejoin or the room resets. A player kicked mid game stays soft removed and cannot rejoin until the room resets to the lobby. Rooms are cleaned up after 30 minutes of inactivity.
- **Reconnect timeout (client):** 130 seconds. After this, the client clears its session, stops auto-reconnecting and returns to the home screen with "You were disconnected too long. Please rejoin." (client-core `onReconnectExpired`; Odes and Yip Yap prefill the room code). Rejoining by name takes back the offline seat.
- **Room persistence:** Rooms are saved to disk every 60 seconds. On server restart, all players are restored as `connected: false`, kicks and the host hand back are kept, and timers are resumed with remaining time.
