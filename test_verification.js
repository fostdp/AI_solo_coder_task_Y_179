const assert = require('assert');
const http = require('http');

const GRID_NODES = 20;
const T_AMBIENT = 25;
const DT = 0.02;

const TEST_PARAMS = {
  disc_radius: 0.15,
  disc_thickness: 0.02,
  disc_mass: 5.0,
  disc_specific_heat: 500,
  disc_thermal_conductivity: 50,
  pad_area: 0.006,
  mu0: 0.4,
  thermal_fade_coeff: 0.003,
};

const results = {
  passed: 0,
  failed: 0,
  tests: [],
  failures: [],
};

function logTest(name, passed, message = '') {
  results.tests.push({ name, passed, message });
  if (passed) {
    results.passed++;
    console.log(`  ✅ ${name}`);
  } else {
    results.failed++;
    results.failures.push({ name, message });
    console.log(`  ❌ ${name}`);
    if (message) console.log(`     ${message}`);
  }
}

function computeFrictionCoeff(temperatures, params) {
  const padStartIdx = Math.floor(GRID_NODES * 0.4);
  const padEndIdx = Math.ceil(GRID_NODES * 0.85);
  let contactMaxTemp = 0;
  for (let i = padStartIdx; i <= padEndIdx && i < GRID_NODES; i++) {
    if (temperatures[i] > contactMaxTemp) contactMaxTemp = temperatures[i];
  }
  const fadeDeltaT = Math.max(0, contactMaxTemp - T_AMBIENT);
  const mu = params.mu0 * Math.exp(-params.thermal_fade_coeff * fadeDeltaT);
  return Math.max(0.08, mu);
}

function simulateBraking(initialTemps, pressure, speed, durationSeconds, params) {
  const r = params.disc_radius;
  const dr = r / GRID_NODES;
  const A = params.pad_area;
  const cp = params.disc_specific_heat;
  const k = params.disc_thermal_conductivity;
  const mass = params.disc_mass;
  const thickness = params.disc_thickness;
  const rho = mass / (Math.PI * r * r * thickness);
  const P_pa = pressure * 1e6;

  let temperatures = [...initialTemps];
  let currentSpeed = speed;
  let maxTemp = T_AMBIENT;
  let finalMu = params.mu0;
  let finalTorque = 0;

  const steps = Math.floor(durationSeconds / DT);

  for (let step = 0; step < steps; step++) {
    const padStartIdx = Math.floor(GRID_NODES * 0.4);
    const padEndIdx = Math.ceil(GRID_NODES * 0.85);
    let contactMaxTemp = 0;
    for (let i = padStartIdx; i <= padEndIdx && i < GRID_NODES; i++) {
      if (temperatures[i] > contactMaxTemp) contactMaxTemp = temperatures[i];
    }
    const fadeDeltaT = Math.max(0, contactMaxTemp - T_AMBIENT);
    const mu = Math.max(0.08, params.mu0 * Math.exp(-params.thermal_fade_coeff * fadeDeltaT));
    finalMu = mu;

    const heatPower = mu * P_pa * currentSpeed * A;
    const newTemps = new Array(GRID_NODES).fill(0);

    for (let i = 0; i < GRID_NODES; i++) {
      const ri = (i + 0.5) * dr;
      const nodeVolume = Math.PI * ((i + 1) * dr) ** 2 - Math.PI * (i * dr) ** 2;
      const nodeMass = rho * nodeVolume * thickness;
      const nodeArea = 2 * Math.PI * ri * thickness;

      let dQ_conduction = 0;
      if (i < GRID_NODES - 1) {
        const rOuter = (i + 1) * dr;
        const areaOuter = 2 * Math.PI * rOuter * thickness;
        dQ_conduction += k * areaOuter * (temperatures[i + 1] - temperatures[i]) / dr;
      }
      if (i > 0) {
        const rInner = i * dr;
        const areaInner = 2 * Math.PI * rInner * thickness;
        dQ_conduction += k * areaInner * (temperatures[i - 1] - temperatures[i]) / dr;
      }

      const SIGMA = 5.67e-8;
      const EMISSIVITY = 0.8;
      const h_natural = 8;
      const h_forced = currentSpeed > 0.5 ? 12 * Math.sqrt(currentSpeed / 10) : 0;
      const h_conv = h_natural + h_forced;
      const T_surface = temperatures[i] + 273.15;
      const T_amb_K = T_AMBIENT + 273.15;
      const dQ_radiation = -SIGMA * EMISSIVITY * nodeArea * (T_surface ** 4 - T_amb_K ** 4);
      const dQ_conv = -h_conv * nodeArea * (temperatures[i] - T_AMBIENT);
      const dQ_cooling = dQ_conv + dQ_radiation;

      let dQ_heat = 0;
      if (i >= GRID_NODES * 0.4 && i <= GRID_NODES * 0.85) {
        const padFraction = (GRID_NODES * 0.45) / GRID_NODES;
        dQ_heat = heatPower * padFraction * (dr / (r * 0.45));
      }

      const totalDQ = dQ_conduction + dQ_cooling + dQ_heat;
      const dT = totalDQ / (nodeMass * cp) * DT;
      newTemps[i] = temperatures[i] + dT;
    }

    newTemps[0] = newTemps[1];
    newTemps[GRID_NODES - 1] = newTemps[GRID_NODES - 2];
    temperatures = newTemps;

    maxTemp = Math.max(...temperatures);

    const rEff = r * 0.7;
    const normalForce = P_pa * A;
    finalTorque = mu * normalForce * rEff;

    const wheelRadius = 0.3;
    const vehicleMass = 1200;
    const deceleration = finalTorque / (wheelRadius * vehicleMass);
    currentSpeed = Math.max(0, currentSpeed - deceleration * DT);

    if (currentSpeed <= 0.01) break;
  }

  return {
    temperatures,
    maxTemp,
    finalMu,
    finalTorque,
    finalSpeed: currentSpeed,
  };
}

console.log('\n' + '='.repeat(70));
console.log('🔬 汽车制动器热衰退模拟 - 自动化测试验证');
console.log('='.repeat(70));

console.log('\n📋 TEST SUITE 1: 摩擦系数热衰退验证 (200℃ → 600℃)');
console.log('-'.repeat(70));

const tempPoints = [200, 300, 400, 500, 600];
const muValues = [];

tempPoints.forEach(temp => {
  const temps = new Array(GRID_NODES).fill(temp);
  const mu = computeFrictionCoeff(temps, TEST_PARAMS);
  muValues.push({ temp, mu });
});

logTest(
  'TC1.1 - 200℃时摩擦系数应小于初始值0.4',
  muValues[0].mu < 0.4,
  `实际值: ${muValues[0].mu.toFixed(4)}, 期望值: < 0.4`
);

logTest(
  'TC1.2 - 300℃时摩擦系数应小于200℃时的值',
  muValues[1].mu < muValues[0].mu,
  `300℃: ${muValues[1].mu.toFixed(4)}, 200℃: ${muValues[0].mu.toFixed(4)}`
);

logTest(
  'TC1.3 - 400℃时摩擦系数应小于300℃时的值',
  muValues[2].mu < muValues[1].mu,
  `400℃: ${muValues[2].mu.toFixed(4)}, 300℃: ${muValues[1].mu.toFixed(4)}`
);

logTest(
  'TC1.4 - 500℃时摩擦系数应小于400℃时的值',
  muValues[3].mu < muValues[2].mu,
  `500℃: ${muValues[3].mu.toFixed(4)}, 400℃: ${muValues[2].mu.toFixed(4)}`
);

logTest(
  'TC1.5 - 600℃时摩擦系数应小于500℃时的值',
  muValues[4].mu < muValues[3].mu,
  `600℃: ${muValues[4].mu.toFixed(4)}, 500℃: ${muValues[3].mu.toFixed(4)}`
);

logTest(
  'TC1.6 - 600℃时摩擦系数衰减率应 > 50%',
  (0.4 - muValues[4].mu) / 0.4 > 0.5,
  `衰减率: ${((0.4 - muValues[4].mu) / 0.4 * 100).toFixed(1)}%, 期望值: > 50%`
);

logTest(
  'TC1.7 - 摩擦系数不应低于下限0.08',
  muValues[4].mu >= 0.08,
  `实际值: ${muValues[4].mu.toFixed(4)}, 期望值: >= 0.08`
);

console.log('\n  📊 温度-摩擦系数对照表:');
muValues.forEach(({ temp, mu }) => {
  const decay = ((0.4 - mu) / 0.4 * 100).toFixed(1);
  console.log(`     ${temp}℃ → μ=${mu.toFixed(4)} (衰减${decay}%)`);
});

console.log('\n📋 TEST SUITE 2: 连续10次制动热积累验证');
console.log('-'.repeat(70));

let currentTemps = new Array(GRID_NODES).fill(T_AMBIENT);
const brakeResults = [];

for (let i = 1; i <= 10; i++) {
  const result = simulateBraking(currentTemps, 5.0, 30, 4, TEST_PARAMS);
  brakeResults.push({
    cycle: i,
    maxTemp: result.maxTemp,
    finalMu: result.finalMu,
    finalTorque: result.finalTorque,
  });
  currentTemps = result.temperatures;

  for (let coolStep = 0; coolStep < 200; coolStep++) {
    const newTemps = [...currentTemps];
    const r = TEST_PARAMS.disc_radius;
    const dr = r / GRID_NODES;
    const thickness = TEST_PARAMS.disc_thickness;
    for (let j = 0; j < GRID_NODES; j++) {
      const rj = (j + 0.5) * dr;
      const nodeArea = 2 * Math.PI * rj * thickness;
      const SIGMA = 5.67e-8;
      const EMISSIVITY = 0.8;
      const h_natural = 8;
      const T_surface = currentTemps[j] + 273.15;
      const T_amb_K = T_AMBIENT + 273.15;
      const dQ_radiation = -SIGMA * EMISSIVITY * nodeArea * (T_surface ** 4 - T_amb_K ** 4);
      const dQ_conv = -h_natural * nodeArea * (currentTemps[j] - T_AMBIENT);
      const nodeVolume = Math.PI * ((j + 1) * dr) ** 2 - Math.PI * (j * dr) ** 2;
      const rho = TEST_PARAMS.disc_mass / (Math.PI * r * r * thickness);
      const nodeMass = rho * nodeVolume * thickness;
      const dT = (dQ_conv + dQ_radiation) / (nodeMass * TEST_PARAMS.disc_specific_heat) * DT;
      newTemps[j] = currentTemps[j] + dT;
    }
    newTemps[0] = newTemps[1];
    newTemps[GRID_NODES - 1] = newTemps[GRID_NODES - 2];
    currentTemps = newTemps;
  }
}

console.log('\n  📊 连续制动最高温度记录:');
brakeResults.forEach(r => {
  console.log(`     第${r.cycle}次: T_max=${r.maxTemp.toFixed(1)}℃, μ=${r.finalMu.toFixed(3)}, 转矩=${r.finalTorque.toFixed(0)}N·m`);
});

logTest(
  'TC2.1 - 第10次制动最高温度应高于第1次',
  brakeResults[9].maxTemp > brakeResults[0].maxTemp,
  `第10次: ${brakeResults[9].maxTemp.toFixed(1)}℃, 第1次: ${brakeResults[0].maxTemp.toFixed(1)}℃`
);

let increasingCount = 0;
for (let i = 1; i < brakeResults.length; i++) {
  if (brakeResults[i].maxTemp > brakeResults[i - 1].maxTemp) {
    increasingCount++;
  }
}

logTest(
  'TC2.2 - 至少7次制动循环温度递增',
  increasingCount >= 7,
  `实际递增次数: ${increasingCount}, 期望值: >= 7`
);

logTest(
  'TC2.3 - 第10次制动温度应比第1次高 > 50℃',
  brakeResults[9].maxTemp - brakeResults[0].maxTemp > 50,
  `温度差: ${(brakeResults[9].maxTemp - brakeResults[0].maxTemp).toFixed(1)}℃, 期望值: > 50℃`
);

logTest(
  'TC2.4 - 第10次制动摩擦系数应低于第1次',
  brakeResults[9].finalMu < brakeResults[0].finalMu,
  `第10次: ${brakeResults[9].finalMu.toFixed(4)}, 第1次: ${brakeResults[0].finalMu.toFixed(4)}`
);

logTest(
  'TC2.5 - 第10次制动力矩应低于第1次 (热衰退)',
  brakeResults[9].finalTorque < brakeResults[0].finalTorque,
  `第10次: ${brakeResults[9].finalTorque.toFixed(0)}N·m, 第1次: ${brakeResults[0].finalTorque.toFixed(0)}N·m`
);

console.log('\n📋 TEST SUITE 3: 后端API数据完整性验证');
console.log('-'.repeat(70));

async function testBackendAPI() {
  return new Promise((resolve) => {
    const options = {
      hostname: 'localhost',
      port: 3000,
      path: '/api/params',
      method: 'GET',
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        try {
          const params = JSON.parse(data);
          logTest(
            'TC3.1 - API /api/params 应返回数组',
            Array.isArray(params),
            `返回类型: ${typeof params}`
          );

          if (params.length > 0) {
            const p = params[0];
            logTest(
              'TC3.2 - 参数集应包含 thermal_fade_coeff 字段',
              p.hasOwnProperty('thermal_fade_coeff'),
              '字段缺失: thermal_fade_coeff'
            );

            logTest(
              'TC3.3 - 热衰退系数默认值应为 0.003',
              p.thermal_fade_coeff === 0.003,
              `实际值: ${p.thermal_fade_coeff}, 期望值: 0.003`
            );

            if (p.id) {
              const snapOptions = {
                hostname: 'localhost',
                port: 3000,
                path: `/api/snapshots/${p.id}`,
                method: 'GET',
              };

              const snapReq = http.request(snapOptions, (snapRes) => {
                let snapData = '';
                snapRes.on('data', (chunk) => snapData += chunk);
                snapRes.on('end', () => {
                  try {
                    const snapshots = JSON.parse(snapData);
                    logTest(
                      'TC3.4 - API /api/snapshots 应返回数组',
                      Array.isArray(snapshots),
                      `返回类型: ${typeof snapshots}`
                    );

                    if (snapshots.length > 0) {
                      const s = snapshots[0];
                      logTest(
                        'TC3.5 - 快照应包含 friction_coeff 字段',
                        s.hasOwnProperty('friction_coeff'),
                        '字段缺失: friction_coeff'
                      );

                      logTest(
                        'TC3.6 - 快照应包含 brake_torque 字段',
                        s.hasOwnProperty('brake_torque'),
                        '字段缺失: brake_torque'
                      );

                      logTest(
                        'TC3.7 - 快照应包含 temperature_field 字段 (JSON字符串)',
                        s.hasOwnProperty('temperature_field'),
                        '字段缺失: temperature_field'
                      );

                      logTest(
                        'TC3.8 - friction_coeff 应为数值类型',
                        typeof s.friction_coeff === 'number',
                        `实际类型: ${typeof s.friction_coeff}`
                      );

                      logTest(
                        'TC3.9 - brake_torque 应为数值类型',
                        typeof s.brake_torque === 'number',
                        `实际类型: ${typeof s.brake_torque}`
                      );

                      console.log('\n  📊 快照数据结构验证:');
                      console.log(`     friction_coeff = ${s.friction_coeff}`);
                      console.log(`     brake_torque = ${s.brake_torque}`);
                      console.log(`     temperature_field 长度 = ${JSON.parse(s.temperature_field).length} 节点`);
                    } else {
                      console.log('  ⚠️  暂无快照数据，跳过 TC3.5-3.9');
                    }
                    resolve();
                  } catch (e) {
                    logTest('TC3.4 - API /api/snapshots 应返回数组', false, `解析错误: ${e.message}`);
                    resolve();
                  }
                });
              });

              snapReq.on('error', (e) => {
                logTest('TC3.4 - API /api/snapshots 应返回数组', false, `请求错误: ${e.message}`);
                resolve();
              });

              snapReq.end();
            } else {
              resolve();
            }
          } else {
            resolve();
          }
        } catch (e) {
          logTest('TC3.1 - API /api/params 应返回数组', false, `解析错误: ${e.message}`);
          resolve();
        }
      });
    });

    req.on('error', (e) => {
      logTest('TC3.1 - API /api/params 应返回数组', false, `连接失败: ${e.message}`);
      console.log('  ⚠️  后端服务未运行，跳过 API 测试');
      resolve();
    });

    req.end();
  });
}

testBackendAPI().then(() => {
  setTimeout(() => {
    console.log('\n' + '='.repeat(70));
    console.log('📝 测试总结报告');
    console.log('='.repeat(70));
    console.log(`  总测试数: ${results.passed + results.failed}`);
    console.log(`  ✅ 通过: ${results.passed}`);
    console.log(`  ❌ 失败: ${results.failed}`);
    console.log(`  📊 通过率: ${((results.passed / (results.passed + results.failed)) * 100).toFixed(1)}%`);

    if (results.failures.length > 0) {
      console.log('\n' + '='.repeat(70));
      console.log('❌ 失败用例明细');
      console.log('='.repeat(70));
      results.failures.forEach((f, i) => {
        console.log(`\n  ${i + 1}. ${f.name}`);
        console.log(`     原因: ${f.message}`);
      });
    }

    console.log('\n' + '='.repeat(70));

    if (results.failed === 0) {
      console.log('🎉 所有测试通过！模型验证合格。');
    } else {
      console.log('⚠️  部分测试失败，请检查上述明细。');
    }

    console.log('='.repeat(70) + '\n');
  }, 500);
});
