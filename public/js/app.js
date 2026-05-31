const canvas = document.getElementById('brakeCanvas');
const ctx = canvas.getContext('2d');
const historyCanvas = document.getElementById('historyChart');
const hctx = historyCanvas.getContext('2d');
const comparisonCanvas = document.getElementById('comparisonChart');
const cctx = comparisonCanvas.getContext('2d');

const GRID_NODES = 20;
const T_AMBIENT = 25;
const SNAPSHOT_INTERVAL = 0.5;

let thermalModel = null;
let state = {
  running: false,
  initialSpeed: 30,
  pressure: 5.0,
  snapshots: [],
  animId: null,
  lastSnapshot: 0,
  currentParamsId: null,
};

const COATING_PRESETS = {
  none: { name: '无涂层（铸铁）', emissivity: 0.28, friction: 0.0, thickness: 0.0, resistance: 0.0 },
  paint: { name: '黑色高温漆', emissivity: 0.9, friction: 0.02, thickness: 0.00005, resistance: 0.001 },
  ceramic: { name: '陶瓷涂层', emissivity: 0.85, friction: 0.05, thickness: 0.0002, resistance: 0.005 },
  carbon: { name: '碳纤维增强碳', emissivity: 0.8, friction: 0.1, thickness: 0.001, resistance: 0.002 },
};

const WARNING_COLORS = {
  0: '#2ecc71', 1: '#f39c12', 2: '#e67e22', 3: '#e74c3c', 4: '#c0392b',
};

const elements = {
  pressureSlider: document.getElementById('pressureSlider'),
  pressureVal: document.getElementById('pressureVal'),
  speedSlider: document.getElementById('speedSlider'),
  speedVal: document.getElementById('speedVal'),
  currentSpeed: document.getElementById('currentSpeed'),
  avgTemp: document.getElementById('avgTemp'),
  maxTemp: document.getElementById('maxTemp'),
  frictionCoeff: document.getElementById('frictionCoeff'),
  brakeTorque: document.getElementById('brakeTorque'),
  elapsedTime: document.getElementById('elapsedTime'),
  startBtn: document.getElementById('startBtn'),
  stopBtn: document.getElementById('stopBtn'),
  resetBtn: document.getElementById('resetBtn'),
  saveBtn: document.getElementById('saveBtn'),
  paramSelect: document.getElementById('paramSelect'),
  loadSnapshotsBtn: document.getElementById('loadSnapshotsBtn'),
  deleteSnapshotsBtn: document.getElementById('deleteSnapshotsBtn'),
  snapshotList: document.getElementById('snapshotList'),
  discRadius: document.getElementById('discRadius'),
  discThickness: document.getElementById('discThickness'),
  discMass: document.getElementById('discMass'),
  specificHeat: document.getElementById('specificHeat'),
  thermalCond: document.getElementById('thermalCond'),
  padArea: document.getElementById('padArea'),
  mu0: document.getElementById('mu0'),
  fadeCoeff: document.getElementById('fadeCoeff'),
  coatingType: document.getElementById('coatingType'),
  coatingEmissivity: document.getElementById('coatingEmissivity'),
  coatingFriction: document.getElementById('coatingFriction'),
  coatingThickness: document.getElementById('coatingThickness'),
  coatingResistance: document.getElementById('coatingResistance'),
  coatingWear: document.getElementById('coatingWear'),
  coatingDegradation: document.getElementById('coatingDegradation'),
  warningBadge: document.getElementById('warningBadge'),
  warningIndicator: document.getElementById('warningIndicator'),
  warningText: document.getElementById('warningText'),
  warningLevel: document.getElementById('warningLevel'),
  warningList: document.getElementById('warningList'),
  wmMaxTemp: document.getElementById('wmMaxTemp'),
  wmFade: document.getElementById('wmFade'),
  wmGradient: document.getElementById('wmGradient'),
  lifePercent: document.getElementById('lifePercent'),
  lifeHealth: document.getElementById('lifeHealth'),
  lifeCycles: document.getElementById('lifeCycles'),
  lifeRing: document.getElementById('lifeRing'),
  lbTemp: document.getElementById('lbTemp'),
  lbTempVal: document.getElementById('lbTempVal'),
  lbWear: document.getElementById('lbWear'),
  lbWearVal: document.getElementById('lbWearVal'),
  lbDeg: document.getElementById('lbDeg'),
  lbDegVal: document.getElementById('lbDegVal'),
  lifeRisks: document.getElementById('lifeRisks'),
  compareSelect1: document.getElementById('compareSelect1'),
  compareSelect2: document.getElementById('compareSelect2'),
  compareBtn: document.getElementById('compareBtn'),
  comparisonMetrics: document.getElementById('comparisonMetrics'),
};

function initThermalModel() {
  const config = getModelConfig();
  thermalModel = new BrakeThermalModel(config);
  return thermalModel;
}

function getModelConfig() {
  return {
    gridNodes: GRID_NODES,
    tAmbient: T_AMBIENT,
    dt: 0.02,
    discRadius: parseFloat(elements.discRadius.value),
    discThickness: parseFloat(elements.discThickness.value),
    discMass: parseFloat(elements.discMass.value),
    discSpecificHeat: parseFloat(elements.specificHeat.value),
    discThermalConductivity: parseFloat(elements.thermalCond.value),
    padArea: parseFloat(elements.padArea.value),
    baseFrictionCoeff: parseFloat(elements.mu0.value),
    thermalFadeCoeff: parseFloat(elements.fadeCoeff.value),
    coatingEmissivity: parseFloat(elements.coatingEmissivity.value),
    coatingFrictionCoeff: parseFloat(elements.coatingFriction.value),
    coatingThickness: parseFloat(elements.coatingThickness.value),
    coatingThermalResistance: parseFloat(elements.coatingResistance.value),
  };
}

function applyCoatingPreset(type) {
  if (type === 'custom') return;
  const preset = COATING_PRESETS[type];
  if (preset) {
    elements.coatingEmissivity.value = preset.emissivity;
    elements.coatingFriction.value = preset.friction;
    elements.coatingThickness.value = preset.thickness;
    elements.coatingResistance.value = preset.resistance;
  }
}

function loadParamsToUI(p) {
  elements.discRadius.value = p.disc_radius;
  elements.discThickness.value = p.disc_thickness;
  elements.discMass.value = p.disc_mass;
  elements.specificHeat.value = p.disc_specific_heat;
  elements.thermalCond.value = p.disc_thermal_conductivity;
  elements.padArea.value = p.pad_area;
  elements.mu0.value = p.base_friction_coeff || p.mu0 || 0.4;
  elements.fadeCoeff.value = p.thermal_fade_coeff;
  elements.coatingEmissivity.value = p.coating_emissivity || 0.8;
  elements.coatingFriction.value = p.coating_friction_coeff || 0.0;
  elements.coatingThickness.value = p.coating_thickness || 0.0;
  elements.coatingResistance.value = p.coating_thermal_resistance || 0.0;
}

function fetchParams() {
  fetch('/api/params')
    .then(r => r.json())
    .then(params => {
      elements.paramSelect.innerHTML = '<option value="">选择参数集...</option>';
      elements.compareSelect1.innerHTML = '<option value="">选择...</option>';
      elements.compareSelect2.innerHTML = '<option value="">选择...</option>';
      params.forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.name;
        elements.paramSelect.appendChild(opt);
        elements.compareSelect1.appendChild(opt.cloneNode(true));
        elements.compareSelect2.appendChild(opt.cloneNode(true));
      });
      if (params.length > 0) {
        loadParamsToUI(params[0]);
        state.currentParamsId = params[0].id;
        initThermalModel();
      }
    });
}

function updateControls() {
  elements.pressureVal.textContent = state.pressure.toFixed(1);
  elements.speedVal.textContent = state.initialSpeed.toFixed(1);
}

function tempToColor(t, tMin, tMax) {
  const ratio = Math.max(0, Math.min(1, (t - tMin) / (tMax - tMin)));
  const hue = (1 - ratio) * 240;
  return `hsl(${hue}, 90%, ${40 + ratio * 20}%)`;
}

function tempToColorEnhanced(t, tMin, tMax) {
  const ratio = Math.max(0, Math.min(1, (t - tMin) / (tMax - tMin)));
  if (ratio < 0.2) return `hsl(${240 - ratio * 5 * 30}, 85%, ${45 + ratio * 15}%)`;
  if (ratio < 0.4) return `hsl(${180 - (ratio - 0.2) * 5 * 60}, 85%, ${50 + ratio * 10}%)`;
  if (ratio < 0.6) return `hsl(${120 - (ratio - 0.4) * 5 * 60}, 90%, ${45 + ratio * 10}%)`;
  if (ratio < 0.8) return `hsl(${60 - (ratio - 0.6) * 5 * 30}, 95%, ${45 + ratio * 10}%)`;
  return `hsl(${(1 - ratio) * 10}, 95%, ${50 + ratio * 15}%)`;
}

function drawBrake() {
  const w = canvas.width;
  const h = canvas.height;
  const cx = w / 2;
  const cy = h / 2;

  ctx.clearRect(0, 0, w, h);

  const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h));
  bg.addColorStop(0, '#2a2a4a');
  bg.addColorStop(1, '#0f0f1a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const modelState = thermalModel.getState();
  const config = thermalModel.config;
  const discR = Math.min(w, h) * 0.38;
  const innerR = discR * 0.35;
  const displayMax = Math.max(modelState.maxTemp, T_AMBIENT + 100);

  for (let i = GRID_NODES - 1; i >= 0; i--) {
    const rOuter = innerR + (discR - innerR) * (i + 1) / GRID_NODES;
    const rInner = innerR + (discR - innerR) * i / GRID_NODES;
    const t = modelState.temperatures[i];

    ctx.beginPath();
    ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
    ctx.arc(cx, cy, rInner, 0, Math.PI * 2, true);
    ctx.closePath();
    ctx.fillStyle = tempToColorEnhanced(t, T_AMBIENT, displayMax);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.15)';
    ctx.lineWidth = 0.5;
    ctx.stroke();
  }

  const isolineTemps = [100, 200, 300, 400, 500, 600];
  isolineTemps.forEach(it => {
    if (it < T_AMBIENT || it > displayMax) return;
    for (let i = 0; i < GRID_NODES - 1; i++) {
      const t1 = modelState.temperatures[i];
      const t2 = modelState.temperatures[i + 1];
      if ((t1 - it) * (t2 - it) < 0) {
        const ratio = (it - t1) / (t2 - t1);
        const rIso = innerR + (discR - innerR) * (i + ratio) / GRID_NODES;
        ctx.beginPath();
        ctx.arc(cx, cy, rIso, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255,255,255,${0.3 + (it / displayMax) * 0.3})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = '9px "Courier New", monospace';
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.textAlign = 'left';
        ctx.fillText(`${it}°`, cx + rIso + 2, cy - 2);
      }
    }
  });

  const gradient = thermalModel.getTemperatureGradient();
  for (let i = 0; i < GRID_NODES - 1; i++) {
    if (gradient.gradients[i] > 20) {
      const rG = innerR + (discR - innerR) * (i + 0.5) / GRID_NODES;
      ctx.beginPath();
      ctx.arc(cx, cy, rG, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,100,100,${Math.min(0.5, gradient.gradients[i] / 100)})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  ctx.beginPath();
  ctx.arc(cx, cy, discR, 0, Math.PI * 2);
  ctx.strokeStyle = config.coatingThickness > 0 ? '#9b59b6' : '#e74c3c';
  ctx.lineWidth = config.coatingThickness > 0 ? 5 : 3;
  ctx.stroke();

  const holeR = innerR * 0.6;
  ctx.beginPath();
  ctx.arc(cx, cy, holeR, 0, Math.PI * 2);
  ctx.fillStyle = '#1a1a2e';
  ctx.fill();
  ctx.strokeStyle = '#555';
  ctx.lineWidth = 2;
  ctx.stroke();

  const boltCount = 5;
  const boltR = innerR * 0.35;
  for (let i = 0; i < boltCount; i++) {
    const angle = (i / boltCount) * Math.PI * 2 + modelState.time * (modelState.currentSpeed / config.discRadius) * 0.1;
    const bx = cx + boltR * Math.cos(angle);
    const by = cy + boltR * Math.sin(angle);
    ctx.beginPath();
    ctx.arc(bx, by, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#888';
    ctx.fill();
    ctx.strokeStyle = '#444';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  if (state.running && state.pressure > 0.1) {
    const padAngle1 = Math.PI * 0.15;
    const padAngle2 = Math.PI * 0.85;
    const padInner = discR * 0.4;
    const padOuter = discR * 0.95;

    ctx.beginPath();
    ctx.arc(cx, cy, padOuter, -padAngle2, -padAngle1);
    ctx.arc(cx, cy, padInner, -padAngle1, -padAngle2, true);
    ctx.closePath();
    ctx.fillStyle = 'rgba(44, 62, 80, 0.85)';
    ctx.fill();
    ctx.strokeStyle = '#2c3e50';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, padOuter, padAngle1, padAngle2);
    ctx.arc(cx, cy, padInner, padAngle2, padAngle1, true);
    ctx.closePath();
    ctx.fillStyle = 'rgba(44, 62, 80, 0.85)';
    ctx.fill();
    ctx.strokeStyle = '#2c3e50';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, padOuter, -padAngle2, -padAngle1);
    ctx.arc(cx, cy, padInner, -padAngle1, -padAngle2, true);
    ctx.closePath();
    ctx.strokeStyle = '#f39c12';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, padOuter, padAngle1, padAngle2);
    ctx.arc(cx, cy, padInner, padAngle2, padAngle1, true);
    ctx.closePath();
    ctx.strokeStyle = '#f39c12';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  drawTempLegend(w, h, T_AMBIENT, displayMax);

  ctx.font = '13px "Courier New", monospace';
  ctx.fillStyle = '#aaa';
  ctx.textAlign = 'left';
  ctx.fillText('制动盘 (Brake Disc)', cx + discR + 15, cy - 30);
  ctx.fillText('摩擦片 (Pad)', cx + discR + 15, cy - 10);
  ctx.fillText('中心孔 (Hub)', cx + discR + 15, cy + 10);

  if (config.coatingThickness > 0) {
    ctx.fillStyle = '#9b59b6';
    ctx.fillText(`涂层: ${config.coatingEmissivity.toFixed(2)}ε`, cx + discR + 15, cy + 30);
  }

  if (state.running) {
    ctx.fillStyle = '#2ecc71';
    ctx.fillText('● 制动中...', 15, 25);
  } else {
    ctx.fillStyle = '#888';
    ctx.fillText('○ 已停止', 15, 25);
  }

  const v = modelState.currentSpeed;
  const angle = modelState.time * (v / config.discRadius);
  const markLen = discR * 0.08;
  for (let i = 0; i < 8; i++) {
    const a = angle + (i / 8) * Math.PI * 2;
    const mx1 = cx + (discR - markLen - 5) * Math.cos(a);
    const my1 = cy + (discR - markLen - 5) * Math.sin(a);
    const mx2 = cx + (discR - 5) * Math.cos(a);
    const my2 = cy + (discR - 5) * Math.sin(a);
    ctx.beginPath();
    ctx.moveTo(mx1, my1);
    ctx.lineTo(mx2, my2);
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  const hotSpotAngle = -Math.PI / 2;
  const hotR = innerR + (discR - innerR) * 0.65;
  const hx = cx + hotR * Math.cos(hotSpotAngle);
  const hy = cy + hotR * Math.sin(hotSpotAngle);
  const contactMax = modelState.contactMaxTemp;
  if (contactMax > T_AMBIENT + 50) {
    ctx.beginPath();
    ctx.arc(hx, hy, 8, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,50,50,${Math.min(0.8, (contactMax - T_AMBIENT) / 500)})`;
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.font = 'bold 10px "Courier New", monospace';
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.fillText(`${contactMax.toFixed(0)}°`, hx, hy - 12);
  }
}

function drawTempLegend(w, h, tMin, tMax) {
  const lx = 20;
  const ly = h - 60;
  const lw = 200;
  const lh = 18;

  const grad = ctx.createLinearGradient(lx, 0, lx + lw, 0);
  for (let i = 0; i <= 20; i++) {
    const ratio = i / 20;
    const t = tMin + ratio * (tMax - tMin);
    grad.addColorStop(ratio, tempToColorEnhanced(t, tMin, tMax));
  }
  ctx.fillStyle = grad;
  ctx.fillRect(lx, ly, lw, lh);
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 1;
  ctx.strokeRect(lx, ly, lw, lh);

  ctx.font = '11px "Courier New", monospace';
  ctx.fillStyle = '#888';
  ctx.textAlign = 'left';
  ctx.fillText(`${tMin.toFixed(0)}°C`, lx, ly + lh + 14);
  ctx.textAlign = 'center';
  ctx.fillText('温度热力图', lx + lw / 2, ly - 5);
  ctx.textAlign = 'right';
  ctx.fillText(`${tMax.toFixed(0)}°C`, lx + lw, ly + lh + 14);
}

function updateWarningDisplay() {
  const warning = thermalModel.getWarningLevel();
  const color = WARNING_COLORS[warning.level] || '#2ecc71';

  elements.warningIndicator.style.backgroundColor = color;
  elements.warningIndicator.style.boxShadow = `0 0 10px ${color}`;
  elements.warningText.textContent = warning.label;
  elements.warningText.style.color = color;
  elements.warningLevel.textContent = warning.label;
  elements.warningLevel.style.color = color;

  elements.wmMaxTemp.textContent = warning.tempExceed.toFixed(1);
  elements.wmFade.textContent = (warning.fadeRatio * 100).toFixed(1);

  const gradient = thermalModel.getTemperatureGradient();
  const discRadius = thermalModel.config.discRadius;
  const dr = discRadius / GRID_NODES;
  elements.wmGradient.textContent = (gradient.max / (dr * 1000)).toFixed(2);

  const warnings = [];
  if (warning.tempExceed > 400) warnings.push({ type: 'heat', msg: `高温警告: ${warning.tempExceed.toFixed(0)}℃`, level: warning.tempExceed > 600 ? 'high' : 'medium' });
  if (warning.fadeRatio > 0.5) warnings.push({ type: 'fade', msg: `摩擦衰减: ${(warning.fadeRatio * 100).toFixed(0)}%`, level: warning.fadeRatio > 0.7 ? 'high' : 'medium' });
  if (thermalModel.state.frictionCoeff < 0.15) warnings.push({ type: 'safety', msg: '制动力严重不足!', level: 'critical' });

  elements.warningList.innerHTML = warnings.map(w => {
    const wColor = w.level === 'critical' ? '#c0392b' : w.level === 'high' ? '#e74c3c' : '#f39c12';
    const icon = w.type === 'heat' ? '🔥' : w.type === 'fade' ? '📉' : '⚠️';
    return `<div class="warning-item" style="border-left-color: ${wColor}">${icon} ${w.msg}</div>`;
  }).join('') || '<div class="warning-item" style="border-left-color: #2ecc71">✓ 状态正常</div>';
}

function updateLifeDisplay() {
  const life = thermalModel.assessBrakeLife();

  elements.lifePercent.textContent = life.lifePercent + '%';
  elements.lifeHealth.textContent = life.overallHealth;
  elements.lifeCycles.textContent = life.remainingCycles.toLocaleString();

  const lifeColor = life.lifeScore > 0.8 ? '#2ecc71' : life.lifeScore > 0.6 ? '#f39c12' : life.lifeScore > 0.4 ? '#e67e22' : life.lifeScore > 0.2 ? '#e74c3c' : '#c0392b';
  elements.lifeRing.style.background = `conic-gradient(${lifeColor} ${life.lifeScore * 360}deg, rgba(255,255,255,0.1) 0deg)`;
  elements.lifePercent.style.color = lifeColor;

  elements.lbTemp.style.width = life.tempPenalty + '%';
  elements.lbTempVal.textContent = life.tempPenalty + '%';
  elements.lbWear.style.width = life.wearPenalty + '%';
  elements.lbWearVal.textContent = life.wearPenalty + '%';
  elements.lbDeg.style.width = life.degradationPenalty + '%';
  elements.lbDegVal.textContent = life.degradationPenalty + '%';

  elements.lifeRisks.innerHTML = life.riskFactors.length > 0
    ? life.riskFactors.map(r => `<span class="risk-tag">${r}</span>`).join('')
    : '<span class="risk-tag risk-safe">无风险因素</span>';
}

function drawHistoryChart() {
  const w = historyCanvas.width;
  const h = historyCanvas.height;
  hctx.clearRect(0, 0, w, h);

  hctx.fillStyle = 'rgba(0,0,0,0.2)';
  hctx.fillRect(0, 0, w, h);

  if (state.snapshots.length < 2) {
    hctx.fillStyle = '#666';
    hctx.font = '13px sans-serif';
    hctx.textAlign = 'center';
    hctx.fillText('暂无历史数据', w / 2, h / 2);
    return;
  }

  const times = state.snapshots.map(s => s.timestamp);
  const temps = state.snapshots.map(s => s.avg_temperature);
  const maxTemps = state.snapshots.map(s => s.max_temperature);
  const mus = state.snapshots.map(s => s.friction_coeff);
  const torques = state.snapshots.map(s => s.brake_torque);

  const tMin = Math.min(...temps, T_AMBIENT);
  const tMax = Math.max(...maxTemps, T_AMBIENT + 10);
  const tRange = tMax - tMin || 1;
  const tRange2 = times[times.length - 1] - times[0] || 1;

  const muMin = Math.min(...mus, 0);
  const muMax = Math.max(...mus, 0.5);
  const muRange = muMax - muMin || 1;

  const torqueMin = Math.min(...torques, 0);
  const torqueMax = Math.max(...torques, 1000);
  const torqueRange = torqueMax - torqueMin || 1;

  hctx.strokeStyle = 'rgba(255,255,255,0.1)';
  hctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = 20 + (h - 40) * (i / 4);
    hctx.beginPath();
    hctx.moveTo(40, y);
    hctx.lineTo(w - 60, y);
    hctx.stroke();
  }

  hctx.strokeStyle = '#f39c12';
  hctx.lineWidth = 2;
  hctx.beginPath();
  state.snapshots.forEach((s, i) => {
    const x = 40 + (w - 110) * (s.timestamp - times[0]) / tRange2;
    const y = 20 + (h - 40) * (1 - (s.avg_temperature - tMin) / tRange);
    if (i === 0) hctx.moveTo(x, y);
    else hctx.lineTo(x, y);
  });
  hctx.stroke();

  hctx.strokeStyle = '#e74c3c';
  hctx.lineWidth = 1.5;
  hctx.beginPath();
  state.snapshots.forEach((s, i) => {
    const x = 40 + (w - 110) * (s.timestamp - times[0]) / tRange2;
    const y = 20 + (h - 40) * (1 - (s.max_temperature - tMin) / tRange);
    if (i === 0) hctx.moveTo(x, y);
    else hctx.lineTo(x, y);
  });
  hctx.stroke();

  hctx.strokeStyle = '#9b59b6';
  hctx.lineWidth = 1.5;
  hctx.setLineDash([4, 3]);
  hctx.beginPath();
  state.snapshots.forEach((s, i) => {
    const x = 40 + (w - 110) * (s.timestamp - times[0]) / tRange2;
    const y = 20 + (h - 40) * (1 - (s.friction_coeff - muMin) / muRange);
    if (i === 0) hctx.moveTo(x, y);
    else hctx.lineTo(x, y);
  });
  hctx.stroke();
  hctx.setLineDash([]);

  hctx.strokeStyle = '#3498db';
  hctx.lineWidth = 1.5;
  hctx.setLineDash([2, 2]);
  hctx.beginPath();
  state.snapshots.forEach((s, i) => {
    const x = 40 + (w - 110) * (s.timestamp - times[0]) / tRange2;
    const y = 20 + (h - 40) * (1 - (s.brake_torque - torqueMin) / torqueRange);
    if (i === 0) hctx.moveTo(x, y);
    else hctx.lineTo(x, y);
  });
  hctx.stroke();
  hctx.setLineDash([]);

  hctx.fillStyle = '#888';
  hctx.font = '10px "Courier New", monospace';
  hctx.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const y = 20 + (h - 40) * (i / 4);
    const t = tMax - (tRange * i / 4);
    hctx.fillText(`${t.toFixed(0)}°C`, 35, y + 4);
  }

  hctx.fillStyle = '#9b59b6';
  hctx.textAlign = 'left';
  for (let i = 0; i <= 2; i++) {
    const y = 20 + (h - 40) * (i / 2);
    const mu = muMax - (muRange * i / 2);
    hctx.fillText(`${mu.toFixed(2)}μ`, w - 55, y + 4);
  }

  hctx.fillStyle = '#3498db';
  for (let i = 0; i <= 2; i++) {
    const y = 20 + (h - 40) * (0.25 + i * 0.25);
    const tor = torqueMax - (torqueRange * (0.25 + i * 0.25));
    hctx.fillText(`${tor.toFixed(0)}N·m`, w - 55, y + 4);
  }

  hctx.fillStyle = '#888';
  hctx.textAlign = 'center';
  hctx.fillText(`${times[0].toFixed(1)}s`, 40, h - 5);
  hctx.fillText(`${times[times.length - 1].toFixed(1)}s`, w - 60, h - 5);

  hctx.font = '10px sans-serif';
  hctx.fillStyle = '#f39c12';
  hctx.fillText('━ 平均温度', 70, 12);
  hctx.fillStyle = '#e74c3c';
  hctx.fillText('━ 最高温度', 140, 12);
  hctx.fillStyle = '#9b59b6';
  hctx.fillText('╍ 摩擦系数', 210, 12);
  hctx.fillStyle = '#3498db';
  hctx.fillText('╍ 制动力矩', 285, 12);
}

function drawComparisonChart(data1, data2, name1, name2) {
  const w = comparisonCanvas.width;
  const h = comparisonCanvas.height;
  cctx.clearRect(0, 0, w, h);

  cctx.fillStyle = 'rgba(0,0,0,0.2)';
  cctx.fillRect(0, 0, w, h);

  if (!data1 || data1.length < 2) {
    cctx.fillStyle = '#666';
    cctx.font = '13px sans-serif';
    cctx.textAlign = 'center';
    cctx.fillText('请先运行模拟并保存数据', w / 2, h / 2);
    return;
  }

  const allTemps = [...(data1.map(s => s.temp)), ...(data2?.map(s => s.temp) || [])];
  const allMus = [...(data1.map(s => s.mu)), ...(data2?.map(s => s.mu) || [])];
  const tMin = Math.min(...allTemps, T_AMBIENT);
  const tMax = Math.max(...allTemps, T_AMBIENT + 10);
  const tRange = tMax - tMin || 1;
  const muMin = Math.min(...allMus, 0);
  const muMax = Math.max(...allMus, 0.5);
  const muRange = muMax - muMin || 1;

  const maxTime = Math.max(data1[data1.length - 1].t, data2?.length ? data2[data2.length - 1].t : data1[data1.length - 1].t);

  cctx.strokeStyle = 'rgba(255,255,255,0.1)';
  cctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = 20 + (h - 40) * (i / 4);
    cctx.beginPath();
    cctx.moveTo(40, y);
    cctx.lineTo(w - 10, y);
    cctx.stroke();
  }

  cctx.strokeStyle = '#f39c12';
  cctx.lineWidth = 2;
  cctx.beginPath();
  data1.forEach((s, i) => {
    const x = 40 + (w - 50) * (s.t / maxTime);
    const y = 20 + (h - 40) * (1 - (s.temp - tMin) / tRange);
    if (i === 0) cctx.moveTo(x, y);
    else cctx.lineTo(x, y);
  });
  cctx.stroke();

  if (data2 && data2.length > 1) {
    cctx.strokeStyle = '#3498db';
    cctx.lineWidth = 2;
    cctx.beginPath();
    data2.forEach((s, i) => {
      const x = 40 + (w - 50) * (s.t / maxTime);
      const y = 20 + (h - 40) * (1 - (s.temp - tMin) / tRange);
      if (i === 0) cctx.moveTo(x, y);
      else cctx.lineTo(x, y);
    });
    cctx.stroke();
  }

  cctx.fillStyle = '#888';
  cctx.font = '10px "Courier New", monospace';
  cctx.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const y = 20 + (h - 40) * (i / 4);
    const t = tMax - (tRange * i / 4);
    cctx.fillText(`${t.toFixed(0)}°C`, 35, y + 4);
  }
  cctx.textAlign = 'center';
  cctx.fillText('0s', 40, h - 5);
  cctx.fillText(`${maxTime.toFixed(1)}s`, w - 10, h - 5);

  cctx.font = '10px sans-serif';
  cctx.fillStyle = '#f39c12';
  cctx.fillText(`━ ${name1 || '参数集1'}`, 60, 12);
  if (data2) {
    cctx.fillStyle = '#3498db';
    cctx.fillText(`━ ${name2 || '参数集2'}`, 60, 24);
  }
}

function updateDisplay() {
  const modelState = thermalModel.getState();
  elements.currentSpeed.textContent = modelState.currentSpeed.toFixed(1);
  elements.avgTemp.textContent = modelState.avgTemp.toFixed(1);
  elements.maxTemp.textContent = modelState.maxTemp.toFixed(1);
  elements.frictionCoeff.textContent = modelState.frictionCoeff.toFixed(3);
  elements.brakeTorque.textContent = modelState.brakeTorque.toFixed(1);
  elements.elapsedTime.textContent = modelState.time.toFixed(2);
  elements.coatingWear.value = (modelState.coating.wearDepth * 1e6).toFixed(1);
  elements.coatingDegradation.value = modelState.coating.degradationFactor.toFixed(2);

  updateWarningDisplay();
  updateLifeDisplay();
}

function takeSnapshot() {
  const modelState = thermalModel.getState();
  const snapshot = {
    timestamp: modelState.time,
    pressure: state.pressure,
    initial_speed: state.initialSpeed,
    current_speed: modelState.currentSpeed,
    avg_temperature: modelState.avgTemp,
    max_temperature: modelState.maxTemp,
    contact_max_temperature: modelState.contactMaxTemp,
    brake_torque: modelState.brakeTorque,
    friction_coeff: modelState.frictionCoeff,
    coating_wear: modelState.coating.wearDepth,
    coating_degradation: modelState.coating.degradationFactor,
    temperature_field: [...modelState.temperatures],
  };
  state.snapshots.push(snapshot);
  return snapshot;
}

function animate() {
  if (!state.running && thermalModel.state.currentSpeed <= 0.01) {
    drawBrake();
    updateDisplay();
    return;
  }

  thermalModel.step(state.pressure, state.initialSpeed, state.running);

  const modelState = thermalModel.getState();
  if (modelState.time - state.lastSnapshot >= SNAPSHOT_INTERVAL) {
    state.lastSnapshot = modelState.time;
    takeSnapshot();
  }

  drawBrake();
  updateDisplay();
  drawHistoryChart();

  state.animId = requestAnimationFrame(animate);
}

function startSimulation() {
  if (state.running) return;
  state.running = true;
  initThermalModel();
  state.animId = requestAnimationFrame(animate);
}

function stopSimulation() {
  state.running = false;
  if (state.animId) {
    cancelAnimationFrame(state.animId);
    state.animId = null;
  }
}

function resetSimulation() {
  stopSimulation();
  state.lastSnapshot = 0;
  state.snapshots = [];
  initThermalModel();
  updateDisplay();
  drawBrake();
  drawHistoryChart();
}

function saveParams() {
  const p = getModelConfig();
  const name = prompt('请输入参数集名称:', '制动盘参数 ' + new Date().toLocaleString());
  if (!name) return;

  fetch('/api/params', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      disc_radius: p.discRadius,
      disc_thickness: p.discThickness,
      disc_mass: p.discMass,
      disc_specific_heat: p.discSpecificHeat,
      disc_thermal_conductivity: p.discThermalConductivity,
      pad_area: p.padArea,
      base_friction_coeff: p.baseFrictionCoeff,
      thermal_fade_coeff: p.thermalFadeCoeff,
      coating_emissivity: p.coatingEmissivity,
      coating_friction_coeff: p.coatingFrictionCoeff,
      coating_thickness: p.coatingThickness,
      coating_thermal_resistance: p.coatingThermalResistance,
    }),
  })
    .then(r => r.json())
    .then(() => {
      fetchParams();
      alert('参数已保存!');
    });
}

function loadSnapshots() {
  const id = elements.paramSelect.value;
  if (!id) {
    alert('请先选择参数集');
    return;
  }
  state.currentParamsId = id;
  fetch(`/api/snapshots/${id}`)
    .then(r => r.json())
    .then(snapshots => {
      state.snapshots = snapshots.map(s => ({
        ...s,
        temperature_field: JSON.parse(s.temperature_field),
      }));
      if (state.snapshots.length > 0) {
        const last = state.snapshots[state.snapshots.length - 1];
        thermalModel.setTemperatures(last.temperature_field);
        thermalModel.state.time = last.timestamp;
        thermalModel.state.currentSpeed = last.current_speed;
        thermalModel.state.frictionCoeff = last.friction_coeff;
        thermalModel.state.brakeTorque = last.brake_torque;
        updateDisplay();
        drawBrake();
      }
      drawHistoryChart();
      renderSnapshotList();
    });
}

function deleteSnapshots() {
  const id = elements.paramSelect.value;
  if (!id) return;
  if (!confirm('确定清空该参数集的所有温度快照?')) return;
  fetch(`/api/snapshots/${id}`, { method: 'DELETE' })
    .then(() => {
      state.snapshots = [];
      drawHistoryChart();
      renderSnapshotList();
    });
}

function renderSnapshotList() {
  const list = elements.snapshotList;
  if (state.snapshots.length === 0) {
    list.innerHTML = '<div style="padding:10px;color:#666;text-align:center;">暂无快照数据</div>';
    return;
  }
  list.innerHTML = state.snapshots.slice(-10).reverse().map(s =>
    `<div class="snapshot-item">t=${s.timestamp.toFixed(2)}s | T_avg=${s.avg_temperature.toFixed(1)}°C | T_max=${s.max_temperature.toFixed(1)}°C | μ=${s.friction_coeff.toFixed(3)} | 转矩=${s.brake_torque.toFixed(1)}N·m</div>`
  ).join('');
}

async function saveSnapshotsToDB() {
  const id = elements.paramSelect.value;
  if (!id) return;
  const recent = state.snapshots.slice(-5);
  for (const s of recent) {
    await fetch('/api/snapshots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ params_id: id, ...s }),
    });
  }
}

async function runComparison() {
  const id1 = elements.compareSelect1.value;
  const id2 = elements.compareSelect2.value;
  if (!id1) {
    alert('请选择要对比的参数集');
    return;
  }

  const ids = id2 ? `${id1},${id2}` : id1;
  const res = await fetch(`/api/comparison?ids=${ids}`);
  const data = await res.json();

  if (data.comparison.length === 0) {
    alert('所选参数集暂无数据');
    return;
  }

  const series1 = data.comparison[0].temperatureSeries;
  const series2 = data.comparison[1]?.temperatureSeries;
  const name1 = data.comparison[0].name;
  const name2 = data.comparison[1]?.name;

  drawComparisonChart(series1, series2, name1, name2);

  elements.comparisonMetrics.innerHTML = data.comparison.map((c, idx) => {
    const color = idx === 0 ? '#f39c12' : '#3498db';
    return `
      <div class="cm-item" style="border-left: 3px solid ${color}">
        <div class="cm-name">${c.name}</div>
        <div class="cm-metrics">
          <span>均温: ${c.metrics.avgTemperature}°C</span>
          <span>最高: ${c.metrics.maxTemperature}°C</span>
          <span>衰减: ${c.metrics.fadePercent}%</span>
          <span>最小μ: ${c.metrics.minFrictionCoeff}</span>
        </div>
      </div>
    `;
  }).join('');
}

elements.pressureSlider.addEventListener('input', e => {
  state.pressure = parseFloat(e.target.value);
  updateControls();
});

elements.speedSlider.addEventListener('input', e => {
  state.initialSpeed = parseFloat(e.target.value);
  updateControls();
});

elements.coatingType.addEventListener('change', e => {
  applyCoatingPreset(e.target.value);
  initThermalModel();
  drawBrake();
  updateDisplay();
});

['coatingEmissivity', 'coatingFriction', 'coatingThickness', 'coatingResistance'].forEach(id => {
  elements[id].addEventListener('change', () => {
    elements.coatingType.value = 'custom';
    initThermalModel();
    drawBrake();
    updateDisplay();
  });
});

elements.startBtn.addEventListener('click', startSimulation);
elements.stopBtn.addEventListener('click', stopSimulation);
elements.resetBtn.addEventListener('click', resetSimulation);
elements.saveBtn.addEventListener('click', saveParams);
elements.loadSnapshotsBtn.addEventListener('click', loadSnapshots);
elements.deleteSnapshotsBtn.addEventListener('click', deleteSnapshots);
elements.compareBtn.addEventListener('click', runComparison);

['discRadius', 'discThickness', 'discMass', 'specificHeat', 'thermalCond', 'padArea', 'mu0', 'fadeCoeff'].forEach(id => {
  elements[id].addEventListener('change', () => {
    initThermalModel();
    drawBrake();
    updateDisplay();
  });
});

initThermalModel();
fetchParams();
updateControls();
drawBrake();
drawHistoryChart();
updateDisplay();

setInterval(() => {
  if (state.running && state.snapshots.length > 0) {
    saveSnapshotsToDB();
  }
}, 5000);
