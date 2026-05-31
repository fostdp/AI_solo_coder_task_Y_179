const express = require('express');
const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'brake.db');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let db;

async function initDB() {
  const SQL = await initSqlJs();

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS brake_params_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      disc_radius REAL NOT NULL DEFAULT 0.15,
      disc_thickness REAL NOT NULL DEFAULT 0.02,
      disc_mass REAL NOT NULL DEFAULT 5.0,
      disc_specific_heat REAL NOT NULL DEFAULT 500,
      disc_thermal_conductivity REAL NOT NULL DEFAULT 50,
      pad_area REAL NOT NULL DEFAULT 0.006,
      base_friction_coeff REAL NOT NULL DEFAULT 0.4,
      thermal_fade_coeff REAL NOT NULL DEFAULT 0.003,
      coating_emissivity REAL NOT NULL DEFAULT 0.8,
      coating_friction_coeff REAL NOT NULL DEFAULT 0.0,
      coating_thickness REAL NOT NULL DEFAULT 0.0,
      coating_thermal_resistance REAL NOT NULL DEFAULT 0.0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const oldParams = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='brake_params'");
  if (oldParams.length > 0 && oldParams[0].values.length > 0) {
    const hasOldCols = db.exec("PRAGMA table_info(brake_params)");
    if (hasOldCols.length > 0) {
      const cols = hasOldCols[0].values.map(c => c[1]);
      if (cols.includes('mu0') && !cols.includes('coating_emissivity')) {
        try {
          db.run(`
            INSERT INTO brake_params_new (
              name, disc_radius, disc_thickness, disc_mass, disc_specific_heat,
              disc_thermal_conductivity, pad_area, base_friction_coeff, thermal_fade_coeff
            )
            SELECT name, disc_radius, disc_thickness, disc_mass, disc_specific_heat,
                   disc_thermal_conductivity, pad_area, mu0, thermal_fade_coeff
            FROM brake_params
          `);
        } catch (e) {
          console.log('迁移旧数据时跳过（可能已迁移）');
        }
      }
    }
  }

  db.run(`DROP TABLE IF EXISTS brake_params`);
  db.run(`ALTER TABLE brake_params_new RENAME TO brake_params`);

  db.run(`
    CREATE TABLE IF NOT EXISTS temperature_snapshots_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      params_id INTEGER NOT NULL,
      timestamp REAL NOT NULL,
      pressure REAL NOT NULL,
      initial_speed REAL NOT NULL,
      current_speed REAL NOT NULL,
      avg_temperature REAL NOT NULL,
      max_temperature REAL NOT NULL,
      contact_max_temperature REAL NOT NULL DEFAULT 0,
      brake_torque REAL NOT NULL,
      friction_coeff REAL NOT NULL,
      coating_wear REAL NOT NULL DEFAULT 0,
      coating_degradation REAL NOT NULL DEFAULT 1.0,
      temperature_field TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const oldSnaps = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='temperature_snapshots'");
  if (oldSnaps.length > 0 && oldSnaps[0].values.length > 0) {
    const hasOldSnapCols = db.exec("PRAGMA table_info(temperature_snapshots)");
    if (hasOldSnapCols.length > 0) {
      const cols = hasOldSnapCols[0].values.map(c => c[1]);
      if (!cols.includes('coating_wear')) {
        try {
          db.run(`
            INSERT INTO temperature_snapshots_new (
              params_id, timestamp, pressure, initial_speed, current_speed,
              avg_temperature, max_temperature, brake_torque, friction_coeff,
              temperature_field
            )
            SELECT params_id, timestamp, pressure, initial_speed, current_speed,
                   avg_temperature, max_temperature, brake_torque, friction_coeff,
                   temperature_field
            FROM temperature_snapshots
          `);
        } catch (e) {
          console.log('迁移快照数据时跳过（可能已迁移）');
        }
      }
    }
  }

  db.run(`DROP TABLE IF EXISTS temperature_snapshots`);
  db.run(`ALTER TABLE temperature_snapshots_new RENAME TO temperature_snapshots`);

  function queryToObjects(sql, params = []) {
    const results = db.exec(sql, params);
    if (results.length === 0) return [];
    const cols = results[0].columns;
    const rows = results[0].values;
    return rows.map(row => {
      const obj = {};
      cols.forEach((col, i) => obj[col] = row[i]);
      return obj;
    });
  }

  function saveDB() {
    const data = db.export();
    fs.writeFileSync(DB_PATH, Buffer.from(data));
  }

  function createDefaultParams() {
    const count = queryToObjects('SELECT COUNT(*) as cnt FROM brake_params');
    if (count[0].cnt === 0) {
      db.run(
        `INSERT INTO brake_params (
          name, disc_radius, disc_thickness, disc_mass, disc_specific_heat,
          disc_thermal_conductivity, pad_area, base_friction_coeff, thermal_fade_coeff,
          coating_emissivity, coating_friction_coeff, coating_thickness, coating_thermal_resistance
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['默认铸铁制动盘（无涂层）', 0.15, 0.02, 5.0, 500, 50, 0.006, 0.4, 0.003, 0.28, 0.0, 0.0, 0.0]
      );
      db.run(
        `INSERT INTO brake_params (
          name, disc_radius, disc_thickness, disc_mass, disc_specific_heat,
          disc_thermal_conductivity, pad_area, base_friction_coeff, thermal_fade_coeff,
          coating_emissivity, coating_friction_coeff, coating_thickness, coating_thermal_resistance
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['黑色高温漆涂层', 0.15, 0.02, 5.0, 500, 50, 0.006, 0.4, 0.003, 0.9, 0.02, 0.00005, 0.001]
      );
      db.run(
        `INSERT INTO brake_params (
          name, disc_radius, disc_thickness, disc_mass, disc_specific_heat,
          disc_thermal_conductivity, pad_area, base_friction_coeff, thermal_fade_coeff,
          coating_emissivity, coating_friction_coeff, coating_thickness, coating_thermal_resistance
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['陶瓷涂层制动盘', 0.15, 0.02, 5.0, 500, 50, 0.006, 0.4, 0.003, 0.85, 0.05, 0.0002, 0.005]
      );
      saveDB();
    }
  }
  createDefaultParams();

  app.get('/api/params', (req, res) => {
    const params = queryToObjects('SELECT * FROM brake_params ORDER BY created_at DESC');
    res.json(params);
  });

  app.post('/api/params', (req, res) => {
    const { name, disc_radius, disc_thickness, disc_mass, disc_specific_heat,
      disc_thermal_conductivity, pad_area, base_friction_coeff, thermal_fade_coeff,
      coating_emissivity, coating_friction_coeff, coating_thickness, coating_thermal_resistance } = req.body;
    db.run(
      `INSERT INTO brake_params (
        name, disc_radius, disc_thickness, disc_mass, disc_specific_heat,
        disc_thermal_conductivity, pad_area, base_friction_coeff, thermal_fade_coeff,
        coating_emissivity, coating_friction_coeff, coating_thickness, coating_thermal_resistance
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [name, disc_radius, disc_thickness, disc_mass, disc_specific_heat,
        disc_thermal_conductivity, pad_area, base_friction_coeff, thermal_fade_coeff,
        coating_emissivity || 0.8, coating_friction_coeff || 0.0, coating_thickness || 0.0, coating_thermal_resistance || 0.0]
    );
    saveDB();
    const row = queryToObjects('SELECT last_insert_rowid() as id');
    res.json({ id: row[0].id });
  });

  app.get('/api/snapshots/:paramsId', (req, res) => {
    const paramsId = req.params.paramsId;
    const snapshots = queryToObjects(
      'SELECT * FROM temperature_snapshots WHERE params_id = ? ORDER BY timestamp ASC',
      [paramsId]
    );
    res.json(snapshots);
  });

  app.post('/api/snapshots', (req, res) => {
    const { params_id, timestamp, pressure, initial_speed, current_speed,
      avg_temperature, max_temperature, contact_max_temperature, brake_torque,
      friction_coeff, coating_wear, coating_degradation, temperature_field } = req.body;
    db.run(
      `INSERT INTO temperature_snapshots (
        params_id, timestamp, pressure, initial_speed, current_speed,
        avg_temperature, max_temperature, contact_max_temperature, brake_torque,
        friction_coeff, coating_wear, coating_degradation, temperature_field
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [params_id, timestamp, pressure, initial_speed, current_speed,
        avg_temperature, max_temperature, contact_max_temperature || max_temperature, brake_torque,
        friction_coeff, coating_wear || 0, coating_degradation || 1.0, JSON.stringify(temperature_field)]
    );
    saveDB();
    const row = queryToObjects('SELECT last_insert_rowid() as id');
    res.json({ id: row[0].id });
  });

  app.delete('/api/snapshots/:paramsId', (req, res) => {
    const paramsId = req.params.paramsId;
    db.run('DELETE FROM temperature_snapshots WHERE params_id = ?', [paramsId]);
    saveDB();
    res.json({ success: true });
  });

  app.delete('/api/params/:id', (req, res) => {
    const id = req.params.id;
    db.run('DELETE FROM temperature_snapshots WHERE params_id = ?', [id]);
    db.run('DELETE FROM brake_params WHERE id = ?', [id]);
    saveDB();
    res.json({ success: true });
  });

  app.get('/api/warning/:paramsId', (req, res) => {
    const paramsId = req.params.paramsId;
    const snapshots = queryToObjects(
      'SELECT * FROM temperature_snapshots WHERE params_id = ? ORDER BY timestamp DESC LIMIT 1',
      [paramsId]
    );

    const thresholds = {
      NORMAL: { maxTemp: 200, fadeLevel: 0.2, label: '正常', color: '#2ecc71', level: 0 },
      CAUTION: { maxTemp: 350, fadeLevel: 0.4, label: '注意', color: '#f39c12', level: 1 },
      WARNING: { maxTemp: 500, fadeLevel: 0.6, label: '警告', color: '#e67e22', level: 2 },
      DANGER: { maxTemp: 650, fadeLevel: 0.8, label: '危险', color: '#e74c3c', level: 3 },
      CRITICAL: { maxTemp: Infinity, fadeLevel: 1.0, label: '危急', color: '#c0392b', level: 4 },
    };

    if (snapshots.length === 0) {
      return res.json({ ...thresholds.NORMAL, warning: false, message: '暂无数据' });
    }

    const s = snapshots[0];
    const params = queryToObjects('SELECT * FROM brake_params WHERE id = ?', [paramsId]);
    const baseMu = params[0]?.base_friction_coeff || 0.4;
    const fadeRatio = Math.max(0, (baseMu - s.friction_coeff) / baseMu);

    const tempKey = Object.keys(thresholds).find(key => s.max_temperature <= thresholds[key].maxTemp) || 'CRITICAL';
    const fadeKey = Object.keys(thresholds).find(key => fadeRatio <= thresholds[key].fadeLevel) || 'CRITICAL';
    const finalLevel = Math.max(thresholds[tempKey].level, thresholds[fadeKey].level);
    const levelKey = Object.keys(thresholds).find(key => thresholds[key].level === finalLevel) || 'CRITICAL';

    const warnings = [];
    if (s.max_temperature > 400) warnings.push({ type: 'heat', message: `温度过高: ${s.max_temperature.toFixed(0)}℃`, severity: s.max_temperature > 600 ? 'high' : 'medium' });
    if (fadeRatio > 0.5) warnings.push({ type: 'fade', message: `摩擦系数衰减: ${(fadeRatio * 100).toFixed(0)}%`, severity: fadeRatio > 0.7 ? 'high' : 'medium' });
    if (s.friction_coeff < 0.15) warnings.push({ type: 'safety', message: '制动力严重不足!', severity: 'critical' });
    if (s.coating_wear > 0 && params[0]?.coating_thickness > 0) {
      const wearRatio = s.coating_wear / params[0].coating_thickness;
      if (wearRatio > 0.5) warnings.push({ type: 'coating', message: `涂层磨损: ${(wearRatio * 100).toFixed(0)}%`, severity: wearRatio > 0.8 ? 'high' : 'medium' });
    }

    res.json({
      ...thresholds[levelKey],
      fadeRatio: fadeRatio,
      tempExceed: s.max_temperature,
      warning: finalLevel >= 2,
      warnings: warnings,
    });
  });

  app.get('/api/life-assessment/:paramsId', (req, res) => {
    const paramsId = req.params.paramsId;
    const snapshots = queryToObjects(
      'SELECT * FROM temperature_snapshots WHERE params_id = ? ORDER BY timestamp DESC LIMIT 50',
      [paramsId]
    );

    if (snapshots.length === 0) {
      return res.json({
        lifeScore: 1.0, lifePercent: '100.0', remainingCycles: 50000,
        overallHealth: '优秀', tempPenalty: '0.0', wearPenalty: '0.0',
        degradationPenalty: '0.0', riskFactors: [],
      });
    }

    const s = snapshots[0];
    const params = queryToObjects('SELECT * FROM brake_params WHERE id = ?', [paramsId]);
    const p = params[0] || {};

    const tempPenalty = Math.max(0, (s.max_temperature - 200) / 500);
    const wearPenalty = p.coating_thickness > 0 ? Math.min(1, (s.coating_wear || 0) / p.coating_thickness) : 0;
    const degradationPenalty = 1 - (s.coating_degradation || 1.0);
    const lifeScore = Math.max(0, 1 - (tempPenalty * 0.3 + wearPenalty * 0.5 + degradationPenalty * 0.2));
    const remainingCycles = Math.max(0, Math.floor(lifeScore * 50000));

    const riskFactors = [];
    if (s.max_temperature > 400) riskFactors.push('高温热应力');
    if (s.max_temperature > 600) riskFactors.push('材料微观结构变化');
    if (wearPenalty > 0.5) riskFactors.push('涂层严重磨损');
    if (degradationPenalty > 0.3) riskFactors.push('涂层性能退化');
    if (s.friction_coeff < 0.15) riskFactors.push('制动力不足');

    let avgTemp = 0, avgMu = 0, avgTorque = 0;
    snapshots.forEach(snap => { avgTemp += snap.avg_temperature; avgMu += snap.friction_coeff; avgTorque += snap.brake_torque; });
    avgTemp /= snapshots.length; avgMu /= snapshots.length; avgTorque /= snapshots.length;

    res.json({
      lifeScore: lifeScore,
      lifePercent: (lifeScore * 100).toFixed(1),
      remainingCycles: remainingCycles,
      overallHealth: lifeScore > 0.8 ? '优秀' : lifeScore > 0.6 ? '良好' : lifeScore > 0.4 ? '一般' : lifeScore > 0.2 ? '较差' : '危险',
      tempPenalty: (tempPenalty * 100).toFixed(1),
      wearPenalty: (wearPenalty * 100).toFixed(1),
      degradationPenalty: (degradationPenalty * 100).toFixed(1),
      riskFactors: riskFactors,
      statistics: {
        snapshotCount: snapshots.length,
        avgTemperature: avgTemp.toFixed(1),
        avgFrictionCoeff: avgMu.toFixed(4),
        avgBrakeTorque: avgTorque.toFixed(1),
        maxTemperature: Math.max(...snapshots.map(s => s.max_temperature)).toFixed(1),
        minFrictionCoeff: Math.min(...snapshots.map(s => s.friction_coeff)).toFixed(4),
        timeSpan: (snapshots[snapshots.length - 1].timestamp - snapshots[0].timestamp).toFixed(2),
      },
    });
  });

  app.get('/api/comparison', (req, res) => {
    const paramsIds = (req.query.ids || '').split(',').filter(Boolean);
    if (paramsIds.length < 1) {
      return res.json({ comparison: [], message: '请提供至少1个参数集ID' });
    }

    const results = [];
    for (const id of paramsIds) {
      const params = queryToObjects('SELECT * FROM brake_params WHERE id = ?', [id]);
      if (params.length === 0) continue;
      const p = params[0];

      const snapshots = queryToObjects(
        'SELECT * FROM temperature_snapshots WHERE params_id = ? ORDER BY timestamp ASC',
        [id]
      );

      let avgTemp = 0, maxTemp = 0, avgMu = 0, minMu = 1, avgTorque = 0, totalHeat = 0;
      snapshots.forEach(s => {
        avgTemp += s.avg_temperature;
        maxTemp = Math.max(maxTemp, s.max_temperature);
        avgMu += s.friction_coeff;
        minMu = Math.min(minMu, s.friction_coeff);
        avgTorque += s.brake_torque;
      });

      const count = snapshots.length || 1;
      avgTemp /= count; avgMu /= count; avgTorque /= count;

      const fadeAmount = p.base_friction_coeff - minMu;
      const fadePercent = (fadeAmount / p.base_friction_coeff) * 100;

      results.push({
        id: p.id,
        name: p.name,
        coating: {
          emissivity: p.coating_emissivity,
          friction: p.coating_friction_coeff,
          thickness: p.coating_thickness,
        },
        metrics: {
          avgTemperature: avgTemp.toFixed(1),
          maxTemperature: maxTemp.toFixed(1),
          avgFrictionCoeff: avgMu.toFixed(4),
          minFrictionCoeff: minMu.toFixed(4),
          avgBrakeTorque: avgTorque.toFixed(1),
          fadePercent: fadePercent.toFixed(1),
          snapshotCount: snapshots.length,
        },
        temperatureSeries: snapshots.map(s => ({ t: s.timestamp, temp: s.avg_temperature, mu: s.friction_coeff, torque: s.brake_torque })),
      });
    }

    res.json({ comparison: results });
  });

  app.get('/api/heatmap/:paramsId', (req, res) => {
    const paramsId = req.params.paramsId;
    const snapshots = queryToObjects(
      'SELECT * FROM temperature_snapshots WHERE params_id = ? ORDER BY timestamp DESC LIMIT 1',
      [paramsId]
    );

    if (snapshots.length === 0) {
      return res.json({ grid: [], maxTemp: 0, minTemp: 0, avgTemp: 0 });
    }

    const s = snapshots[0];
    const field = JSON.parse(s.temperature_field);

    res.json({
      timestamp: s.timestamp,
      grid: field,
      maxTemp: s.max_temperature,
      minTemp: Math.min(...field),
      avgTemp: s.avg_temperature,
      contactMaxTemp: s.contact_max_temperature,
      frictionCoeff: s.friction_coeff,
      brakeTorque: s.brake_torque,
    });
  });

  app.listen(PORT, () => {
    console.log(`制动热衰退模拟器运行在 http://localhost:${PORT}`);
    console.log(`热力耦合框架版本: v2.0 - 支持涂层模型`);
    console.log(`API: /api/warning/:id  /api/life-assessment/:id  /api/comparison?ids=1,2,3  /api/heatmap/:id`);
  });
}

initDB().catch(err => {
  console.error('数据库初始化失败:', err);
  process.exit(1);
});
