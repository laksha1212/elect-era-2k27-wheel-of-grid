# ELECT-ERA 2K27 — GAME OF WHEEL

Globally accessible, tap-driven interactive auditorium experience (**Game of Thrones × Wheel of Time × Electrical Engineering**) for the Dept. of EEE symposium logo launch.

---

## Global Public Deployment (Render — Recommended)

To allow audience members to scan the QR code from **any Wi-Fi, 4G/5G mobile data, Android, iOS, or desktop browser anywhere in the world** (with zero dependence on the host laptop's Wi-Fi):

### 1. Place Your Launch Video Before Deploying
Put your launch video at:
```text
public/video/reveal.mp4
```
*(Any `.mp4`, `.webm`, or `.mov` inside `public/video/` is automatically served over HTTPS with range streaming.)*

### 2. Push to GitHub
From inside `elect-era-grid-sync/`:
```bash
git init
git add .
git commit -m "ELECT-ERA 2K27 Game of Wheel production release"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

### 3. Deploy to Render (1-Click Blueprint via `render.yaml`)
1. Go to https://dashboard.render.com → **New → Blueprint** (or **New → Web Service**).
2. Connect your GitHub repository. Render automatically detects `render.yaml`:
   - **Runtime:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/health`
   - **Environment:** `NODE_ENV=production`
3. *(Optional)* Add `PUBLIC_URL=https://<your-custom-domain>` if using a custom domain; otherwise Render automatically injects `RENDER_EXTERNAL_URL` (`https://<your-service>.onrender.com`).

### 4. Verify Global HTTPS & WSS
- Open `https://<your-service>.onrender.com/stage.html` on the auditorium screen.
- The QR code automatically encodes `https://<your-service>.onrender.com` (never `localhost`, `127.0.0.1`, or private LAN IPs in production).
- Both Stage and Mobile pages connect automatically over secure WebSockets (`wss://`).
- Refreshing `stage.html` resets frequency (`0 Hz`), voltage (`0 V`), progress (`0%`), connected count (`0`), and active count (`0`) for the next demonstration.

---

## Local Development / Rehearsal
```bash
npm install
npm start
```
Open `http://localhost:3000/stage.html` on the stage screen. Click **Arm Orchestral Audio & Fullscreen** once before the show begins.
