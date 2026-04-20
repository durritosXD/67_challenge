/* =============================================
   67 CHALLENGE — PRO SPEED DETECTION
   Optimized for "67" hand jitter/see-saw movement
   ============================================= */

const state = {
  screen: 'setup',
  duration: 60,
  timeLeft: 60,
  reps: 0,
  bestScore: parseInt(localStorage.getItem('67_best') || '0'),
  sensitivity: 3,
  pose: null,
  stream: null,
  sendingPose: false,
  intervalId: null,
  timerInterval: null,
  paused: false,

  // High-speed hand tracking
  lastReps: [0, 0], // [left, right] counts to avoid double counting
  prevY: { l: 0.5, r: 0.5 },
  vel: { l: 0, r: 0 },
  history: [],
  lastRepTime: 0,
  frameCount: 0,
  hits: 0,
};

const $ = id => document.getElementById(id);
const setupScreen = $('setup-screen');
const gameScreen = $('game-screen');
const resultsScreen = $('results-screen');
const webcam = $('webcam');
const canvas = $('pose-canvas');
const ctx = canvas.getContext('2d');

const repCountEl = $('rep-count');
const gameTimerEl = $('game-timer');
const bestScoreEl = $('best-score');
const timerArc = $('timer-arc');

const countdownOverlay = $('countdown-overlay');
const countdownNum = $('countdown-num');
const repFlash = $('rep-flash');
const statusDot = $('status-dot');
const statusText = $('status-text');
const stateBar = $('state-bar');
const stateLabel = $('state-label');
const debugVal = $('debug-val');

const startBtn = $('start-btn');
const backBtn = $('back-btn');
const pauseBtn = $('pause-btn');
const manualRepBtn = $('manual-rep-btn');
const playAgainBtn = $('play-again-btn');
const changeSettingsBtn = $('change-settings-btn');
const timerInput = $('timer-input');
const sensitivitySlider = $('sensitivity-slider');
const durBtns = document.querySelectorAll('.dur-btn');

const resultsScore = $('results-score');
const statDuration = $('stat-duration');
const statBest = $('stat-best');
const statRpm = $('stat-rpm');
const resultsGrade = $('results-grade');

const CIRCUMFERENCE = 2 * Math.PI * 52;
timerArc.style.strokeDasharray = CIRCUMFERENCE;

function updateTimerRing(fraction) { timerArc.style.strokeDashoffset = CIRCUMFERENCE * (1 - fraction); }
function formatTime(s) { return `${Math.floor(s/60).toString().padStart(2,'0')}:${(s%60).toString().padStart(2,'0')}`; }

bestScoreEl.textContent = state.bestScore;

// Setup controls
durBtns.forEach(btn => btn.addEventListener('click', () => {
  durBtns.forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  timerInput.value = btn.dataset.val;
  state.duration = parseInt(btn.dataset.val);
}));

sensitivitySlider.addEventListener('input', () => {
  state.sensitivity = parseInt(sensitivitySlider.value);
  const pct = ((state.sensitivity - 1) / 4) * 100;
  sensitivitySlider.style.background = `linear-gradient(90deg, var(--c-accent) 0%, var(--c-accent) ${pct}%, rgba(255,255,255,0.1) ${pct}%)`;
});

function showScreen(name) {
  [setupScreen, gameScreen, resultsScreen].forEach(s => { s.classList.remove('active'); s.style.display=''; });
  state.screen = name;
  if (name==='setup')   { setupScreen.style.display='flex';   setupScreen.classList.add('active'); }
  if (name==='game')    { gameScreen.style.display='flex';     gameScreen.classList.add('active'); }
  if (name==='results') { resultsScreen.style.display='flex';  resultsScreen.classList.add('active'); }
}

function setStatus(label, type='loading') {
  statusText.textContent = label;
  statusDot.className = 'status-dot ' + (type === 'ready' ? 'ready' : (type === 'active' ? 'active' : ''));
}

function registerRep() {
  state.reps++;
  repCountEl.textContent = state.reps;
  repCountEl.style.transform = 'scale(1.4)';
  setTimeout(() => { repCountEl.style.transform = 'scale(1)'; }, 100);
  triggerRepFlash();
  if (state.reps > state.bestScore) {
    state.bestScore = state.reps;
    localStorage.setItem('67_best', state.bestScore);
    bestScoreEl.textContent = state.bestScore;
  }
}

function triggerRepFlash() {
  repFlash.classList.remove('hidden');
  repFlash.style.animation = 'none';
  void repFlash.offsetWidth;
  repFlash.style.animation = 'flashAnim 0.3s ease-out forwards';
  setTimeout(() => repFlash.classList.add('hidden'), 300);
}

// Logic for hand jitter
function processPoseLandmarks(landmarks) {
  state.frameCount++;
  if (!landmarks || landmarks.length < 17) return;

  const lw = landmarks[15]; // left wrist
  const rw = landmarks[16]; // right wrist
  if (!lw || !rw || lw.visibility < 0.2 || rw.visibility < 0.2) {
    setStatus('Show both hands!', 'loading');
    return;
  }
  state.hits++;

  // Thresh: how much vertical movement counts.
  const thresh = [0.08, 0.06, 0.04, 0.02, 0.01][state.sensitivity - 1];
  const now = Date.now();

  // Detect direction changes (peaks)
  const dyL = lw.y - state.prevY.l;
  const dyR = rw.y - state.prevY.r;

  // We count a "rep" when the hands are significantly different and moving fast
  // or when the oscillation is strong.
  const diff = lw.y - rw.y;
  const intensity = Math.abs(dyL) + Math.abs(dyR);

  // Simple, fast logic: If left is up and right is down (or vice versa) beyond thresh, count a switch
  const currentStage = Math.abs(diff) > thresh ? (diff > 0 ? 'right-up' : 'left-up') : 'neutral';

  if (currentStage !== 'neutral' && currentStage !== state.stage) {
    // Switch detected!
    const minMs = [300, 200, 150, 100, 70][state.sensitivity - 1];
    if (now - state.lastRepTime > minMs) {
      registerRep();
      state.lastRepTime = now;
      state.stage = currentStage;
    }
  } else if (currentStage === 'neutral') {
      state.stage = 'neutral';
  }

  state.prevY = { l: lw.y, r: rw.y };

  // UI
  const barPct = 50 + (diff / (thresh * 4)) * 50;
  stateBar.style.setProperty('--progress', Math.min(100, Math.max(0, barPct)) + '%');
  stateLabel.textContent = `POWER: ${(intensity * 1000).toFixed(0)} | ${state.stage.toUpperCase()}`;
  debugVal && (debugVal.textContent = `L:${lw.y.toFixed(2)} R:${rw.y.toFixed(2)} D:${diff.toFixed(2)} SENS:${state.sensitivity} REPS:${state.reps}`);
}

function drawPoseOverlay(results) {
  canvas.width = webcam.videoWidth || canvas.offsetWidth;
  canvas.height = webcam.videoHeight || canvas.offsetHeight;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!results.poseLandmarks) return;
  drawConnectors(ctx, results.poseLandmarks, POSE_CONNECTIONS, { color: '#ec4899', lineWidth: 4 });
  drawLandmarks(ctx, results.poseLandmarks, { color: '#fff', fillColor: '#a855f7', radius: 4 });
}

function initPose() {
  const pose = new Pose({ locateFile: file => `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}` });
  pose.setOptions({ modelComplexity: 0, smoothLandmarks: true, minDetectionConfidence: 0.4, minTrackingConfidence: 0.4 });
  pose.onResults(results => {
    drawPoseOverlay(results);
    if (state.screen === 'game' && !state.paused) processPoseLandmarks(results.poseLandmarks);
  });
  state.pose = pose;
}

async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: false });
  state.stream = stream;
  webcam.srcObject = stream;
  await new Promise(r => webcam.onloadedmetadata = r);
  webcam.play();

  clearInterval(state.intervalId);
  state.intervalId = setInterval(async () => {
    if (state.sendingPose || state.screen !== 'game' || webcam.readyState < 3) return;
    state.sendingPose = true;
    try { await state.pose.send({ image: webcam }); } catch(e) {}
    state.sendingPose = false;
  }, 33); // 30fps
}

function stopCamera() {
  clearInterval(state.intervalId);
  if (state.stream) state.stream.getTracks().forEach(t => t.stop());
  state.stream = null;
}

function runCountdown(from = 3) {
  return new Promise(resolve => {
    countdownOverlay.classList.remove('hidden');
    let n = from;
    const tick = () => {
      countdownNum.textContent = n || 'GO!';
      if (n < 0) { countdownOverlay.classList.add('hidden'); resolve(); return; }
      n--; setTimeout(tick, 1000);
    };
    tick();
  });
}

function startGameTimer() {
  state.timeLeft = state.duration;
  state.timerInterval = setInterval(() => {
    if (state.paused) return;
    state.timeLeft--;
    gameTimerEl.textContent = formatTime(state.timeLeft);
    updateTimerRing(state.timeLeft / state.duration);
    if (state.timeLeft <= 0) { clearInterval(state.timerInterval); stopCamera(); showResultsScreen(); }
  }, 1000);
}

function showResultsScreen() {
  resultsScore.textContent = state.reps;
  statDuration.textContent = formatTime(state.duration);
  statBest.textContent = state.bestScore;
  statRpm.textContent = ((state.reps / state.duration) * 60).toFixed(0);
  showScreen('results');
}

startBtn.addEventListener('click', async () => {
  startBtn.disabled = true;
  if (!state.pose) initPose();
  showScreen('game');
  resetGame();
  await startCamera();
  await runCountdown(3);
  startGameTimer();
  startBtn.disabled = false;
});

function resetGame() {
  state.reps = 0;
  state.stage = 'neutral';
  state.paused = false;
  state.timeLeft = state.duration;
  repCountEl.textContent = '0';
  updateTimerRing(1);
  setStatus('Ready!', 'active');
}

manualRepBtn.addEventListener('click', () => { if (state.screen === 'game') registerRep(); });
backBtn.addEventListener('click', () => { stopCamera(); showScreen('setup'); });
playAgainBtn.addEventListener('click', () => startBtn.click());
changeSettingsBtn.addEventListener('click', () => showScreen('setup'));

showScreen('setup');
