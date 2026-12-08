# Bugs

## Fixed (December 2026)

Scoring
- A word just outside the top 1000 scored far higher than word #1000.
- The closest word showed 100 %, like the answer.
- Solo saved the number of winning guesses instead of the number of tries.
- The first solver was ranked #2.
- Accented ligatures (`œ`) were refused when the dictionary spells them `oe`.

Rooms
- Co-op: joining late showed every word twice.
- Race: other players' hidden words had the wrong heat label.
- Room size limit was not enforced.
- Guesses were accepted after a race was won.
- The hint vote button forgot that you had voted; outsiders could vote.
- A new room could overwrite a live room with the same code.
- Two players could join under the same name.
- Try counts reset after a short disconnection.
- Storage was written on every refresh (free plan limit).
- Names with `'` or `&` made you look like another player.

Site
- Input came back to life after winning.
- Leaving a room kept its feed and game mode.
- Late answers from a left room could appear in the next one.
- A deleted room looked alive forever.
- Wrong timer on devices with a wrong clock.
- Players and live feed were invisible on phones.
- Reloading lost the solo game, or dropped you from a room.
- `GUIDE.txt` and `README.md` were outdated.
- The share function had no button.
- Visitor analytics were blocked by the security headers.

API
- Making many guesses blocked room creation.
- Bad input returned internal error messages.

## Open

- No real identity: someone with the room code can send requests under your name.
- Solo try count and the solo hint delay are trusted from the browser.
- Rate limits are per server instance, so they are approximate.
- `pipeline/secrets.txt` is public, has about 50 duplicates, and `os` is ignored (too short).
- Closing a tab (not reloading) and coming back under the same name takes 20 seconds.

## Not like Cémantix yet

- No temperature in °C. It needs the word model to be processed again and new data uploaded.
