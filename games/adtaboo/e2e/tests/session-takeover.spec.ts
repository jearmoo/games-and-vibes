import { test, expect } from '../fixtures/game';
import { createRoom, joinRoom, assignToTeam, joinTeam, goHome } from '../helpers/lobby';

test.describe('Session Takeover', () => {
  test.use({ playerCount: 3 });

  test('the same player opening the room in another tab takes over the seat', async ({ players }) => {
    const [alice, bob, carol] = players;

    const roomCode = await createRoom(alice.page, alice.name);
    await joinRoom(bob.page, bob.name, roomCode);
    await joinRoom(carol.page, carol.name, roomCode);

    await joinTeam(alice.page, 'A');
    await assignToTeam(alice.page, bob.name, 'A');
    await assignToTeam(alice.page, carol.name, 'B');

    // A second tab in Bob's browser shares his saved session, so it joins as the same player
    const secondTab = await bob.page.context().newPage();
    await joinRoom(secondTab, bob.name, roomCode);

    // The first tab is told it was replaced
    await expect(bob.page.getByRole('heading', { name: 'Disconnected' })).toBeVisible({ timeout: 10_000 });
    await expect(bob.page.getByText('You opened this room on another tab or device.')).toBeVisible();
    await expect(bob.page.getByTestId('kicked-back-button')).toBeVisible();

    await expect(secondTab.getByText('Copy link')).toBeVisible();
    await secondTab.close();
  });

  test('another person typing a connected player name is told the name is taken', async ({ players, browser }) => {
    const [alice, bob] = players;

    const roomCode = await createRoom(alice.page, alice.name);
    await joinRoom(bob.page, bob.name, roomCode);

    const otherContext = await browser.newContext();
    const impostor = await otherContext.newPage();
    await goHome(impostor);
    await impostor.getByTestId('home-name-input').fill(bob.name);
    await impostor.getByTestId('home-join-mode-button').click();
    await impostor.getByTestId('home-code-input').fill(roomCode);
    await impostor.getByTestId('home-join-button').click();

    await expect(impostor.getByTestId('home-error')).toHaveText(/name is taken/i, { timeout: 5_000 });
    // Bob keeps his seat
    await expect(bob.page.getByText('Copy link')).toBeVisible();

    await otherContext.close();
  });
});
