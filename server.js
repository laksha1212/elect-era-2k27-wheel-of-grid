const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const express = require('express');
const { WebSocketServer, WebSocket } = require('ws');
const QRCode = require('qrcode');

// Detect all non-internal IPv4 addresses and score the best LAN IP for local dev testing
function getNetworkCandidates() {
  const nets = os.networkInterfaces();
  const candidates = [];

  for (const [name, addrs] of Object.entries(nets)) {
    if (!Array.isArray(addrs)) continue;
    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      if (addr.address.startsWith('169.254.')) continue; // skip APIPA link-local

      const lower = name.toLowerCase();
      const isVirtual = /vethernet|wsl|docker|vmware|virtualbox|vbox|hyper-v|loopback|tunnel|teredo/.test(lower);
      const isWifi = /wi-?fi|wlan|wireless/.test(lower);
      const isPrivate =
        addr.address.startsWith('192.168.') ||
        addr.address.startsWith('10.') ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(addr.address);

      let score = 0;
      if (!isVirtual) score += 10;
      if (isPrivate) score += 5;
      if (isWifi) score += 4;
      if (addr.address.startsWith('192.168.')) score += 1;

      candidates.push({
        interface: name,
        address: addr.address,
        isVirtual,
        isWifi,
        score
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

function getLocalLanIp() {
  const candidates = getNetworkCandidates();
  return candidates.length > 0 ? candidates[0].address : null;
}

function isLoopbackHost(hostname) {
  const clean = (hostname || '').toLowerCase();
  return clean === 'localhost' || clean === '127.0.0.1' || clean === '[::1]' || clean === '::1';
}

function isPrivateIpHost(hostname) {
  const clean = (hostname || '').toLowerCase();
  return (
    clean.startsWith('192.168.') ||
    clean.startsWith('10.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(clean)
  );
}

function isPrivateOrLoopbackHost(hostname) {
  return isLoopbackHost(hostname) || isPrivateIpHost(hostname);
}

// =============================================================================
// SYMPOSIUM PARAMETERS & GLOBAL PRODUCTION SETTINGS
// =============================================================================
const PORT = process.env.PORT || 3000;
const IS_PRODUCTION =
  process.env.NODE_ENV === 'production' ||
  Boolean(process.env.RENDER) ||
  Boolean(process.env.RENDER_EXTERNAL_URL) ||
  Boolean(process.env.RAILWAY_PUBLIC_DOMAIN) ||
  Boolean(process.env.FLY_APP_NAME);

const EXPLICIT_PUBLIC_URL = (
  process.env.PUBLIC_URL ||
  process.env.RENDER_EXTERNAL_URL ||
  (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : '') ||
  (process.env.FLY_APP_NAME ? `https://${process.env.FLY_APP_NAME}.fly.dev` : '')
).trim().replace(/\/+$/, '');

const MAX_FREQ = 50.0;             // Target grid frequency (Hz)
const MIN_FREQ = 0.0;              // Starting frequency (Hz)
const MAX_VOLT = 11000;            // Target high-voltage bus (11,000 V / 11 kV)

const MIN_TAP_INTERVAL_MS = 140;   // Per-session cooldown to prevent duplicate/bounced taps
const BROADCAST_INTERVAL_MS = 80;  // Throttled broadcast interval during rapid crowd tapping
const COUNTDOWN_SECONDS = 10;      // Automatic 10 -> 1 countdown once 50.0 Hz is reached
const HEARTBEAT_MS = 25000;        // WebSocket ping interval to prune dead mobile sockets

// Phases: 'QR' -> 'SYNCING' -> 'COUNTDOWN' -> 'VIDEO' -> 'FINAL'
const PHASE_CODES = {
  QR: 'Q',
  SYNCING: 'S',
  COUNTDOWN: 'C',
  VIDEO: 'V',
  FINAL: 'F'
};

// =============================================================================
// EXPRESS APP, STATIC FILES & MEDIA DISCOVERY
// =============================================================================
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

const publicDir = path.join(__dirname, 'public');
const videoDir = path.join(publicDir, 'video');
fs.mkdirSync(videoDir, { recursive: true });

function discoverMedia() {
  const videoExtensions = new Set(['.mp4', '.webm', '.mov', '.m4v']);
  const imageExtensions = new Set(['.png', '.webp', '.svg', '.jpg', '.jpeg']);

  let videoUrl = null;
  let videoName = null;

  // 1. Check public/video/ (prioritizes reveal.mp4 / logo.mp4, then first video file)
  try {
    const files = fs.readdirSync(videoDir).filter((f) => {
      const ext = path.extname(f).toLowerCase();
      return videoExtensions.has(ext) && !f.startsWith('.');
    });
    files.sort((a, b) => {
      const priority = (n) => {
        const lower = n.toLowerCase();
        if (lower === 'reveal.mp4') return 0;
        if (lower === 'logo.mp4') return 1;
        if (lower.endsWith('.mp4')) return 2;
        return 3;
      };
      return priority(a) - priority(b) || a.localeCompare(b);
    });
    if (files.length > 0) {
      videoName = files[0];
      videoUrl = `/video/${encodeURIComponent(files[0])}`;
    }
  } catch (_err) {}

  // 2. Fallback check in public/ root (public/reveal.mp4 or public/logo.mp4)
  if (!videoUrl) {
    for (const candidate of ['reveal.mp4', 'logo.mp4']) {
      const fullPath = path.join(publicDir, candidate);
      if (fs.existsSync(fullPath)) {
        videoName = candidate;
        videoUrl = `/${candidate}`;
        break;
      }
    }
  }

  // Optional custom final logo image (public/logo.* or public/video/logo.*)
  let logoUrl = null;
  let logoName = null;
  const logoCandidates = [];
  for (const ext of imageExtensions) {
    logoCandidates.push({ dir: publicDir, prefix: '/', file: `logo${ext}` });
    logoCandidates.push({ dir: videoDir, prefix: '/video/', file: `logo${ext}` });
  }
  for (const item of logoCandidates) {
    if (fs.existsSync(path.join(item.dir, item.file))) {
      logoName = item.file;
      logoUrl = `${item.prefix}${item.file}`;
      break;
    }
  }

  return {
    hasVideo: Boolean(videoUrl),
    videoUrl,
    videoName,
    hasLogoImage: Boolean(logoUrl),
    logoUrl,
    logoName,
    videoFolder: 'public/video'
  };
}

app.use(express.static(publicDir, {
  extensions: ['html'],
  maxAge: 0,
  acceptRanges: true
}));

app.get('/stage', (_req, res) => {
  res.sendFile(path.join(publicDir, 'stage.html'));
});

function resolveQrOrigin(req) {
  if (EXPLICIT_PUBLIC_URL) {
    return {
      qrOrigin: EXPLICIT_PUBLIC_URL,
      isPublic: true,
      warning: null
    };
  }

  const forwardedProto = (req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim().toLowerCase();
  const reqHost = (req.get('x-forwarded-host') || req.get('host') || `localhost:${PORT}`).split(',')[0].trim();
  const reqHostname = reqHost.split(':')[0];

  if (IS_PRODUCTION) {
    // NEVER generate QR with localhost, 127.0.0.1, or private LAN IP in production
    if (isPrivateOrLoopbackHost(reqHostname)) {
      return {
        qrOrigin: null,
        isPublic: false,
        warning: 'Production server requires a public HTTPS domain or PUBLIC_URL environment variable.'
      };
    }
    return {
      qrOrigin: `https://${reqHost}`,
      isPublic: true,
      warning: null
    };
  }

  // Local/development mode: allow public host or LAN IP fallback for Wi-Fi rehearsal
  if (!isPrivateOrLoopbackHost(reqHostname)) {
    const scheme = forwardedProto === 'https' ? 'https' : 'http';
    return {
      qrOrigin: `${scheme}://${reqHost}`,
      isPublic: scheme === 'https',
      warning: null
    };
  }

  const lanIp = getLocalLanIp();
  if (isLoopbackHost(reqHostname) && lanIp) {
    return {
      qrOrigin: `http://${lanIp}:${PORT}`,
      isPublic: false,
      warning: null
    };
  }

  return {
    qrOrigin: `${forwardedProto}://${reqHost}`,
    isPublic: false,
    warning: isLoopbackHost(reqHostname)
      ? 'Local loopback only. Deploy to Render (or set PUBLIC_URL) for global mobile data access.'
      : null
  };
}

app.get('/api/info', (req, res) => {
  const resolved = resolveQrOrigin(req);
  const candidates = IS_PRODUCTION ? [] : getNetworkCandidates();
  const lanIp = candidates.length > 0 ? candidates[0].address : null;

  res.json({
    isProduction: IS_PRODUCTION,
    isPublic: resolved.isPublic,
    publicUrl: EXPLICIT_PUBLIC_URL || (resolved.isPublic ? resolved.qrOrigin : null),
    qrOrigin: resolved.qrOrigin,
    warning: resolved.warning,
    lanIp: IS_PRODUCTION ? null : lanIp,
    lanUrl: !IS_PRODUCTION && lanIp ? `http://${lanIp}:${PORT}` : null,
    hasExternalUrl: Boolean(resolved.isPublic || (!IS_PRODUCTION && lanIp)),
    port: Number(PORT)
  });
});

app.get('/api/media', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(discoverMedia());
});

app.get('/qr.svg', async (req, res) => {
  try {
    const resolved = resolveQrOrigin(req);
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';

    let targetUrl = resolved.qrOrigin;
    if (rawUrl && rawUrl.length <= 256) {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        if (IS_PRODUCTION && isPrivateOrLoopbackHost(parsed.hostname)) {
          // Reject private/localhost override in production
          targetUrl = resolved.qrOrigin;
        } else {
          targetUrl = parsed.origin;
        }
      }
    }

    if (!targetUrl) {
      res.status(503).send('Public HTTPS URL not configured for production QR generation.');
      return;
    }

    const parsedTarget = new URL(targetUrl);
    if (IS_PRODUCTION) {
      if (isPrivateOrLoopbackHost(parsedTarget.hostname)) {
        res.status(503).send('Refusing to encode localhost or private LAN IP in production QR.');
        return;
      }
      parsedTarget.protocol = 'https:';
      targetUrl = parsedTarget.origin;
    } else if (isLoopbackHost(parsedTarget.hostname)) {
      if (EXPLICIT_PUBLIC_URL) {
        targetUrl = EXPLICIT_PUBLIC_URL;
      } else {
        const lanIp = getLocalLanIp();
        if (lanIp) {
          parsedTarget.protocol = 'http:';
          parsedTarget.hostname = lanIp;
          parsedTarget.port = String(PORT);
          targetUrl = parsedTarget.origin;
        }
      }
    }

    const svg = await QRCode.toString(targetUrl, {
      type: 'svg',
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#090705',
        light: '#ffffff'
      }
    });

    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(svg);
  } catch (_err) {
    res.status(400).send('Invalid QR URL');
  }
});

app.get('/health', (_req, res) => {
  const connected = getConnectedGenerators();
  const active = getActiveGenerators();
  res.json({
    ok: true,
    isProduction: IS_PRODUCTION,
    epoch: sessionEpoch,
    phase,
    frequency: Number(frequency.toFixed(1)),
    voltage: getProportionalVoltage(frequency),
    syncPercent: Math.round((frequency / MAX_FREQ) * 100),
    countdown,
    connectedUsers: connected,
    activeGenerators: active,
    totalSockets: getTotalOpenSockets(),
    media: discoverMedia()
  });
});

const server = http.createServer(app);

// =============================================================================
// WEBSOCKET SERVER (Works over WS locally and WSS behind Render HTTPS proxy)
// =============================================================================
const wss = new WebSocketServer({
  server,
  maxPayload: 1024,
  perMessageDeflate: false
});

let sessionEpoch = 1;
let nextFallbackId = 1;
let phase = 'QR';                  // 'QR' | 'SYNCING' | 'COUNTDOWN' | 'VIDEO' | 'FINAL'
let frequency = MIN_FREQ;
let countdown = COUNTDOWN_SECONDS;
let countdownTimer = null;
let countdownTriggeredForEpoch = false;
let videoTriggeredForEpoch = false;

const activeGeneratorSessions = new Set(); // session keys that tapped at least once in current epoch
const lastTapBySession = new Map();        // session key -> last valid tap timestamp (ms)

let dirtyState = true;
let lastBroadcastPhase = '';
let lastBroadcastUsers = -1;
let lastBroadcastActive = -1;
let lastBroadcastFreq = -1;
let lastBroadcastCountdown = -1;
let lastBroadcastEpoch = -1;

function getProportionalVoltage(freq) {
  const clamped = Math.max(0, Math.min(MAX_FREQ, Number(freq.toFixed(1))));
  return Math.round((clamped / MAX_FREQ) * MAX_VOLT);
}

function getTapGain(connectedCount) {
  // Scales dynamically by audience size so 1 phone (~20 taps) and 200+ phones (~4 taps/person)
  // both progress smoothly to 50.0 Hz exclusively through real taps.
  return Math.max(0.05, Math.min(2.5, 3.5 / Math.pow(Math.max(1, connectedCount), 0.75)));
}

function getTotalOpenSockets() {
  let count = 0;
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      count++;
    }
  }
  return count;
}

// Count unique connected audience phones in current sessionEpoch
function getConnectedGenerators() {
  const uniqueSessions = new Set();
  for (const client of wss.clients) {
    if (client.readyState !== WebSocket.OPEN) continue;
    if (client.role !== 'phone' || client.isDuplicate) continue;
    if (client.sessionEpoch !== sessionEpoch) continue;
    uniqueSessions.add(client.sessionKey);
  }
  return uniqueSessions.size;
}

// Count unique participants who have tapped "TAP TO GENERATE" in current sessionEpoch
function getActiveGenerators() {
  return activeGeneratorSessions.size;
}

function clearCountdownTimer() {
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
}

function broadcastRaw(payload) {
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

function buildStatePayload(connectedCount, activeCount) {
  const roundedFreq = Number(frequency.toFixed(1));
  const voltage = getProportionalVoltage(frequency);
  const syncPct = Math.round((frequency / MAX_FREQ) * 100);

  return JSON.stringify({
    type: 'STATE',
    epoch: sessionEpoch,
    phase,
    p: PHASE_CODES[phase] || 'Q',
    f: roundedFreq,
    v: voltage,
    pct: syncPct,
    cd: countdown,
    u: connectedCount,
    a: activeCount
  });
}

function broadcastState(force = false) {
  const connectedCount = getConnectedGenerators();
  const activeCount = getActiveGenerators();
  const roundedFreq = Number(frequency.toFixed(1));

  if (
    !force &&
    !dirtyState &&
    phase === lastBroadcastPhase &&
    roundedFreq === lastBroadcastFreq &&
    connectedCount === lastBroadcastUsers &&
    activeCount === lastBroadcastActive &&
    countdown === lastBroadcastCountdown &&
    sessionEpoch === lastBroadcastEpoch
  ) {
    return;
  }

  dirtyState = false;
  lastBroadcastPhase = phase;
  lastBroadcastFreq = roundedFreq;
  lastBroadcastUsers = connectedCount;
  lastBroadcastActive = activeCount;
  lastBroadcastCountdown = countdown;
  lastBroadcastEpoch = sessionEpoch;

  broadcastRaw(buildStatePayload(connectedCount, activeCount));
}

function startAutomaticCountdown() {
  if (countdownTriggeredForEpoch) return;
  countdownTriggeredForEpoch = true;

  clearCountdownTimer();
  phase = 'COUNTDOWN';
  frequency = MAX_FREQ;
  countdown = COUNTDOWN_SECONDS;
  dirtyState = true;
  broadcastState(true);
  console.log(`[GRID SYNC] 50.0 Hz / ${MAX_VOLT} V LOCKED! Starting ${COUNTDOWN_SECONDS}s countdown...`);

  countdownTimer = setInterval(() => {
    if (phase !== 'COUNTDOWN') {
      clearCountdownTimer();
      return;
    }
    countdown -= 1;
    dirtyState = true;

    if (countdown <= 0) {
      countdown = 0;
      clearCountdownTimer();
      startAutomaticVideoReveal();
      return;
    }

    broadcastState(true);
  }, 1000);
}

function startAutomaticVideoReveal() {
  if (videoTriggeredForEpoch) return;
  videoTriggeredForEpoch = true;

  clearCountdownTimer();
  phase = 'VIDEO';
  frequency = MAX_FREQ;
  countdown = 0;
  dirtyState = true;

  broadcastState(true);
  broadcastRaw('PLAY_VIDEO');
  console.log('[GRID SYNC] Countdown reached 0 -> Playing reveal video automatically.');
}

function completeVideoReveal() {
  if (phase !== 'VIDEO') return;
  clearCountdownTimer();
  phase = 'FINAL';
  frequency = MAX_FREQ;
  countdown = 0;
  dirtyState = true;

  broadcastState(true);
  console.log('[GRID SYNC] Video ended -> Displaying final ELECT-ERA 2K27 logo.');
}

function resetGridForStageRefresh(triggerSocket = null) {
  clearCountdownTimer();
  sessionEpoch += 1;
  phase = 'QR';
  frequency = MIN_FREQ;
  countdown = COUNTDOWN_SECONDS;
  countdownTriggeredForEpoch = false;
  videoTriggeredForEpoch = false;
  activeGeneratorSessions.clear();
  lastTapBySession.clear();
  dirtyState = true;

  // Detach all previous audience phones so old states never persist across stage refresh
  for (const client of wss.clients) {
    if (client === triggerSocket) continue;
    if (client.readyState === WebSocket.OPEN && client.role === 'phone') {
      client.sessionEpoch = -1;
      try {
        client.send(JSON.stringify({
          type: 'SESSION_RESET',
          epoch: sessionEpoch,
          message: 'Stage refreshed — scan the QR code to join the new demonstration.'
        }));
        client.close(4003, 'Stage session reset');
      } catch (_err) {}
    } else if (client.readyState === WebSocket.OPEN && client.role === 'stage') {
      client.send('RESET');
    }
  }

  broadcastState(true);
  console.log(`[GRID SYNC] Stage refreshed -> Epoch #${sessionEpoch} reset (0 Hz, 0 V, 0%, 0 connected, 0 active).`);
}

function findActiveSessionSocket(sessionId, excludeSocket) {
  if (!sessionId) return null;
  for (const client of wss.clients) {
    if (
      client !== excludeSocket &&
      client.readyState === WebSocket.OPEN &&
      client.role === 'phone' &&
      !client.isDuplicate &&
      client.sessionEpoch === sessionEpoch &&
      client.sessionId === sessionId
    ) {
      return client;
    }
  }
  return null;
}

const broadcastTimer = setInterval(() => {
  broadcastState(false);
}, BROADCAST_INTERVAL_MS);

const heartbeatTimer = setInterval(() => {
  for (const client of wss.clients) {
    if (client.isAlive === false) {
      client.terminate();
      dirtyState = true;
      continue;
    }
    client.isAlive = false;
    client.ping();
  }
}, HEARTBEAT_MS);

// =============================================================================
// SOCKET EVENTS
// =============================================================================
wss.on('connection', (ws, req) => {
  let role = 'phone';
  let sessionId = '';
  let tabId = '';
  let takeover = false;
  let stageReset = false;

  try {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.searchParams.get('role') === 'stage') {
      role = 'stage';
      stageReset = url.searchParams.get('reset') === '1';
    }
    sessionId = (url.searchParams.get('sid') || '').slice(0, 64);
    tabId = (url.searchParams.get('tid') || '').slice(0, 64);
    takeover = url.searchParams.get('takeover') === '1';
  } catch (_err) {}

  ws.role = role;
  ws.sessionId = sessionId;
  ws.sessionKey = sessionId || `anon-${nextFallbackId++}`;
  ws.tabId = tabId;
  ws.isDuplicate = false;
  ws.sessionEpoch = sessionEpoch;
  ws.isAlive = true;

  // Refreshing the stage website always resets the entire experience
  if (role === 'stage' && stageReset) {
    resetGridForStageRefresh(ws);
  }

  // Prevent duplicate participant counts on phone refresh or extra tabs
  if (role === 'phone' && sessionId) {
    const existing = findActiveSessionSocket(sessionId, ws);
    if (existing) {
      if (existing.tabId === tabId || takeover) {
        existing.isDuplicate = true;
        try {
          existing.send(JSON.stringify({
            type: 'SESSION_REPLACED',
            message: 'Generator connection moved to your active tab.'
          }));
          existing.close(4002, 'Superseded');
        } catch (_err) {}
      } else {
        ws.isDuplicate = true;
        ws.send(JSON.stringify({
          type: 'DUPLICATE_SESSION',
          message: 'Your generator is already connected in another tab of this browser.'
        }));
      }
    }
  }

  dirtyState = true;
  ws.send(buildStatePayload(getConnectedGenerators(), getActiveGenerators()));
  if (role === 'phone' && !ws.isDuplicate) {
    ws.send(JSON.stringify({
      type: 'GEN_STATUS',
      active: activeGeneratorSessions.has(ws.sessionKey)
    }));
  }
  if (phase === 'VIDEO' && role === 'stage') {
    ws.send('PLAY_VIDEO');
  }

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (data) => {
    const msg = data.toString().trim();

    // Frequency increases ONLY when an audience participant taps "TAP TO GENERATE"
    if ((msg === '1' || msg === 'TAP' || msg === 'GENERATE') && ws.role === 'phone') {
      if (ws.isDuplicate || ws.sessionEpoch !== sessionEpoch) return;
      if (phase !== 'QR' && phase !== 'SYNCING') return;

      const now = Date.now();
      const lastTap = lastTapBySession.get(ws.sessionKey) || 0;
      if (now - lastTap < MIN_TAP_INTERVAL_MS) {
        return; // Prevent duplicate/bounced taps from artificially inflating grid
      }
      lastTapBySession.set(ws.sessionKey, now);

      const wasActive = activeGeneratorSessions.has(ws.sessionKey);
      if (!wasActive) {
        activeGeneratorSessions.add(ws.sessionKey);
        ws.send(JSON.stringify({ type: 'GEN_STATUS', active: true }));
      }

      if (phase === 'QR') {
        phase = 'SYNCING';
      }

      const gain = getTapGain(getConnectedGenerators());
      frequency = Math.min(MAX_FREQ, frequency + gain);
      dirtyState = true;

      if (frequency >= MAX_FREQ) {
        startAutomaticCountdown();
      } else if (!wasActive) {
        broadcastState(true);
      }
      return;
    }

    if (msg === 'TAKEOVER' && ws.role === 'phone' && ws.sessionId) {
      const existing = findActiveSessionSocket(ws.sessionId, ws);
      if (existing) {
        existing.isDuplicate = true;
        try {
          existing.send(JSON.stringify({
            type: 'SESSION_REPLACED',
            message: 'Generator connection moved to another tab.'
          }));
          existing.close(4002, 'Superseded');
        } catch (_err) {}
      }
      ws.isDuplicate = false;
      ws.sessionEpoch = sessionEpoch;
      dirtyState = true;
      ws.send(JSON.stringify({
        type: 'SESSION_ACTIVE',
        active: activeGeneratorSessions.has(ws.sessionKey)
      }));
      broadcastState(true);
      return;
    }

    if (ws.role === 'stage') {
      if (msg === 'VIDEO_ENDED') {
        completeVideoReveal();
      } else if (msg === 'STAGE_RESET') {
        resetGridForStageRefresh(ws);
      }
    }
  });

  ws.on('close', () => {
    dirtyState = true;
  });

  ws.on('error', () => {
    dirtyState = true;
  });
});

wss.on('close', () => {
  clearInterval(broadcastTimer);
  clearInterval(heartbeatTimer);
  clearCountdownTimer();
});

server.listen(PORT, '0.0.0.0', () => {
  const lanIp = IS_PRODUCTION ? null : getLocalLanIp();
  const media = discoverMedia();
  console.log('==============================================================');
  console.log('  ELECT-ERA 2K27 — GAME OF WHEEL (Tap-Driven Sync Server)');
  console.log('==============================================================');
  console.log(`  Mode               : ${IS_PRODUCTION ? 'PRODUCTION (Public HTTPS/WSS)' : 'LOCAL / DEV'}`);
  if (EXPLICIT_PUBLIC_URL) {
    console.log(`  Stage Screen (Pub) : ${EXPLICIT_PUBLIC_URL}/stage.html`);
    console.log(`  Mobile QR (Public) : ${EXPLICIT_PUBLIC_URL}/`);
  } else if (!IS_PRODUCTION) {
    console.log(`  Stage Screen (Dev) : http://localhost:${PORT}/stage.html`);
    if (lanIp) {
      console.log(`  Mobile QR (Wi-Fi)  : http://${lanIp}:${PORT}/`);
    }
  } else {
    console.log('  Public URL         : Auto-detected from incoming HTTPS request Host');
  }
  console.log(`  Launch Video       : ${media.hasVideo ? media.videoUrl : 'Not yet placed (drop MP4 in public/video/reveal.mp4)'}`);
  console.log('==============================================================');
});

function shutdown() {
  clearInterval(broadcastTimer);
  clearInterval(heartbeatTimer);
  clearCountdownTimer();
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
