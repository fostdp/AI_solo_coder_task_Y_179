const assert = require('assert');
const http = require('http');
const BrakeThermalModel = require('./public/js/thermal_model.js');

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

console.log('\n' + '='.repeat(70));
console.log('🔬 热力耦合框架 v2.0 - 自动化测试验证');
console.log('='.repeat(70));

console.log('\n📋 TEST SUITE 1: BrakeThermalModel 类结构验证');
console.log('-'.repeat(70));

const model = new BrakeThermalModel();

logTest(
  'TC1.1 - model.config 应存在',
  model.config !== undefined,
  'config 属性缺失'
);

logTest(
  'TC1.2 - model.state 应存在',
  model.state !== undefined,
  'state 属性缺失'
);

logTest(
  'TC1.3 - model.coatingState 应存在',
  model.coatingState !== undefined,
  'coatingState 属性缺失'
);

logTest(
  'TC1.4 - step() 方法应存在',
  typeof model.step === 'function',
  'step() 方法缺失'
);

logTest(
  'TC1.5 - computeFrictionCoeff() 方法应存在',
  typeof model.computeFrictionCoeff === 'function',
  'computeFrictionCoeff() 方法缺失'
);

logTest(
  'TC1.6 - getCoatingPresets() 静态方法应存在',
  typeof BrakeThermalModel.getCoatingPresets === 'function',
  'getCoatingPresets() 静态方法缺失'
);

const presets = BrakeThermalModel.getCoatingPresets();
logTest(
  'TC1.7 - 涂层预设应包含 4 种类型',
  Object.keys(presets).length === 4,
  `实际预设数: ${Object.keys(presets).length}`
);

console.log('\n📋 TEST SUITE 2: 摩擦系数热衰退验证 (热力耦合)');
console.log('-'.repeat(70));

const tempPoints = [200, 300, 400, 500, 600];
const muValues = [];

tempPoints.forEach(temp => {
  const m = new BrakeThermalModel({ tAmbient: 25 });
  const temps = new Array(m.config.gridNodes).fill(temp);
  m.setTemperatures(temps);
  const mu = m.computeFrictionCoeff();
  muValues.push({ temp, mu });
});

console.log('\n  📊 温度-摩擦系数对照表:');
muValues.forEach(({ temp, mu }) => {
  const decay = ((0.4 - mu) / 0.4 * 100).toFixed(1);
  console.log(`     ${temp}℃ → μ=${mu.toFixed(4)} (衰减${decay}%)`);
});

logTest(
  'TC2.1 - 200℃时摩擦系数应 < 初始值 0.4',
  muValues[0].mu < 0.4,
  `实际值: ${muValues[0].mu.toFixed(4)}`
);

logTest(
  'TC2.2 - 600℃时衰减率应 > 70%',
  (0.4 - muValues[4].mu) / 0.4 > 0.7,
  `实际衰减率: ${((0.4 - muValues[4].mu) / 0.4 * 100).toFixed(1)}%`
);

console.log('\n📋 TEST SUITE 3: 涂层模型验证');
console.log('-'.repeat(70));

const modelNone = new BrakeThermalModel({
  baseFrictionCoeff: 0.4,
  coatingEmissivity: 0.28,
  coatingFrictionCoeff: 0.0,
  coatingThickness: 0.0,
});
modelNone.setTemperatures(new Array(20).fill(200));
const muNone = modelNone.computeFrictionCoeff();

const modelCoated = new BrakeThermalModel({
  baseFrictionCoeff: 0.4,
  coatingEmissivity: 0.9,
  coatingFrictionCoeff: 0.05,
  coatingThickness: 0.0002,
});
modelCoated.setTemperatures(new Array(20).fill(200));
const muCoated = modelCoated.computeFrictionCoeff();

logTest(
  'TC3.1 - 涂层摩擦增益应使有效摩擦系数提高',
  muCoated > muNone,
  `无涂层 μ=${muNone.toFixed(4)}, 有涂层 μ=${muCoated.toFixed(4)}`
);

console.log(`  无涂层 μ=${muNone.toFixed(4)}, 陶瓷涂层 μ=${muCoated.toFixed(4)}`);
console.log(`  涂层增益: ${((muCoated - muNone) / muNone * 100).toFixed(1)}%`);

console.log('\n📋 TEST SUITE 4: 连续制动热积累验证');
console.log('-'.repeat(70));

const brakeResults = [];
let m = new BrakeThermalModel();

for (let i = 1; i <= 10; i++) {
  for (let step = 0; step < 200; step++) {
    m.step(5.0, 30, true);
  }
  const s = m.getState();
  brakeResults.push({
    cycle: i,
    maxTemp: s.maxTemp,
    finalMu: s.frictionCoeff,
  });
  const finalTemps = [...s.temperatures];
  m = new BrakeThermalModel();
  m.setTemperatures(finalTemps);
}

console.log('\n  📊 连续制动记录:');
brakeResults.forEach(r => {
  console.log(`     第${r.cycle}次: T_max=${r.maxTemp.toFixed(1)}℃, μ=${r.finalMu.toFixed(3)}`);
});

logTest(
  'TC4.1 - 第10次最高温度应 > 第1次',
  brakeResults[9].maxTemp > brakeResults[0].maxTemp,
  `第10次: ${brakeResults[9].maxTemp.toFixed(1)}℃, 第1次: ${brakeResults[0].maxTemp.toFixed(1)}℃`
);

console.log('\n📋 TEST SUITE 5: 后端API涂层参数验证');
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
            'TC5.1 - API /api/params 应返回数组',
            Array.isArray(params),
            `返回类型: ${typeof params}`
          );

          if (params.length > 0) {
            const p = params[0];
            logTest(
              'TC5.2 - 参数应包含 coating_emissivity 字段',
              p.hasOwnProperty('coating_emissivity'),
              '字段缺失: coating_emissivity'
            );

            logTest(
              'TC5.3 - 参数应包含 coating_friction_coeff 字段',
              p.hasOwnProperty('coating_friction_coeff'),
              '字段缺失: coating_friction_coeff'
            );

            logTest(
              'TC5.4 - 参数应包含 coating_thickness 字段',
              p.hasOwnProperty('coating_thickness'),
              '字段缺失: coating_thickness'
            );

            logTest(
              'TC5.5 - 应存在至少 3 个默认参数集',
              params.length >= 3,
              `实际数量: ${params.length}`
            );

            console.log('\n  📊 数据库参数集:');
            params.forEach(p => {
              console.log(`     • ${p.name} | ε=${p.coating_emissivity} | 厚度=${p.coating_thickness}m`);
            });

            if (params[0].id) {
              const snapOptions = {
                hostname: 'localhost',
                port: 3000,
                path: `/api/snapshots/${params[0].id}`,
                method: 'GET',
              };

              const snapReq = http.request(snapOptions, (snapRes) => {
                let snapData = '';
                snapRes.on('data', (chunk) => snapData += chunk);
                snapRes.on('end', () => {
                  try {
                    const snapshots = JSON.parse(snapData);
                    if (snapshots.length > 0) {
                      const s = snapshots[0];
                      logTest(
                        'TC5.6 - 快照应包含 contact_max_temperature 字段',
                        s.hasOwnProperty('contact_max_temperature'),
                        '字段缺失: contact_max_temperature'
                      );

                      logTest(
                        'TC5.7 - 快照应包含 coating_wear 字段',
                        s.hasOwnProperty('coating_wear'),
                        '字段缺失: coating_wear'
                      );

                      logTest(
                        'TC5.8 - 快照应包含 coating_degradation 字段',
                        s.hasOwnProperty('coating_degradation'),
                        '字段缺失: coating_degradation'
                      );

                      console.log('\n  📊 快照字段验证:');
                      console.log(`     • contact_max_temperature = ${s.contact_max_temperature || 'N/A'}`);
                      console.log(`     • coating_wear = ${s.coating_wear || 'N/A'}`);
                      console.log(`     • coating_degradation = ${s.coating_degradation || 'N/A'}`);
                    }
                    resolve();
                  } catch (e) {
                    resolve();
                  }
                });
              });
              snapReq.on('error', () => resolve());
              snapReq.end();
            } else {
              resolve();
            }
          } else {
            resolve();
          }
        } catch (e) {
          logTest('TC5.1 - API /api/params 应返回数组', false, `解析错误: ${e.message}`);
          resolve();
        }
      });
    });

    req.on('error', (e) => {
      logTest('TC5.1 - API /api/params 应返回数组', false, `连接失败: ${e.message}`);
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
    console.log('📦 热力耦合框架架构:');
    console.log('  ├── BrakeThermalModel 类 (模型层)');
    console.log('  │   ├── config: 配置参数');
    console.log('  │   ├── state: 实时状态');
    console.log('  │   ├── coatingState: 涂层磨损/退化');
    console.log('  │   ├── step(): 时间步进核心');
    console.log('  │   ├── computeFrictionCoeff(): 温度-摩擦耦合');
    console.log('  │   ├── computeConductionHeatFlow(): 热传导');
    console.log('  │   ├── computeCoolingHeatFlow(): 对流+辐射');
    console.log('  │   └── computeFrictionHeatPower(): 摩擦生热');
    console.log('  ├── 数据库层 (SQLite)');
    console.log('  │   ├── brake_params: 含涂层4参数');
    console.log('  │   └── temperature_snapshots: 含涂层2状态');
    console.log('  └── 视图层 (Canvas + UI)');

    if (results.failed === 0) {
      console.log('\n🎉 热力耦合框架重构完成！所有测试通过。');
    } else {
      console.log('\n⚠️  部分测试失败，请检查上述明细。');
    }

    console.log('='.repeat(70) + '\n');
  }, 500);
});
