const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const scoreValueEl = document.getElementById("scoreValue");
const overlayEl = document.getElementById("overlay");
const overlayTitleEl = document.getElementById("overlayTitle");
const overlaySubtitleEl = document.getElementById("overlaySubtitle");
const playAgainBtn = document.getElementById("playAgainBtn");

const backgroundImage = new Image();
backgroundImage.src = "./assets/background.jpg";
let backgroundLoaded = false;
backgroundImage.addEventListener("load", () => {
  backgroundLoaded = true;
});

const ASSET_PATH = "./assets/pepsi-can.png";
const BALL_ASSET = "./assets/ball.png";
const WHISTLE_ASSET = "./assets/whistle.png";
const MODE = {
  MENU: "MENU",
  PLAYING: "PLAYING",
  GAMEOVER: "GAMEOVER",
};

const BALL_PATCHES = [
  [
    [0, -0.44],
    [0.24, -0.27],
    [0.15, 0.02],
    [-0.15, 0.02],
    [-0.24, -0.27],
  ],
  [
    [0.46, -0.09],
    [0.67, 0.05],
    [0.52, 0.28],
    [0.23, 0.19],
    [0.2, -0.13],
  ],
  [
    [-0.46, -0.09],
    [-0.67, 0.05],
    [-0.52, 0.28],
    [-0.23, 0.19],
    [-0.2, -0.13],
  ],
  [
    [0.02, 0.29],
    [0.28, 0.45],
    [0.17, 0.7],
    [-0.17, 0.7],
    [-0.28, 0.45],
  ],
];

const state = {
  mode: MODE.MENU,
  score: 0,
  bestScore: 0,
  elapsed: 0,
  spawnTimerMs: 0,
  nextSpawnMs: 1100,
  cans: [],
  whistles: [],
  particles: [],
  world: {
    width: 0,
    height: 0,
    groundHeight: 0,
    playableHeight: 0,
  },
  player: {
    x: 0,
    y: 0,
    radius: 20,
    vy: 0,
    rotation: 0,
  },
  physics: {
    gravity: 1260,
    bounceImpulse: 430,
  },
  timing: {
    lastRaf: 0,
  },
  audio: {
    enabled: false,
    context: null,
  },
};

// Whistle spawn timing
state.whistleSpawnTimerMs = 0;
state.nextWhistleMs = randomWhistleSpawnDelayMs();

const pepsiCanImage = new Image();
pepsiCanImage.src = ASSET_PATH;
let canImageLoaded = false;
pepsiCanImage.addEventListener("load", () => {
  canImageLoaded = true;
});

const ballImage = new Image();
ballImage.src = BALL_ASSET;
let ballImageLoaded = false;
ballImage.addEventListener("load", () => {
  ballImageLoaded = true;
});

const whistleImage = new Image();
whistleImage.src = WHISTLE_ASSET;
let whistleImageLoaded = false;
whistleImage.addEventListener("load", () => {
  whistleImageLoaded = true;
});

// Whistle audio asset (optional). Place a file at ./assets/whistle.mp3 or similar.
const WHISTLE_SOUND_ASSET = "./assets/whistle.mp3";
const whistleAudio = new Audio();
whistleAudio.src = WHISTLE_SOUND_ASSET;
whistleAudio.preload = "auto";
let whistleAudioLoaded = false;
whistleAudio.addEventListener(
  "canplaythrough",
  () => {
    whistleAudioLoaded = true;
  },
  { once: true }
);

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function randomRange(min, max) {
  return min + Math.random() * (max - min);
}

function getBestScore() {
  try {
    const saved = Number(window.localStorage.getItem("pepsi-bounce-best-score") || 0);
    return Number.isFinite(saved) && saved > 0 ? Math.floor(saved) : 0;
  } catch (error) {
    return 0;
  }
}

function saveBestScore(value) {
  try {
    window.localStorage.setItem("pepsi-bounce-best-score", String(value));
  } catch (error) {
    // Ignore storage failures (private mode, blocked storage, etc).
  }
}

function updateHUD() {
  scoreValueEl.textContent = String(state.score);
}

function setOverlay(title, subtitle, showButton) {
  overlayTitleEl.textContent = title;
  overlaySubtitleEl.textContent = subtitle;
  playAgainBtn.classList.toggle("hidden", !showButton);
  overlayEl.classList.remove("hidden");
}

function showMenuOverlay() {
  setOverlay("Tap to Start", "1 tap = 1 bounce. Collect the cans.", false);
}

function showGameOverOverlay() {
  const finalLine = `Final score: ${state.score}`;
  const bestLine = `Best score: ${state.bestScore}`;
  setOverlay("Game Over", `${finalLine}  |  ${bestLine}`, true);
}

function hideOverlay() {
  overlayEl.classList.add("hidden");
}

function unlockAudio() {
  if (state.audio.enabled) {
    return;
  }

  const AudioContextImpl = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextImpl) {
    return;
  }

  try {
    const context = new AudioContextImpl();
    if (context.state === "suspended") {
      context.resume();
    }
    state.audio.context = context;
    state.audio.enabled = true;
  } catch (error) {
    state.audio.enabled = false;
    state.audio.context = null;
  }
}

function playTone({ frequency, duration = 0.09, type = "sine", gain = 0.05, endFrequency }) {
  if (!state.audio.enabled || !state.audio.context) {
    return;
  }

  const context = state.audio.context;
  const oscillator = context.createOscillator();
  const gainNode = context.createGain();
  const now = context.currentTime;

  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, now);
  if (endFrequency) {
    oscillator.frequency.exponentialRampToValueAtTime(endFrequency, now + duration);
  }

  gainNode.gain.setValueAtTime(0.0001, now);
  gainNode.gain.exponentialRampToValueAtTime(gain, now + 0.01);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  oscillator.connect(gainNode);
  gainNode.connect(context.destination);

  oscillator.start(now);
  oscillator.stop(now + duration);
}

function playBounceSound() {
  playTone({
    frequency: 260,
    endFrequency: 180,
    duration: 0.09,
    type: "square",
    gain: 0.04,
  });
}

function playCollectSound() {
  playTone({
    frequency: 520,
    endFrequency: 760,
    duration: 0.08,
    type: "triangle",
    gain: 0.045,
  });
}

function playWhistleSound() {
  if (whistleAudioLoaded) {
    try {
      whistleAudio.currentTime = 0;
      void whistleAudio.play();
      return;
    } catch (err) {
      // fallback to WebAudio-generated tone
    }
  }

  // Fallback: short descending tone to emulate a whistle
  playTone({ frequency: 1200, endFrequency: 600, duration: 0.45, type: "sine", gain: 0.06 });
}

function resetPlayer() {
  state.player.radius = clamp(state.world.width * 0.038, 17, 28);
  state.player.x = state.world.width * 0.2;
  state.player.y = state.world.playableHeight * 0.5;
  state.player.vy = 0;
  state.player.rotation = 0;
}

function resetRound() {
  state.mode = MODE.MENU;
  state.score = 0;
  state.elapsed = 0;
  state.spawnTimerMs = 0;
  state.nextSpawnMs = 1000;
  state.cans.length = 0;
  state.whistles.length = 0;
  state.whistleSpawnTimerMs = 0;
  state.nextWhistleMs = randomWhistleSpawnDelayMs();
  state.particles.length = 0;

  resetPlayer();
  updateHUD();
  showMenuOverlay();
}

function startRound() {
  state.mode = MODE.PLAYING;
  state.score = 0;
  state.elapsed = 0;
  state.spawnTimerMs = 0;
  state.nextSpawnMs = randomSpawnDelayMs();
  state.cans.length = 0;
  state.whistles.length = 0;
  state.whistleSpawnTimerMs = 0;
  state.nextWhistleMs = randomWhistleSpawnDelayMs();
  state.particles.length = 0;

  resetPlayer();
  updateHUD();
  hideOverlay();
}

function currentCanSpeed() {
  const baseSpeed = 200;
  const perPoint = 3.4;
  const level = getDifficultyLevel();
  // Increase base speed slightly per difficulty level
  const levelBonus = level * 30;
  return baseSpeed + levelBonus + Math.min(state.score * perPoint, 90 + level * 10);
}

function randomSpawnDelayMs() {
  const level = getDifficultyLevel();
  const squeeze = Math.min(state.score * 9, 260);
  // Reduce spawn delays as difficulty level increases
  const levelReduction = level * 80;
  const minDelay = Math.max(480, 900 - squeeze - levelReduction);
  const maxDelay = Math.max(700, 1300 - squeeze - levelReduction);
  return randomRange(minDelay, maxDelay);
}

function getDifficultyLevel() {
  return Math.floor(state.score / 15);
}

function randomWhistleSpawnDelayMs() {
  const level = getDifficultyLevel();
  const squeeze = Math.min(state.score * 4, 1000);
  const levelReduction = level * 200;
  // Whistles are less frequent: base between 4000-8000ms, reduced slightly by score/level
  const minDelay = Math.max(3000, 4000 - squeeze * 0.2 - levelReduction);
  const maxDelay = Math.max(4500, 8000 - squeeze * 0.5 - levelReduction);
  return randomRange(minDelay, maxDelay);
}

function spawnWhistle() {
  const height = clamp(state.world.height * 0.09, 36, 72);
  const width = height * 1.0;
  const topMargin = 8;
  const maxY = state.world.playableHeight - height - 8;

  state.whistles.push({
    x: state.world.width + width + 4,
    y: randomRange(topMargin, Math.max(topMargin, maxY)),
    width,
    height,
  });
}

function spawnCan() {
  const height = clamp(state.world.height * 0.16, 70, 120);
  const width = height * 0.58;
  const topMargin = 8;
  const maxY = state.world.playableHeight - height - 8;

  state.cans.push({
    x: state.world.width + width + 4,
    y: randomRange(topMargin, Math.max(topMargin, maxY)),
    width,
    height,
  });
}

function emitCollectParticles(centerX, centerY) {
  const burstCount = 12;
  for (let i = 0; i < burstCount; i += 1) {
    const angle = randomRange(0, Math.PI * 2);
    const speed = randomRange(130, 300);
    state.particles.push({
      x: centerX,
      y: centerY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: randomRange(1.8, 3.9),
      life: randomRange(0.24, 0.46),
      maxLife: 0,
    });
    const particle = state.particles[state.particles.length - 1];
    particle.maxLife = particle.life;
  }
}

function circleRectCollision(circle, rect, generosity = 7) {
  const rx = rect.x - generosity;
  const ry = rect.y - generosity;
  const rw = rect.width + generosity * 2;
  const rh = rect.height + generosity * 2;
  const nearestX = clamp(circle.x, rx, rx + rw);
  const nearestY = clamp(circle.y, ry, ry + rh);
  const dx = circle.x - nearestX;
  const dy = circle.y - nearestY;
  return dx * dx + dy * dy <= circle.radius * circle.radius;
}

// Collision helper that scales the rect before checking collision (scale < 1 shrinks)
function circleRectCollisionScaled(circle, rect, scale = 1, generosity = 7) {
  const centerX = rect.x + rect.width * 0.5;
  const centerY = rect.y + rect.height * 0.5;
  const halfW = (rect.width * 0.5) * scale;
  const halfH = (rect.height * 0.5) * scale;

  const rx = centerX - halfW - generosity;
  const ry = centerY - halfH - generosity;
  const rw = halfW * 2 + generosity * 2;
  const rh = halfH * 2 + generosity * 2;

  const nearestX = clamp(circle.x, rx, rx + rw);
  const nearestY = clamp(circle.y, ry, ry + rh);
  const dx = circle.x - nearestX;
  const dy = circle.y - nearestY;
  return dx * dx + dy * dy <= circle.radius * circle.radius;
}

function flap() {
  if (state.mode === MODE.GAMEOVER) {
    return;
  }

  if (state.mode === MODE.MENU) {
    startRound();
  }

  state.player.vy = -state.physics.bounceImpulse;
  playBounceSound();
}

function endRound() {
  state.mode = MODE.GAMEOVER;

  if (state.score > state.bestScore) {
    state.bestScore = state.score;
    saveBestScore(state.bestScore);
  }

  playWhistleSound();
  showGameOverOverlay();
}

function updatePlaying(dt) {
  state.elapsed += dt;

  state.player.vy += state.physics.gravity * dt;
  state.player.y += state.player.vy * dt;

  const targetRotation = clamp(state.player.vy / 820, -0.45, 0.95);
  state.player.rotation += (targetRotation - state.player.rotation) * 8 * dt;

  state.spawnTimerMs += dt * 1000;
  if (state.spawnTimerMs >= state.nextSpawnMs) {
    state.spawnTimerMs = 0;
    state.nextSpawnMs = randomSpawnDelayMs();
    spawnCan();
  }

  const canSpeed = currentCanSpeed();
  for (let i = state.cans.length - 1; i >= 0; i -= 1) {
    const can = state.cans[i];
    can.x -= canSpeed * dt;

    if (circleRectCollision(state.player, can, 9)) {
      state.score += 1;
      updateHUD();
      emitCollectParticles(can.x + can.width * 0.5, can.y + can.height * 0.5);
      state.cans.splice(i, 1);
      playCollectSound();
      continue;
    }

    if (can.x + can.width < -30) {
      state.cans.splice(i, 1);
    }
  }

  // Whistle spawning and movement (less frequent, slightly slower)
  state.whistleSpawnTimerMs += dt * 1000;
  if (state.whistleSpawnTimerMs >= state.nextWhistleMs) {
    state.whistleSpawnTimerMs = 0;
    state.nextWhistleMs = randomWhistleSpawnDelayMs();
    spawnWhistle();
  }

  // Whistles move faster than cans (e.g. ~120% of can speed), but remain less frequent
  const whistleSpeed = Math.max(220, canSpeed * 1.2);
  for (let i = state.whistles.length - 1; i >= 0; i -= 1) {
    const whistle = state.whistles[i];
    whistle.x -= whistleSpeed * dt;

    // Use a smaller collision box for whistles (75% of size)
    if (circleRectCollisionScaled(state.player, whistle, 0.75, 6)) {
      // Hitting a whistle ends the game immediately
      endRound();
      return;
    }

    if (whistle.x + whistle.width < -30) {
      state.whistles.splice(i, 1);
    }
  }

  const topHit = state.player.y - state.player.radius <= 0;
  const groundHit = state.player.y + state.player.radius >= state.world.playableHeight;
  if (topHit || groundHit) {
    endRound();
  }
}

function updateParticles(dt) {
  for (let i = state.particles.length - 1; i >= 0; i -= 1) {
    const particle = state.particles[i];
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vy += 760 * dt;
    particle.life -= dt;
    if (particle.life <= 0) {
      state.particles.splice(i, 1);
    }
  }
}

function step(dt) {
  if (state.mode === MODE.PLAYING) {
    updatePlaying(dt);
    updateParticles(dt);
  }
}

function drawBackground() {
  const { width, height, playableHeight, groundHeight } = state.world;

  if (backgroundLoaded) {
    ctx.drawImage(backgroundImage, 0, 0, width, playableHeight);
  } else {
    const skyGradient = ctx.createLinearGradient(0, 0, 0, playableHeight);
    skyGradient.addColorStop(0, "#071128");
    skyGradient.addColorStop(0.55, "#15325f");
    skyGradient.addColorStop(1, "#2b5c8f");
    ctx.fillStyle = skyGradient;
    ctx.fillRect(0, 0, width, playableHeight);
  }

  const lightOne = ctx.createRadialGradient(width * 0.2, playableHeight * 0.22, 0, width * 0.2, playableHeight * 0.22, width * 0.46);
  lightOne.addColorStop(0, "rgba(255,255,255,0.22)");
  lightOne.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = lightOne;
  ctx.fillRect(0, 0, width, playableHeight);

  const lightTwo = ctx.createRadialGradient(width * 0.8, playableHeight * 0.18, 0, width * 0.8, playableHeight * 0.18, width * 0.45);
  lightTwo.addColorStop(0, "rgba(195,220,255,0.2)");
  lightTwo.addColorStop(1, "rgba(195,220,255,0)");
  ctx.fillStyle = lightTwo;
  ctx.fillRect(0, 0, width, playableHeight);

  for (let i = 0; i < 5; i += 1) {
    const x = (i + 1) * width * 0.17;
    const y = playableHeight * (0.17 + (i % 2) * 0.05);
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.beginPath();
    ctx.arc(x, y, 2 + (i % 2), 0, Math.PI * 2);
    ctx.fill();
  }

    // No ground visuals (bottom cleared per user request).
}

function drawSoccerBall(ball) {
  ctx.save();
  ctx.translate(ball.x, ball.y);
  ctx.rotate(ball.rotation);

  if (ballImageLoaded) {
    const diameter = ball.radius * 2;
    const imgW = ballImage.naturalWidth || ballImage.width || diameter;
    const imgH = ballImage.naturalHeight || ballImage.height || diameter;
    const scale = diameter / Math.max(imgW, imgH);
    const drawW = imgW * scale;
    const drawH = imgH * scale;
    ctx.drawImage(ballImage, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
    ctx.restore();
    return;
  }

  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(0, 0, ball.radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "rgba(15,15,15,0.45)";
  ctx.lineWidth = Math.max(1.4, ball.radius * 0.08);
  ctx.stroke();

  ctx.fillStyle = "#101010";
  for (const patch of BALL_PATCHES) {
    ctx.beginPath();
    patch.forEach((point, index) => {
      const px = point[0] * ball.radius;
      const py = point[1] * ball.radius;
      if (index === 0) {
        ctx.moveTo(px, py);
      } else {
        ctx.lineTo(px, py);
      }
    });
    ctx.closePath();
    ctx.fill();
  }

  ctx.strokeStyle = "rgba(10,10,10,0.5)";
  ctx.lineWidth = Math.max(0.8, ball.radius * 0.04);
  for (const patch of BALL_PATCHES) {
    ctx.beginPath();
    patch.forEach((point, index) => {
      const px = point[0] * ball.radius;
      const py = point[1] * ball.radius;
      if (index === 0) {
        ctx.moveTo(px, py);
      } else {
        ctx.lineTo(px, py);
      }
    });
    ctx.closePath();
    ctx.stroke();
  }

  ctx.restore();
}

function drawCan(can) {
  if (canImageLoaded) {
    ctx.drawImage(pepsiCanImage, can.x, can.y, can.width, can.height);
    return;
  }

  ctx.save();
  ctx.translate(can.x, can.y);

  const canGradient = ctx.createLinearGradient(0, 0, can.width, 0);
  canGradient.addColorStop(0, "#315789");
  canGradient.addColorStop(0.5, "#c3d0e0");
  canGradient.addColorStop(1, "#304d79");
  ctx.fillStyle = canGradient;
  ctx.fillRect(0, 0, can.width, can.height);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(can.width * 0.1, can.height * 0.1, can.width * 0.8, can.height * 0.32);
  ctx.fillStyle = "#07184a";
  ctx.font = `${Math.floor(can.height * 0.19)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.fillText("PEPSI", can.width * 0.5, can.height * 0.34);

  ctx.fillStyle = "rgba(255,255,255,0.34)";
  ctx.fillRect(can.width * 0.08, can.height * 0.08, can.width * 0.09, can.height * 0.84);

  ctx.restore();
}

function drawWhistle(whistle) {
  if (whistleImageLoaded) {
    ctx.drawImage(whistleImage, whistle.x, whistle.y, whistle.width, whistle.height);
    return;
  }

  // Fallback: draw a simple whistle-like rectangle with a notch
  ctx.save();
  ctx.translate(whistle.x, whistle.y);
  ctx.fillStyle = "#d6c56f";
  const w = whistle.width;
  const h = whistle.height;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.25);
  ctx.lineTo(w * 0.7, h * 0.25);
  ctx.lineTo(w, h * 0.12);
  ctx.lineTo(w, h * 0.88);
  ctx.lineTo(w * 0.7, h * 0.75);
  ctx.lineTo(0, h * 0.75);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawParticles() {
  for (const particle of state.particles) {
    const alpha = particle.maxLife > 0 ? particle.life / particle.maxLife : 0;
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.fillStyle = "#fff2a3";
    ctx.beginPath();
    ctx.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function render() {
  ctx.clearRect(0, 0, state.world.width, state.world.height);
  drawBackground();

  // Draw moving whistles
  for (const whistle of state.whistles) {
    drawWhistle(whistle);
  }

  for (const can of state.cans) {
    drawCan(can);
  }

  drawParticles();
  drawSoccerBall(state.player);
}

function animationLoop(timestamp) {
  if (!state.timing.lastRaf) {
    state.timing.lastRaf = timestamp;
  }

  const dt = Math.min((timestamp - state.timing.lastRaf) / 1000, 0.05);
  state.timing.lastRaf = timestamp;

  step(dt);
  render();
  window.requestAnimationFrame(animationLoop);
}

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.max(1, window.devicePixelRatio || 1);

  const prevPlayableHeight = state.world.playableHeight || 1;
  const prevPlayerRatio = state.player.y / prevPlayableHeight;

  state.world.width = Math.max(320, rect.width);
  state.world.height = Math.max(320, rect.height);
  // No ground; playable area is full canvas height
  state.world.groundHeight = 0;
  state.world.playableHeight = state.world.height;

  canvas.width = Math.round(state.world.width * dpr);
  canvas.height = Math.round(state.world.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const newRadius = clamp(state.world.width * 0.038, 17, 28);
  state.player.radius = newRadius;
  state.player.x = state.world.width * 0.2;
  state.player.y = clamp(
    prevPlayerRatio * state.world.playableHeight,
    newRadius,
    state.world.playableHeight - newRadius
  );

  for (const can of state.cans) {
    can.width = clamp(state.world.height * 0.16, 70, 120) * 0.58;
    can.height = can.width / 0.58;
    can.y = clamp(can.y, 8, state.world.playableHeight - can.height - 8);
  }

  for (const whistle of state.whistles) {
    whistle.height = clamp(state.world.height * 0.09, 36, 72);
    whistle.width = whistle.height * 1.0;
    whistle.y = clamp(whistle.y, 8, state.world.playableHeight - whistle.height - 8);
  }

  render();
}

function handlePrimaryInput() {
  unlockAudio();
  flap();
}

canvas.addEventListener("mousedown", (event) => {
  event.preventDefault();
  handlePrimaryInput();
});

canvas.addEventListener(
  "touchstart",
  (event) => {
    event.preventDefault();
    handlePrimaryInput();
  },
  { passive: false }
);

overlayEl.addEventListener("mousedown", (event) => {
  if (event.target === playAgainBtn) {
    return;
  }
  event.preventDefault();
  handlePrimaryInput();
});

overlayEl.addEventListener(
  "touchstart",
  (event) => {
    if (event.target === playAgainBtn) {
      return;
    }
    event.preventDefault();
    handlePrimaryInput();
  },
  { passive: false }
);

window.addEventListener("keydown", (event) => {
  if (event.code === "Space") {
    event.preventDefault();
    if (!event.repeat) {
      handlePrimaryInput();
    }
  }
});

playAgainBtn.addEventListener("click", () => {
  unlockAudio();
  startRound();
  flap();
});

window.addEventListener("resize", resizeCanvas);
window.addEventListener(
  "orientationchange",
  () => {
    window.setTimeout(resizeCanvas, 120);
  },
  { passive: true }
);

window.advanceTime = (ms) => {
  const frameMs = 1000 / 60;
  const steps = Math.max(1, Math.round(ms / frameMs));
  const dt = frameMs / 1000;
  for (let i = 0; i < steps; i += 1) {
    step(dt);
  }
  render();
};

window.render_game_to_text = () => {
  const payload = {
    coordinateSystem: "origin top-left; +x right; +y down",
    mode: state.mode,
    score: state.score,
    bestScore: state.bestScore,
    world: {
      width: Number(state.world.width.toFixed(1)),
      height: Number(state.world.height.toFixed(1)),
      groundY: Number(state.world.playableHeight.toFixed(1)),
    },
    player: {
      x: Number(state.player.x.toFixed(1)),
      y: Number(state.player.y.toFixed(1)),
      vy: Number(state.player.vy.toFixed(1)),
      radius: Number(state.player.radius.toFixed(1)),
      rotation: Number(state.player.rotation.toFixed(3)),
    },
    collectibles: state.cans.map((can) => ({
      x: Number(can.x.toFixed(1)),
      y: Number(can.y.toFixed(1)),
      width: Number(can.width.toFixed(1)),
      height: Number(can.height.toFixed(1)),
      speed: Number(currentCanSpeed().toFixed(1)),
    })),
    timers: {
      spawnInMs: Number(Math.max(state.nextSpawnMs - state.spawnTimerMs, 0).toFixed(1)),
      elapsed: Number(state.elapsed.toFixed(2)),
    },
  };

  return JSON.stringify(payload);
};

state.bestScore = getBestScore();
resizeCanvas();
resetRound();
window.requestAnimationFrame(animationLoop);
