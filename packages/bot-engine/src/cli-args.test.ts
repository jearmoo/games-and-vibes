import { describe, expect, it } from 'vitest';
import { DEFAULT_BOT_COUNT, parseCliArgs } from './cli-args.js';

const NOW = 1234;
const parse = (argv: string[]) => parseCliArgs({ argv, now: NOW });

describe('parseCliArgs', () => {
  it('parses a fill run with defaults', () => {
    expect(parse(['--game', 'castlefall', '--room', 'abcd'])).toEqual({
      game: 'castlefall',
      url: 'http://localhost:4070',
      count: DEFAULT_BOT_COUNT,
      solo: false,
      roomCode: 'ABCD',
      fast: false,
      seed: NOW,
      timeoutMs: 120_000,
      stallMs: 20_000,
      namePrefix: 'Bot',
      strategyOptions: {},
      step: false,
      controlPort: 0,
      slow: 1,
    });
  });

  it('collects repeated --opt pairs', () => {
    const options = parse([
      '--game',
      'interference',
      '--solo',
      '--opt',
      'mode=teams',
      '--opt=teams=3',
      '--opt',
      'note=a=b',
    ]);
    expect(options.strategyOptions).toEqual({ mode: 'teams', teams: '3', note: 'a=b' });
    expect(() => parse(['--game', 'interference', '--solo', '--opt', 'novalue'])).toThrow('key=value');
    expect(() => parse(['--game', 'interference', '--solo', '--opt', '=x'])).toThrow('key=value');
  });

  it('strips the leading -- that pnpm forwards', () => {
    expect(parse(['--', '--game', 'castlefall', '--solo']).solo).toBe(true);
  });

  it('parses a solo run with every flag', () => {
    const options = parse([
      '--game=interference',
      '--solo',
      '--count',
      '5',
      '--url',
      'http://localhost:9999',
      '--fast',
      '--seed',
      '7',
      '--timeout',
      '30',
      '--stall',
      '3',
      '--name-prefix',
      'NPC',
    ]);
    expect(options).toMatchObject({
      game: 'interference',
      solo: true,
      roomCode: null,
      count: 5,
      url: 'http://localhost:9999',
      fast: true,
      seed: 7,
      timeoutMs: 30_000,
      stallMs: 3_000,
      namePrefix: 'NPC',
    });
  });

  it('rejects missing or conflicting flags', () => {
    expect(() => parse(['--room', 'ABCD'])).toThrow('--game is required');
    expect(() => parse(['--game', 'castlefall'])).toThrow('--room is required');
    expect(() => parse(['--game', 'castlefall', '--solo', '--room', 'ABCD'])).toThrow('cannot be combined');
    expect(() => parse(['--game', 'castlefall', '--solo', '--count', '0'])).toThrow(
      '--count must be a positive integer',
    );
    expect(() => parse(['--game', 'castlefall', '--solo', '--seed', 'x'])).toThrow('--seed must be an integer');
    expect(() => parse(['--game', 'castlefall', '--solo', '--bogus'])).toThrow();
  });

  it('parses step mode, its control port and --slow', () => {
    expect(parse(['--game', 'interference', '--room', 'abcd', '--step'])).toMatchObject({ step: true, controlPort: 0 });
    expect(parse(['--game', 'interference', '--room', 'abcd', '--step', '--control-port', '4999']).controlPort).toBe(
      4999,
    );
    expect(parse(['--game', 'interference', '--room', 'abcd', '--slow', '2.5']).slow).toBe(2.5);
    expect(() => parse(['--game', 'interference', '--solo', '--step'])).toThrow(
      '--step cannot be combined with --solo',
    );
    expect(() => parse(['--game', 'interference', '--room', 'abcd', '--control-port', '4999'])).toThrow('needs --step');
    expect(() => parse(['--game', 'interference', '--room', 'abcd', '--slow', '0'])).toThrow(
      '--slow must be a positive',
    );
  });

  it('needs --url for a game without a known port', () => {
    expect(() => parse(['--game', 'mystery', '--solo'])).toThrow('Pass --url');
    expect(parse(['--game', 'mystery', '--solo', '--url', 'http://x:1']).url).toBe('http://x:1');
  });
});
