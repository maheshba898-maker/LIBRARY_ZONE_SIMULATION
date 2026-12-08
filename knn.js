/**
 * Tiny ML Engine — Real K-Nearest Neighbors (k=3) Table-Level Localization
 * Mirrors the ~10-line scikit-learn KNeighborsClassifier([T1, T2, T3, T4])
 * while exposing live distance metrics, nearest neighbors, and side-by-side
 * comparisons against Naive Threshold (>65 dB) and Plain max().
 */

class SectionKNNModel {
  constructor(sectionId, tableNumbers, sensorBias = [0, 0, 0, 0]) {
    this.sectionId = sectionId;
    this.tableNumbers = tableNumbers; // e.g. [1, 2, 3, 4]
    this.sensorBias = [...sensorBias]; // Hardware sensitivity drift in dB
    this.k = 3;
    this.samples = [];
    this.train();
  }

  /**
   * Deterministic pseudo-random generator so training clusters are crisp and repeatable
   */
  _seededRandom(seed) {
    let s = seed;
    return () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  /**
   * Generates calibrated 4-sensor training samples [T1, T2, T3, T4]
   * accounting for physical 2x2 table geometry cross-talk + sensor bias.
   * Table layout in a section (2x2 grid):
   *   [0]  [1]
   *   [2]  [3]
   * Distance relationships:
   *   0 <-> 1 (adjacent, high cross-talk)
   *   0 <-> 2 (adjacent, high cross-talk)
   *   0 <-> 3 (diagonal, lower cross-talk)
   */
  train() {
    this.samples = [];
    const rand = this._seededRandom(this.sectionId.charCodeAt(0) * 1337 + 42);
    const jitter = (amp) => (rand() - 0.5) * 2 * amp;

    // Cross-talk attenuation matrix (dB drop from source to each table in 2x2 grid)
    const attenuation = [
      [0, -7.2, -7.8, -17.5], // Source at 0
      [-7.2, 0, -17.5, -7.8], // Source at 1
      [-7.8, -17.5, 0, -7.2], // Source at 2
      [-17.5, -7.8, -7.2, 0], // Source at 3
    ];

    const addSample = (baseVec, label, tables) => {
      const vec = baseVec.map((v, i) =>
        Math.round((Math.max(40, v + this.sensorBias[i])) * 10) / 10
      );
      this.samples.push({ vec, label, tables });
    };

    // 1. Quiet baseline samples
    for (let i = 0; i < 16; i++) {
      const base = 44 + rand() * 8;
      addSample(
        [base + jitter(2), base + jitter(2), base + jitter(2), base + jitter(2)],
        'QUIET',
        []
      );
    }

    // 2. Single table talking samples (0, 1, 2, 3) across volumes 68..82 dB
    // Includes both normal quiet floor AND elevated AC-ON background floor (~66 dB)
    for (let src = 0; src < 4; src++) {
      for (let i = 0; i < 24; i++) {
        const level = 68 + (i / 23) * 14; // 68 to 82 dB
        const vec = [0, 1, 2, 3].map((dst) => {
          const attenuated = level + attenuation[src][dst];
          return Math.max(46, attenuated) + jitter(1.6);
        });
        addSample(vec, `TABLE_${src}`, [src]);
      }
      // Single table talking while loud AC (~66 dB) is running
      for (let i = 0; i < 14; i++) {
        const level = 73 + (i / 13) * 10; // 73 to 83 dB voice
        const acE = Math.pow(10, 66 / 10);
        const vec = [0, 1, 2, 3].map((dst) => {
          const vE = Math.pow(10, (level + attenuation[src][dst]) / 10);
          return 10 * Math.log10(acE + vE) + jitter(1.3);
        });
        addSample(vec, `TABLE_${src}`, [src]);
      }
    }

    // 3. Dual-table simultaneous talking (diagonal & adjacent pairs)
    const pairs = [
      [0, 3],
      [1, 2],
      [0, 1],
      [2, 3],
      [0, 2],
      [1, 3],
    ];
    for (const [a, b] of pairs) {
      for (let i = 0; i < 14; i++) {
        const lvlA = 70 + rand() * 9;
        const lvlB = 70 + rand() * 9;
        const vec = [0, 1, 2, 3].map((dst) => {
          // Energy sum approximation in dB
          const eA = Math.pow(10, (lvlA + attenuation[a][dst]) / 10);
          const eB = Math.pow(10, (lvlB + attenuation[b][dst]) / 10);
          const combined = 10 * Math.log10(eA + eB);
          return Math.max(48, combined) + jitter(1.4);
        });
        addSample(vec, `DUAL_${a}_${b}`, [a, b]);
      }
    }

    // 4. External / Ambient Noise (Corridor / AC / Fan hitting all 4 equally)
    for (let i = 0; i < 22; i++) {
      const level = 66 + (i / 21) * 8; // 66 to 74 dB uniformly
      const vec = [0, 1, 2, 3].map(() => level + jitter(1.3));
      addSample(vec, 'AMBIENT', []);
    }
  }

  /**
   * Euclidean distance between two 4-element dB vectors
   */
  _distance(a, b) {
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      const d = a[i] - b[i];
      sum += d * d;
    }
    return Math.sqrt(sum);
  }

  /**
   * Predicts source classification using k=3 nearest neighbors,
   * AND returns naive fixed-threshold (>65 dB) + plain max() outputs for evaluator comparison.
   */
  predict(readings, dynamicThreshold = 65, fixedThreshold = 65) {
    // 1. Naive Fixed Threshold (> 65 dB) — fails on cross-talk & loud AC!
    const naiveTables = [];
    readings.forEach((db, idx) => {
      if (db > fixedThreshold) naiveTables.push(idx);
    });

    // 2. Plain max() against fixed threshold (> 65 dB)
    let maxVal = -Infinity;
    let maxIdx = 0;
    readings.forEach((db, idx) => {
      if (db > maxVal) {
        maxVal = db;
        maxIdx = idx;
      }
    });
    const plainMaxTables = maxVal > fixedThreshold ? [maxIdx] : [];

    // 3. Real KNN (k=3)
    const scored = this.samples.map((s) => ({
      sample: s,
      dist: this._distance(readings, s.vec),
    }));
    scored.sort((a, b) => a.dist - b.dist);
    const nearest = scored.slice(0, this.k);

    // Distance-weighted voting
    const votes = {};
    const tableMap = {};
    let totalWeight = 0;
    for (const n of nearest) {
      const w = 1 / (n.dist + 0.15);
      votes[n.sample.label] = (votes[n.sample.label] || 0) + w;
      tableMap[n.sample.label] = n.sample.tables;
      totalWeight += w;
    }

    let bestLabel = 'QUIET';
    let bestWeight = -1;
    for (const [label, w] of Object.entries(votes)) {
      if (w > bestWeight) {
        bestWeight = w;
        bestLabel = label;
      }
    }

    const confidence = Math.min(99.8, Math.round((bestWeight / totalWeight) * 1000) / 10);
    const knnTables = tableMap[bestLabel] || [];

    // If max is below adaptive dynamic threshold:
    // - If raw readings are still above fixed 65 dB & KNN sees AMBIENT, keep AMBIENT so UI shows "AC/AMBIENT IGNORED"
    // - Otherwise clamp cleanly to QUIET
    const isBelowDynamic = maxVal <= dynamicThreshold;
    let finalLabel = bestLabel;
    let finalKnnTables = knnTables;
    if (isBelowDynamic) {
      if (maxVal > fixedThreshold && bestLabel === 'AMBIENT') {
        finalLabel = 'AMBIENT';
        finalKnnTables = [];
      } else if (maxVal <= fixedThreshold) {
        finalLabel = 'QUIET';
        finalKnnTables = [];
      } else {
        // Above fixed 65 dB but below adaptive floor+margin (e.g. steady AC hum) -> AMBIENT
        finalLabel = 'AMBIENT';
        finalKnnTables = [];
      }
    }

    return {
      readings: readings.map((v) => Math.round(v * 10) / 10),
      label: finalLabel,
      knnTables: finalKnnTables,
      knnGlobalTables: finalKnnTables.map((i) => this.tableNumbers[i]),
      confidence: finalLabel === 'QUIET' ? 99.5 : confidence,
      nearest: nearest.map((n) => ({
        label: n.sample.label,
        vec: n.sample.vec,
        dist: Math.round(n.dist * 100) / 100,
      })),
      naiveTables,
      naiveGlobalTables: naiveTables.map((i) => this.tableNumbers[i]),
      plainMaxTables,
      plainMaxGlobalTables: plainMaxTables.map((i) => this.tableNumbers[i]),
      isAmbient: finalLabel === 'AMBIENT',
      isDual: finalLabel.startsWith('DUAL_'),
      maxDb: Math.round(maxVal * 10) / 10,
      dynamicThreshold: Math.round(dynamicThreshold * 10) / 10,
    };
  }
}

window.SectionKNNModel = SectionKNNModel;
