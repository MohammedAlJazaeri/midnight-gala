# The Midnight Gala

A two-player, black-tie "how well do you know me" game for long-distance date nights.
Each player opens the same link on their own device. Answers stay sealed until both
lock in, then the honoree judges the guess.

No accounts and no dependencies: `server.js` serves the page and syncs each room live.

## Run it locally

```
node server.js
```

Then open http://localhost:3000.

## Deploy to Render (free)

1. Create a new **GitHub** repository and push this folder to it.
2. On https://render.com, choose **New → Web Service** and connect that repository.
3. Use these settings:
   - Runtime: **Node**
   - Build command: `true` (there is nothing to install)
   - Start command: `node server.js`
   - Instance type: **Free**
4. Click **Deploy**. When it's live you'll get a URL like `https://midnight-gala-xxxx.onrender.com`.
5. Open it, copy the invite link on the page, and send it to your date.

(Alternatively, `render.yaml` lets you use **New → Blueprint** with the same settings.)

## Good to know

- Free Render services go to sleep after about 15 minutes without visitors. The first
  visit after that takes up to a minute to wake up. Open the page a few minutes before
  your date starts.
- Game state lives in memory, so it resets if the server restarts or sleeps. Don't leave
  it idle mid-game.
- Every room has its own random code in the link, so other visitors can't join your game
  unless you share the link.
