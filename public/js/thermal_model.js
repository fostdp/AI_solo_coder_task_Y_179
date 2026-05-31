class BrakeThermalModel {
  constructor(config = {}) {
    this.config = {
      gridNodes: 20,
      tAmbient: 25,
      dt: 0.02,
      discRadius: 0.15,
      discThickness: 0.02,
      discMass: 5.0,
      discSpecificHeat: 500,
      discThermalConductivity: 50,
      padArea: 0.006,
      baseFrictionCoeff: 0.4,
      thermalFadeCoeff: 0.003,
      coatingEmissivity: 0.8,
      coatingFrictionCoeff: 0.0,
      coatingThickness: 0.0,
      coatingThermalResistance: 0.0,
      padContactStart: 0.4,
      padContactEnd: 0.85,
      vehicleMass: 1200,
      wheelRadius: 0.3,
      ...config
    };

    this.state = {
      temperatures: new Array(this.config.gridNodes).fill(this.config.tAmbient),
      currentSpeed: 0,
      pressure: 0,
      time: 0,
      frictionCoeff: this.config.baseFrictionCoeff,
      brakeTorque: 0,
      avgTemp: this.config.tAmbient,
      maxTemp: this.config.tAmbient,
      contactMaxTemp: this.config.tAmbient,
    };

    this.coatingState = {
      wearDepth: 0,
      degradationFactor: 1.0,
    };
  }

  static get SIGMA() { return 5.67e-8; }

  getNodeRadius(idx) {
    const dr = this.config.discRadius / this.config.gridNodes;
    return (idx + 0.5) * dr;
  }

  getContactNodeIndices() {
    const start = Math.floor(this.config.gridNodes * this.config.padContactStart);
    const end = Math.ceil(this.config.gridNodes * this.config.padContactEnd);
    return { start, end };
  }

  computeContactMaxTemp() {
    const { start, end } = this.getContactNodeIndices();
    let maxT = this.config.tAmbient;
    for (let i = start; i <= end && i < this.config.gridNodes; i++) {
      if (this.state.temperatures[i] > maxT) maxT = this.state.temperatures[i];
    }
    return maxT;
  }

  computeFrictionCoeff() {
    const contactMaxT = this.computeContactMaxTemp();
    this.state.contactMaxTemp = contactMaxT;
    const deltaT = Math.max(0, contactMaxT - this.config.tAmbient);

    const baseMu = this.config.baseFrictionCoeff;
    const coatingMu = this.config.coatingFrictionCoeff;
    const coatingFactor = Math.max(0, 1 - this.coatingState.wearDepth / Math.max(0.0001, this.config.coatingThickness));
    const effectiveBaseMu = baseMu + coatingMu * coatingFactor * this.coatingState.degradationFactor;

    const fadedMu = effectiveBaseMu * Math.exp(-this.config.thermalFadeCoeff * deltaT);
    return Math.max(0.08, fadedMu);
  }

  computeConductionHeatFlow(temps, idx) {
    const { gridNodes, discRadius, discThickness, discThermalConductivity } = this.config;
    const dr = discRadius / gridNodes;
    const k = discThermalConductivity;

    let dQ = 0;
    if (idx < gridNodes - 1) {
      const rOuter = (idx + 1) * dr;
      const areaOuter = 2 * Math.PI * rOuter * discThickness;
      dQ += k * areaOuter * (temps[idx + 1] - temps[idx]) / dr;
    }
    if (idx > 0) {
      const rInner = idx * dr;
      const areaInner = 2 * Math.PI * rInner * discThickness;
      dQ += k * areaInner * (temps[idx - 1] - temps[idx]) / dr;
    }
    return dQ;
  }

  computeCoolingHeatFlow(temps, idx, speed) {
    const { gridNodes, discRadius, discThickness, tAmbient, coatingEmissivity } = this.config;
    const dr = discRadius / gridNodes;
    const r = (idx + 0.5) * dr;
    const nodeArea = 2 * Math.PI * r * discThickness;

    const hNatural = 8;
    const hForced = speed > 0.5 ? 12 * Math.sqrt(speed / 10) : 0;
    const hConv = hNatural + hForced;
    const dQConv = -hConv * nodeArea * (temps[idx] - tAmbient);

    const emissivity = coatingEmissivity * (1 - this.coatingState.wearDepth * 100);
    const effectiveEmissivity = Math.max(0.3, emissivity);
    const TSurface = temps[idx] + 273.15;
    const TAmbK = tAmbient + 273.15;
    const dQRad = -BrakeThermalModel.SIGMA * effectiveEmissivity * nodeArea * (Math.pow(TSurface, 4) - Math.pow(TAmbK, 4));

    return dQConv + dQRad;
  }

  computeFrictionHeatPower(mu, pressure, speed) {
    const P_pa = pressure * 1e6;
    return mu * P_pa * speed * this.config.padArea;
  }

  computeHeatSourceDistribution(heatPower, idx) {
    const { gridNodes, discRadius, padContactStart, padContactEnd } = this.config;
    const dr = discRadius / gridNodes;

    const startIdx = Math.floor(gridNodes * padContactStart);
    const endIdx = Math.ceil(gridNodes * padContactEnd);

    if (idx >= startIdx && idx <= endIdx) {
      const padFraction = (endIdx - startIdx) / gridNodes;
      return heatPower * padFraction * (dr / (discRadius * (padContactEnd - padContactStart)));
    }
    return 0;
  }

  computeBrakeTorque(mu, pressure) {
    const P_pa = pressure * 1e6;
    const normalForce = P_pa * this.config.padArea;
    const rEff = this.config.discRadius * 0.7;
    return mu * normalForce * rEff;
  }

  computeDeceleration(torque) {
    return torque / (this.config.wheelRadius * this.config.vehicleMass);
  }

  step(pressure, initialSpeed, isBraking) {
    const { gridNodes, discRadius, discThickness, discMass, discSpecificHeat, dt } = this.config;
    const r = discRadius;
    const dr = r / gridNodes;
    const rho = discMass / (Math.PI * r * r * discThickness);

    this.state.pressure = pressure;
    if (isBraking && this.state.currentSpeed < initialSpeed) {
      this.state.currentSpeed = initialSpeed;
    }

    const mu = this.computeFrictionCoeff();
    this.state.frictionCoeff = mu;

    const heatPower = isBraking ? this.computeFrictionHeatPower(mu, pressure, this.state.currentSpeed) : 0;

    const newTemps = new Array(gridNodes).fill(0);
    for (let i = 0; i < gridNodes; i++) {
      const nodeVolume = Math.PI * Math.pow((i + 1) * dr, 2) - Math.PI * Math.pow(i * dr, 2);
      const nodeMass = rho * nodeVolume * discThickness;

      const dQConduction = this.computeConductionHeatFlow(this.state.temperatures, i);
      const dQCooling = this.computeCoolingHeatFlow(this.state.temperatures, i, this.state.currentSpeed);
      const dQHeat = this.computeHeatSourceDistribution(heatPower, i);

      const totalDQ = dQConduction + dQCooling + dQHeat;
      const dT = totalDQ / (nodeMass * discSpecificHeat) * dt;
      newTemps[i] = this.state.temperatures[i] + dT;
    }

    newTemps[0] = newTemps[1];
    newTemps[gridNodes - 1] = newTemps[gridNodes - 2];

    this.state.temperatures = newTemps;
    this.state.avgTemp = this.state.temperatures.reduce((a, b) => a + b, 0) / gridNodes;
    this.state.maxTemp = Math.max(...this.state.temperatures);

    const torque = this.computeBrakeTorque(mu, pressure);
    this.state.brakeTorque = torque;

    if (isBraking) {
      const decel = this.computeDeceleration(torque);
      this.state.currentSpeed = Math.max(0, this.state.currentSpeed - decel * dt);
    }

    this.state.time += dt;

    if (isBraking && this.state.currentSpeed > 0.5) {
      const wearRate = 1e-9 * pressure * this.state.currentSpeed;
      this.coatingState.wearDepth += wearRate * dt;
      this.coatingState.degradationFactor = Math.max(0.3, 1 - this.coatingState.wearDepth * 500);
    }

    return { ...this.state, coating: { ...this.coatingState } };
  }

  reset() {
    this.state = {
      temperatures: new Array(this.config.gridNodes).fill(this.config.tAmbient),
      currentSpeed: 0,
      pressure: 0,
      time: 0,
      frictionCoeff: this.config.baseFrictionCoeff,
      brakeTorque: 0,
      avgTemp: this.config.tAmbient,
      maxTemp: this.config.tAmbient,
      contactMaxTemp: this.config.tAmbient,
    };
    this.coatingState = {
      wearDepth: 0,
      degradationFactor: 1.0,
    };
  }

  getState() {
    return { ...this.state, coating: { ...this.coatingState } };
  }

  setTemperatures(temps) {
    this.state.temperatures = [...temps];
    this.state.avgTemp = this.state.temperatures.reduce((a, b) => a + b, 0) / this.config.gridNodes;
    this.state.maxTemp = Math.max(...this.state.temperatures);
  }

  static getCoatingPresets() {
    return {
      NONE: {
        name: '无涂层（铸铁）',
        coatingEmissivity: 0.28,
        coatingFrictionCoeff: 0.0,
        coatingThickness: 0.0,
        coatingThermalResistance: 0.0,
      },
      BLACK_PAINT: {
        name: '黑色高温漆',
        coatingEmissivity: 0.9,
        coatingFrictionCoeff: 0.02,
        coatingThickness: 0.00005,
        coatingThermalResistance: 0.001,
      },
      CERAMIC: {
        name: '陶瓷涂层',
        coatingEmissivity: 0.85,
        coatingFrictionCoeff: 0.05,
        coatingThickness: 0.0002,
        coatingThermalResistance: 0.005,
      },
      CARBON: {
        name: '碳纤维增强碳',
        coatingEmissivity: 0.8,
        coatingFrictionCoeff: 0.1,
        coatingThickness: 0.001,
        coatingThermalResistance: 0.002,
      },
    };
  }

  static getWarningThresholds() {
    return {
      NORMAL: { maxTemp: 200, fadeLevel: 0.2, label: '正常', color: '#2ecc71', level: 0 },
      CAUTION: { maxTemp: 350, fadeLevel: 0.4, label: '注意', color: '#f39c12', level: 1 },
      WARNING: { maxTemp: 500, fadeLevel: 0.6, label: '警告', color: '#e67e22', level: 2 },
      DANGER: { maxTemp: 650, fadeLevel: 0.8, label: '危险', color: '#e74c3c', level: 3 },
      CRITICAL: { maxTemp: Infinity, fadeLevel: 1.0, label: '危急', color: '#c0392b', level: 4 },
    };
  }

  getWarningLevel() {
    const thresholds = BrakeThermalModel.getWarningThresholds();
    const fadeRatio = Math.max(0, (this.config.baseFrictionCoeff - this.state.frictionCoeff) / this.config.baseFrictionCoeff);

    const tempKey = Object.keys(thresholds).find(key =>
      this.state.maxTemp <= thresholds[key].maxTemp
    ) || 'CRITICAL';

    const fadeKey = Object.keys(thresholds).find(key =>
      fadeRatio <= thresholds[key].fadeLevel
    ) || 'CRITICAL';

    const tempLevel = thresholds[tempKey].level;
    const fadeLevel = thresholds[fadeKey].level;
    const finalLevel = Math.max(tempLevel, fadeLevel);

    const levelKey = Object.keys(thresholds).find(key =>
      thresholds[key].level === finalLevel
    ) || 'CRITICAL';

    return {
      ...thresholds[levelKey],
      fadeRatio: fadeRatio,
      tempExceed: this.state.maxTemp,
    };
  }

  assessBrakeLife() {
    const config = this.config;
    const coating = this.coatingState;

    const tempPenalty = Math.max(0, (this.state.maxTemp - 200) / 500);
    const wearPenalty = config.coatingThickness > 0
      ? Math.min(1, coating.wearDepth / config.coatingThickness)
      : 0;
    const degradationPenalty = 1 - coating.degradationFactor;

    const lifeScore = Math.max(0, 1 - (tempPenalty * 0.3 + wearPenalty * 0.5 + degradationPenalty * 0.2));

    const remainingCycles = Math.max(0, Math.floor(lifeScore * 50000));

    const riskFactors = [];
    if (this.state.maxTemp > 400) riskFactors.push('高温热应力');
    if (this.state.maxTemp > 600) riskFactors.push('材料微观结构变化');
    if (wearPenalty > 0.5) riskFactors.push('涂层严重磨损');
    if (degradationPenalty > 0.3) riskFactors.push('涂层性能退化');
    if (this.state.frictionCoeff < 0.15) riskFactors.push('制动力不足');

    return {
      lifeScore: lifeScore,
      lifePercent: (lifeScore * 100).toFixed(1),
      remainingCycles: remainingCycles,
      overallHealth: lifeScore > 0.8 ? '优秀' : lifeScore > 0.6 ? '良好' : lifeScore > 0.4 ? '一般' : lifeScore > 0.2 ? '较差' : '危险',
      tempPenalty: (tempPenalty * 100).toFixed(1),
      wearPenalty: (wearPenalty * 100).toFixed(1),
      degradationPenalty: (degradationPenalty * 100).toFixed(1),
      riskFactors: riskFactors,
    };
  }

  getTemperatureGradient() {
    const temps = this.state.temperatures;
    const gradients = [];
    for (let i = 0; i < temps.length - 1; i++) {
      gradients.push(Math.abs(temps[i + 1] - temps[i]));
    }
    const maxGrad = Math.max(...gradients, 0);
    const avgGrad = gradients.reduce((a, b) => a + b, 0) / gradients.length;
    return { max: maxGrad, avg: avgGrad, gradients };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = BrakeThermalModel;
}
