# Ally Pally Predictor

Predict every match at the 2026/27 PDC World Darts Championship with your mates. Each person gets two entries:

- **Before it starts**: the full 127-match bracket, locked at the first darts (Fri 11 Dec, 19:00).
- **Round by round**: pick each real matchup plus the set score, round by round. Each round locks when it starts.

The table shows both entries and a combined total, so you can see who was closest.

Front end: static files on GitHub Pages (installable on a phone's home screen). Backend: Google Apps Script + a Google Sheet.

## Set up the backend (about 5 minutes)

1. Go to <https://script.new> (signed in to the Google account that should own the data).
2. Rename the project "Ally Pally Predictor". Replace the contents of `Code.gs` with [`apps-script/Code.gs`](apps-script/Code.gs).
3. Pick `setup` in the function dropdown and press **Run**. Approve the permissions. The execution log prints:
   - the Sheet's link (it creates "Ally Pally Predictor data" in your Drive)
   - the **group code**: give this to your friends
   - the **scorer key**: keep this to yourself. It unlocks results entry, lock times and PIN resets.
4. **Deploy → New deployment → Web app**. Execute as: **Me**. Who has access: **Anyone**. Copy the URL ending in `/exec`.
5. Paste that URL into [`config.js`](config.js) and commit.

Using clasp instead: `apps-script/` holds `Code.gs` and `appsscript.json`. Run `clasp create --type standalone --rootDir apps-script`, `clasp push`, then run `setup()` and deploy as above.

To change the group code or scorer key later: Apps Script → Project Settings → Script properties (`JOIN_CODE`, `ADMIN_KEY`).

**If you change Code.gs**, deploy with **Manage deployments → Edit → New version**, so the `/exec` URL stays the same.

## Automatic results (optional)

Results can come in by themselves from Sportradar's Darts API, the PDC's official data partner.

1. Sign up at <https://developer.sportradar.com>, create an application and add a **Darts** trial. Copy the API key.
   The trial lasts 30 days with 1,000 calls, so start it no earlier than 10 December.
2. Apps Script → Project Settings → Script properties → add `SPORTRADAR_KEY` with that key.
3. In the editor, run `installSyncTrigger()` once and approve the new permissions.

It checks every 30 minutes from midday to 2am UK time (plus one morning sweep), about 30 calls a day, and stops itself at 950 calls. Anything you type in on the Results tab always wins over the feed. The More tab shows when it last checked, how many calls are used, and any player names it couldn't match. To fix a name, add a script property `SR_ALIASES` like `{"Littler, Luke Jr": "Luke Littler"}`. To switch it off, run `removeSyncTrigger()`.

## Playing

- Friends open the GitHub Pages link, tap **Join**, and enter the group code, their name and a 4-digit PIN. On a new phone they **Sign in** with name + PIN.
- On iPhone: Share → Add to Home Screen. On Android: menu → Install app.
- Scorer: More → Scorer → enter the scorer key. Then tap winners and set scores on the Results tab as matches finish.

## Rules the server enforces

- Picks for "before it starts" and for each round are refused once that lock passes.
- Other people's picks are only sent to the app once the relevant lock has passed, so nobody can copy.
- Round-by-round picks must match the real matchup from entered results.

Points per correct winner: R1 1, R2 2, R3 3, R4 5, QF 8, SF 13, Final 21. Exact set score bonus (round-by-round entry only): 1, 1, 2, 2, 3, 5, 8. Ties go to exact scores (or the final tie-break), then most correct winners.

Lock times for Round 2 onwards are set to the first session of each round on the PDC schedule. Check them, and move any in More → Points table while in scorer mode.

With `apiUrl` blank in `config.js`, the app runs in demo mode and saves to that browser only.
