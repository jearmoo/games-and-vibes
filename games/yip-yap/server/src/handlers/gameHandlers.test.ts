import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createMockSocketContext, type MockSocketClient, type MockIO } from '@games/test-utils';
import type { MetricsCollector, RoomManager, SocketContext } from '@games/server-core';
import {
  YIP_YAP_POINTS,
  YipYapEvent,
  YipYapPhase,
  type ActionResult,
  type RoundEndedPayload,
  type RoundStartedPayload,
  type RoundUpdatedPayload,
} from '@games/yip-yap-shared';
import { YipYapRoom } from '../YipYapRoom.js';
import { registerGameHandlers } from './gameHandlers.js';

const nextTick = () => new Promise((resolve) => setImmediate(resolve));

describe('yip yap game handlers', () => {
  let socket: MockSocketClient;
  let io: MockIO;
  let rooms: RoomManager<YipYapRoom>;
  let metrics: MetricsCollector;
  let ctx: SocketContext<YipYapRoom>;

  beforeEach(() => {
    const mock = createMockSocketContext<YipYapRoom>({
      roomFactory: (code, hostId) => new YipYapRoom(code, hostId),
      roomFromJSON: (data) => YipYapRoom.fromJSON(data),
    });
    socket = mock.socket;
    io = mock.io;
    rooms = mock.rooms;
    metrics = mock.metrics;
    ctx = mock.ctx;
    registerGameHandlers(mock.ctx);
  });

  afterEach(() => {
    vi.useRealTimers();
    rooms.destroy();
    metrics.destroy();
  });

  /** Sends an action as `as` and returns what the ack answered. */
  function act({ as, event, payload = {} }: { as: string; event: string; payload?: object }): ActionResult {
    ctx.setPlayerId(as);
    const ack = vi.fn();
    socket.trigger(event, payload, ack);
    expect(ack).toHaveBeenCalledOnce();
    return ack.mock.calls[0][0] as ActionResult;
  }

  function lobby({ ids }: { ids: string[] }): YipYapRoom {
    const room = rooms.createRoom(ids[0]);
    for (const id of ids) {
      room.addPlayer(id, id.toUpperCase(), `sock-${id}`);
      rooms.trackPlayer(id, room.code);
    }
    return room;
  }

  /** A dealt round: a1 a2 a3 on team 1, b1 b2 b3 on team 2, claim size 2. */
  function round({ timerSeconds = 60 }: { timerSeconds?: number } = {}): YipYapRoom {
    const room = lobby({ ids: ['a1', 'a2', 'a3', 'b1', 'b2', 'b3'] });
    room.settings.timerSeconds = timerSeconds;
    room.startRound();
    for (const id of ['a1', 'a2', 'a3']) room.getPlayer(id)!.team = 1;
    for (const id of ['b1', 'b2', 'b3']) room.getPlayer(id)!.team = 2;
    room.roundClaimSize = 2;
    return room;
  }

  function lastUpdate(room: YipYapRoom): RoundUpdatedPayload {
    const updates = io.getRoomEvent(room.code, YipYapEvent.RoundUpdated);
    return updates[updates.length - 1][0] as RoundUpdatedPayload;
  }

  function clap({ clapper, pick }: { clapper: string; pick: string }) {
    expect(act({ as: clapper, event: YipYapEvent.Clap })).toEqual({ ok: true });
    expect(act({ as: clapper, event: YipYapEvent.ToggleTeammate, payload: { playerId: pick } })).toEqual({
      ok: true,
    });
    expect(act({ as: clapper, event: YipYapEvent.LockClap })).toEqual({ ok: true });
  }

  describe('acks and sender validation', () => {
    it('answers a socket that is not seated in a room', () => {
      expect(act({ as: 'ghost', event: YipYapEvent.Clap })).toEqual({
        ok: false,
        message: 'You are not in a room. Rejoin with the room code.',
      });
    });

    it('rejects a spectator, a removed player and the wrong phase with a message', () => {
      const room = round();
      room.addPlayer('late', 'Late', 'sock-late');
      rooms.trackPlayer('late', room.code);
      expect(act({ as: 'late', event: YipYapEvent.Clap }).ok).toBe(false);
      room.removePlayer('b3');
      expect(act({ as: 'b3', event: YipYapEvent.Clap })).toEqual({
        ok: false,
        message: 'You are not in this room.',
      });
      expect(act({ as: 'a1', event: YipYapEvent.SetReady, payload: { ready: true } })).toEqual({
        ok: false,
        message: 'The round is not over yet.',
      });
    });

    it('rejects a guess from the clapper team and a pick from a non clapper', () => {
      round();
      act({ as: 'a1', event: YipYapEvent.Clap });
      expect(act({ as: 'a2', event: YipYapEvent.ToggleTeammate, payload: { playerId: 'a3' } }).ok).toBe(false);
      act({ as: 'a1', event: YipYapEvent.ToggleTeammate, payload: { playerId: 'a2' } });
      act({ as: 'a1', event: YipYapEvent.LockClap });
      expect(act({ as: 'a3', event: YipYapEvent.PickWord, payload: { word: 'x' } })).toEqual({
        ok: false,
        message: 'Only the other team can guess.',
      });
    });

    it('works without an ack, as bots send', () => {
      const room = round();
      ctx.setPlayerId('a1');
      expect(() => socket.trigger(YipYapEvent.Clap, {})).not.toThrow();
      expect(room.clap?.clapperId).toBe('a1');
    });
  });

  it('a host redeal sends everyone a new round', () => {
    const room = round();
    expect(act({ as: 'a2', event: YipYapEvent.RedealRound }).ok).toBe(false);
    const { words } = room;
    expect(act({ as: 'a1', event: YipYapEvent.RedealRound })).toEqual({ ok: true });
    expect(room.words).not.toEqual(words);
    for (const p of room.players.values()) {
      const [[payload]] = io.getRoomEvent(p.socketId, YipYapEvent.RoundStarted);
      expect((payload as RoundStartedPayload).public.words).toEqual(room.words);
    }
  });

  it('a clapper word guess ends the round for everyone', () => {
    const room = round();
    act({ as: 'a1', event: YipYapEvent.Clap });
    const word = room.teamWords[2];
    expect(act({ as: 'a1', event: YipYapEvent.ClapperGuessWord, payload: { word } })).toEqual({ ok: true });
    const [[payload]] = io.getRoomEvent(room.code, YipYapEvent.RoundEnded);
    expect((payload as RoundEndedPayload).reveal).toMatchObject({
      outcome: 'word-named',
      wordGuess: { clapperId: 'a1', word, right: true },
    });
  });

  describe('start round', () => {
    it('deals from the lobby to every player, roster with inRound and no teams', () => {
      const room = lobby({ ids: ['a1', 'a2', 'a3'] });
      expect(act({ as: 'a2', event: YipYapEvent.StartRound })).toEqual({ ok: true });
      expect(room.phase).toBe(YipYapPhase.ROUND);
      for (const id of ['a1', 'a2', 'a3']) {
        const payload = io.getRoomEvent(`sock-${id}`, YipYapEvent.RoundStarted)[0][0] as RoundStartedPayload;
        expect(payload.players.every((p) => p.inRound && !('team' in p))).toBe(true);
        expect(payload.public.claimSize).toBe(2);
        expect(payload.roundsPlayed).toBe(1);
      }
    });

    it('needs two connected players and the lobby', () => {
      const room = lobby({ ids: ['a1', 'a2'] });
      room.getPlayer('a2')!.connected = false;
      expect(act({ as: 'a1', event: YipYapEvent.StartRound }).ok).toBe(false);
      room.getPlayer('a2')!.connected = true;
      act({ as: 'a1', event: YipYapEvent.StartRound });
      expect(act({ as: 'a1', event: YipYapEvent.StartRound })).toEqual({
        ok: false,
        message: 'A round is already under way.',
      });
    });
  });

  describe('clap flow', () => {
    it('broadcasts the open clap and live selections to everyone', () => {
      const room = round();
      act({ as: 'a1', event: YipYapEvent.Clap });
      expect(lastUpdate(room).public.clap).toEqual({ clapperId: 'a1', selectedIds: [] });
      act({ as: 'a1', event: YipYapEvent.ToggleTeammate, payload: { playerId: 'b2' } });
      expect(lastUpdate(room).public.clap).toEqual({ clapperId: 'a1', selectedIds: ['b2'] });
      expect(act({ as: 'b1', event: YipYapEvent.Clap })).toEqual({ ok: false, message: 'A1 already clapped.' });
    });

    it('wrong clap: round goes on, roster shows only the clapper penalty', () => {
      const room = round();
      clap({ clapper: 'a1', pick: 'b1' });
      const update = lastUpdate(room);
      expect(room.phase).toBe(YipYapPhase.ROUND);
      expect(update.public.outIds).toEqual(['a1']);
      expect(update.players.find((p) => p.id === 'a1')!.points).toBe(YIP_YAP_POINTS.wrongClapClapper);
      expect(update.players.filter((p) => p.id !== 'a1').every((p) => p.points === 0)).toBe(true);
      expect(update.players.some((p) => 'team' in p)).toBe(false);
    });

    it('right clap opens the guess; a majority on the word ends the round with the reveal', () => {
      const room = round();
      clap({ clapper: 'a1', pick: 'a2' });
      expect(lastUpdate(room).public.guessing).toMatchObject({ team: 2, teamWord: room.teamWords[2] });
      const word = room.teamWords[1];
      for (const id of ['b1', 'b2']) {
        act({ as: id, event: YipYapEvent.PickWord, payload: { word } });
        act({ as: id, event: YipYapEvent.LockGuess });
      }
      const ended = io.getRoomEvent(room.code, YipYapEvent.RoundEnded);
      expect(ended).toHaveLength(1);
      const payload = ended[0][0] as RoundEndedPayload;
      expect(payload.reveal.outcome).toBe('word-stolen');
      expect(payload.players.every((p) => p.team === 1 || p.team === 2)).toBe(true);
    });

    it('ends the round when the guess timer runs out', () => {
      vi.useFakeTimers();
      const room = round({ timerSeconds: 20 });
      clap({ clapper: 'a1', pick: 'a2' });
      vi.advanceTimersByTime(20_000);
      const ended = io.getRoomEvent(room.code, YipYapEvent.RoundEnded);
      expect(ended).toHaveLength(1);
      expect((ended[0][0] as RoundEndedPayload).reveal).toMatchObject({ outcome: 'word-kept', guessedWord: null });
    });
  });

  describe('roster changes', () => {
    it('drops the clap when the clapper leaves mid clap', async () => {
      const room = round();
      act({ as: 'a1', event: YipYapEvent.Clap });
      room.removePlayer('a1');
      ctx.setPlayerId('a2');
      socket.trigger('room:leave');
      await nextTick();
      expect(lastUpdate(room).public.clap).toBeNull();
    });

    it('a kick mid clap drops the clap and the round goes on, without handing over a win', async () => {
      const room = round();
      act({ as: 'b1', event: YipYapEvent.Clap });
      for (const id of ['b1', 'b2', 'b3']) {
        room.kickPlayer(id);
        ctx.setPlayerId('a1');
        socket.trigger('player:kick', { targetId: id });
        await nextTick();
      }
      expect(room.phase).toBe(YipYapPhase.ROUND);
      expect(room.roundClaimSize).toBe(2);
      expect(lastUpdate(room).public.clap).toBeNull();
      expect(lastUpdate(room).players.map((p) => p.id)).toEqual(['a1', 'a2', 'a3']);
    });

    it('recounts ready on a disconnect and deals the next round', async () => {
      const room = round();
      clap({ clapper: 'a1', pick: 'a2' });
      room.expireGuess();
      for (const id of ['a1', 'a2', 'a3']) act({ as: id, event: YipYapEvent.SetReady, payload: { ready: true } });
      expect(room.phase).toBe(YipYapPhase.GAME_OVER);
      room.getPlayer('b3')!.connected = false;
      ctx.setPlayerId('b3');
      socket.trigger('disconnect');
      await nextTick();
      expect(room.phase).toBe(YipYapPhase.ROUND);
      expect(io.getRoomEvent('sock-a1', YipYapEvent.RoundStarted)).toHaveLength(1);
    });

    it('resets an explicit claim size to Auto when someone joins the lobby', async () => {
      const room = lobby({ ids: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'] });
      expect(act({ as: 'a1', event: YipYapEvent.UpdateSettings, payload: { claimSize: 2 } })).toEqual({ ok: true });
      expect(room.settings).toMatchObject({ claimSize: 2, claimSizeHeadCount: 6 });
      room.addPlayer('a7', 'A7', 'sock-a7');
      rooms.trackPlayer('a7', room.code);
      ctx.setPlayerId('a7');
      socket.trigger('room:join', {});
      await nextTick();
      expect(room.settings.claimSize).toBeNull();
      const updates = io.getRoomEvent(room.code, YipYapEvent.SettingsUpdated);
      expect(updates[updates.length - 1][0]).toMatchObject({ settings: { claimSize: null } });
    });
  });

  describe('result screen', () => {
    function finished(): YipYapRoom {
      const room = round();
      clap({ clapper: 'a1', pick: 'a2' });
      room.expireGuess();
      return room;
    }

    it('broadcasts ready changes and deals once more than half are ready', () => {
      const room = finished();
      for (const id of ['a1', 'a2', 'a3']) act({ as: id, event: YipYapEvent.SetReady, payload: { ready: true } });
      expect(io.getRoomEvent(room.code, YipYapEvent.ReadyUpdated).pop()![0]).toEqual({
        readyIds: ['a1', 'a2', 'a3'],
      });
      expect(room.phase).toBe(YipYapPhase.GAME_OVER);
      act({ as: 'b1', event: YipYapEvent.SetReady, payload: { ready: true } });
      expect(room.phase).toBe(YipYapPhase.ROUND);
      expect(room.roundsPlayed).toBe(2);
    });

    it('lets only the host go back to the lobby', () => {
      const room = finished();
      expect(act({ as: 'b1', event: YipYapEvent.BackToLobby })).toEqual({
        ok: false,
        message: 'Only the host can go back to the lobby.',
      });
      expect(room.phase).toBe(YipYapPhase.GAME_OVER);
      expect(act({ as: 'a1', event: YipYapEvent.BackToLobby })).toEqual({ ok: true });
      expect(io.getRoomEvent(room.code, YipYapEvent.NewRound)).toHaveLength(1);
    });

    it('does not deal a player who left mid round into later rounds, but keeps them in that reveal', () => {
      const room = round();
      room.removePlayer('b3');
      clap({ clapper: 'a1', pick: 'a2' });
      room.expireGuess();
      expect(room.getFullReveal().players.map((p) => p.id)).toContain('b3');
      for (const id of ['a1', 'a2', 'a3']) act({ as: id, event: YipYapEvent.SetReady, payload: { ready: true } });
      expect(room.phase).toBe(YipYapPhase.ROUND);
      expect(room.getPlayer('b3')?.team).toBeUndefined();
    });
  });

  describe('settings', () => {
    it('are host only and outside a round', () => {
      const room = lobby({ ids: ['a1', 'a2'] });
      expect(act({ as: 'a2', event: YipYapEvent.UpdateSettings, payload: { timerSeconds: 30 } }).ok).toBe(false);
      expect(act({ as: 'a1', event: YipYapEvent.UpdateSettings, payload: { timerSeconds: 30 } })).toEqual({
        ok: true,
      });
      expect(room.settings.timerSeconds).toBe(30);
      room.startRound();
      expect(act({ as: 'a1', event: YipYapEvent.UpdateSettings, payload: { timerSeconds: 90 } }).ok).toBe(false);
    });
  });
});
