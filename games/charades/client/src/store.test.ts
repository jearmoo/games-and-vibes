import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useCharadesStore, WORDS_FAILED_MESSAGE, ROUND_ENDED_EARLY_MESSAGE } from './store';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

function mockFetchResponse(words: string[]) {
  mockFetch.mockResolvedValueOnce({
    ok: true,
    json: async () => words,
  });
}

describe('charades store', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    useCharadesStore.getState().resetAll();
  });

  it('startRound resolves false and stays in setup when no word can be fetched', async () => {
    mockFetch.mockRejectedValue(new Error('offline'));
    useCharadesStore.getState().setMode('competitive');
    expect(await useCharadesStore.getState().startRound(0)).toBe(false);
    expect(useCharadesStore.getState().phase).toBe('setup');
  });

  it('ignores a second tap while the next word is loading', async () => {
    mockFetchResponse(['elephant']);
    mockFetchResponse(['giraffe']);
    useCharadesStore.getState().setMode('competitive');
    expect(await useCharadesStore.getState().startRound(1)).toBe(true);
    expect(useCharadesStore.getState().currentWord).toBe('elephant');

    const first = useCharadesStore.getState().markCorrect();
    const second = useCharadesStore.getState().markCorrect();
    await Promise.all([first, second]);

    expect(useCharadesStore.getState().roundCorrect).toBe(1);
    expect(useCharadesStore.getState().currentWord).toBe('giraffe');
  });

  it('ends the round with the score so far when the next word cannot be fetched', async () => {
    mockFetchResponse(['elephant']);
    mockFetch.mockRejectedValue(new Error('offline'));
    useCharadesStore.getState().setMode('competitive');
    expect(await useCharadesStore.getState().startRound(0)).toBe(true);

    await useCharadesStore.getState().markCorrect();

    const state = useCharadesStore.getState();
    expect(state.phase).toBe('round-result');
    expect(state.timerEnd).toBeNull();
    expect(state.roundHistory).toHaveLength(1);
    expect(state.roundHistory[0]).toMatchObject({ teamIndex: 0, correct: 1, passes: 0, score: 1 });
    expect(state.teams[0].score).toBe(1);
  });

  it('records the team index of each round', async () => {
    mockFetchResponse(['elephant', 'giraffe']);
    useCharadesStore.getState().setMode('competitive');
    useCharadesStore.getState().setTeamName(1, 'Team 1');
    await useCharadesStore.getState().startRound(1);
    useCharadesStore.getState().endRound();
    expect(useCharadesStore.getState().roundHistory[0]).toMatchObject({ teamIndex: 1, teamName: 'Team 1' });
  });

  it('shows an error when setup Start cannot load a word', async () => {
    mockFetch.mockRejectedValue(new Error('offline'));
    useCharadesStore.getState().setMode('competitive');
    await useCharadesStore.getState().startRound(0);
    expect(useCharadesStore.getState().error).toBe(WORDS_FAILED_MESSAGE);

    // Let the failed background refill settle, then a retry that loads clears the message
    await new Promise((resolve) => setTimeout(resolve, 0));
    mockFetchResponse(['elephant']);
    expect(await useCharadesStore.getState().startRound(0)).toBe(true);
    expect(useCharadesStore.getState().error).toBeNull();
  });

  it('shows an error when Casual Generate fails', async () => {
    mockFetch.mockRejectedValue(new Error('offline'));
    useCharadesStore.getState().setMode('casual');
    await useCharadesStore.getState().generateCasualWords();
    const state = useCharadesStore.getState();
    expect(state.error).toBe(WORDS_FAILED_MESSAGE);
    expect(state.casualLoading).toBe(false);
  });

  it('says why when the round ends early on a failed next word', async () => {
    mockFetchResponse(['elephant']);
    mockFetch.mockRejectedValue(new Error('offline'));
    useCharadesStore.getState().setMode('competitive');
    await useCharadesStore.getState().startRound(0);
    await useCharadesStore.getState().markPass();
    expect(useCharadesStore.getState().phase).toBe('round-result');
    expect(useCharadesStore.getState().error).toBe(ROUND_ENDED_EARLY_MESSAGE);

    useCharadesStore.getState().endGame();
    expect(useCharadesStore.getState().error).toBeNull();
  });

  describe('pause', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-28T12:00:00Z'));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    async function startSixtySecondRound() {
      mockFetchResponse(['elephant', 'giraffe']);
      useCharadesStore.getState().setMode('competitive');
      useCharadesStore.getState().setTimerDuration(60);
      expect(await useCharadesStore.getState().startRound(0)).toBe(true);
    }

    it('freezes the time left while paused and resumes from exactly that time', async () => {
      await startSixtySecondRound();
      vi.setSystemTime(Date.now() + 17_250);
      useCharadesStore.getState().pauseRound();
      expect(useCharadesStore.getState().pausedRemainingMs).toBe(42_750);
      expect(useCharadesStore.getState().timerEnd).toBeNull();

      vi.setSystemTime(Date.now() + 300_000);
      expect(useCharadesStore.getState().pausedRemainingMs).toBe(42_750);

      useCharadesStore.getState().resumeRound();
      const state = useCharadesStore.getState();
      expect(state.pausedRemainingMs).toBeNull();
      expect(state.timerEnd).toBe(Date.now() + 42_750);
      expect(state.phase).toBe('playing');
    });

    it('ignores Correct and Pass while paused', async () => {
      await startSixtySecondRound();
      useCharadesStore.getState().pauseRound();
      await useCharadesStore.getState().markCorrect();
      await useCharadesStore.getState().markPass();
      const state = useCharadesStore.getState();
      expect(state.roundCorrect).toBe(0);
      expect(state.roundPasses).toBe(0);
      expect(state.currentWord).toBe('elephant');
    });

    it('a second pause keeps the first frozen time, and resume without a pause does nothing', async () => {
      await startSixtySecondRound();
      const timerEnd = useCharadesStore.getState().timerEnd;
      useCharadesStore.getState().resumeRound();
      expect(useCharadesStore.getState().timerEnd).toBe(timerEnd);

      vi.setSystemTime(Date.now() + 10_000);
      useCharadesStore.getState().pauseRound();
      vi.setSystemTime(Date.now() + 5_000);
      useCharadesStore.getState().pauseRound();
      expect(useCharadesStore.getState().pausedRemainingMs).toBe(50_000);
    });

    it('ending the round from pause scores it and clears the pause', async () => {
      await startSixtySecondRound();
      await useCharadesStore.getState().markCorrect();
      useCharadesStore.getState().pauseRound();
      useCharadesStore.getState().endRound();
      const state = useCharadesStore.getState();
      expect(state.phase).toBe('round-result');
      expect(state.pausedRemainingMs).toBeNull();
      expect(state.roundHistory[0]).toMatchObject({ correct: 1, score: 1 });
    });

    it('a word fetched across a pause and resume still lands on the card', async () => {
      // The first batch fills the round start; the refill it triggers is held until release()
      mockFetchResponse(['elephant']);
      let release!: () => void;
      mockFetch.mockReturnValueOnce(
        new Promise((resolve) => {
          release = () => resolve({ ok: true, json: async () => ['giraffe'] });
        }),
      );
      useCharadesStore.getState().setMode('competitive');
      await useCharadesStore.getState().startRound(0);
      const scoring = useCharadesStore.getState().markCorrect();
      useCharadesStore.getState().pauseRound();
      useCharadesStore.getState().resumeRound();
      release();
      await scoring;
      expect(useCharadesStore.getState().currentWord).toBe('giraffe');
    });
  });
});
