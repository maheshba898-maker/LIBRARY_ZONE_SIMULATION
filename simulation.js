/**
 * 60fps Smart Library Floor Map & IoT Telemetry Simulation Engine
 * Renders:
 *  - 4 Library Sections (16 Tables total, 4 per ESP32 MCU)
 *  - Animated ADC1 GPIO 32/33/34/35 copper traces & electron flow
 *  - Physical acoustic ripple wave propagation & cross-talk spillover
 *  - Sweeping planar waves for External / Ambient Corridor Noise
 *  - 5-second ESP32 millis() circular debounce timer rings
 *  - Animated Wi-Fi telemetry packets flying to the Administrator Control Desk
 *  - Tiny KNN Inference Core spark & Return LED Control Beam
 *  - Tactical Radar Target-Lock Reticle & Floating Event Badges
 */

class LibrarySimulation {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks;

    // Logical canvas dimensions (scaled automatically to container DPR)
    this.W = 1040;
    this.H = 650;
    this.scale = 1;

    this.thresholdDb = 65;
    this.sustainDuration = 5.0; // 5-second millis() debounce timer
    this.timeScale = 0.5; // Starts at 0.5x slow-mo for clear evaluator presentation
    this.talkVolumeDb = 76; // Default speaking dB when clicking a table

    // Central Library HVAC / AC Unit + Adaptive Noise Floor state
    this.acUnitOn = false;
    this.acHumDb = 66.0; // Loud steady AC background hum (> fixed 65 dB!)
    this.acFanAngle = 0;
    this.acAirStreams = [];
    this.acAirCooldown = 0;
    this.acBox = { x: 304, y: 312, w: 170, h: 24 };
    this.hoveredAc = false;

    this.time = 0;
    this.lastFrame = performance.now();
    this.running = true;

    this.hoveredTable = null;
    this.selectedSectionId = 'A';

    // Visual effects pools
    this.waves = [];          // Expanding acoustic rings
    this.ambientWaves = [];   // Sweeping planar corridor/AC noise bands
    this.packets = [];        // Flying Wi-Fi telemetry packets (ESP32 -> Admin)
    this.returnBeams = [];    // Admin -> ESP32 -> LED command pulses
    this.toasts = [];         // Floating callout badges on floor map
    this.sparks = [];         // KNN processor sparks

    // Admin hub coordinates
    this.adminHub = {
      x: 782,
      y: 24,
      w: 236,
      h: 602,
      wifiX: 900,
      wifiY: 165,
      knnX: 900,
      knnY: 345,
      deskX: 900,
      deskY: 515,
      knnPulse: 0,
      alertFlash: 0,
      radarAngle: 0,
    };

    // Build the 4 Library Sections
    this._initSections();

    // Pointer interaction
    this._bindEvents();
    this.resize();
  }

  _initSections() {
    const configs = [
      {
        id: 'A',
        name: 'SECTION A',
        subtitle: 'Quiet Reading Zone',
        x: 24,
        y: 24,
        w: 356,
        h: 292,
        tableNums: [1, 2, 3, 4],
        bias: [0, 0, 0, 0],
        accent: '#38bdf8',
      },
      {
        id: 'B',
        name: 'SECTION B',
        subtitle: 'Reference & Journals',
        x: 398,
        y: 24,
        w: 356,
        h: 292,
        tableNums: [5, 6, 7, 8],
        bias: [0, 0, 0, 0],
        accent: '#818cf8',
      },
      {
        id: 'C',
        name: 'SECTION C',
        subtitle: 'Research & Study Hall',
        x: 24,
        y: 334,
        w: 356,
        h: 292,
        tableNums: [9, 10, 11, 12],
        bias: [0, 0, 0, 0],
        accent: '#2dd4bf',
      },
      {
        id: 'D',
        name: 'SECTION D',
        subtitle: 'Periodicals (Sensor Drift Cal.)',
        x: 398,
        y: 334,
        w: 356,
        h: 292,
        tableNums: [13, 14, 15, 16],
        bias: [5.0, -3.5, 0, 0], // Cheap sensors: T13 +5dB hot, T14 -3.5dB low (KNN calibrated!)
        accent: '#c084fc',
      },
    ];

    const gpioPins = ['GPIO 32', 'GPIO 33', 'GPIO 34', 'GPIO 35'];

    this.sections = configs.map((cfg) => {
      // 2x2 table grid inside section
      const tableW = 112;
      const tableH = 82;
      const colX = [cfg.x + 28, cfg.x + 174];
      const rowY = [cfg.y + 64, cfg.y + 180];

      const tables = [0, 1, 2, 3].map((localIdx) => {
        const col = localIdx % 2;
        const row = Math.floor(localIdx / 2);
        const tx = colX[col];
        const ty = rowY[row];
        return {
          sectionId: cfg.id,
          localIdx,
          globalNum: cfg.tableNums[localIdx],
          gpio: gpioPins[localIdx],
          x: tx,
          y: ty,
          w: tableW,
          h: tableH,
          cx: tx + tableW / 2,
          cy: ty + tableH / 2,
          bias: cfg.bias[localIdx],
          // Live acoustic state
          talking: false,
          talkDb: 76,
          transientTimer: 0, // >0 during book drop / clap spike
          transientDb: 82,
          transientLabel: '',
          rawDb: 46,
          smoothedDb: 46, // Moving-average smoothed dB on ESP32
          history: new Array(24).fill(46),
          // Hardware LED state driven by ESP32 + KNN
          ledState: 'GREEN', // 'GREEN' | 'AMBER' | 'RED'
          isCrossTalkFiltered: false,
          waveCooldown: 0,
        };
      });

      const espX = cfg.x + cfg.w - 30;
      const espY = cfg.y + cfg.h / 2 + 12;

      return {
        ...cfg,
        tables,
        esp: { x: espX, y: espY, w: 38, h: 66, txPulse: 0 },
        knn: new SectionKNNModel(cfg.id, cfg.tableNums, cfg.bias),
        // Ambient noise generator (corridor/AC)
        ambientActive: false,
        ambientDb: 68.5,
        ambientWaveCooldown: 0,
        // ESP32 Adaptive Noise Floor Calibration (Baseline + Margin)
        adaptiveFloor: 46.0,
        dynamicThreshold: 65.0,
        // ESP32 5-second millis() timer state
        aboveThresholdTimer: 0,
        wasTransientAbove: false,
        alertActive: false,
        alertTables: [], // local indices alerted by KNN
        lastPrediction: null,
        telemetryTimer: Math.random() * 0.6,
        alertLogSentKey: '',
      };
    });
  }

  _bindEvents() {
    const getLogicalPos = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * this.W;
      const y = ((e.clientY - rect.top) / rect.height) * this.H;
      return { x, y };
    };

    this.canvas.addEventListener('mousemove', (e) => {
      const { x, y } = getLogicalPos(e);
      let found = null;
      for (const sec of this.sections) {
        for (const t of sec.tables) {
          if (x >= t.x - 8 && x <= t.x + t.w + 8 && y >= t.y - 8 && y <= t.y + t.h + 8) {
            found = t;
            break;
          }
        }
      }
      const b = this.acBox;
      const overAc = x >= b.x - 4 && x <= b.x + b.w + 4 && y >= b.y - 4 && y <= b.y + b.h + 4;
      this.hoveredTable = found;
      this.hoveredAc = overAc;
      this.canvas.style.cursor = found || overAc ? 'pointer' : 'default';
    });

    this.canvas.addEventListener('mouseleave', () => {
      this.hoveredTable = null;
      this.hoveredAc = false;
    });

    this.canvas.addEventListener('click', (e) => {
      const { x, y } = getLogicalPos(e);
      // Check Central Ceiling AC Unit toggle first
      const b = this.acBox;
      if (x >= b.x - 4 && x <= b.x + b.w + 4 && y >= b.y - 4 && y <= b.y + b.h + 4) {
        this.toggleAcUnit();
        if (window.soundFX) window.soundFX.playClick();
        return;
      }
      // Check tables next
      for (const sec of this.sections) {
        for (const t of sec.tables) {
          if (x >= t.x - 8 && x <= t.x + t.w + 8 && y >= t.y - 8 && y <= t.y + t.h + 8) {
            this.selectedSectionId = sec.id;
            this.toggleTableTalking(sec.id, t.localIdx);
            if (window.soundFX) window.soundFX.playClick();
            if (this.callbacks.onSectionSelect) this.callbacks.onSectionSelect(sec.id);
            return;
          }
        }
        // Clicking section background selects that section for the KNN inspector
        if (x >= sec.x && x <= sec.x + sec.w && y >= sec.y && y <= sec.y + sec.h) {
          this.selectedSectionId = sec.id;
          if (this.callbacks.onSectionSelect) this.callbacks.onSectionSelect(sec.id);
        }
      }
    });
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = parent.getBoundingClientRect();
    const aspect = this.W / this.H;
    let drawW = rect.width;
    let drawH = drawW / aspect;
    if (drawH > rect.height && rect.height > 200) {
      drawH = rect.height;
      drawW = drawH * aspect;
    }
    this.canvas.style.width = `${Math.floor(drawW)}px`;
    this.canvas.style.height = `${Math.floor(drawH)}px`;
    this.canvas.width = Math.floor(this.W * dpr);
    this.canvas.height = Math.floor(this.H * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /* ==================== PUBLIC CONTROL API ==================== */

  getSection(sectionId) {
    return this.sections.find((s) => s.id === sectionId);
  }

  selectSection(sectionId) {
    this.selectedSectionId = sectionId;
    if (this.callbacks.onSectionSelect) this.callbacks.onSectionSelect(sectionId);
  }

  toggleAcUnit(forceState = null) {
    this.acUnitOn = forceState !== null ? forceState : !this.acUnitOn;
    if (this.acUnitOn) {
      this.addToast(
        389,
        304,
        `❄️ AC ON (66 dB Hum) → ESP32 Auto-Calibrates Floor!`,
        '#38bdf8'
      );
      if (this.callbacks.onEvent) {
        this.callbacks.onEvent(
          'knn',
          `❄️ Central AC Unit turned ON (steady 66 dB hum > fixed 65 dB!). ESP32 Adaptive Noise Floor tracks 66 dB → Dynamic Threshold rises to 72.5 dB + KNN ignores uniform AC hum (0 false alarms!).`
        );
      }
    } else {
      this.acAirStreams = [];
      this.addToast(389, 304, `❄️ AC OFF → Noise Floor returns to 46 dB`, '#94a3b8');
      if (this.callbacks.onEvent) {
        this.callbacks.onEvent(
          'info',
          `Central AC Unit turned OFF. Room noise floor returning to ~46 dB (Dynamic Threshold → 65.0 dB).`
        );
      }
    }
    if (this.callbacks.onAcToggle) this.callbacks.onAcToggle(this.acUnitOn);
    return this.acUnitOn;
  }

  resetAll(silent = false) {
    for (const sec of this.sections) {
      sec.ambientActive = false;
      sec.aboveThresholdTimer = 0;
      sec.wasTransientAbove = false;
      sec.alertActive = false;
      sec.alertTables = [];
      sec.alertLogSentKey = '';
      for (const t of sec.tables) {
        t.talking = false;
        t.transientTimer = 0;
        t.ledState = 'GREEN';
        t.isCrossTalkFiltered = false;
      }
    }
    this.waves = [];
    this.ambientWaves = [];
    this.returnBeams = [];
    if (!silent && this.callbacks.onEvent) {
      this.callbacks.onEvent('info', 'All library zones reset to quiet baseline (~46 dB).');
    }
  }

  toggleTableTalking(sectionId, localIdx, forceState = null, customDb = null) {
    const sec = this.getSection(sectionId);
    if (!sec) return;
    const t = sec.tables[localIdx];
    if (!t) return;
    t.talking = forceState !== null ? forceState : !t.talking;
    if (t.talking) {
      t.talkDb = customDb !== null ? customDb : this.talkVolumeDb;
      sec.ambientActive = false;
      this.spawnWave(t.cx, t.cy, '#f97316', 190, 2.8);
      this.addToast(t.cx, t.y - 10, `🗣️ T${t.globalNum} Talking (${Math.round(t.talkDb)} dB)`, '#fb923c');
    } else {
      this.addToast(t.cx, t.y - 10, `🤫 T${t.globalNum} Quiet`, '#34d399');
    }
  }

  triggerBookDrop(sectionId = 'A', localIdx = 0, label = 'Book Drop') {
    const sec = this.getSection(sectionId);
    if (!sec) return;
    const t = sec.tables[localIdx];
    if (!t) return;
    this.selectedSectionId = sectionId;
    t.transientTimer = 1.6; // Lasts 1.6s (< 5.0s timer so ESP32 ignores it!)
    t.transientDb = 82.5;
    t.transientLabel = label;
    // Dramatic sharp yellow-orange shockwave
    this.spawnWave(t.cx, t.cy, '#facc15', 220, 4.2, true);
    this.spawnWave(t.cx, t.cy, '#fb923c', 165, 2.5, true);
    this.addToast(t.cx, t.y - 14, `💥 ${label} (82 dB spike!)`, '#facc15');
    if (window.soundFX) window.soundFX.playBookDrop();
    if (this.callbacks.onEvent) {
      this.callbacks.onEvent(
        'warning',
        `Transient spike (${label}, 82 dB) at Section ${sectionId} — Table ${t.globalNum}. Starting 5s ESP32 timer...`
      );
    }
  }

  triggerAmbientNoise(sectionId = 'B', active = true) {
    const sec = this.getSection(sectionId);
    if (!sec) return;
    this.selectedSectionId = sectionId;
    // Turn off individual table talking in that section for clean demo
    sec.tables.forEach((t) => (t.talking = false));
    sec.ambientActive = active;
    sec.ambientDb = 68.5;
    if (active) {
      this.addToast(
        sec.x + sec.w / 2,
        sec.y + 42,
        `🌬️ Corridor / AC Ambient Noise (~68 dB uniform)`,
        '#38bdf8'
      );
      if (this.callbacks.onEvent) {
        this.callbacks.onEvent(
          'info',
          `Uniform external ambient noise sweeping Section ${sectionId} (~68 dB on all 4 sensors). Watch KNN vs plain max()!`
        );
      }
    }
  }

  spawnWave(x, y, color, maxRadius = 185, lineWidth = 2.5, fast = false) {
    this.waves.push({
      x,
      y,
      r: 12,
      maxR: maxRadius,
      speed: fast ? 195 : 92,
      color,
      lineWidth,
      alpha: 0.9,
    });
  }

  spawnAmbientWave(sec) {
    this.ambientWaves.push({
      secId: sec.id,
      x: sec.x + 8,
      y: sec.y + 44,
      w: sec.w - 16,
      h: sec.h - 54,
      progress: 0,
      speed: 0.55,
    });
  }

  spawnPacket(sec, readings, status, payloadText) {
    const startX = sec.esp.x + 18;
    const startY = sec.esp.y;
    const endX = this.adminHub.wifiX - 24;
    const endY = this.adminHub.wifiY;

    // Curved control point so lines fan out gracefully without overlapping
    const midX = (startX + endX) / 2 + (sec.id === 'A' || sec.id === 'C' ? 40 : -10);
    const midY = (startY + endY) / 2 + (sec.id === 'A' || sec.id === 'B' ? -55 : 55);

    this.packets.push({
      secId: sec.id,
      sx: startX,
      sy: startY,
      cx: midX,
      cy: midY,
      ex: endX,
      ey: endY,
      t: 0,
      speed: status === 'ALERT' ? 1.55 : 1.05,
      status, // 'QUIET' | 'TIMER' | 'ALERT' | 'AMBIENT'
      label: payloadText,
      readings,
    });
    sec.esp.txPulse = 1.0;
  }

  spawnReturnBeam(sec, targetLocalIndices) {
    for (const idx of targetLocalIndices) {
      const table = sec.tables[idx];
      if (!table) continue;
      this.returnBeams.push({
        sx: this.adminHub.deskX - 36,
        sy: this.adminHub.deskY - 12,
        mx: sec.esp.x,
        my: sec.esp.y,
        tx: table.cx,
        ty: table.cy,
        t: 0,
        speed: 1.8,
        secId: sec.id,
        tableNum: table.globalNum,
      });
    }
  }

  addToast(x, y, text, color = '#38bdf8') {
    this.toasts.push({
      x,
      y,
      text,
      color,
      life: 0,
      maxLife: 2.6,
    });
  }

  /* ==================== SIMULATION PHYSICS & ML TICK ==================== */

  update(dt) {
    const scaledDt = Math.min(dt, 0.08) * this.timeScale;
    this.time += scaledDt;
    this.adminHub.radarAngle += scaledDt * 1.45;
    this.adminHub.knnPulse = Math.max(0, this.adminHub.knnPulse - scaledDt * 2.2);
    this.adminHub.alertFlash = Math.max(0, this.adminHub.alertFlash - scaledDt * 0.8);

    // Central AC fan & cool airflow particle simulation
    if (this.acUnitOn) {
      this.acFanAngle += scaledDt * 11.0;
      this.acAirCooldown -= scaledDt;
      if (this.acAirCooldown <= 0) {
        this.acAirCooldown = 0.14;
        const angles = [
          -Math.PI * 0.78, -Math.PI * 0.62, -Math.PI * 0.38, -Math.PI * 0.22,
          Math.PI * 0.22, Math.PI * 0.38, Math.PI * 0.62, Math.PI * 0.78,
        ];
        const ang = angles[Math.floor(Math.random() * angles.length)] + (Math.random() - 0.5) * 0.16;
        this.acAirStreams.push({
          x: 389 + (Math.random() - 0.5) * 90,
          y: 324,
          vx: Math.cos(ang) * (95 + Math.random() * 55),
          vy: Math.sin(ang) * (95 + Math.random() * 55),
          life: 0,
          maxLife: 2.3 + Math.random() * 0.9,
          len: 18 + Math.random() * 14,
        });
      }
    }
    for (let i = this.acAirStreams.length - 1; i >= 0; i--) {
      const p = this.acAirStreams[i];
      p.x += p.vx * scaledDt;
      p.y += p.vy * scaledDt;
      p.life += scaledDt;
      if (p.life >= p.maxLife) this.acAirStreams.splice(i, 1);
    }

    // Cross-talk attenuation table matching 2x2 geometry
    const attenuation = [
      [0, -7.2, -7.8, -17.5],
      [-7.2, 0, -17.5, -7.8],
      [-7.8, -17.5, 0, -7.2],
      [-17.5, -7.8, -7.2, 0],
    ];

    let anyAlertActive = false;

    for (const sec of this.sections) {
      sec.esp.txPulse = Math.max(0, sec.esp.txPulse - scaledDt * 2.5);

      // Emit ambient waves if active
      if (sec.ambientActive) {
        sec.ambientWaveCooldown -= scaledDt;
        if (sec.ambientWaveCooldown <= 0) {
          this.spawnAmbientWave(sec);
          sec.ambientWaveCooldown = 0.85;
        }
      }

      // Compute physical acoustic energy at each of the 4 sensors in this section
      const targetDbs = [0, 1, 2, 3].map((dst) => {
        // Quiet baseline room noise ~45-47 dB with subtle organic breathing
        const baseNoise = 45.5 + Math.sin(this.time * 2.3 + dst * 1.7 + sec.id.charCodeAt(0)) * 1.1;
        let energy = Math.pow(10, baseNoise / 10);

        // Steady Central HVAC / AC Background Hum (~66 dB uniformly across all 4 sections)
        if (this.acUnitOn) {
          const acLvl = this.acHumDb + Math.sin(this.time * 1.9 + dst * 1.1 + sec.id.charCodeAt(0)) * 0.35;
          energy += Math.pow(10, acLvl / 10);
        }

        // Ambient corridor rush noise hits all 4 tables in this section almost equally
        if (sec.ambientActive) {
          const amb = sec.ambientDb + Math.sin(this.time * 3.1 + dst * 2.2) * 0.65;
          energy += Math.pow(10, amb / 10);
        }

        // Contribution from every talking / transient table in this section
        sec.tables.forEach((srcTable, srcIdx) => {
          if (srcTable.talking) {
            const voiceMod = Math.sin(this.time * 6.5 + srcIdx * 2.1) * 1.2;
            const srcLevel = srcTable.talkDb + voiceMod;
            const arrived = srcLevel + attenuation[srcIdx][dst];
            energy += Math.pow(10, arrived / 10);
          }
          if (srcTable.transientTimer > 0) {
            const arrived = srcTable.transientDb + attenuation[srcIdx][dst];
            energy += Math.pow(10, arrived / 10);
          }
        });

        const acousticDb = 10 * Math.log10(energy);
        // Add cheap hardware sensor sensitivity bias (e.g. +4.5 dB on Section D T13)
        return acousticDb + sec.tables[dst].bias;
      });

      // Update each table's moving-average smoothed dB + emit acoustic ripples
      let sectionMaxDb = 0;
      sec.tables.forEach((t, idx) => {
        if (t.transientTimer > 0) {
          t.transientTimer = Math.max(0, t.transientTimer - scaledDt);
        }

        t.rawDb = targetDbs[idx];
        // Smooth moving average filter on ESP32
        const alpha = 1 - Math.exp(-scaledDt * 6.5);
        t.smoothedDb += (t.rawDb - t.smoothedDb) * alpha;
        if (t.smoothedDb > sectionMaxDb) sectionMaxDb = t.smoothedDb;

        // Emit continuous acoustic ripples if talking
        if (t.talking) {
          t.waveCooldown -= scaledDt;
          if (t.waveCooldown <= 0) {
            const waveColor = sec.alertActive && sec.alertTables.includes(idx) ? '#ef4444' : '#f97316';
            this.spawnWave(t.cx, t.cy, waveColor, 195, 2.4);
            t.waveCooldown = 0.52;
          }
        }
      });

      // ESP32 Adaptive Noise Floor Calibration:
      // Tracks steady HVAC/AC floor using bias-compensated room minimum across the 4 tables
      const steadyTargetFloor = this.acUnitOn ? this.acHumDb : 46.0;
      const floorRate = 1 - Math.exp(-scaledDt * 2.6);
      sec.adaptiveFloor += (steadyTargetFloor - sec.adaptiveFloor) * floorRate;
      sec.dynamicThreshold = Math.max(this.thresholdDb, sec.adaptiveFloor + 6.5);

      // Run real KNN prediction on the 4-element dB vector
      const readings = sec.tables.map((t) => t.smoothedDb);
      const pred = sec.knn.predict(readings, sec.dynamicThreshold, this.thresholdDb);
      sec.lastPrediction = pred;

      // ESP32 5-Second millis() Debounce Logic (uses Adaptive Dynamic Threshold!)
      // Use max unbiased reading vs dynamicThreshold so steady AC hum doesn't trip timer
      const maxUnbiasedDb = Math.max(...sec.tables.map((t) => t.smoothedDb - t.bias));
      const effectiveSectionDb = Math.max(sectionMaxDb, maxUnbiasedDb);
      const triggersTimer = sec.ambientActive
        ? sectionMaxDb > this.thresholdDb
        : maxUnbiasedDb > sec.dynamicThreshold;

      if (triggersTimer) {
        sec.wasTransientAbove = true;
        sec.aboveThresholdTimer = Math.min(this.sustainDuration, sec.aboveThresholdTimer + scaledDt);

        if (sec.aboveThresholdTimer >= this.sustainDuration) {
          // Sustained > 5 seconds! Check KNN classification
          if (pred.isAmbient) {
            // External ambient noise -> DO NOT trigger table alert!
            if (sec.alertActive) {
              sec.alertActive = false;
              sec.alertTables = [];
            }
            if (sec.alertLogSentKey !== 'AMBIENT') {
              sec.alertLogSentKey = 'AMBIENT';
              this.addToast(
                sec.x + sec.w / 2,
                sec.y + sec.h / 2,
                `🧠 KNN: AMBIENT NOISE IGNORED`,
                '#38bdf8'
              );
              if (this.callbacks.onEvent) {
                this.callbacks.onEvent(
                  'knn',
                  `Section ${sec.id}: Sustained >5s uniform readings [${pred.readings.map((v) => Math.round(v)).join(', ')}]. Plain max() would blame T${pred.plainMaxGlobalTables[0]}, but Tiny KNN classified EXTERNAL AMBIENT → 0 false alarms!`
                );
              }
            }
          } else if (pred.knnTables.length > 0) {
            const alertKey = pred.knnGlobalTables.join(',');
            const isNewAlert = !sec.alertActive || sec.alertLogSentKey !== alertKey;
            sec.alertActive = true;
            sec.alertTables = [...pred.knnTables];
            anyAlertActive = true;

            if (isNewAlert) {
              sec.alertLogSentKey = alertKey;
              this.adminHub.alertFlash = 1.0;
              this.spawnReturnBeam(sec, sec.alertTables);
              if (window.soundFX) window.soundFX.playAlertTriggered();

              const tableLabel = pred.knnGlobalTables.map((n) => `Table ${n}`).join(' & ');
              const maxRead = Math.round(pred.maxDb);
              sec.alertTables.forEach((ti) => {
                const tbl = sec.tables[ti];
                this.addToast(
                  tbl.cx,
                  tbl.y - 16,
                  `🚨 ALERT: SEC ${sec.id} — T${tbl.globalNum} (${Math.round(tbl.smoothedDb)} dB)`,
                  '#f87171'
                );
              });

              // Highlight cross-talk filtered neighbors
              pred.naiveTables.forEach((ni) => {
                if (!pred.knnTables.includes(ni)) {
                  const tbl = sec.tables[ni];
                  this.addToast(tbl.cx, tbl.y - 6, `✓ Cross-talk filtered`, '#34d399');
                }
              });

              if (this.callbacks.onAlert) {
                this.callbacks.onAlert({
                  sectionId: sec.id,
                  tables: pred.knnGlobalTables,
                  maxDb: maxRead,
                  readings: pred.readings,
                  naiveTables: pred.naiveGlobalTables,
                  plainMaxTables: pred.plainMaxGlobalTables,
                  confidence: pred.confidence,
                  isDual: pred.isDual,
                });
              }
            }
          }
        }
      } else {
        // Noise dropped back <= 65 dB
        if (sec.wasTransientAbove && sec.aboveThresholdTimer > 0.3 && sec.aboveThresholdTimer < this.sustainDuration) {
          // Transient spike successfully ignored by 5s millis() timer!
          const maxT = sec.tables.reduce((a, b) => (a.smoothedDb > b.smoothedDb ? a : b));
          this.addToast(
            maxT.cx,
            maxT.y - 18,
            `✓ IGNORED (< 5s timer: ${sec.aboveThresholdTimer.toFixed(1)}s)`,
            '#34d399'
          );
          if (window.soundFX) window.soundFX.playTransientIgnored();
          if (this.callbacks.onEvent) {
            this.callbacks.onEvent(
              'success',
              `Section ${sec.id}: Brief noise lasted ${sec.aboveThresholdTimer.toFixed(1)}s (< 5.0s). Auto-ignored by ESP32 millis() timer — stayed GREEN!`
            );
          }
        } else if (sec.alertActive) {
          // Auto-reset back to GREEN!
          this.addToast(sec.x + sec.w / 2, sec.y + 42, `✅ AUTO-RESET TO GREEN (≤ 65 dB)`, '#34d399');
          if (window.soundFX) window.soundFX.playAutoReset();
          if (this.callbacks.onEvent) {
            this.callbacks.onEvent(
              'success',
              `Section ${sec.id} dropped ≤ 65 dB → Red LED automatically reset to GREEN.`
            );
          }
        }

        sec.wasTransientAbove = false;
        sec.aboveThresholdTimer = Math.max(0, sec.aboveThresholdTimer - scaledDt * 4.0);
        sec.alertActive = false;
        sec.alertTables = [];
        sec.alertLogSentKey = '';
      }

      // Update per-table LED states
      sec.tables.forEach((t, idx) => {
        t.isCrossTalkFiltered = false;
        if (sec.alertActive && sec.alertTables.includes(idx)) {
          t.ledState = 'RED';
        } else if (sec.alertActive && t.smoothedDb > this.thresholdDb && !sec.alertTables.includes(idx)) {
          // Cross-talk neighbor! Stays GREEN!
          t.ledState = 'GREEN';
          t.isCrossTalkFiltered = true;
        } else if (sec.aboveThresholdTimer > 0.05 && t.smoothedDb - t.bias > sec.dynamicThreshold && !pred.isAmbient) {
          t.ledState = 'AMBER';
        } else {
          t.ledState = 'GREEN';
        }
      });

      // Every ~1.0 second, ESP32 transmits the 4 tiny dB numbers over Wi-Fi to Admin Desk
      sec.telemetryTimer -= scaledDt;
      if (sec.telemetryTimer <= 0) {
        sec.telemetryTimer = sec.alertActive ? 0.65 : 1.05;
        // Record history sparkline
        sec.tables.forEach((t) => {
          t.history.push(t.smoothedDb);
          if (t.history.length > 24) t.history.shift();
        });

        const status = sec.alertActive
          ? 'ALERT'
          : pred.isAmbient && sec.aboveThresholdTimer >= 1.0
          ? 'AMBIENT'
          : sec.aboveThresholdTimer > 0.1
          ? 'TIMER'
          : 'QUIET';
        const vecText = `[${readings.map((v) => Math.round(v)).join(',')}]`;
        this.spawnPacket(sec, readings, status, vecText);
      }
    }

    if (anyAlertActive) {
      this.adminHub.alertFlash = Math.max(this.adminHub.alertFlash, 0.5 + 0.5 * Math.sin(this.time * 8));
    }

    // Update acoustic waves
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      w.r += w.speed * scaledDt;
      w.alpha = Math.max(0, 1 - w.r / w.maxR);
      if (w.r >= w.maxR) this.waves.splice(i, 1);
    }

    // Update ambient sweeping waves
    for (let i = this.ambientWaves.length - 1; i >= 0; i--) {
      const aw = this.ambientWaves[i];
      aw.progress += aw.speed * scaledDt;
      if (aw.progress >= 1.15) this.ambientWaves.splice(i, 1);
    }

    // Update flying Wi-Fi telemetry packets
    for (let i = this.packets.length - 1; i >= 0; i--) {
      const p = this.packets[i];
      p.t += p.speed * scaledDt;
      if (p.t >= 1) {
        // Packet arrived at Admin Wi-Fi Hub -> trigger KNN core spark!
        this.adminHub.knnPulse = 1.0;
        const sparkColor =
          p.status === 'ALERT' ? '#ef4444' : p.status === 'TIMER' ? '#f59e0b' : '#38bdf8';
        this.sparks.push({
          x: this.adminHub.wifiX,
          y: this.adminHub.wifiY,
          tx: this.adminHub.knnX,
          ty: this.adminHub.knnY,
          t: 0,
          color: sparkColor,
        });
        this.packets.splice(i, 1);
      }
    }

    // Update internal Admin sparks (Wi-Fi -> KNN -> Desk)
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.t += scaledDt * 3.8;
      if (sp.t >= 1) this.sparks.splice(i, 1);
    }

    // Update return command beams (Admin -> ESP32 -> Red LED)
    for (let i = this.returnBeams.length - 1; i >= 0; i--) {
      const rb = this.returnBeams[i];
      rb.t += rb.speed * scaledDt;
      if (rb.t >= 1.2) this.returnBeams.splice(i, 1);
    }

    // Update floating toasts
    for (let i = this.toasts.length - 1; i >= 0; i--) {
      const toast = this.toasts[i];
      toast.life += scaledDt;
      toast.y -= scaledDt * 18;
      if (toast.life >= toast.maxLife) this.toasts.splice(i, 1);
    }
  }

  /* ==================== RENDERING PIPELINE ==================== */

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.W, this.H);

    // 1. Blueprint Dark-Navy Floor Background
    this._drawBackground(ctx);

    // 2. Subtle Wi-Fi Telemetry Channels (background dashed arcs)
    this._drawWifiPaths(ctx);

    // 3. Draw all 4 Library Sections (rooms, bookshelves, ADC1 traces, ESP32)
    for (const sec of this.sections) {
      this._drawSection(ctx, sec);
    }

    // 4. Sweeping Ambient Waves (clipped per section) & Central AC Cool Airflow
    this._drawAmbientWaves(ctx);
    this._drawAcUnitAndAirflow(ctx);

    // 5. Expanding Radial Acoustic Sound Waves
    this._drawAcousticWaves(ctx);

    // 6. Tables, Chairs, Sensors, Hardware LEDs, 5s Timer Rings
    for (const sec of this.sections) {
      for (const t of sec.tables) {
        this._drawTable(ctx, sec, t);
      }
    }

    // 7. Administrator / Librarian Control Desk Hub (Right Wing)
    this._drawAdminHub(ctx);

    // 8. Flying Wi-Fi Telemetry Packets
    this._drawPackets(ctx);

    // 9. Return LED Command Beams + Tactical Target Lock Reticle
    this._drawReturnBeamsAndLocks(ctx);

    // 10. Floating Event Callout Badges
    this._drawToasts(ctx);
  }

  _drawBackground(ctx) {
    // Deep navy gradient background
    const bg = ctx.createLinearGradient(0, 0, this.W, this.H);
    bg.addColorStop(0, '#060d1f');
    bg.addColorStop(0.5, '#0a1428');
    bg.addColorStop(1, '#071022');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.W, this.H);

    // Architectural blueprint subtle grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.05)';
    ctx.lineWidth = 1;
    const step = 28;
    ctx.beginPath();
    for (let x = 0; x <= this.W; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, this.H);
    }
    for (let y = 0; y <= this.H; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(this.W, y);
    }
    ctx.stroke();

    // Central library corridor subtle aisle markings (split left & right of central AC Unit)
    ctx.save();
    ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.font = '600 8.5px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('MAIN CORRIDOR AISLE', 160, 327);
    ctx.fillText('CENTRAL HVAC DUCT', 615, 327);
    ctx.restore();
  }

  _drawWifiPaths(ctx) {
    for (const sec of this.sections) {
      const startX = sec.esp.x + 18;
      const startY = sec.esp.y;
      const endX = this.adminHub.wifiX - 24;
      const endY = this.adminHub.wifiY;
      const midX = (startX + endX) / 2 + (sec.id === 'A' || sec.id === 'C' ? 40 : -10);
      const midY = (startY + endY) / 2 + (sec.id === 'A' || sec.id === 'B' ? -55 : 55);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.quadraticCurveTo(midX, midY, endX, endY);
      ctx.setLineDash([5, 6]);
      ctx.lineDashOffset = -this.time * 24;
      ctx.strokeStyle = sec.alertActive
        ? 'rgba(239, 68, 68, 0.55)'
        : sec.aboveThresholdTimer > 0.1
        ? 'rgba(245, 158, 11, 0.38)'
        : 'rgba(56, 189, 248, 0.16)';
      ctx.lineWidth = sec.alertActive ? 2.2 : 1.3;
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawSection(ctx, sec) {
    const isSelected = sec.id === this.selectedSectionId;
    const isAlert = sec.alertActive;
    const isTimer = sec.aboveThresholdTimer > 0.1 && !isAlert;

    ctx.save();
    // Section room card
    this._roundRect(ctx, sec.x, sec.y, sec.w, sec.h, 14);
    ctx.fillStyle = isAlert
      ? 'rgba(127, 29, 29, 0.18)'
      : isSelected
      ? 'rgba(15, 29, 58, 0.88)'
      : 'rgba(11, 22, 44, 0.78)';
    ctx.fill();

    // Glowing border
    ctx.lineWidth = isAlert ? 2.2 : isSelected ? 1.8 : 1.1;
    ctx.strokeStyle = isAlert
      ? `rgba(239, 68, 68, ${0.65 + 0.35 * Math.sin(this.time * 9)})`
      : isTimer
      ? 'rgba(245, 158, 11, 0.65)'
      : isSelected
      ? sec.accent
      : 'rgba(148, 163, 184, 0.22)';
    ctx.stroke();

    // Decorative bookshelves along top/bottom wall edges
    ctx.fillStyle = 'rgba(51, 65, 85, 0.45)';
    for (let bx = sec.x + 18; bx < sec.x + sec.w - 65; bx += 46) {
      ctx.fillRect(bx, sec.y + sec.h - 10, 32, 6);
    }

    // Section Header bar
    ctx.fillStyle = isAlert ? '#fca5a5' : sec.accent;
    ctx.font = '800 12px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(sec.name, sec.x + 14, sec.y + 22);

    ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.font = '500 10.5px "Inter", system-ui, sans-serif';
    ctx.fillText(`— ${sec.subtitle}`, sec.x + 86, sec.y + 22);

    // Section Status Pill in top-right of room
    const pillX = sec.x + sec.w - 14;
    const pillY = sec.y + 18;
    ctx.textAlign = 'right';
    if (isAlert) {
      ctx.fillStyle = '#f87171';
      ctx.font = '800 10px "JetBrains Mono", monospace';
      ctx.fillText(`● ALERT: T${sec.alertTables.map((i) => sec.tableNums[i]).join(', T')}`, pillX, pillY);
    } else if (sec.lastPrediction && sec.lastPrediction.isAmbient && sec.aboveThresholdTimer >= 1.5) {
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.fillText(`● AMBIENT IGNORED`, pillX, pillY);
    } else if (isTimer) {
      ctx.fillStyle = '#fbbf24';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.fillText(`⏱ TIMER ${sec.aboveThresholdTimer.toFixed(1)}s / 5.0s`, pillX, pillY);
    } else if (this.acUnitOn) {
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.fillText(`❄️ AC CAL: THR ${sec.dynamicThreshold.toFixed(1)} dB`, pillX, pillY);
    } else {
      ctx.fillStyle = '#34d399';
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillText(`● QUIET`, pillX, pillY);
    }

    // Draw ADC1 GPIO wiring traces from each of the 4 tables to the Section ESP32 node
    sec.tables.forEach((t, idx) => {
      const sx = t.x + t.w;
      const sy = t.cy;
      const ex = sec.esp.x - 19;
      const ey = sec.esp.y - 18 + idx * 12;
      const midX = sx + (ex - sx) * 0.55;
      const isHotWire = t.smoothedDb - t.bias > sec.dynamicThreshold;

      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(midX, sy);
      ctx.lineTo(midX, ey);
      ctx.lineTo(ex, ey);
      ctx.strokeStyle =
        t.ledState === 'RED'
          ? 'rgba(239, 68, 68, 0.85)'
          : isHotWire
          ? 'rgba(245, 158, 11, 0.7)'
          : 'rgba(56, 189, 248, 0.28)';
      ctx.lineWidth = t.ledState === 'RED' ? 2.2 : 1.3;
      ctx.stroke();

      // Animated data electron flowing along wire toward ESP32
      const pulse = (this.time * (isHotWire ? 1.8 : 0.7) + idx * 0.25) % 1;
      const pt = this._pointAlongOrthogonal(sx, sy, midX, ex, ey, pulse);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, t.ledState === 'RED' ? 2.8 : 2.0, 0, Math.PI * 2);
      ctx.fillStyle =
        t.ledState === 'RED'
          ? '#fca5a5'
          : isHotWire
          ? '#fde047'
          : '#38bdf8';
      ctx.fill();
    });

    // Draw ESP32 MCU Chip Module
    const esp = sec.esp;
    this._roundRect(ctx, esp.x - esp.w / 2, esp.y - esp.h / 2, esp.w, esp.h, 6);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = isAlert ? '#ef4444' : esp.txPulse > 0.2 ? '#38bdf8' : '#475569';
    ctx.stroke();

    // Metallic RF Shield on ESP32
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(esp.x - 12, esp.y - 24, 24, 24);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(esp.x - 12, esp.y - 24, 24, 24);

    // ESP32 label
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '800 7.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('ESP32', esp.x, esp.y + 11);
    ctx.fillStyle = sec.accent;
    ctx.font = '700 7px "JetBrains Mono", monospace';
    ctx.fillText(`NODE ${sec.id}`, esp.x, esp.y + 21);

    // Blinking Wi-Fi TX LED on ESP32
    ctx.beginPath();
    ctx.arc(esp.x, esp.y - 12, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = isAlert
      ? '#ef4444'
      : esp.txPulse > 0.15
      ? '#38bdf8'
      : '#10b981';
    ctx.fill();
    if (esp.txPulse > 0.15 || isAlert) {
      ctx.beginPath();
      ctx.arc(esp.x, esp.y - 12, 7 + esp.txPulse * 5, 0, Math.PI * 2);
      ctx.strokeStyle = isAlert ? 'rgba(239,68,68,0.5)' : 'rgba(56,189,248,0.45)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // 5-second section timer mini progress bar under header
    if (sec.aboveThresholdTimer > 0.05) {
      const pct = Math.min(1, sec.aboveThresholdTimer / this.sustainDuration);
      const barX = sec.x + 14;
      const barY = sec.y + 33;
      const barW = sec.w - 28;
      ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
      ctx.fillRect(barX, barY, barW, 4);
      ctx.fillStyle = isAlert
        ? '#ef4444'
        : sec.lastPrediction && sec.lastPrediction.isAmbient
        ? '#38bdf8'
        : '#f59e0b';
      ctx.fillRect(barX, barY, barW * pct, 4);
    }

    ctx.restore();
  }

  _pointAlongOrthogonal(sx, sy, midX, ex, ey, t) {
    const d1 = Math.abs(midX - sx);
    const d2 = Math.abs(ey - sy);
    const d3 = Math.abs(ex - midX);
    const total = d1 + d2 + d3 || 1;
    let dist = t * total;
    if (dist <= d1) {
      return { x: sx + Math.sign(midX - sx) * dist, y: sy };
    }
    dist -= d1;
    if (dist <= d2) {
      return { x: midX, y: sy + Math.sign(ey - sy) * dist };
    }
    dist -= d2;
    return { x: midX + Math.sign(ex - midX) * dist, y: ey };
  }

  _drawAmbientWaves(ctx) {
    for (const aw of this.ambientWaves) {
      const sec = this.getSection(aw.secId);
      if (!sec) continue;
      ctx.save();
      this._roundRect(ctx, sec.x + 2, sec.y + 2, sec.w - 4, sec.h - 4, 12);
      ctx.clip();

      const bandX = sec.x - 60 + aw.progress * (sec.w + 120);
      const grad = ctx.createLinearGradient(bandX - 55, 0, bandX + 55, 0);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0)');
      grad.addColorStop(0.5, 'rgba(56, 189, 248, 0.24)');
      grad.addColorStop(1, 'rgba(56, 189, 248, 0)');

      ctx.fillStyle = grad;
      ctx.fillRect(bandX - 55, sec.y, 110, sec.h);

      // Crisp wavy wavefront line
      ctx.beginPath();
      for (let y = sec.y + 38; y < sec.y + sec.h - 10; y += 8) {
        const wx = bandX + Math.sin(y * 0.08 + this.time * 5) * 6;
        if (y === sec.y + 38) ctx.moveTo(wx, y);
        else ctx.lineTo(wx, y);
      }
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawAcUnitAndAirflow(ctx) {
    ctx.save();

    // 1. Drifting icy cyan cool-air streamlines across all 4 sections when AC is ON
    if (this.acAirStreams.length > 0) {
      for (const p of this.acAirStreams) {
        const alpha =
          p.life < 0.3
            ? (p.life / 0.3) * 0.45
            : Math.max(0, (1 - p.life / p.maxLife) * 0.45);
        const speed = Math.hypot(p.vx, p.vy) || 1;
        const ux = p.vx / speed;
        const uy = p.vy / speed;

        ctx.beginPath();
        ctx.moveTo(p.x - ux * p.len, p.y - uy * p.len);
        ctx.lineTo(p.x, p.y);
        ctx.strokeStyle = `rgba(125, 211, 252, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 2.0;
        ctx.lineCap = 'round';
        ctx.stroke();

        // Subtle frost spark at tip
        ctx.beginPath();
        ctx.arc(p.x, p.y, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(224, 242, 254, ${(alpha * 1.4).toFixed(3)})`;
        ctx.fill();
      }
    }

    // 2. Clickable Central Ceiling AC Unit Housing in Corridor
    const b = this.acBox;
    const on = this.acUnitOn;
    this._roundRect(ctx, b.x, b.y, b.w, b.h, 12);
    ctx.fillStyle = on
      ? 'rgba(14, 116, 144, 0.42)'
      : this.hoveredAc
      ? 'rgba(30, 58, 95, 0.9)'
      : 'rgba(15, 23, 42, 0.92)';
    ctx.fill();

    if (on) {
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 12;
    }
    ctx.lineWidth = on || this.hoveredAc ? 1.6 : 1.1;
    ctx.strokeStyle = on ? '#38bdf8' : this.hoveredAc ? '#7dd3fc' : 'rgba(148, 163, 184, 0.35)';
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Animated spinning fan icon on left side of AC pill
    const fx = b.x + 15;
    const fy = b.y + b.h / 2;
    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate(this.acFanAngle);
    ctx.strokeStyle = on ? '#7dd3fc' : '#64748b';
    ctx.lineWidth = 1.6;
    for (let k = 0; k < 4; k++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -6.5);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 2, 0, Math.PI * 2);
    ctx.fillStyle = on ? '#e0f2fe' : '#64748b';
    ctx.fill();
    ctx.restore();

    // Label text
    ctx.fillStyle = on ? '#e0f2fe' : '#94a3b8';
    ctx.font = '800 9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(on ? 'AC ON (66 dB HUM)' : 'CENTRAL AC: OFF', b.x + 28, b.y + 15);

    ctx.restore();
  }

  _drawAcousticWaves(ctx) {
    ctx.save();
    for (const w of this.waves) {
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2);
      ctx.strokeStyle = this._hexToRgba(w.color, w.alpha * 0.72);
      ctx.lineWidth = w.lineWidth;
      ctx.stroke();

      // Subtle inner glow fill
      const radGrad = ctx.createRadialGradient(w.x, w.y, Math.max(1, w.r - 18), w.x, w.y, w.r);
      radGrad.addColorStop(0, this._hexToRgba(w.color, 0));
      radGrad.addColorStop(1, this._hexToRgba(w.color, w.alpha * 0.14));
      ctx.fillStyle = radGrad;
      ctx.fill();
    }
    ctx.restore();
  }

  _drawTable(ctx, sec, t) {
    const isHovered = this.hoveredTable === t;
    const isRed = t.ledState === 'RED';
    const isAmber = t.ledState === 'AMBER';
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 10);

    ctx.save();

    // 4 cute overhead library chairs around the table
    const chairColor = isRed
      ? 'rgba(239, 68, 68, 0.35)'
      : t.talking
      ? 'rgba(251, 146, 60, 0.4)'
      : 'rgba(100, 116, 139, 0.35)';
    ctx.fillStyle = chairColor;
    // Top 2 chairs
    this._roundRect(ctx, t.x + 20, t.y - 9, 24, 7, 3);
    ctx.fill();
    this._roundRect(ctx, t.x + t.w - 44, t.y - 9, 24, 7, 3);
    ctx.fill();
    // Bottom 2 chairs
    this._roundRect(ctx, t.x + 20, t.y + t.h + 2, 24, 7, 3);
    ctx.fill();
    this._roundRect(ctx, t.x + t.w - 44, t.y + t.h + 2, 24, 7, 3);
    ctx.fill();

    // Table surface
    this._roundRect(ctx, t.x, t.y, t.w, t.h, 10);
    const fillGrad = ctx.createLinearGradient(t.x, t.y, t.x, t.y + t.h);
    if (isRed) {
      fillGrad.addColorStop(0, 'rgba(153, 27, 27, 0.72)');
      fillGrad.addColorStop(1, 'rgba(69, 10, 10, 0.85)');
    } else if (isAmber) {
      fillGrad.addColorStop(0, 'rgba(146, 64, 14, 0.45)');
      fillGrad.addColorStop(1, 'rgba(30, 41, 59, 0.92)');
    } else if (isHovered) {
      fillGrad.addColorStop(0, 'rgba(30, 58, 95, 0.95)');
      fillGrad.addColorStop(1, 'rgba(15, 23, 42, 0.95)');
    } else {
      fillGrad.addColorStop(0, 'rgba(22, 36, 64, 0.92)');
      fillGrad.addColorStop(1, 'rgba(15, 23, 42, 0.94)');
    }
    ctx.fillStyle = fillGrad;
    ctx.fill();

    // Table border glow
    if (isRed) {
      ctx.shadowColor = '#ef4444';
      ctx.shadowBlur = 14 + pulse * 10;
    } else if (t.talking) {
      ctx.shadowColor = '#f97316';
      ctx.shadowBlur = 10;
    }
    ctx.lineWidth = isRed ? 2.4 : isHovered ? 2.0 : 1.3;
    ctx.strokeStyle = isRed
      ? '#ef4444'
      : isAmber
      ? '#f59e0b'
      : t.isCrossTalkFiltered
      ? '#10b981'
      : isHovered
      ? '#38bdf8'
      : 'rgba(148, 163, 184, 0.35)';
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Top Row inside table: Table ID + GPIO pin + Hardware LED
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 12px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`T${t.globalNum}`, t.x + 10, t.y + 18);

    ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
    ctx.font = '600 8px "JetBrains Mono", monospace';
    ctx.fillText(t.gpio, t.x + 34, t.y + 17);

    // Hardware Status LED (Top-Right corner of table)
    const ledX = t.x + t.w - 14;
    const ledY = t.y + 14;
    const ledColor = isRed ? '#ef4444' : isAmber ? '#f59e0b' : '#10b981';

    // LED halo
    ctx.beginPath();
    ctx.arc(ledX, ledY, isRed ? 9 + pulse * 4 : 7, 0, Math.PI * 2);
    ctx.fillStyle = this._hexToRgba(ledColor, isRed ? 0.38 : 0.22);
    ctx.fill();

    // LED core
    ctx.beginPath();
    ctx.arc(ledX, ledY, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = ledColor;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ledX - 1.2, ledY - 1.2, 1.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    // Live dB Readout (Big crisp monospace)
    const isAboveDynamic = t.smoothedDb - t.bias > sec.dynamicThreshold;
    const dbRounded = t.smoothedDb.toFixed(1);
    ctx.fillStyle = isRed
      ? '#fecaca'
      : isAboveDynamic
      ? '#fde047'
      : this.acUnitOn
      ? '#7dd3fc'
      : '#e2e8f0';
    ctx.font = '800 16px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${dbRounded}`, t.x + 10, t.y + 44);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.8)';
    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    ctx.fillText('dB', t.x + 56, t.y + 44);

    // Mini 5-bar live sound level equalizer on right side of table
    const eqX = t.x + t.w - 34;
    const eqBaseY = t.y + 48;
    const levelNorm = Math.max(0.08, Math.min(1, (t.smoothedDb - 42) / 40));
    for (let b = 0; b < 5; b++) {
      const dance = Math.abs(Math.sin(this.time * (8 + b * 2.1) + t.globalNum + b));
      const barH = Math.max(3, (6 + b * 3.5) * levelNorm * (0.55 + 0.45 * dance));
      ctx.fillStyle =
        isRed
          ? '#ef4444'
          : isAboveDynamic
          ? '#f59e0b'
          : '#38bdf8';
      ctx.fillRect(eqX + b * 5, eqBaseY - barH, 3.2, barH);
    }

    // Bottom status line inside table
    ctx.font = '700 8.5px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'left';
    if (isRed) {
      ctx.fillStyle = '#fca5a5';
      ctx.fillText('🚨 RED LED ON', t.x + 10, t.y + 68);
    } else if (t.isCrossTalkFiltered) {
      ctx.fillStyle = '#34d399';
      ctx.fillText('✓ SPILLOVER SAFE', t.x + 10, t.y + 68);
    } else if (t.bias !== 0 && !t.talking && t.transientTimer <= 0) {
      ctx.fillStyle = '#d8b4fe';
      const sign = t.bias > 0 ? '+' : '';
      ctx.fillText(`⚡ ${sign}${t.bias}dB BIAS`, t.x + 10, t.y + 68);
    } else if (t.talking) {
      ctx.fillStyle = '#fdba74';
      ctx.fillText('🗣️ VOICE ACTIVE', t.x + 10, t.y + 68);
    } else if (t.transientTimer > 0) {
      ctx.fillStyle = '#fde047';
      ctx.fillText('💥 SPIKE (<5s)', t.x + 10, t.y + 68);
    } else if (this.acUnitOn) {
      ctx.fillStyle = '#38bdf8';
      ctx.fillText('❄️ AC FLOOR SAFE', t.x + 10, t.y + 68);
    } else {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.6)';
      ctx.fillText('● GREEN LED', t.x + 10, t.y + 68);
    }

    // Circular 5-second millis() countdown ring around the table sensor while counting!
    if (isAmber && sec.aboveThresholdTimer > 0.05 && sec.aboveThresholdTimer < this.sustainDuration) {
      const pct = sec.aboveThresholdTimer / this.sustainDuration;
      const ringX = t.x + t.w - 18;
      const ringY = t.y + 65;
      const r = 10;

      ctx.beginPath();
      ctx.arc(ringX, ringY, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.25)';
      ctx.lineWidth = 2.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(ringX, ringY, r, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.6;
      ctx.stroke();

      ctx.fillStyle = '#fde047';
      ctx.font = '800 7.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${Math.ceil(this.sustainDuration - sec.aboveThresholdTimer)}s`, ringX, ringY + 2.5);
    }

    ctx.restore();
  }

  _drawAdminHub(ctx) {
    const h = this.adminHub;
    const alertedSections = this.sections.filter((s) => s.alertActive);
    const hasAlert = alertedSections.length > 0;

    ctx.save();

    // Outer Command Center Card
    this._roundRect(ctx, h.x, h.y, h.w, h.h, 16);
    const bgGrad = ctx.createLinearGradient(h.x, h.y, h.x, h.y + h.h);
    bgGrad.addColorStop(0, hasAlert ? 'rgba(69, 10, 10, 0.55)' : 'rgba(15, 29, 58, 0.92)');
    bgGrad.addColorStop(1, 'rgba(7, 14, 30, 0.96)');
    ctx.fillStyle = bgGrad;
    ctx.fill();

    ctx.lineWidth = hasAlert ? 2.2 : 1.5;
    ctx.strokeStyle = hasAlert
      ? `rgba(239, 68, 68, ${0.55 + 0.45 * Math.sin(this.time * 8)})`
      : 'rgba(56, 189, 248, 0.42)';
    ctx.stroke();

    // Header
    ctx.fillStyle = hasAlert ? '#fca5a5' : '#38bdf8';
    ctx.font = '800 12px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ADMINISTRATOR HUB', h.wifiX, h.y + 28);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.font = '600 9.5px "Inter", system-ui, sans-serif';
    ctx.fillText('Librarian Desk • Wi-Fi + Tiny ML', h.wifiX, h.y + 44);

    // 1. WI-FI RECEIVER & ROTATING RADAR DISH
    const wx = h.wifiX;
    const wy = h.wifiY;
    // Concentric radar rings
    [52, 36, 20].forEach((r, i) => {
      ctx.beginPath();
      ctx.arc(wx, wy, r, 0, Math.PI * 2);
      ctx.strokeStyle = hasAlert
        ? `rgba(239, 68, 68, ${0.15 + i * 0.12})`
        : `rgba(56, 189, 248, ${0.14 + i * 0.1})`;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    });

    // Rotating radar sweep wedge
    ctx.save();
    ctx.translate(wx, wy);
    ctx.rotate(h.radarAngle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 52, 0, 0.75);
    ctx.closePath();
    const sweepGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, 52);
    sweepGrad.addColorStop(0, hasAlert ? 'rgba(239,68,68,0.45)' : 'rgba(56,189,248,0.38)');
    sweepGrad.addColorStop(1, 'rgba(56,189,248,0)');
    ctx.fillStyle = sweepGrad;
    ctx.fill();
    ctx.restore();

    // Wi-Fi center node
    ctx.beginPath();
    ctx.arc(wx, wy, 13, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = hasAlert ? '#ef4444' : '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = hasAlert ? '#fca5a5' : '#38bdf8';
    ctx.font = '700 10px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Wi-Fi', wx, wy + 3.5);

    ctx.fillStyle = 'rgba(203, 213, 225, 0.85)';
    ctx.font = '700 9.5px "JetBrains Mono", monospace';
    ctx.fillText('2.4 GHz TELEMETRY RX', wx, wy + 68);

    // Connector line: Wi-Fi -> KNN Engine
    ctx.beginPath();
    ctx.moveTo(wx, wy + 76);
    ctx.lineTo(h.knnX, h.knnY - 56);
    ctx.strokeStyle = 'rgba(129, 140, 248, 0.45)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.lineDashOffset = -this.time * 22;
    ctx.stroke();
    ctx.setLineDash([]);

    // Internal travelling sparks
    for (const sp of this.sparks) {
      const px = sp.x + (sp.tx - sp.x) * sp.t;
      const py = sp.y + (sp.ty - sp.y) * sp.t;
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fillStyle = sp.color;
      ctx.fill();
    }

    // 2. TINY ML (KNN) CLASSIFIER CORE
    const kx = h.knnX;
    const ky = h.knnY;
    this._roundRect(ctx, kx - 86, ky - 52, 172, 104, 12);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.fill();
    ctx.strokeStyle =
      h.knnPulse > 0.25
        ? '#a855f7'
        : hasAlert
        ? '#ef4444'
        : 'rgba(168, 85, 247, 0.45)';
    ctx.lineWidth = h.knnPulse > 0.25 ? 2.2 : 1.4;
    ctx.stroke();

    ctx.fillStyle = '#d8b4fe';
    ctx.font = '800 10.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('TINY ML • KNN (k=3)', kx, ky - 32);

    // Mini animated scatter clusters inside KNN chip
    const pts = [
      { dx: -44, dy: -6, c: '#38bdf8' },
      { dx: -36, dy: 4, c: '#38bdf8' },
      { dx: -48, dy: 10, c: '#38bdf8' },
      { dx: 0, dy: -12, c: '#f97316' },
      { dx: 8, dy: -2, c: '#f97316' },
      { dx: -6, dy: 2, c: '#f97316' },
      { dx: 42, dy: -4, c: '#34d399' },
      { dx: 35, dy: 8, c: '#34d399' },
      { dx: 48, dy: 10, c: '#34d399' },
    ];
    // Test query dot pulsing in center
    const qx = kx + Math.sin(this.time * 2.2) * (hasAlert ? 4 : 18);
    const qy = ky + Math.cos(this.time * 1.9) * 4;
    pts.forEach((p, idx) => {
      const px = kx + p.dx;
      const py = ky + p.dy;
      if (idx >= 3 && idx <= 5) {
        ctx.beginPath();
        ctx.moveTo(qx, qy);
        ctx.lineTo(px, py);
        ctx.strokeStyle = hasAlert ? 'rgba(239, 68, 68, 0.65)' : 'rgba(192, 132, 252, 0.35)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(px, py, 3, 0, Math.PI * 2);
      ctx.fillStyle = p.c;
      ctx.fill();
    });
    // Query star/dot
    ctx.beginPath();
    ctx.arc(qx, qy, 4.5 + h.knnPulse * 2.5, 0, Math.PI * 2);
    ctx.fillStyle = hasAlert ? '#ef4444' : '#ffffff';
    ctx.fill();

    // Live vector of selected or alerted section
    const activeSec = alertedSections[0] || this.getSection(this.selectedSectionId) || this.sections[0];
    const vecStr = activeSec.lastPrediction
      ? `Sec ${activeSec.id}: [${activeSec.lastPrediction.readings.map((v) => Math.round(v)).join(', ')}]`
      : 'Sec A: [46, 46, 46, 46]';
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 9.5px "JetBrains Mono", monospace';
    ctx.fillText(vecStr, kx, ky + 32);

    ctx.fillStyle = hasAlert ? '#fca5a5' : '#94a3b8';
    ctx.font = '600 8.5px "Inter", system-ui, sans-serif';
    const predText = hasAlert
      ? `LOCALIZED → SEC ${activeSec.id} T${activeSec.alertTables.map((i) => activeSec.tableNums[i]).join(' & T')}`
      : activeSec.lastPrediction && activeSec.lastPrediction.isAmbient && activeSec.aboveThresholdTimer >= 1
      ? `CLASSIFIED → EXTERNAL AMBIENT`
      : `4-NUMBER PATTERN MATCHER`;
    ctx.fillText(predText, kx, ky + 45);

    // Connector line: KNN -> Librarian Monitor
    ctx.beginPath();
    ctx.moveTo(kx, ky + 54);
    ctx.lineTo(h.deskX, h.deskY - 56);
    ctx.strokeStyle = hasAlert ? '#ef4444' : 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 3. LIBRARIAN / ADMINISTRATOR ALERT CONSOLE
    const dx = h.deskX;
    const dy = h.deskY;
    this._roundRect(ctx, dx - 92, dy - 52, 184, 118, 12);
    ctx.fillStyle = hasAlert ? 'rgba(127, 29, 29, 0.65)' : 'rgba(15, 23, 42, 0.94)';
    ctx.fill();
    ctx.lineWidth = hasAlert ? 2.4 : 1.4;
    ctx.strokeStyle = hasAlert ? '#ef4444' : 'rgba(52, 211, 153, 0.45)';
    ctx.stroke();

    // Status Beacon at top of monitor
    ctx.fillStyle = hasAlert ? '#ef4444' : '#10b981';
    ctx.beginPath();
    ctx.arc(dx - 70, dy - 33, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = hasAlert ? '#fecaca' : '#6ee7b7';
    ctx.font = '800 10.5px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(hasAlert ? 'ADMIN ALERT DETECTED!' : 'LIBRARIAN MONITOR', dx - 58, dy - 29);

    // Console Screen Details
    ctx.textAlign = 'center';
    if (hasAlert) {
      const aSec = alertedSections[0];
      const tList = aSec.alertTables.map((i) => `Table ${aSec.tableNums[i]}`).join(' & ');
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 13px "JetBrains Mono", monospace';
      ctx.fillText(`SEC ${aSec.id} — ${tList}`, dx, dy - 2);

      ctx.fillStyle = '#fca5a5';
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.fillText(
        `${Math.round(aSec.lastPrediction.maxDb)} dB  |  SUSTAINED > 5s`,
        dx,
        dy + 18
      );

      // Flashing LED command pill
      this._roundRect(ctx, dx - 76, dy + 30, 152, 24, 6);
      ctx.fillStyle = `rgba(239, 68, 68, ${0.7 + 0.3 * Math.sin(this.time * 10)})`;
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 9.5px "Inter", system-ui, sans-serif';
      ctx.fillText('⚡ TARGETED RED LED SENT', dx, dy + 46);
    } else {
      ctx.fillStyle = '#34d399';
      ctx.font = '800 13px "JetBrains Mono", monospace';
      ctx.fillText('ALL 16 TABLES QUIET', dx, dy + 2);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 10px "Inter", system-ui, sans-serif';
      ctx.fillText('Threshold: > 65 dB for > 5s', dx, dy + 22);

      this._roundRect(ctx, dx - 72, dy + 32, 144, 22, 6);
      ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
      ctx.fill();
      ctx.fillStyle = '#6ee7b7';
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.fillText('● LIVE TELEMETRY OK', dx, dy + 47);
    }

    ctx.restore();
  }

  _drawPackets(ctx) {
    ctx.save();
    for (const p of this.packets) {
      const t = p.t;
      const omt = 1 - t;
      // Quadratic Bezier point
      const x = omt * omt * p.sx + 2 * omt * t * p.cx + t * t * p.ex;
      const y = omt * omt * p.sy + 2 * omt * t * p.cy + t * t * p.ey;

      const color =
        p.status === 'ALERT'
          ? '#ef4444'
          : p.status === 'TIMER'
          ? '#f59e0b'
          : p.status === 'AMBIENT'
          ? '#38bdf8'
          : '#22d3ee';

      // Glowing motion trail
      for (let k = 1; k <= 4; k++) {
        const pt = Math.max(0, t - k * 0.032);
        const pomt = 1 - pt;
        const tx = pomt * pomt * p.sx + 2 * pomt * pt * p.cx + pt * pt * p.ex;
        const ty = pomt * pomt * p.sy + 2 * pomt * pt * p.cy + pt * pt * p.ey;
        ctx.beginPath();
        ctx.arc(tx, ty, 4.5 - k * 0.8, 0, Math.PI * 2);
        ctx.fillStyle = this._hexToRgba(color, 0.45 - k * 0.09);
        ctx.fill();
      }

      // Packet core orb
      ctx.beginPath();
      ctx.arc(x, y, p.status === 'ALERT' ? 6 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Tiny live 4-number telemetry pill floating on active packets
      if (p.status === 'ALERT' || p.status === 'TIMER' || p.status === 'AMBIENT') {
        ctx.font = '700 8.5px "JetBrains Mono", monospace';
        const tw = ctx.measureText(p.label).width + 10;
        this._roundRect(ctx, x - tw / 2, y - 22, tw, 14, 4);
        ctx.fillStyle = 'rgba(7, 14, 30, 0.9)';
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.fillText(p.label, x, y - 12);
      }
    }
    ctx.restore();
  }

  _drawReturnBeamsAndLocks(ctx) {
    ctx.save();

    // 1. Return control beam animations (Admin Desk -> ESP32 -> Offending Table)
    for (const rb of this.returnBeams) {
      const progress = Math.min(1, rb.t);
      let x, y;
      if (progress < 0.65) {
        const u = progress / 0.65;
        x = rb.sx + (rb.mx - rb.sx) * u;
        y = rb.sy + (rb.my - rb.sy) * u;
      } else {
        const u = (progress - 0.65) / 0.35;
        x = rb.mx + (rb.tx - rb.mx) * u;
        y = rb.my + (rb.ty - rb.my) * u;
      }

      // Glowing laser path
      ctx.beginPath();
      ctx.moveTo(rb.sx, rb.sy);
      ctx.lineTo(rb.mx, rb.my);
      ctx.lineTo(rb.tx, rb.ty);
      ctx.strokeStyle = `rgba(239, 68, 68, ${Math.max(0, 0.65 - rb.t * 0.45)})`;
      ctx.lineWidth = 2.6;
      ctx.stroke();

      // Bright red control pulse orb
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#ef4444';
      ctx.shadowColor = '#ef4444';
      ctx.shadowBlur = 16;
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    // 2. Persistent Admin Radar Target-Lock Reticle + Live Alert Lock Line on any actively alerted table!
    for (const sec of this.sections) {
      if (!sec.alertActive) continue;
      for (const idx of sec.alertTables) {
        const t = sec.tables[idx];
        if (!t) continue;

        // Dashed crimson lock-on tracking laser from Admin Desk directly to alerted table
        ctx.beginPath();
        ctx.moveTo(this.adminHub.deskX - 92, this.adminHub.deskY);
        ctx.lineTo(t.cx, t.cy);
        ctx.setLineDash([6, 6]);
        ctx.lineDashOffset = this.time * 40;
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.38)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.setLineDash([]);

        // Rotating sci-fi target reticle around the offending table!
        ctx.save();
        ctx.translate(t.cx, t.cy);
        ctx.rotate(this.time * 1.4);
        const r = 58 + Math.sin(this.time * 7) * 3;
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
        ctx.lineWidth = 2.2;
        for (let q = 0; q < 4; q++) {
          const a = (q * Math.PI) / 2;
          ctx.beginPath();
          ctx.arc(0, 0, r, a + 0.18, a + 0.72);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    ctx.restore();
  }

  _drawToasts(ctx) {
    ctx.save();
    for (const toast of this.toasts) {
      const alpha = toast.life < 0.25
        ? toast.life / 0.25
        : Math.max(0, 1 - (toast.life - 0.5) / (toast.maxLife - 0.5));
      ctx.globalAlpha = alpha;
      ctx.font = '800 10.5px "Inter", system-ui, sans-serif';
      const w = ctx.measureText(toast.text).width + 18;
      const x = Math.max(w / 2 + 8, Math.min(this.W - w / 2 - 8, toast.x));
      const y = Math.max(20, toast.y);

      this._roundRect(ctx, x - w / 2, y - 12, w, 22, 11);
      ctx.fillStyle = 'rgba(6, 13, 31, 0.94)';
      ctx.fill();
      ctx.strokeStyle = toast.color;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.fillText(toast.text, x, y + 3);
    }
    ctx.restore();
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  _hexToRgba(hex, alpha) {
    const clean = hex.replace('#', '');
    const bigint = parseInt(clean, 16);
    const r = (bigint >> 16) & 255;
    const g = (bigint >> 8) & 255;
    const b = bigint & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  start() {
    const loop = (now) => {
      const dt = (now - this.lastFrame) / 1000;
      this.lastFrame = now;
      if (this.running) {
        this.update(dt);
        this.render();
        if (this.callbacks.onTick) this.callbacks.onTick();
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}

window.LibrarySimulation = LibrarySimulation;
