import { useState, useCallback } from 'react';
import { motion } from 'motion/react';
import { ConfirmModal, fadeInMotion, RoomQrButton } from '@games/client-core';
import { YIP_YAP_POINTS, YipYapEvent, MIN_CLAIM_SIZE, effectiveClaimSize, maxClaimSize } from '@games/yip-yap-shared';
import { socket } from '../socket';
import { useAction, useGameStore, useIsHost, useMyPlayer, useOnline, useSettings } from '../store';
import BottomBar from './BottomBar';
import LeaveGameButton from './LeaveGameButton';

const TIMER_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 30, label: '30 sec' },
  { value: 60, label: '1 min' },
  { value: 120, label: '2 min' },
  { value: 300, label: '5 min' },
  { value: 0, label: 'No timer' },
];

export default function LobbyScreen() {
  const roomCode = useGameStore((s) => s.roomCode);
  const players = useGameStore((s) => s.room?.players ?? []);
  const hostId = useGameStore((s) => s.room?.hostId ?? null);
  const settings = useSettings();
  const host = useIsHost();
  const me = useMyPlayer();

  const online = useOnline();
  const { pending, run } = useAction();
  const [copied, setCopied] = useState(false);
  const [confirmKickId, setConfirmKickId] = useState<string | null>(null);

  const shareUrl = roomCode ? `${window.location.origin}/${roomCode}` : '';
  const handleCopy = useCallback(() => {
    if (!shareUrl) return;
    navigator.clipboard?.writeText(shareUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [shareUrl]);

  const connectedCount = players.filter((p) => p.connected).length;
  const canStart = connectedCount >= 2;
  const claim = settings ? effectiveClaimSize({ settings, playerCount: players.length }) : null;
  const claimOptions = Array.from(
    { length: maxClaimSize(players.length) - MIN_CLAIM_SIZE + 1 },
    (_, i) => MIN_CLAIM_SIZE + i,
  );
  const updateSettings = (payload: { timerSeconds?: number; claimSize?: number | null }) =>
    void run({ key: 'settings', event: YipYapEvent.UpdateSettings, payload });

  return (
    <motion.div {...fadeInMotion} className="flex-1 flex flex-col px-5 pt-5 gap-4 max-w-xl mx-auto w-full">
      {/* Header: room code + leave */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-gray-500 text-[10px] tracking-[0.3em] uppercase mb-1">Room code</div>
          <button
            onClick={handleCopy}
            className="font-display text-4xl tracking-[0.3em] castle-gold-text hover:opacity-90 transition-opacity"
            title="Tap to copy link"
          >
            {roomCode}
          </button>
          <div className="text-amber-400/80 text-xs mt-1 h-4">{copied ? 'Link copied!' : 'Tap code to copy link'}</div>
        </div>
        <div className="flex items-center gap-2">
          <RoomQrButton roomCode={roomCode} shareUrl={shareUrl} />
          <LeaveGameButton />
        </div>
      </div>

      {/* Player list */}
      <div className="glass-card rounded-2xl border border-white/10 p-4">
        <div className="text-gray-400 text-xs tracking-widest uppercase mb-3">Players ({players.length})</div>
        <div className="space-y-1.5">
          {players.map((p) => (
            <div
              key={p.id}
              className={`flex items-center justify-between px-3 py-2 rounded-lg text-sm ${
                p.id === me?.id ? 'bg-white/5 text-white font-semibold' : 'text-gray-300'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className="truncate">{p.name}</span>
                {p.id === me?.id && <span className="text-[10px] opacity-60">(you)</span>}
              </span>
              <span className="flex items-center gap-2 shrink-0">
                {p.id === hostId && (
                  <span className="text-[9px] font-semibold tracking-wide px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/20 leading-none">
                    HOST
                  </span>
                )}
                {host && p.id !== hostId && (
                  <button
                    onClick={() => setConfirmKickId(p.id)}
                    className="-my-2 -mr-2 flex min-h-11 min-w-11 items-center justify-center text-gray-500 hover:text-red-400 transition-colors text-lg leading-none"
                    title={`Kick ${p.name}`}
                  >
                    &times;
                  </button>
                )}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Settings: host changes them, everyone sees them */}
      <div className="glass-card rounded-2xl border border-white/10 p-4 space-y-4">
        <div>
          <div className="text-gray-400 text-xs tracking-widest uppercase">Clap size</div>
          <div className="text-gray-500 text-[11px] mb-2">
            Teammates a clap names, counting the clapper. Auto follows the player count.
          </div>
          {claim && (
            <div className="text-white text-sm mb-2">
              <span className="font-display text-2xl castle-gold-text mr-2">{claim.value}</span>
              {claim.auto ? 'Auto' : 'Set by host'}: clapper plus {claim.value - 1}
            </div>
          )}
          {host && claim && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={claim.auto}
                disabled={!online || !!pending}
                onClick={() => updateSettings({ claimSize: null })}
                className={`min-h-11 min-w-11 px-3 rounded-xl border text-sm disabled:opacity-40 ${
                  claim.auto
                    ? 'border-castle-gold bg-castle-gold/20 text-white'
                    : 'border-white/10 bg-surface-raised text-gray-300'
                }`}
              >
                Auto
              </button>
              {claimOptions.map((n) => {
                const chosen = !claim.auto && claim.value === n;
                return (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={chosen}
                    disabled={!online || !!pending}
                    onClick={() => updateSettings({ claimSize: n })}
                    className={`min-h-11 min-w-11 px-3 rounded-xl border font-display disabled:opacity-40 ${
                      chosen
                        ? 'border-castle-gold bg-castle-gold/20 text-white'
                        : 'border-white/10 bg-surface-raised text-gray-300'
                    }`}
                  >
                    {n}
                  </button>
                );
              })}
            </div>
          )}
          {host && !claim?.auto && (
            <div className="text-gray-500 text-[11px] mt-2">Goes back to Auto when the player count changes.</div>
          )}
        </div>

        <div>
          <div className="text-gray-400 text-xs tracking-widest uppercase">Guess timer</div>
          <div className="text-gray-500 text-[11px] mb-2">
            After a right clap, the other team must name the word before it runs out.
          </div>
          {host ? (
            <select
              value={settings?.timerSeconds ?? 60}
              disabled={!online || !!pending}
              onChange={(e) => updateSettings({ timerSeconds: parseInt(e.target.value, 10) })}
              className="min-h-11 bg-surface-raised text-white rounded-lg px-3 py-2 border border-white/10 w-full disabled:opacity-40"
            >
              {TIMER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          ) : (
            <div className="text-white text-sm">
              {TIMER_OPTIONS.find((o) => o.value === (settings?.timerSeconds ?? 60))?.label ?? 'No timer'}
            </div>
          )}
        </div>
      </div>

      <HowItWorks claimSize={claim?.value ?? MIN_CLAIM_SIZE} />

      <BottomBar>
        <button
          type="button"
          onClick={() => void run({ key: 'start', event: YipYapEvent.StartRound })}
          disabled={!canStart || !online || !!pending}
          className={`w-full min-h-12 py-3 rounded-2xl font-display text-lg tracking-wider transition-all active:scale-[0.97]
            ${canStart && online && !pending ? 'btn-success text-white' : 'bg-surface-raised text-gray-500 border border-white/5'}`}
        >
          {!online ? 'Reconnecting...' : !canStart ? 'Need 2+ players' : pending ? 'Dealing...' : 'Start round'}
        </button>
      </BottomBar>

      {confirmKickId && (
        <ConfirmModal
          destructive
          title={`Kick ${players.find((p) => p.id === confirmKickId)?.name ?? 'player'}?`}
          message="They'll be removed from the keep."
          confirmLabel="Kick"
          cancelLabel="Cancel"
          onConfirm={() => {
            socket.emit('player:kick', { targetId: confirmKickId });
            setConfirmKickId(null);
          }}
          onCancel={() => setConfirmKickId(null)}
        />
      )}
    </motion.div>
  );
}

function HowItWorks({ claimSize }: { claimSize: number }) {
  const loss = Math.abs(YIP_YAP_POINTS.wrongClapClapper);
  const decoyGain = YIP_YAP_POINTS.wrongClapDecoy;
  return (
    <div className="glass-card rounded-2xl border border-white/10 p-4">
      <div className="text-gray-400 text-xs tracking-widest uppercase mb-2">How it works</div>
      <ol className="list-decimal pl-5 space-y-1.5 text-gray-300 text-sm">
        <li>
          Two secret teams. Your team shares one secret word, the other team has another. Both hide in a list of 18.
        </li>
        <li>Talk about the words without giving yours away. Nobody says their team or word out loud.</li>
        <li>
          Think you know your team? Tap I clapped, pick {claimSize - 1} {claimSize - 1 === 1 ? 'teammate' : 'teammates'}{' '}
          in the app and lock in.
        </li>
        <li>
          Wrong: you lose {loss} points and are out for the round.
          {decoyGain > 0 &&
            ` Each opponent you picked gains ${decoyGain} when the round ends, once a round at most.`}{' '}
        </li>
        <li>
          Play goes on unless wrong claps leave a team with too few players to clap. Then the other team wins the round
          and each of them gains {YIP_YAP_POINTS.teamShortWinner}.
        </li>
        <li>
          Right: the other team gets one shot to name your word. Most of them must lock in the same word before the
          timer runs out.
        </li>
        <li>
          Or, after you clap, guess the other team&apos;s word instead. Right: you gain{' '}
          {YIP_YAP_POINTS.wordGuessRightClapper} points. Wrong: you lose{' '}
          {Math.abs(YIP_YAP_POINTS.wordGuessWrongClapper)}. Either way the round ends.
        </li>
        <li>Points show at the end of the round. Most points wins.</li>
      </ol>
    </div>
  );
}
