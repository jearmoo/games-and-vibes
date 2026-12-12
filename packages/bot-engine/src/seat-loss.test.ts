import { describe, expect, it } from 'vitest';
import { seatLossFor } from './seat-loss.js';

describe('seatLossFor', () => {
  it('fails the run when another client takes the session, in both modes', () => {
    expect(seatLossFor({ event: 'session:taken-over', mode: 'fill' })).toBe('fatal');
    expect(seatLossFor({ event: 'session:taken-over', mode: 'solo' })).toBe('fatal');
  });

  it('stops only the kicked bot in fill mode', () => {
    expect(seatLossFor({ event: 'room:kicked', mode: 'fill' })).toBe('kicked');
  });

  it('fails the run on a kick in solo mode', () => {
    expect(seatLossFor({ event: 'room:kicked', mode: 'solo' })).toBe('fatal');
  });

  it('ignores every other event', () => {
    expect(seatLossFor({ event: 'room:player-left', mode: 'fill' })).toBeNull();
    expect(seatLossFor({ event: 'room:rejoined', mode: 'solo' })).toBeNull();
  });
});
