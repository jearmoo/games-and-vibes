import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockSocketContext, type MockIO, type MockSocketClient } from '@games/test-utils';
import type { MetricsCollector, RoomManager, SocketContext } from '@games/server-core';
import {
  InterferenceEvent,
  InterferenceMode,
  InterferencePhase,
  RESULT_HOLD_MS,
  type InterferenceGameView,
} from '@games/interference-shared';
import { InterferenceRoom } from '../InterferenceRoom.js';
import { registerGameHandlers } from './gameHandlers.js';

const HOST_SOCKET = 'mock-socket-id';

const socketOpts = {
  roomFactory: (code: string, hostId: string) => new InterferenceRoom(code, hostId),
  roomFromJSON: (data: unknown) => InterferenceRoom.fromJSON(data),
};

function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value.toLowerCase());
  else if (Array.isArray(value)) value.forEach((v) => collectStrings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => collectStrings(v, out));
  return out;
}

describe('interference handlers', () => {
  let socket: MockSocketClient;
  let io: MockIO;
  let rooms: RoomManager<InterferenceRoom>;
  let metrics: MetricsCollector;
  let ctx: SocketContext<InterferenceRoom>;

  function setupRoom({ players = 4 }: { players?: number } = {}): InterferenceRoom {
    const room = rooms.createRoom('host1');
    room.addPlayer('host1', 'Captainx', HOST_SOCKET);
    rooms.trackPlayer('host1', room.code);
    for (let i = 2; i <= players; i++) {
      room.addPlayer(`p${i}`, `Player${i}`, `sock${i}`);
      rooms.trackPlayer(`p${i}`, room.code);
    }
    room.updateSettings({ clueTimerSeconds: 0, guessTimerSeconds: 0 });
    return room;
  }

  function act(playerId: string, event: string, payload?: unknown) {
    ctx.setPlayerId(playerId);
    socket.trigger(event, payload);
  }

  function viewsFor(socketId: string): InterferenceGameView[] {
    return io.getRoomEvent(socketId, InterferenceEvent.GameState).map((args) => args[0] as InterferenceGameView);
  }

  beforeEach(() => {
    // Keeps the guessing order in join order, so host1 guesses first.
    vi.spyOn(Math, 'random').mockReturnValue(0.999999);
    const mock = createMockSocketContext<InterferenceRoom>(socketOpts);
    socket = mock.socket;
    io = mock.io;
    rooms = mock.rooms;
    metrics = mock.metrics;
    ctx = mock.ctx;
    registerGameHandlers(ctx);
  });

  afterEach(() => {
    rooms.destroy();
    metrics.destroy();
  });

  it('never sends the secret word or clue text to the guesser before lock in', () => {
    const room = setupRoom({ players: 4 });
    act('host1', InterferenceEvent.GameStart);
    expect(room.game!.guesserId).toBe('host1');
    const word = room.game!.word.toLowerCase();
    const clues = ['zephyrx', 'quixotx', 'zephyrx'];
    act('p2', InterferenceEvent.ClueSubmit, { text: clues[0] });
    act('p3', InterferenceEvent.ClueSubmit, { text: clues[1] });
    act('p4', InterferenceEvent.ClueSubmit, { text: clues[2] });
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    act('p2', InterferenceEvent.ReviewToggle, { authorId: 'p3' });
    act('p2', InterferenceEvent.ReviewToggle, { authorId: 'p3' });
    expect(room.phase).toBe(InterferencePhase.REVIEW);

    const beforeLock = viewsFor(HOST_SOCKET);
    expect(beforeLock.length).toBeGreaterThanOrEqual(5);
    for (const view of beforeLock) {
      const strings = collectStrings(view);
      expect(strings).not.toContain(word);
      for (const clue of clues) expect(strings).not.toContain(clue);
      expect(view.secretWord).toBeNull();
      expect(view.clues).toBeNull();
    }
    // the room DTO (sent on join and rejoin) never carries game secrets either
    const dtoStrings = collectStrings(room.toDTO());
    expect(dtoStrings).not.toContain(word);

    // clue givers do see the word and clues during REVIEW
    const giverView = viewsFor('sock2').at(-1)!;
    expect(giverView.secretWord).toBe(room.game!.word);
    expect(giverView.clues!.map((c) => c.text).sort()).toEqual([...clues].sort());

    act('p2', InterferenceEvent.ReviewLock);
    act('p3', InterferenceEvent.ReviewLock);
    expect(room.phase).toBe(InterferencePhase.GUESSING);
    const afterLock = viewsFor(HOST_SOCKET).at(-1)!;
    expect(afterLock.secretWord).toBeNull();
    expect(afterLock.clues).toEqual([{ text: 'quixotx', cancelled: false }]);
    expect(collectStrings(afterLock)).not.toContain(word);
  });

  it('rejects invalid clues with room:error to the sender', () => {
    const room = setupRoom();
    act('host1', InterferenceEvent.GameStart);
    act('p2', InterferenceEvent.ClueSubmit, { text: 'two words' });
    expect(socket.getLastEmitted('room:error')).toEqual([{ message: 'Clue must be a single word.' }]);
    act('p2', InterferenceEvent.ClueSubmit, { text: room.game!.word });
    expect(socket.getLastEmitted('room:error')).toEqual([{ message: 'Clue cannot be the secret word.' }]);
    expect(room.game!.clues).toHaveLength(0);
  });

  it('plays a full round through handlers and half of the players advance once the result hold ends', () => {
    vi.useFakeTimers();
    const completed = vi.spyOn(metrics, 'gameCompleted');
    const room = setupRoom({ players: 3 });
    act('host1', InterferenceEvent.SettingsUpdate, { rounds: 1 });
    act('host1', InterferenceEvent.GameStart);
    act('p2', InterferenceEvent.ClueSubmit, { text: 'alphax' });
    act('p3', InterferenceEvent.ClueSubmit, { text: 'betax' });
    act('p3', InterferenceEvent.ReviewLock);
    act('p2', InterferenceEvent.GuessSubmit, { text: room.game!.word });
    expect(room.phase).toBe(InterferencePhase.GUESSING);
    act('host1', InterferenceEvent.GuessSubmit, { text: room.game!.word });
    expect(room.phase).toBe(InterferencePhase.ROUND_RESULT);
    expect(viewsFor('sock3').at(-1)!.result!.outcome).toBe('CORRECT');
    act('p3', InterferenceEvent.RoundNext);
    expect(room.phase).toBe(InterferencePhase.ROUND_RESULT);
    vi.advanceTimersByTime(RESULT_HOLD_MS);
    expect(room.phase).toBe(InterferencePhase.ROUND_RESULT);
    act('p3', InterferenceEvent.RoundNext);
    act('p3', InterferenceEvent.RoundNext, { ready: false });
    act('p2', InterferenceEvent.RoundNext);
    expect(room.phase).toBe(InterferencePhase.ROUND_RESULT);
    act('host1', InterferenceEvent.RoundNext);
    expect(room.phase).toBe(InterferencePhase.GAME_OVER);
    expect(completed).toHaveBeenCalledTimes(1);
    expect(viewsFor(HOST_SOCKET).at(-1)!.final!.scores).toEqual([1]);
    vi.useRealTimers();
  });

  it('only the guessing team toggles in TEAMS review, and only they vote to lock in', () => {
    const room = setupRoom({ players: 4 });
    act('host1', InterferenceEvent.SettingsUpdate, { mode: InterferenceMode.TEAMS, teamCount: 2 });
    for (const [id, team] of [
      ['host1', 1],
      ['p2', 0],
      ['p3', 0],
      ['p4', 1],
    ] as const)
      act(id, InterferenceEvent.TeamJoin, { team });
    act('host1', InterferenceEvent.GameStart);
    expect(room.game!.guesserId).toBe('p2');
    act('p3', InterferenceEvent.ClueSubmit, { text: 'alphax' });
    act('host1', InterferenceEvent.ClueSubmit, { text: 'betax' });
    act('p4', InterferenceEvent.ClueSkip);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    act('p4', InterferenceEvent.ReviewToggle, { authorId: 'p3' });
    act('host1', InterferenceEvent.ReviewToggle, { authorId: 'p3' });
    expect(room.game!.clues.every((c) => !c.cancelled)).toBe(true);
    act('p3', InterferenceEvent.ReviewToggle, { authorId: 'host1' });
    expect(room.game!.clues.find((c) => c.authorId === 'host1')!.cancelled).toBe(true);
    act('p4', InterferenceEvent.ReviewLock);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    act('host1', InterferenceEvent.ReviewLock);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    act('p3', InterferenceEvent.ReviewLock);
    expect(room.phase).toBe(InterferencePhase.GUESSING);
  });

  it('a guess is only accepted from the guesser', () => {
    const room = setupRoom({ players: 3 });
    act('host1', InterferenceEvent.GameStart);
    act('p2', InterferenceEvent.ClueSubmit, { text: 'alphax' });
    act('p3', InterferenceEvent.ClueSubmit, { text: 'betax' });
    act('p2', InterferenceEvent.ReviewLock);
    act('p3', InterferenceEvent.ReviewLock);
    act('p2', InterferenceEvent.GuessSubmit, { text: 'notthewordx' });
    expect(room.phase).toBe(InterferencePhase.GUESSING);
    act('host1', InterferenceEvent.GuessSubmit, { text: 'notthewordx' });
    expect(room.game!.outcome).toBe('WRONG');
  });

  it('sends everyone a fresh view when the host changes settings during a game', () => {
    const room = setupRoom({ players: 4 });
    act('host1', InterferenceEvent.GameStart);
    act('p2', InterferenceEvent.SettingsUpdate, { rounds: 7 });
    expect(room.game!.totalRounds).not.toBe(7);
    act('host1', InterferenceEvent.SettingsUpdate, { rounds: 7 });
    expect(viewsFor('sock3').at(-1)!.totalRounds).toBe(7);
  });

  it('settings and start are host only, team join broadcasts', () => {
    const room = setupRoom({ players: 4 });
    act('p2', InterferenceEvent.SettingsUpdate, { mode: InterferenceMode.TEAMS });
    expect(room.settings.mode).toBe(InterferenceMode.TOGETHER);
    act('host1', InterferenceEvent.SettingsUpdate, { mode: InterferenceMode.TEAMS });
    expect(room.settings.mode).toBe(InterferenceMode.TEAMS);
    expect(io.getRoomEvent(room.code, InterferenceEvent.SettingsUpdated)).toHaveLength(1);

    act('host1', InterferenceEvent.GameStart);
    expect(socket.getLastEmitted('room:error')).toEqual([{ message: 'Every player must join a team.' }]);
    expect(room.phase).toBe(InterferencePhase.LOBBY);

    act('host1', InterferenceEvent.TeamJoin, { team: 0 });
    act('p2', InterferenceEvent.TeamJoin, { team: 0 });
    act('p3', InterferenceEvent.TeamJoin, { team: 1 });
    act('p4', InterferenceEvent.TeamJoin, { team: 1 });
    act('p4', InterferenceEvent.TeamJoin, { team: 9 });
    expect(io.getRoomEvent(room.code, InterferenceEvent.TeamUpdated)).toHaveLength(4);
    act('p2', InterferenceEvent.GameStart);
    expect(room.phase).toBe(InterferencePhase.LOBBY);
    act('host1', InterferenceEvent.GameStart);
    expect(room.phase).toBe(InterferencePhase.CLUING);

    act('p3', InterferenceEvent.TeamJoin, { team: 0 });
    expect(room.getPlayer('p3')!.team).toBe(1);
    act('p3', InterferenceEvent.ClueSkip);
    act('p4', InterferenceEvent.ClueSkip);
    act('p2', InterferenceEvent.ClueSubmit, { text: 'alphax' });
    expect(room.phase).toBe(InterferencePhase.REVIEW);

    act('p2', InterferenceEvent.GameReset);
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    act('host1', InterferenceEvent.GameReset);
    expect(room.phase).toBe(InterferencePhase.LOBBY);
    expect(io.getRoomEvent(room.code, InterferenceEvent.GameReset)).toHaveLength(1);
  });

  it('pushes fresh views to everyone when the room changes itself', () => {
    const room = setupRoom({ players: 4 });
    act('host1', InterferenceEvent.GameStart);
    const before = viewsFor('sock2').length;
    room.kickPlayer('p4');
    expect(viewsFor('sock2').length).toBe(before + 1);
    expect(viewsFor('sock4').length).toBe(1);
  });

  it('host:transfer is host only and needs a connected, non removed target', () => {
    const room = setupRoom({ players: 4 });
    act('host1', InterferenceEvent.GameStart);
    room.getPlayer('p3')!.connected = false;
    room.kickPlayer('p4');
    act('p2', InterferenceEvent.HostTransfer, { targetId: 'p2' });
    act('host1', InterferenceEvent.HostTransfer, { targetId: 'p3' });
    act('host1', InterferenceEvent.HostTransfer, { targetId: 'p4' });
    act('host1', InterferenceEvent.HostTransfer, { targetId: 'host1' });
    act('host1', InterferenceEvent.HostTransfer, { targetId: 'nobody' });
    act('host1', InterferenceEvent.HostTransfer, {});
    expect(room.hostId).toBe('host1');
    expect(io.getRoomEvent(room.code, 'room:host-updated')).toEqual([]);
    act('host1', InterferenceEvent.HostTransfer, { targetId: 'p2' });
    expect(room.hostId).toBe('p2');
    expect(io.getRoomEvent(room.code, 'room:host-updated')).toEqual([[{ hostId: 'p2' }]]);
    act('p2', InterferenceEvent.HostTransfer, { targetId: 'host1' });
    expect(room.hostId).toBe('host1');
  });

  it('SOLO: each socket gets its own view, only destructive clue givers see their role, and givers review then lock in', () => {
    const room = setupRoom({ players: 6 });
    act('host1', InterferenceEvent.SettingsUpdate, { mode: InterferenceMode.SOLO });
    act('host1', InterferenceEvent.GameStart);
    const destructiveIds = room.game!.destructiveIds;
    expect(destructiveIds.length).toBe(2);
    const sockets: Record<string, string> = {
      host1: HOST_SOCKET,
      p2: 'sock2',
      p3: 'sock3',
      p4: 'sock4',
      p5: 'sock5',
      p6: 'sock6',
    };
    for (const [id, socketId] of Object.entries(sockets)) {
      const views = viewsFor(socketId);
      expect(views.length).toBeGreaterThan(0);
      for (const view of views) {
        expect(view.isDestructive).toBe(destructiveIds.includes(id));
        expect(JSON.stringify(view)).not.toContain('destructiveIds');
      }
    }
    expect(io.getRoomEvent(room.code, InterferenceEvent.GameState)).toEqual([]);

    room.game!.participantIds.forEach((id, i) => act(id, InterferenceEvent.ClueSubmit, { text: `clue${'abcde'[i]}x` }));
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    const guesserSocket = sockets[room.game!.guesserId];
    expect(viewsFor(guesserSocket).at(-1)!.clues).toBeNull();
    const [first, second] = room.game!.participantIds;
    act(second, InterferenceEvent.ReviewToggle, { authorId: first });
    expect(
      viewsFor(sockets[first])
        .at(-1)!
        .clues!.find((c) => c.authorId === first)!.toggledByName,
    ).toBe(room.getPlayer(second)!.name);
    for (const id of room.game!.participantIds) act(id, InterferenceEvent.ReviewLock);
    expect(room.phase).toBe(InterferencePhase.GUESSING);
    expect(viewsFor(guesserSocket).at(-1)!.clues).toHaveLength(4);
  });

  it('clue:retract takes a clue back in CLUING only', () => {
    const room = setupRoom({ players: 3 });
    act('host1', InterferenceEvent.GameStart);
    act('p2', InterferenceEvent.ClueSubmit, { text: 'alphax' });
    act('p2', InterferenceEvent.ClueRetract);
    expect(room.game!.clues).toHaveLength(0);
    expect(viewsFor('sock2').at(-1)!.myClueState).toBe('PENDING');
    act('p2', InterferenceEvent.ClueSubmit, { text: 'alphax' });
    act('p3', InterferenceEvent.ClueSubmit, { text: 'betax' });
    expect(room.phase).toBe(InterferencePhase.REVIEW);
    act('p2', InterferenceEvent.ClueRetract);
    expect(room.game!.clues).toHaveLength(2);
  });

  it('result:regrade flips the verdict for anyone in TOGETHER and ignores bad payloads', () => {
    const room = setupRoom({ players: 3 });
    act('host1', InterferenceEvent.GameStart);
    act('p2', InterferenceEvent.ClueSubmit, { text: 'alphax' });
    act('p3', InterferenceEvent.ClueSubmit, { text: 'betax' });
    act('p2', InterferenceEvent.ReviewLock);
    act('p3', InterferenceEvent.ReviewLock);
    act('host1', InterferenceEvent.GuessSubmit, { text: 'notthewordx' });
    expect(room.game!.scores).toEqual([0]);
    act('p3', InterferenceEvent.ResultRegrade, { correct: 'yes' });
    expect(room.game!.outcome).toBe('WRONG');
    act('p3', InterferenceEvent.ResultRegrade, { correct: true });
    expect(room.game!.outcome).toBe('CORRECT');
    expect(room.game!.scores).toEqual([1]);
    expect(viewsFor('sock2').at(-1)!.result!.regradedByName).toBe(room.getPlayer('p3')!.name);
  });

  it('a player leaving mid game gets fresh views to the rest and leaves the roster broadcast to server-core', () => {
    const room = setupRoom({ players: 3 });
    act('host1', InterferenceEvent.GameStart);
    const viewsBefore = viewsFor('sock2').length;
    room.removePlayer('p3');
    expect(viewsFor('sock2').length).toBeGreaterThan(viewsBefore);
    expect(io.getRoomEvent(room.code, 'room:player-left')).toEqual([]);
    expect(room.playerDTOs().map((p) => p.id)).toEqual(['host1', 'p2']);
  });
});
