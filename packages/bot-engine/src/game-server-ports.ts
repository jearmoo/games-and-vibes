/** Local dev server port per game, used when the CLI gets no --url. Keep in sync with CLAUDE.md. */
export const GAME_SERVER_PORTS: Record<string, number> = {
  adtaboo: 4040,
  charades: 4050,
  odes: 4060,
  castlefall: 4070,
  tworooms: 4080,
  interference: 4090,
};

export function defaultServerUrl(game: string): string {
  const port = GAME_SERVER_PORTS[game];
  if (port === undefined) throw new Error(`No default port for game "${game}". Pass --url.`);
  return `http://localhost:${port}`;
}
